/**
 * The introduction. On the first start Coo sets things up with the person right where it lives,
 * at the bottom of the screen, one step at a time in its bubble (the World's `dialog`); no window opens:
 *
 * 0. the app language: Coo calls out in no language, each card says hello in a language over its name, and the
 *    language in force is picked (the system's on a first start); the rest speaks the one picked;
 * 1. hello, what to call the person (the desktop-pet World's `user`), and where they heard of
 *    Coopanion (for the usage statistics, and asked only while they are on; one of the buttons skips it);
 * 2. who Coo is, when the bot offers self-descriptions (`selfDescriptions`, core.ts) and the one in force is still one of
 *    them: those whose figure comes with the package, each card dressing Coo in its colours while it is picked and having
 *    Coo say a line in that voice; the pick becomes the self-description (the prefix is reloaded) and the look, which the dressing page changes later;
 * 3. how lively to be (`roam`): while the cards are up Coo shows each one, standing still,
 *    strolling, or running back and forth;
 * 4. the response mode (`touch.wakeOn`): quiet, default or eager, each card with a line on what it does;
 * 5. the model service (the services Coo Pet Provider offers, in the order for the app's language,
 *    each card with its logo; the services that take mainland China accounts only behind a "more"
 *    card outside Chinese), the model (the service's cheap default that reads images, or any name
 *    typed in) and the key, saved, tested and made active through the WebUI endpoint routes,
 *    on the platform for the language (`defaultRegion`) unless the service is already connected on
 *    the other one; a ChatGPT plan is signed in in the system browser instead of the model and key. A Core without
 *    that provider's module takes none of them: one page says so instead, with a button to the settings window's home page;
 * 6. voice input: the speech model of the engine in force (FunASR or Whisper, by the app language)
 *    is downloaded with one click when it is missing, then how to talk, with the talk key as a key cap;
 * 7. the hover buttons, picked on cards (up to the World's MAX_HOVER_BUTTONS): the right-click menu shows the same ones
 *    and the run controls; that Coo's persona is in the settings window's
 *    「系统提示词」 page, and where settings live.
 *
 * However it ends, walked through or closed, it calls `onEnd` with the record of what was said in
 * the bubble (an API key shows as typed in, never as itself). Every step has a close button that
 * ends the introduction. The dots at the top name the steps, and a click on
 * the dot of a step already reached goes to its first page; the arrows either side go a question back or forward
 * (`Walk`). A page shows again with what it was answered with, and every answer holds until it is given again. A speech model
 * downloaded meanwhile is shown as there and not downloaded again. The console's 「使用向导」 runs it
 * again (the World's `pet.guide` panel method). Once it has run, a missing key is asked for in the
 * bubble from time to time (`askForKey`), with the key box right there, and each time the person
 * talks to Coo without one, Coo asks whether to connect a model now.
 */
import { joined } from '../../web/punctuation.js';
import { existsSync } from 'node:fs';
import { LANGUAGES, LANGUAGE_NAMES, type Language } from 'cortico/core/language.ts';
import { MAX_HOVER_BUTTONS, PET_ACTIONS, USER_MAX, hoverButtonList, type PetAction, type PetSkin } from '../config.ts';
import { capFor, petText } from '../i18n/index.ts';
import type { ModelLanguage } from '../model-text.ts';
import type { PetDialog, PetDialogAnswer, PetDialogHandle, PetDialogInput } from '../world.ts';
import { writeState } from '../state-file.ts';
import { selfDescriptions } from './core.ts';
import { VENDOR_ICONS, defaultRegion, localized, siteOf, vendorName, vendorsFor, type Vendor } from 'cortico-provider-coo';
import { connectChatGPT, connectVendor, currentConnection, moduleLoaded, type Connection, type WebUiCall } from 'cortico-provider-coo/src/connect.ts';
import { signInReason } from 'cortico-provider-coo/src/strings.ts';
import { companionText } from './i18n/index.ts';

const PET_GROUP = 'world:desktop-pet';
/** Core's own settings group, where the app language is (`language`), as the 「习惯」 page saves it. */
const CORE_GROUP = 'core';
const USER_KEY = 'worlds.desktop-pet.user';
const ROAM_KEY = 'worlds.desktop-pet.roam';
const WAKE_KEY = 'worlds.desktop-pet.touch.wakeOn';
const HOVER_KEY = 'worlds.desktop-pet.hoverButtons';
/** Each action's card icon on the hover-button page, the icon its button wears (web/ui.js `ICONS`). */
const ACTION_ICONS: Record<PetAction, string> = { chat: 'chat', voice: 'mic', roam: 'roam_calm', theme: 'moon', sound: 'sound', hide: 'eyeOff', through: 'through', size: 'resize', fade: 'fade', dress: 'shirt', cua: 'computer', worlds: 'boxes' };
/**
 * The default name up to 0.1.19: the name box starts empty for it, with the app language's default name (the
 * desktop-pet World's) as its placeholder.
 */
const OLD_DEFAULT_USER = '伙伴';
/** How Coo moves while each liveliness card is picked. */
const MOTIONS = { off: 'still', calm: 'walk', free: 'run' } as const;
/**
 * How a self-description's card shows it, by its id: what Coo does when it is picked and the look it wears, Coo in a
 * palette of its own (the four after Cultist Simulator's principles are named for them on the dressing page) or the whale.
 * One that is not here wears what Coo wears.
 */
const PERSONA_LOOKS: Record<string, { act: string; skin: { figure: string; palette?: string } }> = {
  coo: { act: 'look', skin: { figure: 'coo', palette: 'mint' } },
  grail: { act: 'love', skin: { figure: 'coo', palette: 'grail' } },
  forge: { act: 'nod', skin: { figure: 'coo', palette: 'forge' } },
  heart: { act: 'hop', skin: { figure: 'coo', palette: 'heart' } },
  winter: { act: 'sit', skin: { figure: 'coo', palette: 'winter' } },
  whale: { act: 'happy', skin: { figure: 'whale' } },
};
/** The whale card's icon colour, DeepSeek's blue; the others take their palette's. */
const WHALE_TINT = { light: '#4D6BFE', dark: '#7B93FF' };
/** Sentence-ending marks a reason comes with, taken off before it goes into a line of the introduction. */
const trimEnd = (text: string) => text.replace(/[\s.!?。．！？]+$/, '');
/** Steps, for the dots at the top of the bubble: the language page (step 0) and the seven numbered ones. */
const STEPS = 8;
/**
 * The language page's words: Coo's call in no language, before any line in the language picked; its button is a
 * tick. Not in i18n/, since it never follows the app language.
 */
const LANGUAGE_CALL = 'Coo! Coo...?';
/** Each language's card says hello in it. */
const GREETINGS: Readonly<Record<Language, string>> = {
  zh: '你好！', 'zh-Hant': '哈囉！', en: 'Hello!', ja: 'こんにちは！', ko: '안녕하세요!', fr: 'Bonjour !',
  de: 'Hallo!', 'es-419': '¡Hola!', 'pt-BR': 'Olá!', it: 'Ciao!', ru: 'Привет!',
};
/** A language's card: hello in it, and its name, without the region (「Español (Latinoamérica)」), as the only Spanish and the only Portuguese offered, below. */
const languageCard = (code: Language) => ({ label: GREETINGS[code], note: LANGUAGE_NAMES[code].replace(/\s*\(.+\)$/, '') });
/** How often a step waiting for the pet page looks again, and a download for its progress. */
const POLL_MS = 500;

type Roam = 'off' | 'calm' | 'free';
const ROAMS: Roam[] = ['off', 'calm', 'free'];
/** The response modes the introduction offers, in their order; `custom` is the Habits page's. */
type Wake = 'none' | 'poke' | 'all';
const WAKES: Wake[] = ['none', 'poke', 'all'];

/** The introduction's lines in the app language. */
const lines = (language: Language) => companionText(language).guide;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What the introduction does with the pet. */
export interface GuidePet {
  petState(): Record<string, unknown>;
  dialog(d: PetDialog): PetDialogHandle;
  dress(patch: Partial<PetSkin>): void;
  voiceState(): Record<string, unknown>;
  installVoice(): Promise<void>;
}

export interface GuideDeps {
  pet: GuidePet;
  /** Reaches Core's WebUI routes. */
  call: WebUiCall;
  /** Written once the introduction has run, so later starts skip it. */
  doneFile: string;
  /** Shows a page of the settings window. */
  open: (route: string) => void;
  /** Opens the ChatGPT sign-in page in the system browser. */
  browse: (url: string) => void;
  /** A tray icon opens the settings window; the last page then says so. */
  tray: boolean;
  /** The introduction ended, walked through or closed. */
  onEnd?: (end: GuideEnd) => void;
  /** Usage statistics: each step reached, the source answer, a model connected, the voice model download, and how the introduction ended. Absent while they are off. */
  track?: (type: string, fields: Record<string, unknown>) => void;
  /** The app's language: the lines, the order and names of the model services, and which of a service's platforms a new endpoint is on. Read at each step. */
  language: () => Language;
  /** The figures that come with the package; a self-description that wears another one is not offered (the whale is not in the Steam build). */
  figures: () => readonly string[];
  /** The language of the record's own words (who said a line, a close, a key typed in); Chinese when absent. */
  modelLanguage?: () => ModelLanguage;
}

export interface GuideEnd {
  /** Walked through to the end, not closed early. */
  finished: boolean;
  /** What the person is called; null when it closed before the name was asked. */
  name: string | null;
  /** The last numbered step reached. */
  step: number;
  /** Coo's lines and the person's answers, in order, as they were shown. */
  transcript: string[];
}

/** Ended with the close button: the rest is skipped. */
class Closed extends Error {}

/** The record's own words, in the model-text language; the lines and answers in it are as the bubble showed them. */
const RECORD_TEXT = {
  zh: { coo: (text: string) => `Coo:${text}`, person: (text: string) => `对方:${text}`, closed: '(对方点了关闭,引导到这里结束)', back: '(对方点了上一步)', goto: (step: string) => `(对方跳到了这一步:${step})`, key: '(填了 API Key)' },
  en: { coo: (text: string) => `Coo: ${text}`, person: (text: string) => `Person: ${text}`, closed: '(the person closed it here, which ended the introduction)', back: '(the person went back a step)', goto: (step: string) => `(the person went to the step: ${step})`, key: '(an API Key was entered)' },
} satisfies Record<ModelLanguage, unknown>;

/** One step for the record: Coo's line and, when the step asked something, the answer. */
export function noteStep(d: PetDialog, a: PetDialogAnswer, language: ModelLanguage = 'zh'): string[] {
  const r = RECORD_TEXT[language];
  const lines = [r.coo(d.text)];
  const input = d.input;
  if ('closed' in a) lines.push(r.closed);
  else if ('goto' in a) lines.push(r.goto(d.nav?.stops[a.goto]?.label ?? ''));
  else if ('move' in a) { if (a.move < 0) lines.push(r.back); }
  else if ('index' in a && (input?.kind === 'buttons' || input?.kind === 'choices')) lines.push(r.person(String(input.options[a.index]?.label ?? a.index)));
  else if ('picked' in a && input?.kind === 'pick') lines.push(r.person(a.picked.map((i) => input.options[i]?.label ?? i).join(', ')));
  else if ('text' in a) lines.push(r.person(input?.kind === 'text' && input.secret ? r.key : a.text));
  else if ('alt' in a && input?.kind === 'text' && input.alt) lines.push(r.person(input.alt));
  return lines;
}

interface VoiceState {
  enabled?: boolean;
  engine?: 'funasr' | 'whisper' | 'system';
  model?: { phase: 'absent' | 'working' | 'ready' | 'error'; done: number; total: number | null; bytes: number; detail: string | null };
  input?: { mode?: 'hold' | 'toggle' | 'always'; hint?: string; keyLabel?: string; taps?: number };
}

/** Steps through the pet's bubble; a step the pet page was not there for waits for it and shows again. */
function talker(pet: GuidePet) {
  const connected = () => !!pet.petState().connected;
  const show = async (d: PetDialog): Promise<Exclude<PetDialogAnswer, { unavailable: true }>> => {
    for (;;) {
      while (!connected()) await sleep(POLL_MS);
      const a = await pet.dialog(d).answer;
      if (!('unavailable' in a)) return a;
      await sleep(POLL_MS);
    }
  };
  return { show, connected };
}

/** A service's logo as a data URL for a card in the bubble. */
const logo = (v: Vendor) => `data:image/svg+xml;base64,${Buffer.from(VENDOR_ICONS[v.id] ?? '').toString('base64')}`;
/** The 「more」 card's picture: a plus drawn like the logos (the page sets it on the same white tile), so the card lines up with them. */
const MORE_ICON = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#5f6368" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>').toString('base64')}`;

/** How a page of a walk ended: on to the next page, to the first page of the step whose dot was clicked, or an arrow. */
type Turn = 'next' | { goto: number } | { move: 1 | -1 };
type Page = () => Promise<Turn>;
const turnOf = (a: PetDialogAnswer): Turn => ('goto' in a || 'move' in a ? a : 'next');

/**
 * Runs the pages of each step in order. From a page gone back to, the walk goes on through the pages after it: a page
 * shows what it was answered with before, and its new answer is the one that holds. A page may have nothing to show.
 */
class Walk {
  private pages: Array<{ step: number; page: Page }> = [];
  private at = 0;
  /** The pages that asked something, by place. */
  private readonly asked = new Set<number>();
  /** The steps and the last page that showed something. */
  private readonly reached = new Set<number>();
  private furthest = -1;
  /** What the page at `at` shows now. */
  private showing: 'nothing' | 'line' | 'question' = 'nothing';

  /**
   * The page shows a line, with a question or not. Returns where the person can go from it: the back arrow to the
   * question before, or from a line to the one it follows; the forward arrow past a line, or to the next page
   * where one further on was reached.
   */
  show(question: boolean): { back: boolean; forward: boolean; reached: ReadonlySet<number> } {
    this.showing = question ? 'question' : 'line';
    if (question) this.asked.add(this.at);
    this.reached.add(this.pages[this.at]!.step);
    this.furthest = Math.max(this.furthest, this.at);
    return { back: this.before() >= 0, forward: !question || this.furthest > this.at, reached: this.reached };
  }

  /** The place the back arrow goes to, -1 for none. */
  private before(): number {
    return Math.max(-1, ...[...this.asked].filter((i) => (this.showing === 'line' ? i <= this.at : i < this.at)));
  }

  async run(steps: Page[][]): Promise<void> {
    this.pages = steps.flatMap((pages, step) => pages.map((page) => ({ step, page })));
    let back = false;
    for (this.at = 0; this.at < this.pages.length;) {
      this.showing = 'nothing';
      const turn = await this.pages[this.at]!.page();
      // on the way back, a page with nothing to show any more leads to the one before it
      if (turn === 'next') back &&= this.showing === 'nothing' && this.before() >= 0;
      else if ('goto' in turn) { this.at = this.pages.findIndex((p) => p.step === turn.goto); back = false; continue; }
      else back = turn.move < 0 && this.before() >= 0;
      this.at = back ? this.before() : this.at + 1;
    }
  }
}

/** What the pages that connect a service were answered with, shown again when the person returns to them. */
interface ConnectState {
  /** The connection as the service cards last found it: the service in use stays on its platform. */
  current: Connection | null;
  /** Null while Core lacks the module that takes these services. */
  vendor: Vendor | null;
  model: { vendor: Vendor; name: string } | null;
  key: { vendor: Vendor; text: string } | null;
  /** The service connected the last time through the pages, null when it was put off. */
  connected: Vendor | null;
}

/**
 * The pages, for `Walk`, that ask in the bubble which service to use and then for its model and key, or for a
 * ChatGPT sign-in, until it connects or the person puts it off. The service cards are the services for the language
 * and a last card that unfolds the `more` ones, shown from the start when the service in use is one of them. `ask`
 * is the question over the cards and `later` the answer that puts it off, both read as each page shows; `show` gets
 * each line with its name for the usage statistics (`guide_closed.at`); `onConnected` hears of each service
 * connected. The service in use stays on its platform; another one goes on the platform for the language.
 */
function connectPages(show: (d: PetDialog, at: string) => Promise<PetDialogAnswer>, { call, pet, browse, open }: Pick<GuideDeps, 'call' | 'pet' | 'browse' | 'open'>,
  ask: () => Omit<PetDialog, 'input'>, later: () => string, language: () => Language, onConnected: (vendor: Vendor) => void): { pages: Page[]; state: ConnectState } {
  const s: ConnectState = { current: null, vendor: null, model: null, key: null, connected: null };
  const card = (v: Vendor) => ({ label: vendorName(v, language()), image: logo(v) });
  const connected = async (vendor: Vendor): Promise<Turn> => {
    s.connected = vendor;
    onConnected(vendor);
    const { model } = await currentConnection(call);
    const name = vendorName(vendor, language());
    return turnOf(await show({ ...ask(), text: lines(language()).keyOk(name, model), marks: [name], actions: ['love', 'jump'] }, 'key-ok'));
  };

  const vendorPage: Page = async () => {
    const S = lines(language());
    if (!await moduleLoaded(call)) {
      s.vendor = null;
      const a = await show({ ...ask(), text: S.noService, input: { kind: 'buttons', options: [{ label: companionText(language()).failure.open, primary: true }, { label: later() }] } }, 'no-service');
      if ('closed' in a) throw new Closed();
      if ('goto' in a || 'move' in a) return a;
      if ('index' in a && a.index === 0) open('#/home');
      return 'next';
    }
    const { shown, more } = vendorsFor(language());
    const list = [...shown, ...more];
    s.current = await currentConnection(call);
    const picked = await show({
      ...ask(),
      input: {
        kind: 'choices', confirm: S.vendorOk, value: Math.max(0, list.indexOf(s.vendor ?? s.current.vendor ?? list[0]!)),
        options: shown.map(card), ...(more.length ? { more: { label: S.moreVendors, image: MORE_ICON, options: more.map(card) } } : {}),
      },
    }, 'vendor');
    if ('closed' in picked) throw new Closed();
    if ('goto' in picked || 'move' in picked) return picked;
    s.vendor = list['index' in picked ? picked.index : 0]!;
    return 'next';
  };

  const modelPage: Page = async () => {
    const v = s.vendor;
    if (!v || v.signIn) return 'next';
    const S = lines(language());
    const m = await show({
      ...ask(), text: S.pickModel(v.model), marks: [v.model], actions: ['thinking'],
      input: { kind: 'text', submit: S.modelOk, value: s.model?.vendor === v ? s.model.name : v.model, maxLength: 120, suggestions: [v.model, ...(v.models ?? [])] },
    }, 'model');
    if ('closed' in m) throw new Closed();
    if ('goto' in m || 'move' in m) return m;
    s.model = { vendor: v, name: 'text' in m ? m.text.trim() : v.model };
    return 'next';
  };

  const keyPage: Page = async () => {
    const v = s.vendor;
    if (!v || v.signIn) return 'next';
    const S = lines(language());
    const name = vendorName(v, language());
    const region = (s.current?.vendor === v ? s.current.region : null) ?? defaultRegion(language());
    const box: Extract<PetDialogInput, { kind: 'text' }> = {
      kind: 'text', submit: S.keySend, placeholder: localized(v.keyHint, language()), secret: true, maxLength: 200,
      link: { label: S.keyLink(name), url: siteOf(v, region).keyUrl }, alt: later(),
    };
    let line: PetDialog = { ...ask(), text: S.askKey(name), actions: ['thinking'], input: { ...box, value: s.key?.vendor === v ? s.key.text : undefined } };
    for (;;) {
      const a = await show(line, 'key');
      if ('closed' in a) throw new Closed();
      if ('goto' in a || 'move' in a) return a;
      if (!('text' in a)) { s.connected = null; return 'next'; }
      s.key = { vendor: v, text: a.text };
      // the bar stays up while the key is saved and tested; a page gone meanwhile just misses it
      const wait = pet.dialog({ text: S.connecting, actions: ['thinking'], step: line.step, nav: line.nav, input: { kind: 'progress' } });
      const r = await connectVendor(call, v, a.text, s.model?.vendor === v ? s.model.name : v.model, region);
      wait.close();
      if (r.ok) return connected(v);
      line = { ...line, text: S.keyFail(trimEnd(r.why ?? '?')), actions: ['sad'], input: box };
    }
  };

  /**
   * A ChatGPT plan: the button sends the sign-in page to the system browser, and a
   * bar waits in the bubble until the browser comes back; closing the bar stops the wait.
   */
  const signInPage: Page = async () => {
    const v = s.vendor;
    if (!v?.signIn) return 'next';
    const S = lines(language());
    let line: PetDialog = { ...ask(), text: S.chatgptAsk, actions: ['thinking'], input: { kind: 'buttons', options: [{ label: S.chatgptGo, primary: true }, { label: later() }] } };
    for (;;) {
      const a = await show(line, 'sign-in');
      if ('closed' in a) throw new Closed();
      if ('goto' in a || 'move' in a) return a;
      if (!('index' in a) || a.index !== 0) { s.connected = null; return 'next'; }
      const stop = new AbortController();
      const wait = pet.dialog({ text: S.chatgptWaiting, actions: ['thinking'], step: line.step, nav: line.nav, closable: true, input: { kind: 'progress' } });
      void wait.answer.then((w) => { if ('closed' in w) stop.abort(); });
      const r = await connectChatGPT(call, browse, { signal: stop.signal });
      wait.close();
      if (r.ok) return connected(v);
      if (!stop.signal.aborted) line = { ...line, text: S.chatgptFail(trimEnd(signInReason(r.why ?? '?', language()))), actions: ['sad'] };
    }
  };

  return { pages: [vendorPage, modelPage, keyPage, signInPage], state: s };
}

let running = false;
/** askForKey's bubble while it is up; the introduction closes it when it starts. */
let asking: PetDialogHandle | null = null;

/** Runs the introduction; a second call while it runs does nothing. */
export async function runGuide(deps: GuideDeps): Promise<void> {
  if (running) return;
  running = true;
  asking?.close();
  const { pet, call } = deps;
  const t = talker(pet);
  let reached = 0;
  /** The line on screen, by name: where a close happened. */
  let at = '';
  let name: string | null = null;
  const transcript: string[] = [];
  /** The answers the statistics count, one of each type, sent when the introduction ends: answering a page again replaces it. */
  const answers = new Map<string, Record<string, unknown>>();
  const answer = (type: string, fields: Record<string, unknown>) => { answers.set(type, fields); };
  const sendAnswers = () => {
    for (const [type, fields] of answers) deps.track?.(type, fields);
    answers.clear();
  };
  /** The language picked on the language page, which holds to the introduction's end. */
  let language = deps.language();
  const walk = new Walk();
  /** The dots at step `n` and the arrows, with where they can go; nowhere without `to`, as while something is awaited. */
  const top = (n: number, to?: ReturnType<Walk['show']>): Pick<PetDialog, 'step' | 'nav'> => {
    const S = lines(language);
    return {
      // step 0, the language page, is the first dot; the numbers the statistics count (guide_step) start at 1
      step: [n + 1, STEPS],
      nav: {
        stops: S.steps.map((label, i) => ({ label, go: i !== n && !!to?.reached.has(i) })),
        back: { label: S.back, go: !!to?.back }, forward: { label: S.next, go: !!to?.forward },
      },
    };
  };
  const step = (n: number, line: string, d: PetDialog): Promise<PetDialogAnswer> => {
    if (n > reached) { reached = n; deps.track?.('guide_step', { step: n }); }
    at = line;
    const shown: PetDialog = { ...d, ...top(n, walk.show(!!d.input)), closable: true };
    return t.show(shown).then((a) => {
      transcript.push(...noteStep(shown, a, deps.modelLanguage?.() ?? 'zh'));
      if ('closed' in a) throw new Closed();
      return a;
    });
  };
  try {
    // a moment for Coo to land after the window opens
    while (!t.connected()) await sleep(POLL_MS);
    await sleep(1800);
    language = deps.language();
    /** Its lines. */
    let S = lines(language);
    /** The pet's settings as read here and as the introduction then sets them. */
    const values = await call<{ groups?: Array<{ group: { id: string }; values?: Record<string, unknown> }> }>('/api/config')
      .then((d) => d.groups?.find((g) => g.group.id === PET_GROUP)?.values ?? {}).catch(() => ({} as Record<string, unknown>));
    const setPet = async (key: string, value: string) => {
      values[key] = value;
      await call('/api/config', { group: PET_GROUP, values: { [key]: value } }).catch(() => {});
    };
    /** The source answered, drawn as the main button when the page shows again. */
    let source: string | null = null;
    /** A model was connected when the introduction first reached step 5, and still is: the step only says so. */
    let keyReady: boolean | null = null;
    /** The speech model download was offered: once the model is there, the page shows that it is. */
    let voiceOffered = false;
    let dress = false;
    const connect = connectPages((d, line) => step(5, line, d), deps,
      () => ({ text: S.askVendor(vendorName(vendorsFor(language).shown[0]!, language)), actions: ['thinking'], ...top(5) }),
      () => S.keyLater, () => language, (vendor) => answer('model_connected', { via: 'guide', vendor: vendor.id }));
    const keyAlready = (k: Connection) =>
      step(5, 'key-ready', { text: S.keyAlready(joined(language, [k.vendor && vendorName(k.vendor, language), k.model])), actions: ['happy'] });

    const steps: Page[][] = [[
      // 0 the language
      async () => {
        const current = deps.language();
        const l = await step(0, 'language', {
          text: LANGUAGE_CALL, marks: [LANGUAGE_CALL], actions: ['happy'],
          input: { kind: 'choices', value: LANGUAGES.indexOf(current), options: LANGUAGES.map(languageCard) },
        });
        if ('goto' in l || 'move' in l) return l;
        const picked = 'index' in l ? LANGUAGES[l.index]! : current;
        language = current;
        // a failed write leaves the language as it was; Core's word of the change may come a moment after its answer
        if (picked !== current) await call('/api/config', { group: CORE_GROUP, values: { language: picked } }).then(() => { language = picked; }, () => {});
        S = lines(language);
        return 'next';
      },
    ], [
      // 1 hello, a name, and where they heard of Coopanion
      async () => turnOf(await step(1, 'hello', { text: S.hello, marks: ['Coo'], actions: ['happy', 'hop'], input: { kind: 'buttons', options: [{ label: S.helloReply, primary: true }] } })),
      async () => {
        const saved = typeof values[USER_KEY] === 'string' ? values[USER_KEY] as string : '';
        const defaultName = petText(language).defaultUser;
        const a = await step(1, 'name', {
          text: S.askName, actions: ['thinking'],
          input: { kind: 'text', submit: S.nameSend, placeholder: defaultName, value: saved && saved !== OLD_DEFAULT_USER ? saved : '', maxLength: capFor(USER_MAX, language) },
        });
        if ('goto' in a || 'move' in a) return a;
        const named = 'text' in a ? a.text : saved || defaultName;
        name = named;
        if (named !== saved) await setPet(USER_KEY, named);
        return turnOf(await step(1, 'name-ok', { text: S.gotName(named), actions: ['love'] }));
      },
      async () => {
        if (!deps.track) return 'next';
        const src = await step(1, 'source', {
          text: S.askSource, actions: ['thinking'],
          input: { kind: 'buttons', options: S.sources.map(([label, id]) => ({ label, primary: id === source })) },
        });
        if ('goto' in src || 'move' in src) return src;
        source = S.sources['index' in src ? src.index : S.sources.length - 1]?.[1] ?? 'skip';
        answer('source', { answer: source });
        return source === 'skip' ? 'next' : turnOf(await step(1, 'source-ok', { text: S.sourceThanks, actions: ['nod'] }));
      },
    ], [
      // 2 who Coo is, while its self-description is still one the app ships: each card dresses Coo in its colours and
      // has it say a line in that persona's voice; the pick becomes the self-description and the look
      async () => {
        const self = await selfDescriptions(call).catch(() => null);
        const { current: shipped, options } = await self?.list().catch(() => null) ?? { current: null, options: [] };
        if (!self || !shipped) return 'next';
        const figures = deps.figures();
        const cards = options.filter(({ id }) => !PERSONA_LOOKS[id] || figures.includes(PERSONA_LOOKS[id].skin.figure));
        const p = await step(2, 'persona-pick', {
          text: S.askPersona, actions: ['thinking'],
          input: {
            kind: 'choices', list: true, confirm: S.roamOk, value: Math.max(0, cards.findIndex(({ id }) => id === shipped)),
            options: cards.map(({ id, label, line }) => ({
              label, line,
              ...(PERSONA_LOOKS[id] ? { icon: `persona_${id}`, actions: [PERSONA_LOOKS[id].act], skin: PERSONA_LOOKS[id].skin } : {}), ...(id === 'whale' ? { tint: WHALE_TINT } : {}),
            })),
            hint: { text: S.dressHint.text, mark: S.dressHint.dress, icon: 'shirt' },
          },
        });
        if ('goto' in p || 'move' in p) return p;
        const picked = (cards['index' in p ? p.index : 0] ?? cards[0]!).id;
        answer('persona', { id: picked });
        if (PERSONA_LOOKS[picked]) pet.dress(PERSONA_LOOKS[picked].skin);
        if (picked !== shipped) {
          await self.apply(picked).catch(() => {});
          // the session reads the new self-description from its next request on
          await call('/api/session/reload-prefix', {}).catch(() => {});
        }
        return 'next';
      },
    ], [
      // 3 how lively: each card plays out while it is picked
      async () => {
        const cur = ROAMS.indexOf(values[ROAM_KEY] as Roam);
        const r = await step(3, 'roam', {
          text: S.askRoam,
          input: {
            kind: 'choices', confirm: S.roamOk, value: cur < 0 ? 1 : cur,
            options: ROAMS.map((id) => ({ ...S.roam[id], motion: MOTIONS[id], icon: `roam_${id}` })),
          },
        });
        if ('goto' in r || 'move' in r) return r;
        await setPet(ROAM_KEY, ROAMS['index' in r ? r.index : 1] ?? 'calm');
        return turnOf(await step(3, 'roam-ok', { text: S.roamDone, actions: ['nod'] }));
      },
    ], [
      // 4 the response mode
      async () => {
        const wakeNow = WAKES.indexOf(values[WAKE_KEY] as Wake);
        const w = await step(4, 'wake', {
          text: S.askWake, marks: [S.wakeTitle], actions: ['thinking'],
          input: { kind: 'choices', confirm: S.roamOk, value: wakeNow < 0 ? 1 : wakeNow, options: WAKES.map((id) => S.wake[id]) },
        });
        if ('goto' in w || 'move' in w) return w;
        const wake = WAKES['index' in w ? w.index : 1] ?? 'poke';
        if (wake !== values[WAKE_KEY]) await setPet(WAKE_KEY, wake);
        return turnOf(await step(4, 'wake-ok', { text: S.roamDone, actions: ['nod'] }));
      },
    ], [
      // 5 the model key: the service, its model and key, or a line that one is connected already
      async () => {
        if (keyReady === false) return 'next';
        const k = await currentConnection(call);
        keyReady = k.ready;
        return k.ready ? turnOf(await keyAlready(k)) : 'next';
      },
      ...connect.pages.map((page): Page => () => (keyReady ? Promise.resolve('next') : page())),
      async () => {
        if (keyReady || connect.state.connected) return 'next';
        // put off after going back from a service connected before: that one is still in use
        const k = await currentConnection(call);
        return turnOf(await (k.ready ? keyAlready(k) : step(5, 'key-later', { text: S.keySkipped, actions: ['sad'] })));
      },
    ], [
      // 6 voice input: the speech model of the engine in force, when it is missing
      async () => {
        const voice = pet.voiceState() as VoiceState;
        const engine = voice.enabled !== false && (voice.engine === 'funasr' || voice.engine === 'whisper') ? voice.engine : null;
        const model = engine ? voice.model : undefined;
        if (!model || (model.phase === 'ready' && !voiceOffered)) return 'next';
        // downloaded since it was offered: the page says so, and nothing is downloaded again
        if (model.phase === 'ready') return turnOf(await step(6, 'voice-ready', { text: S.downloaded, actions: ['happy'], input: { kind: 'buttons', options: [{ label: S.next, primary: true }] } }));
        voiceOffered = true;
        const mb = Math.round(model.bytes / 1048576);
        const d = await step(6, 'voice-download', {
          text: S.askModel(engine === 'whisper' ? 'Whisper' : 'FunASR', mb), actions: ['thinking'],
          input: { kind: 'buttons', options: [{ label: S.download, primary: true }, { label: S.notNow }] },
        });
        if ('goto' in d || 'move' in d) return d;
        if (!('index' in d) || d.index !== 0) {
          answer('voice_model', { result: 'later' });
          return turnOf(await step(6, 'voice-later', { text: S.modelLater }));
        }
        const bar = pet.dialog({ text: S.downloading, ...top(6), input: { kind: 'progress', label: `${mb} MB` } });
        void pet.installVoice();
        let m: VoiceState['model'];
        for (;;) {
          await sleep(POLL_MS);
          m = (pet.voiceState() as VoiceState).model;
          if (!m || m.phase === 'ready' || m.phase === 'error' || m.phase === 'absent') break;
          bar.update({ progress: m.total ? m.done / m.total : null });
        }
        bar.close();
        const ready = m?.phase === 'ready';
        answer('voice_model', { result: ready ? 'ready' : 'failed' });
        return turnOf(await (ready ? step(6, 'voice-ready', { text: S.downloaded, actions: ['love', 'hop'] })
          : step(6, 'voice-failed', { text: S.downloadFail(m?.detail ?? '?'), actions: ['sad'] })));
      },
      // the World words the hint for the key and mode in force; the key cap acts out the taps and the hold
      async () => {
        const voice = pet.voiceState() as VoiceState;
        const on = voice.enabled !== false && !!voice.input?.hint;
        const keyed = on && voice.input?.mode !== 'always';
        return turnOf(await step(6, 'talk', {
          text: `${on ? S.talk(voice.input!.hint!) : S.talkOff}${S.talkType}`,
          input: { kind: 'buttons', keys: keyed ? voice.input?.keyLabel : undefined, taps: voice.input?.taps, options: [{ label: S.gotIt, primary: true }] },
        }));
      },
    ], [
      // 7 the hover buttons, which the right-click menu shows too, and where settings live
      async () => {
        const saved = hoverButtonList(typeof values[HOVER_KEY] === 'string' ? values[HOVER_KEY] as string : 'chat,voice');
        const names = petText(language).consent.actions;
        const a = await step(7, 'buttons', {
          text: S.buttons, actions: ['wink'],
          input: {
            kind: 'pick', confirm: S.ok, min: 0, max: MAX_HOVER_BUTTONS, value: saved.map((id) => PET_ACTIONS.indexOf(id)),
            options: PET_ACTIONS.map((id) => ({ label: names[id] ?? id, icon: ACTION_ICONS[id] })),
          },
        });
        if ('goto' in a || 'move' in a) return a;
        // in the actions' order, as the Habits page keeps them; none picked is an answer too: no hover buttons
        const picked = 'picked' in a ? a.picked.map((i) => PET_ACTIONS[i]).filter((id): id is PetAction => !!id).slice(0, MAX_HOVER_BUTTONS) : saved;
        answer('hover_buttons', { ids: picked });
        if (picked.join(',') !== values[HOVER_KEY]) await setPet(HOVER_KEY, picked.join(','));
        return 'next';
      },
      async () => turnOf(await step(7, 'persona', { text: S.persona, marks: [S.personaMark], actions: ['happy'], input: { kind: 'buttons', options: [{ label: S.personaOk, primary: true }] } })),
      async () => {
        const end = await step(7, 'finish', { text: deps.tray ? S.finish : S.finishMenu, actions: ['happy'], input: { kind: 'buttons', options: [{ label: S.go, primary: true }, { label: S.dress }], link: { label: S.manualLink, url: manualUrl(language) } } });
        if ('goto' in end || 'move' in end) return end;
        dress = 'index' in end && end.index === 1;
        return 'next';
      },
    ]];
    await walk.run(steps);
    markDone(deps.doneFile);
    sendAnswers();
    deps.track?.('guide_finished', {});
    deps.onEnd?.({ finished: true, name, step: reached, transcript });
    if (dress) deps.open('#/dress');
  } catch (err) {
    if (!(err instanceof Closed)) throw err;
    sendAnswers();
    deps.track?.('guide_closed', { step: reached, at });
    markDone(deps.doneFile);
    const closed = lines(deps.language()).closed;
    await t.show({ text: closed, actions: ['nod'] });
    transcript.push(RECORD_TEXT[deps.modelLanguage?.() ?? 'zh'].coo(closed));
    deps.onEnd?.({ finished: false, name, step: reached, transcript });
  } finally {
    sendAnswers();
    running = false;
  }
}

/** The user guide on the website, which is in Chinese and in English. */
const manualUrl = (language: Language): string => `https://coo.palailab.org/guide/${language === 'zh' || language === 'zh-Hant' ? '' : 'en/'}`;

export const guideDone = (file: string) => existsSync(file);

function markDone(file: string): void {
  try { writeState(file, JSON.stringify({ doneAt: new Date().toISOString() }) + '\n'); } catch { /* read-only data dir: it shows again next start */ }
}

/** Without a key, how long after an ask the pet asks again. */
const ASK_AGAIN_MS = 20 * 60_000;
/** How often the loop asks Core about the key. */
const KEY_POLL_MS = 2000;

/**
 * While no key is set, the pet asks for it in its bubble, with the key box right there, a while
 * after each ask; the first ask comes `firstAfterMs` after the call. Each time the person talks to
 * Coo (what they said waits, undelivered, for the key), Coo first says no model is connected and
 * asks whether to connect one now. `keySet` answers null while Core cannot be asked, and nothing is asked meanwhile;
 * the loop ends once a key is set, or when `signal` does.
 */
export async function askForKey(deps: Pick<GuideDeps, 'pet' | 'call' | 'browse' | 'open' | 'track' | 'language'>, keySet: () => Promise<boolean | null>, talked: () => boolean, firstAfterMs: number, signal: AbortSignal): Promise<void> {
  const t = talker(deps.pet);
  let lastAsk = Date.now() - ASK_AGAIN_MS + firstAfterMs;
  let asked = false;
  /**
   * Its bubbles step aside for the introduction (the console's 「使用向导」 can start it while one is up): none
   * opens while it runs, and runGuide closes the one up; either way the ask ends with Closed.
   */
  const show = async (d: PetDialog): Promise<Exclude<PetDialogAnswer, { unavailable: true }>> => {
    for (;;) {
      while (!running && !t.connected()) await sleep(POLL_MS);
      if (running) throw new Closed();
      asking = deps.pet.dialog(d);
      const a = await asking.answer;
      asking = null;
      if (running) throw new Closed();
      if (!('unavailable' in a)) return a;
      await sleep(POLL_MS);
    }
  };
  const connect = async (text: string, via: string) => {
    // a failed call ends this ask only; the introduction taking over ends it too, and the loop waits for it
    const { pages } = connectPages(show, deps, () => ({ text, actions: ['thinking'], closable: true }), () => lines(deps.language()).askLater, deps.language,
      (vendor) => deps.track?.('model_connected', { via, vendor: vendor.id }));
    await new Walk().run([pages]).catch((err: unknown) => { if (err instanceof Closed) throw err; });
  };
  while (!signal.aborted) {
    const set = await keySet();
    if (set) return;
    const ready = set === false && t.connected() && !running;
    const S = lines(deps.language());
    try {
      if (ready && talked()) {
        const a = await show({
          text: S.noModel, actions: ['thinking'], closable: true,
          input: { kind: 'buttons', options: [{ label: S.noModelGo, primary: true }, { label: S.noModelLater }] },
        });
        const go = 'index' in a && a.index === 0;
        deps.track?.('key_prompt', { answer: go ? 'connect' : 'later' });
        if (go) await connect(S.askVendor(vendorName(vendorsFor(deps.language()).shown[0]!, deps.language())), 'prompt');
      } else if (ready && Date.now() - lastAsk >= ASK_AGAIN_MS) {
        await connect(asked ? S.askAgain : S.askFirst, 'ask');
      } else {
        await sleep(KEY_POLL_MS);
        continue;
      }
    } catch (err) {
      if (!(err instanceof Closed)) throw err;
      // the introduction took over (it asks for the key itself): the next ask waits a full while after it;
      // closed by the person, it counts as an ask like any other
      if (running) {
        while (running) await sleep(KEY_POLL_MS);
        lastAsk = Date.now();
        continue;
      }
    }
    asked = true;
    lastAsk = Date.now();
    talked(); // what was said while the bubble was up got its answer there
  }
}
