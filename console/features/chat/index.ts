/**
 * 「对话」: the desktop-pet World's chat panel as a page. The person types and sends images as
 * themselves (`[typed]` events, delivered with `preempt`); the pet's lines show as the bubbles the pet
 * itself draws, its questions can be answered here, and the tool steps between two lines fold into
 * one row. More than three of those rows in a row, or of notes on what the person did (touches,
 * figure changes, falls; not a figure that failed to load), fold into one more; the bot's rows
 * and the person's notes never share a run.
 * A message the bot has not taken in yet stands at the end of the thread, under whatever the bot is
 * doing, and can be sent at once (`interrupt`) or taken back there; taken in, it keeps the place where
 * the bot met it.
 * Items five minutes apart or more have a time divider between them (time.ts), which also ends a run;
 * resting the pointer on an item shows its full time beside it. The bot's lines that come while the
 * person reads further up are marked by a new-messages line and counted on the button to the bottom.
 * The clock in the heading goes to a day and time (day-time.ts). Shown then is a stretch of history that grows at both
 * ends; until it reaches the newest again (`after` null), what comes in is held back, and the live row and the
 * waiting messages are left out. The microphone writes what is said into the input box (dictate.ts).
 *
 * Everything shown comes from the World's stream (packages/cortico-world-coopanion/src/chat.ts);
 * the phase line is Core's RunPhase as the World passes it on. The ring in the composer shows while
 * `worlds.desktop-pet.contextRing` is on (the 「习惯」 page, read when the page opens) and reads `/api/status`
 * (context.ts) then, at each phase change and every few seconds.
 */
import { GAP, joined } from '../../base/ui/punctuation.ts';
import { timeOfDay } from '../../base/ui/format.ts';
import { S as COMMON } from '../../base/ui/strings.ts';
import { openLightbox } from '../../base/ui/lightbox.ts';
import { stayBottom } from '../../base/ui/stay-bottom.ts';
import type { WebUiImageAttachment } from 'cortico/web/shared/client-panel.ts';
import { ICONS, linked } from 'cortico-world-coopanion/web/ui.js';
import { get } from '../../base/api.ts';
import { foldTo } from '../../base/motion.ts';
import { baseLanguage, LANGUAGE } from '../../base/language.ts';
import type { Page, PageContext } from '../../base/page.ts';
import { panelStreamRoute } from '../../base/protocol.ts';
import { openStream } from '../../base/stream.ts';
import { icon, type ConsoleIconName } from '../../base/ui/icons.ts';
import { labelled } from '../../base/ui/sheet.ts';
import { dayTime } from '../../base/ui/day-time.ts';
import { normalizeImage } from '../../base/ui/images.ts';
import { promptInput } from '../../base/ui/prompt-input.tsx';
import { actionProblem } from '../../base/ui/problem.ts';
import { S as UI } from '../../base/ui/strings.ts';
import { browserSocketEnv } from '../../base/websocket.ts';
import { intro } from '../intro.ts';
import { requestMode } from '../mode.ts';
import { contextGauge, contextRing, type ContextGauge, type ContextStatus } from './context.ts';
import { dictate } from './dictate.ts';
import { S, STEP } from './strings.ts';
import { GAP_MS, clockKey, dayOf, dividerLabel, fullTime } from './time.ts';

const PET_PAGE = 'world:desktop-pet';
/** The switch for the context ring, a key of the desktop-pet World's group for what goes with the app. */
const RING_GROUP = 'world:desktop-pet:app';
const RING_KEY = 'worlds.desktop-pet.contextRing';
/** How often the context ring reads `/api/status` while the window is visible, besides each phase change. */
const CONTEXT_POLL_MS = 5000;
/** Consecutive step rows, or touch and figure notes, past this many fold into one row. */
const RUN_FOLD = 3;
/** How long the pointer rests on an item before its time shows beside it; every item waits this long anew. */
const TIME_DELAY_MS = 1000;
/** A message sent to an idle bot is taken in at once: only one still waiting after this long shows that it waits. */
const WAIT_SHOWN_MS = 400;
/** Later history is read while this much of the stretch shown is left below. */
const LATER_PX = 800;
/** How far below the top of the view the row of a date gone to stands: its divider fits above it. */
const ROW_TOP_PX = 48;

interface WireImage { ref: string; mime: string; name?: string }
interface SayBeat { text: string; mood?: Record<string, string> }
export interface Touch { kind: string; count: number; woke: boolean; crashed: boolean }
interface Refs { withdrawn?: number[]; delivered?: Array<[number, number, string]>; transcripts?: Array<[number, string]> }
/** `ts` is when the item came into the chat: for a message that waited, when the bot took it in. */
type ChatItem =
  | { kind: 'user'; cursor: number; ts: string; via: 'chat' | 'bubble' | 'voice'; text: string; images?: WireImage[]; at?: number }
  | { kind: 'answer'; cursor: number; ts: string; askId: string; index?: number; text?: string; dismissed?: true }
  | { kind: 'touch'; cursor: number; ts: string; touch?: Touch; text?: string }
  | { kind: 'figure'; cursor: number; ts: string; figure: { kind: string; name: Record<string, string>; reason?: string } }
  | { kind: 'say'; cursor: number; ts: string; beats: SayBeat[]; images?: WireImage[] }
  | { kind: 'ask'; cursor: number; ts: string; askId: string; question: string; options: string[]; own: boolean }
  | { kind: 'activity'; cursor: number; ts: string; steps: string[]; ms: number };
type UserItem = Extract<ChatItem, { kind: 'user' }>;
/** A step row (`steps` > 0), or a touch or figure note (`steps` 0), with its node's cache key. */
interface RunRow { key: string; cursor: number; steps: number; node: HTMLElement }
interface RunPhase { state: 'idle' | 'delivering' | 'model' | 'tools' | 'backoff' | 'handoff'; running: readonly string[]; retryAt?: string }

/** When an item came into the thread: a step row from its first step. */
const when = (it: ChatItem): number => Date.parse(it.ts) - (it.kind === 'activity' ? it.ms : 0);

const stepLabel = (name: string): string => STEP[name] ?? name;
const shownSteps = (steps: readonly string[]): string[] => steps.filter((s) => s in STEP);

/** A step's icon: the computer, walking, moving about, settings, quiet, its own look. */
function stepIcon(name: string): ConsoleIconName {
  if (name.startsWith('pet_cua_')) return 'monitor';
  switch (name) {
    case 'pet_move_to': return 'footprints';
    case 'pet_act': return 'sparkles';
    case 'pet_set': return 'sliders';
    case 'pet_quiet': return 'moon';
    case 'pet_see_self': return 'eye';
    default: return 'activity';
  }
}

/** A folded row's icon: its steps' one icon, or a mixed one. */
function activityIcon(steps: readonly string[]): ConsoleIconName {
  const first = stepIcon(steps[0]);
  return steps.every((s) => stepIcon(s) === first) ? first : 'activity';
}

/** One folded row's title: a run of computer steps, one step by name, or a count. */
function activityTitle(steps: readonly string[]): string {
  if (steps.every((s) => s.startsWith('pet_cua_'))) return joined(S.computer, S.steps(steps.length));
  return steps.length === 1 ? stepLabel(steps[0]) : S.things(steps.length);
}

/** An expression or a figure by its name in the console's language, else its base language's (zh for zh-Hant, en for the rest), else its id. */
const localName = (names: Record<string, string>): string => names[LANGUAGE] ?? names[baseLanguage(LANGUAGE)] ?? names.id ?? '';

const AVATAR_URL = '/api/avatar';
const blobUrl = (ref: string): string => `/api/blob?handle=${encodeURIComponent(ref)}`;

async function mount(ctx: PageContext): Promise<void> {
  const { ui, root } = ctx;
  const doc = root.ownerDocument;
  const env = browserSocketEnv(window);
  const view = ui.h('div', 'chatview');
  root.append(view);

  let bot = 'Coo';
  let paused = false;
  let phase: RunPhase | null = null;
  let live: { steps: string[]; startedAt: number } | null = null;
  let more = false;
  let before: number | null = null;
  /** Shown is a stretch of history up to this cursor, gone to by date; null when it reaches the newest. */
  let after: number | null = null;
  /** The date asked for (ms) whose history is still to come, and a request for later history under way. */
  let going: number | null = null;
  let loadingLater = false;
  /** What came in while it could not be shown after the stretch; `returning` asks for the newest again. */
  let held: Array<{ item: ChatItem; pending: boolean }> = [];
  let returning = false;
  let imagesSeen = true;
  /** The longest written answer to a question the World takes (`answerMax` in `init`). */
  let answerMax: number | null = null;
  /** The question the pet still waits on an answer to, as the World says; null when none. */
  let openAsk: string | null = null;
  let gauge: ContextGauge | null = null;
  let showRing = false;
  /** Shown items by cursor, in the order the bot met them (`at` for a message that waited, else the cursor). */
  const items = new Map<number, ChatItem>();
  /** The person's messages the bot has not taken in yet. */
  const pending = new Map<number, UserItem>();
  /** Those of them shown as waiting, and those asked to be sent at once. */
  const waiting = new Set<number>();
  const promoted = new Set<number>();
  /** A message was sent here and its row is still to come: the thread goes to it. */
  let toOwn = false;
  /** Messages that never reached the bot. */
  const discarded = new Set<number>();
  /** Withdrawn messages, where waiting messages were delivered and transcripts of recordings, from the history loaded so far; applied to earlier pages. */
  const withdrawnRefs = new Set<number>();
  const deliveredRefs = new Map<number, { at: number; ts: string }>();
  const transcriptRefs = new Map<number, string>();
  const takeRefs = (refs: Refs | undefined): void => {
    for (const c of refs?.withdrawn ?? []) withdrawnRefs.add(c);
    for (const [c, at, ts] of refs?.delivered ?? []) deliveredRefs.set(c, { at, ts });
    for (const [c, text] of refs?.transcripts ?? []) transcriptRefs.set(c, text);
  };
  /** What this page sent, by the id it gave, then by cursor: a withdrawn message comes back as typed. */
  const sentById = new Map<number, { text: string; images: readonly WebUiImageAttachment[] }>();
  const sentByCursor = new Map<number, { text: string; images: readonly WebUiImageAttachment[] }>();
  let nextSend = 1;
  /** Kept across re-renders: what is typed into an open question's own-answer box, and which step lists are expanded. */
  const ownDrafts = new Map<string, string>();
  const expanded = new Set<string>();

  // ---- layout
  // the page's heading as on every page; the run phase and the way to the Console page take the note's line
  const phaseEl = ui.h('span', 'chat-phase');
  const phaseDot = ui.h('span', 'dot');
  const phaseText = ui.h('span');
  phaseEl.append(phaseDot, phaseText);
  const trace = ui.h('button', 'chat-trace', S.trace);
  trace.type = 'button';
  trace.title = S.traceHint;
  trace.addEventListener('click', () => { requestMode('advanced'); ctx.router.navigate(['live']); }, { signal: ctx.signal });
  const note = ui.h('div', 'chat-note-line');
  const clock = ui.h('button', 'chat-trace chat-when');
  clock.type = 'button';
  clock.title = S.jumpDate;
  clock.setAttribute('aria-label', S.jumpDate);
  clock.append(icon(doc, 'clock'));
  const ways = ui.h('span', 'chat-ways');
  ways.append(trace, clock);
  note.append(phaseEl, ways);
  const top = intro(ui, S.title, { desc: note });

  const scroll = ui.h('div', 'chat-scroll');
  const thread = ui.h('div', 'chat-thread');
  scroll.append(thread);

  const dock = ui.h('div', 'chat-dock');
  const problem = actionProblem(ui, doc, ctx.signal);
  const ring = contextRing(ui);
  const composer = promptInput(doc, ctx.signal, {
    label: S.title,
    draftKey: 'cortico.console.draft.chat',
    placeholder: S.connecting,
    images: { max: 8 },
    tools: ring.el,
    voice: {
      start: () => { if (stream.open) speech.start(); else problem(composer.voiceButton, S.dictateLost); },
      finish: (send) => speech.finish(send),
      cancel: () => speech.cancel(),
    },
    onSubmit: (text, images) => {
      // a frame queued while the stream is down is gone when the window reloads for a restarted Core
      if (!stream.open) {
        problem(composer.sendButton, S.sendDisconnected);
        return false;
      }
      // sent from a stretch of history, it goes back to the newest
      if (after !== null) goNewest();
      const id = nextSend++;
      sentById.set(id, { text, images });
      readAll();
      toOwn = true;
      stream.send(JSON.stringify({ t: 'send', id, text, images: images.map((i) => ({ mime: i.mime, base64: i.base64, name: i.name })) }));
      return true;
    },
  });
  const speech = dictate({
    signal: ctx.signal,
    send: (frame) => { if (stream.open) stream.send(JSON.stringify(frame)); },
    onState: composer.setVoice,
    onLevel: composer.setVoiceLevel,
    onText: composer.dictated,
    onProblem: (text) => problem(composer.voiceButton, text),
  });
  const jump = ui.button('', { size: 'sm', onClick: () => jumpDown() });
  jump.classList.add('chat-jump', 'hidden');
  dock.append(jump, composer.el);
  view.append(top, scroll, dock);

  // ---- phase line
  const syncPhase = (): void => {
    const p = phase;
    let state = 'idle', text = S.idle;
    if (paused) { state = 'paused'; text = S.paused; }
    else if (p?.state === 'model' || p?.state === 'delivering') { state = 'busy'; text = S.thinking(bot); }
    else if (p?.state === 'tools') { const named = shownSteps(p.running); state = 'busy'; text = named.length ? S.doing(stepLabel(named[named.length - 1])) : S.thinking(bot); }
    else if (p?.state === 'backoff') { state = 'warn'; text = S.retry(p.retryAt ? timeOfDay(p.retryAt) : '…'); }
    else if (p?.state === 'handoff') { state = 'busy'; text = S.handoff; }
    phaseEl.dataset.state = state;
    phaseText.textContent = text;
    ring.paint(showRing ? gauge : null, showRing && p?.state === 'handoff');
  };

  // ---- context ring: one request at a time; a read asked for meanwhile runs after it
  let reading = false;
  let readAgain = false;
  const readContext = (): void => {
    if (!showRing) return;
    if (reading) { readAgain = true; return; }
    reading = true;
    void get<ContextStatus>('/api/status', { signal: ctx.signal }).then(
      (st) => { gauge = contextGauge(st); syncPhase(); },
      () => { /* the last reading stays */ },
    ).finally(() => {
      reading = false;
      if (readAgain && !ctx.signal.aborted) { readAgain = false; readContext(); }
    });
  };
  ctx.lifecycle.interval(() => { if (!doc.hidden) readContext(); }, CONTEXT_POLL_MS);

  // ---- times: dividers between items five minutes apart or more, and an item's full time beside it on hover
  /** Gives `el` the full time of `ms` to show beside it on hover. */
  const timed = (el: HTMLElement, ms: number): HTMLElement => {
    if (Number.isFinite(ms)) { el.dataset.time = fullTime(ms); el.dataset.ms = String(ms); }
    else { delete el.dataset.time; delete el.dataset.ms; }
    return el;
  };
  const dividerNode = (cls: string, text: string, ms?: number): HTMLElement => {
    const el = ui.h('div', cls);
    // a separator's own content is not read out
    el.setAttribute('role', 'separator');
    el.setAttribute('aria-label', text);
    const label = doc.createElement(ms === undefined ? 'span' : 'time');
    if (label instanceof HTMLTimeElement) label.dateTime = new Date(ms!).toISOString();
    label.textContent = text;
    el.append(label);
    return el;
  };
  // the item the pointer rests on, its time shown or about to be
  let hovered: HTMLElement | null = null;
  let hoverTimer = 0;
  const showTime = (el: HTMLElement): void => {
    const beside = el.querySelector<HTMLElement>(':scope > .msg-body') ?? el;
    let time = beside.querySelector<HTMLElement>(':scope > .chat-time');
    if (!time) {
      time = ui.h('span', 'chat-time');
      time.setAttribute('aria-hidden', 'true');
      beside.append(time);
    }
    time.textContent = el.dataset.time ?? '';
    el.classList.add('show-time');
  };
  const hideTime = (): void => {
    window.clearTimeout(hoverTimer);
    hovered?.classList.remove('show-time');
    hovered = null;
  };
  thread.addEventListener('pointerover', (e) => {
    const el = (e.target as Element).closest<HTMLElement>('[data-time]');
    if (el === hovered) return;
    hideTime();
    if (!el) return;
    hovered = el;
    hoverTimer = window.setTimeout(() => showTime(el), TIME_DELAY_MS);
  }, { signal: ctx.signal });
  thread.addEventListener('pointerleave', hideTime, { signal: ctx.signal });
  ctx.signal.addEventListener('abort', () => window.clearTimeout(hoverTimer), { once: true });

  // ---- rendering
  const avatar = (): HTMLElement => {
    const a = ui.h('span', 'chat-avatar');
    const img = doc.createElement('img');
    img.src = AVATAR_URL;
    img.alt = '';
    // a bot without a picture is shown by its initial, as in the rail
    img.addEventListener('error', () => { a.textContent = bot.slice(0, 1).toUpperCase(); }, { once: true });
    a.append(img);
    return a;
  };

  const { near, toEnd: toBottom } = stayBottom(scroll, ctx.signal);
  /** At the newest. */
  const nearBottom = (): boolean => after === null && near();

  // ---- new messages: the bot's lines and questions that come while the person reads further up. A
  // line marks the first of them until the person sends something or answers; the button below
  // counts the ones they have not scrolled down to and goes to the line
  let newFrom: number | null = null;
  let unseen = 0;
  const newNode = dividerNode('chat-divider new', S.newLine);
  /** The line's words, with the time when a time divider would stand there too. */
  const nameNew = (time: string | null): void => {
    const text = time ? `${S.newLine}${GAP}${time}` : S.newLine;
    newNode.setAttribute('aria-label', text);
    newNode.firstElementChild!.textContent = text;
  };
  const paintJump = (): void => {
    if (nearBottom()) unseen = 0;
    const text = unseen ? S.newCount(unseen) : COMMON.jumpBottom;
    if (jump.textContent !== text) labelled(jump, text, 'arrow-down');
    jump.classList.toggle('hidden', nearBottom());
  };
  const jumpDown = (): void => {
    if (after !== null) { goNewest(); return; }
    const line = newNode.isConnected ? newNode.getBoundingClientRect().top - scroll.getBoundingClientRect().top : -1;
    if (unseen && line > 0) scroll.scrollTop += line - 12;
    else toBottom();
    unseen = 0;
    paintJump();
  };
  /** A line or question of the bot's came: new while the person is not at the bottom. One coming after they caught up moves the line to it. */
  const arrived = (it: ChatItem): void => {
    if ((it.kind !== 'say' && it.kind !== 'ask') || nearBottom()) return;
    if (!unseen || newFrom === null) newFrom = it.cursor;
    unseen++;
  };
  const readAll = (): void => { newFrom = null; unseen = 0; };
  scroll.addEventListener('scroll', () => { paintJump(); loadLater(); }, { signal: ctx.signal });

  // ---- going to a date
  /** Back from a stretch of history: the newest is read anew. */
  const goNewest = (): void => {
    if (returning) return;
    returning = true;
    stream.send(JSON.stringify({ t: 'hello' }));
  };
  /** The stretch goes on as its end comes near. */
  const loadLater = (): void => {
    if (after === null || loadingLater || returning || scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop > LATER_PX) return;
    loadingLater = true;
    stream.send(JSON.stringify({ t: 'newer', after }));
  };
  /** The first row at `ms` or later; its run's, when it is folded in one. */
  const rowFrom = (ms: number): HTMLElement | null => {
    const el = [...thread.querySelectorAll<HTMLElement>('[data-ms]')].find((row) => Number(row.dataset.ms) >= ms);
    return el?.closest<HTMLElement>('.chat-run:not([open])') ?? el ?? null;
  };
  const showRow = (row: HTMLElement): void => {
    scroll.scrollTop += row.getBoundingClientRect().top - scroll.getBoundingClientRect().top - ROW_TOP_PX;
  };
  /** Which days of a month have something, by month, as the World answers while the calendar is open. */
  const months = new Map<string, { has: Set<string>; earlier: boolean } | null>();
  const picker = dayTime(doc, ctx.signal, {
    trigger: clock,
    labels: { title: S.jumpDate, time: S.jumpTime },
    place: { align: 'end' },
    today: () => dayOf(new Date()),
    has: (day) => months.get(day.slice(0, 7))?.has.has(day) ?? false,
    earlier: (month) => months.get(month)?.earlier ?? true,
    onMonth(month) {
      if (months.has(month) || !stream.open) return;
      months.set(month, null);
      const [year, m] = month.split('-').map(Number) as [number, number];
      const starts = Array.from({ length: new Date(year, m, 0).getDate() + 1 }, (_, i) => new Date(year, m - 1, i + 1).getTime());
      stream.send(JSON.stringify({ t: 'days', month, starts }));
    },
    // the item at the top of the view
    start() {
      months.clear();
      const edge = scroll.getBoundingClientRect().top;
      const row = [...thread.querySelectorAll<HTMLElement>('[data-ms]')].find((el) => el.getClientRects().length && el.getBoundingClientRect().bottom > edge + ROW_TOP_PX);
      const at = row ? new Date(Number(row.dataset.ms)) : new Date();
      return { day: dayOf(at), hour: at.getHours(), minute: at.getMinutes() };
    },
    onPick({ day, hour, minute }) {
      if (!stream.open) return;
      const [year, month, date] = day.split('-').map(Number) as [number, number, number];
      going = new Date(year, month - 1, date, hour, minute).getTime();
      stream.send(JSON.stringify({ t: 'at', ts: going }));
    },
  });

  // the thread ends above the composer, however tall its text and pictures make it, and stays at its end while the
  // row under a waiting message (waitRow) opens
  const room = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    const stick = nearBottom();
    view.style.setProperty('--composer-height', `${composer.el.offsetHeight}px`);
    if (stick) toBottom();
  }) : null;
  room?.observe(composer.el);
  ctx.signal.addEventListener('abort', () => room?.disconnect(), { once: true });

  // whether the last render kept the thread at the bottom; a thumbnail that loads after it grows the thread
  let stuck = false;
  /** One image of a message; a click opens the message's pictures over the page, at this one. */
  const thumb = (img: WireImage, i: number, all: readonly WireImage[]): HTMLElement => {
    const pic = ui.h('img', 'chat-thumb');
    pic.src = blobUrl(img.ref);
    pic.alt = img.name ?? '';
    pic.addEventListener('load', () => { if (stuck) toBottom(); }, { signal: ctx.signal });
    pic.addEventListener('click', () => openLightbox(doc, all.map((one) => ({ src: blobUrl(one.ref), alt: one.name ?? '' })), i, ctx.signal), { signal: ctx.signal });
    return pic;
  };

  /** The mark of something that failed; `why` shows on hover, on focus and to a screen reader. */
  const failMark = (why?: string): HTMLElement => {
    const mark = ui.h('span', 'chat-fail');
    mark.append(icon(doc, 'alert'));
    if (why) {
      mark.tabIndex = 0;
      mark.setAttribute('role', 'img');
      mark.setAttribute('aria-label', why);
      mark.dataset.tip = why;
      mark.dataset.tipSide = 'above';
      mark.dataset.tipNow = '';
    }
    return mark;
  };

  const userNode = (it: UserItem): HTMLElement => {
    const el = ui.h('div', 'msg-user');
    const body = ui.h('div', 'msg-body');
    body.append(...(it.images ?? []).map(thumb));
    if (it.text) body.append(ui.h('div', 'bubble', it.text));
    if (discarded.has(it.cursor)) body.append(failMark(S.discarded));
    el.append(body);
    if (it.via === 'voice') el.append(ui.h('span', 'via', S.voice));
    else if (pending.has(it.cursor)) el.append(waitRow(it.cursor));
    return el;
  };
  /** Under a waiting message: send it at once, or take it back. */
  const waitRow = (cursor: number): HTMLElement => {
    const row = ui.h('div', 'msg-wait');
    const now = ui.button(S.sendNow, { size: 'sm', onClick: () => { promoted.add(cursor); now.disabled = true; stream.send(JSON.stringify({ t: 'now', cursor })); } });
    const back = ui.button('', { size: 'sm', onClick: () => { back.disabled = true; stream.send(JSON.stringify({ t: 'withdraw', cursor })); } });
    labelled(back, '', 'close');
    back.title = S.withdrawHint;
    back.setAttribute('aria-label', S.withdrawHint);
    back.dataset.withdrawCursor = String(cursor);
    row.append(now, back);
    room?.observe(row);
    return row;
  };
  /** What changes on a message's node while it stays: its time, and whether it waits. */
  const paintUser = (el: HTMLElement, it: UserItem): HTMLElement => {
    timed(el, when(it));
    const waits = pending.has(it.cursor) && waiting.has(it.cursor);
    el.classList.toggle('waiting', waits);
    const row = el.querySelector<HTMLElement>(':scope > .msg-wait');
    if (row) {
      const now = row.firstElementChild as HTMLButtonElement;
      now.disabled = paused || promoted.has(it.cursor);
      now.title = paused ? S.queuedPaused : S.sendNowHint(bot);
      foldTo(row, waits);
    }
    return el;
  };
  const userRow = (it: UserItem): HTMLElement => {
    const sig = JSON.stringify([it.text, it.images?.map((i) => i.ref), it.via, discarded.has(it.cursor)]);
    return paintUser(keep(`u:${it.cursor}`, sig, () => [userNode(it)])[0], it);
  };

  const askNode = (it: Extract<ChatItem, { kind: 'ask' }>, open: boolean): HTMLElement => {
    const box = timed(ui.h('div', 'pet-bubble ask'), when(it));
    const question = ui.h('p', 'b-text');
    question.append(linked(it.question));
    box.append(question);
    const answer = [...items.values()].find((x): x is Extract<ChatItem, { kind: 'answer' }> => x.kind === 'answer' && x.askId === it.askId);
    if (answer) box.classList.add('answered');
    const opts = ui.h('div', 'b-opts');
    it.options.forEach((label, i) => {
      const b = ui.h('button', 'b-opt');
      b.type = 'button';
      b.append(ui.h('kbd', null, String(i + 1)), ui.h('span', null, label));
      if (answer) b.classList.add(answer.index === i ? 'chosen' : 'dim');
      b.disabled = !open;
      b.addEventListener('click', () => { readAll(); stream.send(JSON.stringify({ t: 'answer', askId: it.askId, index: i })); }, { signal: ctx.signal });
      opts.append(b);
    });
    if (it.own || answer?.text) {
      const form = ui.h('form', 'b-own');
      const input = doc.createElement('input');
      input.type = 'text';
      input.placeholder = S.ownAnswer;
      if (answer?.text) { input.value = answer.text; form.classList.add('chosen'); }
      else if (answer) form.classList.add('dim');
      else if (open) {
        input.dataset.ask = it.askId;
        input.value = ownDrafts.get(it.askId) ?? '';
        input.addEventListener('input', () => ownDrafts.set(it.askId, input.value), { signal: ctx.signal });
      }
      input.disabled = !open;
      // the round arrow the pet's own answer box sends with (pet.css .b-own)
      const submit = ui.h('button');
      submit.type = 'submit';
      submit.innerHTML = ICONS.send;
      submit.setAttribute('aria-label', S.send);
      submit.title = S.send;
      submit.disabled = !open;
      // past the World's cap the answer stays in the field, is not sent, and its count shows
      const count = ui.h('span', 'b-count');
      const over = (): number => (answerMax !== null ? Math.max(0, input.value.trim().length - answerMax) : 0);
      const paint = (): void => {
        const by = over();
        count.hidden = by === 0;
        count.textContent = `${input.value.trim().length} / ${answerMax}`;
        count.title = by ? UI.tooLong(by, answerMax!) : '';
        form.classList.toggle('over', by > 0);
        submit.disabled = !open || by > 0;
      };
      if (open && !answer) input.addEventListener('input', paint, { signal: ctx.signal });
      paint();
      form.append(input, count, submit);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = input.value.trim();
        if (v && !over()) { readAll(); stream.send(JSON.stringify({ t: 'answer', askId: it.askId, text: v })); }
      }, { signal: ctx.signal });
      opts.append(form);
    }
    box.append(opts);
    return box;
  };

  /**
   * A row whose head opens `body` below it; `key` keeps it open across re-renders.
   */
  const foldRow = (cls: string, key: string, head: readonly Node[], body: HTMLElement): HTMLElement => {
    const row = ui.h('details', cls);
    const top = ui.h('summary', 'fold-head');
    top.append(...head);
    row.open = expanded.has(key);
    row.addEventListener('toggle', () => { if (row.open) expanded.add(key); else expanded.delete(key); }, { signal: ctx.signal });
    row.append(top, body);
    return row;
  };

  const stepItems = (steps: readonly string[]): HTMLElement[] => steps.map((s) => {
    const li = ui.h('li');
    li.append(icon(doc, stepIcon(s)), ui.h('span', null, stepLabel(s)));
    return li;
  });

  const activityNode = (key: string, steps: readonly string[], meta: string, running: boolean, ms: number): HTMLElement => {
    const ol = ui.h('ol', 'fold-body');
    ol.append(...stepItems(steps));
    const row = foldRow(running ? 'chat-activity live' : 'chat-activity', key,
      [running ? ui.h('span', 'spinner') : ui.h('span', 'chev'), icon(doc, activityIcon(steps)), ui.h('span', null, activityTitle(steps)), ui.h('span', 'meta', meta)], ol);
    timed(row.querySelector<HTMLElement>(':scope > .fold-head')!, ms);
    return row;
  };

  /**
   * The thread's nodes by key, kept across renders with what they were built from (`sig`): a render
   * builds only what is new or changed and leaves the rest where it is, so an open row, a fold in
   * motion and a text selection survive the next item. Keys not met in a render are dropped.
   */
  const cache = new Map<string, { sig: string; els: HTMLElement[] }>();
  let used = new Set<string>();
  const keep = (key: string, sig: string, build: () => HTMLElement[]): HTMLElement[] => {
    used.add(key);
    const hit = cache.get(key);
    if (hit && hit.sig === sig) return hit.els;
    const els = build();
    cache.set(key, { sig, els });
    return els;
  };
  /** Makes `box`'s children `want`, in order, moving or removing only the nodes out of place. */
  const place = (box: Element, want: readonly Node[]): void => {
    want.forEach((n, i) => { if (box.childNodes[i] !== n) box.insertBefore(n, box.childNodes[i] ?? null); });
    while (box.childNodes.length > want.length) box.lastChild!.remove();
  };

  /**
   * A run of the bot's step rows, or of the person's notes, folded into one row keyed by its first
   * row's cursor: a timeline where each step row keeps its own fold. The meta counts the steps. A
   * run that forms while the person has one of its rows open starts open.
   */
  const runNode = (key: string, run: readonly RunRow[]): HTMLElement => {
    const steps = run.reduce((n, r) => n + r.steps, 0);
    const [row] = keep(key, '', () => {
      if (run.some((r) => r.steps && expanded.has(String(r.cursor)))) expanded.add(key);
      return [foldRow('chat-activity chat-run', key, [ui.h('span', 'chev'), ui.h('span'), ui.h('span', 'meta')], ui.h('div', 'fold-body run-rows'))];
    });
    const [, title, meta] = row.querySelector(':scope > .fold-head')!.children;
    title.textContent = steps ? S.runs(run.length) : S.runsMine(run.length);
    meta.textContent = steps ? S.steps(steps) : '';
    place(row.querySelector(':scope > .fold-body')!, run.map((r) => r.node));
    return row;
  };

  /** The live row in place: its icon, title, meta, time and steps, so an open row stays open as steps come. */
  const fillActivity = (row: HTMLElement, steps: readonly string[], meta: string, ms: number): void => {
    const head = row.querySelector<HTMLElement>(':scope > .fold-head')!;
    timed(head, ms);
    const [, mark, title, note] = head.children;
    mark.replaceWith(icon(doc, activityIcon(steps)));
    title.textContent = activityTitle(steps);
    note.textContent = meta;
    row.querySelector(':scope > .fold-body')!.replaceChildren(...stepItems(steps));
  };

  // what the last render laid out, for the bottom of the thread to go under: the thread's nodes, the
  // messages still waiting (`pendingNodes`, after the live row), and the bot's last group (`lastGroup`,
  // null when the thread does not end with one) with its nodes. Phase and activity frames redraw only
  // the bottom: the live row or the thinking dots, under that group or in a row of their own, or the
  // empty note
  let threadNodes: HTMLElement[] = [];
  let lastGroup: HTMLElement | null = null;
  let lastNodes: HTMLElement[] = [];
  let pendingNodes: HTMLElement[] = [];
  let historyEmpty = false;
  let liveNode: HTMLElement | null = null;
  let dotsNode: HTMLElement | null = null;
  let emptyNode: HTMLElement | null = null;
  let tailRow: HTMLElement | null = null;
  /** When the thread's last item came, for the live row to have a divider of its own five minutes after it or more. */
  let tailMs: number | null = null;
  let liveDivider: HTMLElement | null = null;

  /** Lays the thread out again: the bot's consecutive lines and steps share one avatar. */
  const render = (): void => {
    const stick = nearBottom();
    const focused = doc.activeElement instanceof HTMLInputElement && thread.contains(doc.activeElement) ? doc.activeElement : null;
    const caret = focused?.dataset.ask ? { askId: focused.dataset.ask, start: focused.selectionStart, end: focused.selectionEnd } : null;
    used = new Set();
    const list: HTMLElement[] = [];
    if (more) {
      list.push(...keep('older', '', () => {
        const b = ui.button(S.older, { size: 'sm', onClick: () => { if (before !== null) stream.send(JSON.stringify({ t: 'more', before })); } });
        b.classList.add('chat-older');
        return [b];
      }));
    }
    const shown = [...items.values()].filter((it) => !(it.kind === 'user' && pending.has(it.cursor)) && it.kind !== 'answer');
    // the bot's group being filled, keyed by its first item's cursor (a run that forms in it keeps
    // the group); laid out when something else comes
    let group: { key: string; els: HTMLElement[] } | null = null;
    const groups: Array<[HTMLElement, HTMLElement[]]> = [];
    const closeGroup = (): void => {
      if (!group) return;
      const [row] = keep(`g:${group.key}`, '', () => {
        const r = ui.h('div', 'msg-coo');
        r.append(avatar(), ui.h('div', 'coo-body'));
        return [r];
      });
      list.push(row);
      groups.push([row.lastElementChild as HTMLElement, group.els]);
      group = null;
    };
    const toCoo = (key: string, ...els: HTMLElement[]): void => {
      group ??= { key, els: [] };
      group.els.push(...els);
    };
    const toThread = (el: HTMLElement): void => { closeGroup(); list.push(el); };
    /** The person's actions: centred, ending the bot's group. */
    const aside = (key: string, node: HTMLElement): void => {
      const [row] = keep(`x:${key}`, '', () => [ui.h('div', 'chat-aside')]);
      place(row, [node]);
      toThread(row);
    };
    // the bot's step rows, or the person's notes, since the last line, message or change of who
    // acted; laid out once the next item shows how long the run is. A step row joins the bot's
    // group and a note ends it
    let run: RunRow[] = [];
    const flushRun = (): void => {
      if (run.length > RUN_FOLD) {
        const key = `run:${run[0].cursor}`;
        const node = runNode(key, run);
        if (run[0].steps) toCoo(String(run[0].cursor), node);
        else aside(key, node);
      } else {
        for (const r of run) {
          if (r.steps) toCoo(String(r.cursor), r.node);
          else aside(r.key, r.node);
        }
      }
      run = [];
    };
    // before the first item and between two five minutes apart or more, a time divider; before the
    // first of the bot's lines the person has not read, the new-messages line, which takes that time
    // along. Either ends any run and group
    let lastMs: number | null = null;
    const mark = (it: ChatItem): void => {
      const ms = when(it);
      const gap = Number.isFinite(ms) && (lastMs === null || ms - lastMs >= GAP_MS);
      if (Number.isFinite(ms)) lastMs = Math.max(lastMs ?? ms, ms);
      if (!gap && it.cursor !== newFrom) return;
      flushRun();
      const label = gap ? dividerLabel(ms) : null;
      if (it.cursor === newFrom) { nameNew(label); toThread(newNode); }
      else if (label) toThread(keep(`t:${it.cursor}`, label, () => [dividerNode('chat-divider', label, ms)])[0]);
    };
    for (const it of shown) {
      if (it.kind === 'activity') {
        const steps = shownSteps(it.steps);
        if (!steps.length) continue;
        mark(it);
        if (run.length && !run[0].steps) flushRun();
        const key = `s:${it.cursor}`;
        const meta = S.seconds(Math.max(1, Math.round(it.ms / 1000)));
        const [node] = keep(key, `${steps.join()}|${meta}`, () => [activityNode(String(it.cursor), steps, meta, false, when(it))]);
        run.push({ key, cursor: it.cursor, steps: steps.length, node });
        continue;
      }
      if (it.kind === 'touch' || it.kind === 'figure') {
        const text = it.kind === 'touch' ? (it.touch ? S.touch(it.touch, bot) : it.text ?? '') : S.figure(it.figure.kind, localName(it.figure.name), bot);
        // a figure that did not load was not the person's doing: shown alone, never counted in a run
        // of theirs. A fall goes with the touches around it
        const mine = it.kind === 'touch' || it.figure.kind !== 'failed';
        mark(it);
        const key = `n:${it.cursor}`;
        const [note] = keep(key, text, () => {
          const n = timed(ui.h('div', 'chat-note'), when(it));
          n.append(it.kind === 'figure' && !mine ? failMark(it.figure.reason) : icon(doc, it.kind === 'touch' ? 'tap' : 'shirt'), ui.h('span', null, text));
          return [n];
        });
        if (!mine) { flushRun(); aside(key, note); continue; }
        if (run.length && run[0].steps) flushRun();
        run.push({ key, cursor: it.cursor, steps: 0, node: note });
        continue;
      }
      mark(it);
      flushRun();
      if (it.kind === 'user') {
        toThread(userRow(it));
      } else if (it.kind === 'say') {
        toCoo(String(it.cursor), ...keep(`y:${it.cursor}`, '', () => [
          ...it.beats.map((beat) => {
            const row = timed(ui.h('div', 'sayrow'), when(it));
            const said = ui.h('div', 'pet-bubble say');
            said.append(linked(beat.text));
            row.append(said);
            if (beat.mood) row.append(ui.h('span', 'mood', localName(beat.mood)));
            return row;
          }),
          // a picture is wrapped so its time has somewhere to go
          ...(it.images ?? []).map(thumb).map((img) => {
            const pic = timed(ui.h('div', 'chat-pic'), when(it));
            pic.append(img);
            return pic;
          }),
        ]));
      } else if (it.kind === 'ask') {
        const key = `q:${it.askId}`;
        const open = it.askId === openAsk;
        const answer = [...items.values()].find((x) => x.kind === 'answer' && x.askId === it.askId);
        toCoo(String(it.cursor), keep(key, JSON.stringify([open, answer ?? null, answerMax]), () => [askNode(it, open)])[0]);
      }
    }
    flushRun();
    pendingNodes = after === null ? [...pending.values()].map(userRow) : [];
    // the last group's nodes are laid out with the bottom of the thread
    const last = group as { key: string; els: HTMLElement[] } | null;
    closeGroup();
    if (last) groups.pop();
    for (const [body, els] of groups) place(body, els);
    for (const key of cache.keys()) if (!used.has(key)) cache.delete(key);
    threadNodes = list;
    lastGroup = last ? list[list.length - 1].lastElementChild as HTMLElement : null;
    lastNodes = last?.els ?? [];
    historyEmpty = shown.length === 0 && pending.size === 0;
    tailMs = lastMs;
    renderTail(stick);
    // a question whose box was rebuilt while its answer was being typed gets the caret back
    if (caret && !focused!.isConnected) {
      const input = [...thread.querySelectorAll<HTMLInputElement>('input[data-ask]')].find((x) => x.dataset.ask === caret.askId);
      if (input && !input.disabled) { input.focus(); input.setSelectionRange(caret.start, caret.end); }
    }
  };
  const busy = (): boolean => after === null && (phase?.state === 'model' || phase?.state === 'delivering');

  /** Lays out the bottom of the thread only; the live row changes in place while it stays. */
  const renderTail = (stick = nearBottom()): void => {
    const liveSteps = live && !paused && after === null ? shownSteps(live.steps) : [];
    // more than one step: the title counts them, the meta names the one running now
    const current = phase?.state === 'tools' ? shownSteps(phase.running).at(-1) : undefined;
    const meta = liveSteps.length > 1 && current ? stepLabel(current) : '';
    let node: HTMLElement | null = null;
    // steps that start five minutes or more after the last item get a divider, and a row of their own under it
    let divider: HTMLElement | null = null;
    if (liveSteps.length) {
      const started = live!.startedAt;
      if (liveNode) fillActivity(liveNode, liveSteps, meta, started);
      else liveNode = activityNode('live', liveSteps, meta, true, started);
      node = liveNode;
      if (Number.isFinite(started) && (tailMs === null || started - tailMs >= GAP_MS)) {
        const label = dividerLabel(started);
        const sig = `${started}|${label}`;
        if (liveDivider?.dataset.sig !== sig) { liveDivider = dividerNode('chat-divider', label, started); liveDivider.dataset.sig = sig; }
        divider = liveDivider;
      }
    } else {
      liveNode = null;
      if (!paused && busy()) {
        node = dotsNode ??= ui.h('div', 'pet-bubble say thinking');
        if (!dotsNode.childElementCount) dotsNode.append(ui.h('i'), ui.h('i'), ui.h('i'));
        dotsNode.setAttribute('aria-label', S.thinking(bot));
      }
    }
    const end: HTMLElement[] = [];
    if (divider) end.push(divider);
    const own = node && (!lastGroup || divider);
    if (own) {
      tailRow ??= ui.h('div', 'msg-coo');
      if (!tailRow.childElementCount) tailRow.append(avatar(), ui.h('div', 'coo-body'));
      place(tailRow.lastElementChild!, [node!]);
      end.push(tailRow);
    } else if (!node && historyEmpty && !live) {
      emptyNode ??= ui.h('div', 'placeholder chat-empty');
      emptyNode.textContent = S.empty(bot);
      end.push(emptyNode);
    }
    if (lastGroup) place(lastGroup, node && !own ? [...lastNodes, node] : lastNodes);
    place(thread, [...threadNodes, ...end, ...pendingNodes]);
    stuck = stick;
    if (stick) toBottom();
    paintJump();
  };

  const refresh = (): void => { syncPhase(); render(); };

  const addItem = (it: ChatItem, isPending = false): void => {
    items.set(it.cursor, it);
    if (isPending && it.kind === 'user') pending.set(it.cursor, it);
  };
  /** An item of a history page, with what later history says about it. */
  const recall = (it: ChatItem): void => {
    if (withdrawnRefs.has(it.cursor)) { items.delete(it.cursor); return; }
    const text = transcriptRefs.get(it.cursor);
    addItem(it.kind === 'user' ? { ...it, ...deliveredRefs.get(it.cursor), ...(text !== undefined ? { text } : {}) } : it);
  };
  /** The stretch reached the newest: what was held back goes after it. */
  const reachNewest = (): void => {
    after = null;
    for (const { item, pending: waits } of held) {
      if (items.has(item.cursor)) continue;
      addItem(item, waits);
      if (waits) waiting.add(item.cursor);
    }
    held = [];
  };
  /** A withdrawn message's pictures, read back from the event they were stored with. */
  const picturesOf = async (it: UserItem): Promise<WebUiImageAttachment[]> => Promise.all((it.images ?? []).map(async (img) => {
    const answer = await fetch(blobUrl(img.ref), { signal: ctx.signal });
    if (!answer.ok) throw new Error(String(answer.status));
    return normalizeImage(new File([await answer.blob()], img.name ?? COMMON.imageFallback, { type: img.mime }));
  }));
  const settle = (cursor: number): void => {
    for (const set of [pending, waiting, promoted]) set.delete(cursor);
  };
  const sortItems = (): void => {
    const key = (it: ChatItem): number => (it.kind === 'user' && it.at !== undefined ? it.at : it.cursor);
    const sorted = [...items.entries()].sort((a, b) => key(a[1]) - key(b[1]) || a[0] - b[0]);
    items.clear();
    for (const [k, v] of sorted) items.set(k, v);
  };

  // ---- stream
  const stream = ctx.lifecycle.own(openStream({
    url: env.wsUrl(panelStreamRoute(PET_PAGE, 'chat')),
    signal: ctx.signal,
    createSocket: env.createSocket,
    setTimer: env.setTimer,
    clearTimer: env.clearTimer,
    onError: (err) => ctx.onError(err),
    handlers: {
      // what was held back before the stream dropped is in the history read now, as it has become since
      open: () => { held = []; stream.send(JSON.stringify({ t: 'hello' })); },
      close: () => speech.cancel(S.dictateLost),
      message: (raw) => {
        let f: Record<string, unknown>;
        try { f = JSON.parse(raw) as Record<string, unknown>; } catch { return; }
        switch (f.t) {
          case 'init': {
            // a new start (a reconnect, a restarted Core) builds every node afresh
            items.clear(); pending.clear(); waiting.clear(); promoted.clear(); cache.clear();
            after = null; going = null; loadingLater = false; toOwn = false;
            bot = typeof f.bot === 'string' && f.bot ? f.bot : bot;
            paused = f.paused === true;
            phase = (f.phase as RunPhase | null) ?? null;
            live = (f.activity as typeof live) ?? null;
            more = f.more === true;
            before = typeof f.before === 'number' ? f.before : null;
            imagesSeen = f.imagesSeen !== false;
            composer.setImageWarning(imagesSeen ? null : S.imagesUnseen(bot));
            composer.setMaxLength(typeof f.textMax === 'number' ? f.textMax : null);
            answerMax = typeof f.answerMax === 'number' ? f.answerMax : null;
            openAsk = typeof f.askId === 'string' ? f.askId : null;
            takeRefs(f.refs as Refs | undefined);
            for (const c of Array.isArray(f.pending) ? f.pending as number[] : []) waiting.add(c);
            for (const it of (f.items as ChatItem[]) ?? []) addItem(it, waiting.has(it.cursor));
            composer.setPlaceholder(S.placeholder(bot));
            if (returning) reachNewest(); else held = [];
            returning = false;
            sortItems();
            refresh();
            toBottom();
            return;
          }
          case 'older': {
            // of what was shown before a date was gone to
            if (f.from !== before) return;
            const height = scroll.scrollHeight;
            for (const it of (f.items as ChatItem[]) ?? []) recall(it);
            takeRefs(f.refs as Refs | undefined);
            sortItems();
            more = f.more === true;
            before = typeof f.before === 'number' ? f.before : null;
            render();
            scroll.scrollTop = scroll.scrollHeight - height;
            return;
          }
          case 'days': {
            const month = String(f.month), has = Array.isArray(f.has) ? f.has as boolean[] : [];
            months.set(month, { has: new Set(has.flatMap((on, i) => (on ? [`${month}-${String(i + 1).padStart(2, '0')}`] : []))), earlier: f.earlier === true });
            picker.refresh();
            return;
          }
          case 'at': {
            // another date picked meanwhile, or the newest asked for: its own answer follows
            const ms = going;
            if (ms === null || returning || f.ts !== ms) return;
            going = null;
            // nothing from then on
            if (typeof f.target !== 'number') { if (after !== null) goNewest(); else toBottom(); held = []; return; }
            items.clear();
            for (const it of (f.items as ChatItem[]) ?? []) recall(it);
            takeRefs(f.refs as Refs | undefined);
            more = f.more === true;
            before = typeof f.before === 'number' ? f.before : null;
            loadingLater = false;
            if (typeof f.after === 'number') after = f.after; else reachNewest();
            sortItems();
            render();
            const row = rowFrom(ms);
            if (row) showRow(row);
            stuck = false;
            paintJump();
            return;
          }
          case 'newer': {
            // of a stretch left meanwhile
            if (after === null || returning || f.from !== after) return;
            loadingLater = false;
            const top = scroll.scrollTop;
            takeRefs(f.refs as Refs | undefined);
            for (const it of [...items.values(), ...(f.items as ChatItem[]) ?? []]) recall(it);
            if (typeof f.after === 'number') after = f.after; else reachNewest();
            sortItems();
            render();
            scroll.scrollTop = top;
            stuck = false;
            paintJump();
            loadLater();
            return;
          }
          case 'dictation': speech.frame(f); return;
          case 'item': {
            const it = f.item as ChatItem;
            if (after !== null || going !== null || returning) held.push({ item: it, pending: f.pending === true });
            if (after !== null) { arrived(it); paintJump(); return; }
            // the steps that ran live come back as this row: it stays open if the live row was
            if (it.kind === 'activity' && expanded.delete('live')) expanded.add(String(it.cursor));
            arrived(it);
            addItem(it, f.pending === true); sortItems(); refresh();
            if (pending.has(it.cursor)) {
              window.setTimeout(() => { if (!ctx.signal.aborted && pending.has(it.cursor)) { waiting.add(it.cursor); render(); } }, WAIT_SHOWN_MS);
            }
            if (toOwn && it.kind === 'user' && it.via === 'chat') { toOwn = false; toBottom(); }
            return;
          }
          case 'sent': {
            const mine = sentById.get(f.id as number);
            sentById.delete(f.id as number);
            if (mine && typeof f.cursor === 'number') sentByCursor.set(f.cursor, mine);
            return;
          }
          case 'rejected': {
            const mine = sentById.get(f.id as number);
            sentById.delete(f.id as number);
            toOwn = false;
            if (mine) composer.restore(mine.text, mine.images);
            problem(composer.sendButton, String(f.reason ?? ''));
            return;
          }
          case 'settled': {
            for (const c of (f.cursors as number[]) ?? []) {
              const it = items.get(c);
              if (typeof f.at === 'number' && typeof f.ts === 'string') {
                deliveredRefs.set(c, { at: f.at, ts: f.ts });
                if (it?.kind === 'user') { it.at = f.at; it.ts = f.ts; }
              }
              settle(c);
              sentByCursor.delete(c);
              for (const one of held) if (one.item.cursor === c) {
                one.pending = false;
                if (one.item.kind === 'user') Object.assign(one.item, deliveredRefs.get(c));
              }
              if (f.outcome === 'discarded') discarded.add(c);
            }
            sortItems();
            refresh();
            return;
          }
          case 'transcript': {
            const it = items.get(f.cursor as number);
            if (typeof f.text !== 'string') return;
            for (const one of held) if (one.item.cursor === f.cursor && one.item.kind === 'user') one.item.text = f.text;
            if (it?.kind === 'user') { it.text = f.text; refresh(); }
            return;
          }
          case 'withdrawn': {
            const c = f.cursor as number;
            withdrawnRefs.add(c);
            const it = pending.get(c);
            settle(c);
            items.delete(c);
            const mine = sentByCursor.get(c);
            sentByCursor.delete(c);
            held = held.filter((one) => one.item.cursor !== c);
            if (mine) composer.restore(mine.text, mine.images);
            else if (it) {
              // sent before the page was opened, or from elsewhere
              if (it.text) composer.restore(it.text);
              void picturesOf(it).then((images) => { if (images.length && !ctx.signal.aborted) composer.restore('', images); },
                () => { if (!ctx.signal.aborted) composer.setFeedback(COMMON.imageReadFailed); });
            }
            refresh();
            return;
          }
          case 'notice': {
            const anchor = thread.querySelector<HTMLElement>(`[data-withdraw-cursor="${Number(f.cursor)}"]`);
            if (anchor) { (anchor as HTMLButtonElement).disabled = false; problem(anchor, String(f.text ?? '')); }
            else composer.setFeedback(String(f.text ?? ''));
            return;
          }
          case 'ask': openAsk = typeof f.askId === 'string' ? f.askId : null; render(); return;
          // the run's phase and the live steps change only the bottom of the thread
          case 'phase': phase = f.phase as RunPhase; syncPhase(); renderTail(); readContext(); return;
          case 'activity': live = Array.isArray(f.steps) ? { steps: f.steps as string[], startedAt: f.startedAt as number } : null; renderTail(); return;
          case 'paused': paused = f.paused === true; refresh(); return;
          case 'bot': bot = typeof f.bot === 'string' && f.bot ? f.bot : bot; composer.setPlaceholder(S.placeholder(bot)); composer.setImageWarning(imagesSeen ? null : S.imagesUnseen(bot)); refresh(); return;
          case 'draft': {
            const text = typeof f.text === 'string' ? f.text : '';
            const images = Array.isArray(f.images) ? f.images as WebUiImageAttachment[] : [];
            if (text || images.length) composer.restore(text, images);
            composer.focus();
            return;
          }
        }
      },
    },
  }));

  // past midnight the dividers say yesterday for what was today; in another timezone every shown time is another
  let shownClock = clockKey(Date.now());
  ctx.lifecycle.interval(() => {
    const now = clockKey(Date.now());
    if (now !== shownClock) { shownClock = now; cache.clear(); render(); }
  }, 60_000);

  syncPhase();
  void get<{ groups?: Array<{ group: { id: string }; values?: Record<string, unknown> }> }>('/api/config', { signal: ctx.signal }).then((d) => {
    showRing = d.groups?.find((g) => g.group.id === RING_GROUP)?.values?.[RING_KEY] === true;
    readContext();
  }, () => { /* the ring stays hidden */ });
  thread.append(ui.h('div', 'placeholder chat-empty', S.connecting));
}

export const chatPage: Page = {
  route: 'chat',
  label: S.nav,
  icon: 'message',
  mount,
};
