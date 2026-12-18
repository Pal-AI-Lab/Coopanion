/**
 * The settings window's left rail: the Coopanion mark, the pages in their groups (setNav), the button that
 * switches between the normal and the advanced mode, and the foot (shut down, pause/resume with the
 * run state in words, the avatar and the bot's name). The normal mode shows only the entries marked
 * basic; switching fades the others in or out.
 *
 * Folded, the rail shows icons only and a tooltip names what is under the pointer. At 1000px or less
 * it folds when the width crosses the breakpoint; below 720px it opens over the
 * page, with a backdrop that folds it again. Pause and resume, shutting down and renaming go to Core
 * through `/api/run/*` and `/api/config`.
 */
import type { WebUiMemo, WebUi } from 'cortico/web/shared/client-panel.ts';
import { actionProblem } from '../base/ui/problem.ts';
import { get, post, setConfig } from '../base/api.ts';
import type { WebUiLamp } from 'cortico/web/shared/webui-protocol.ts';
import { buildHash, type Route, type Router } from '../base/router.ts';
import { recalledRoute, rememberRoute, type Place } from '../base/places.ts';
import { icon, type ConsoleIconName } from '../base/ui/icons.ts';
import { notice } from '../base/ui/index.ts';
import { countLamps, lampRow, paintLamps } from '../base/ui/lamp.ts';
import type { ConsoleMode } from '../features/mode.ts';
import { onNameSaved } from '../features/bot-name.ts';
import { sidebarBrand } from './brand.ts';
import { L } from '../strings.ts';
import { createAvatarControl } from './avatar.ts';
import { S } from './strings.ts';
import { fold, motionLevel, slideFrom, steadiest } from '../base/motion.ts';
import { tween } from 'cortico-world-desktop-pet/web/motion-frames.js';

const COLLAPSED_KEY = 'companion.sidebar.collapsed';
const DEFAULT_NAME = 'bot';

/** One entry: where it goes, and the page whose lamps it shows (a page from the manifest). */
export interface NavItem {
  label: string;
  icon?: ConsoleIconName;
  segments: readonly string[];
  /** Listed in the normal mode too. */
  basic: boolean;
  pageId?: string;
  lamps?: readonly WebUiLamp[];
}

/** `primary` entries stand alone; the others sit under a title. `modules` are a World tree's instances. */
export interface NavGroup {
  kind: 'primary' | 'world-tree' | 'framework' | 'persona';
  label: string;
  items: readonly NavItem[];
  modules?: readonly NavItem[];
}

export interface RailDeps {
  doc: Document;
  ui: WebUi;
  router: Router;
  mode: ConsoleMode;
  memo: WebUiMemo;
  signal: AbortSignal;
  /** The page area: inert while the narrow rail is open over it. */
  content: HTMLElement;
  /** The mode button was pressed. */
  onModeToggle(): void;
  onError(err: unknown): void;
}

export interface Rail {
  readonly el: HTMLElement;
  /** Mounted in the title bar; its state and click handler belong to the rail. */
  readonly toggle: HTMLButtonElement;
  /** Goes right after `el`: on a narrow window it covers the page while the rail is open. */
  readonly backdrop: HTMLElement;
  setRoute(route: Route): void;
  setNav(groups: readonly NavGroup[]): void;
  setMode(mode: ConsoleMode, animate: boolean): void;
  /** A new reading of the manifest pages' lamps; only the dots change. */
  setLamps(lamps: Record<string, readonly WebUiLamp[]>): void;
  setCapabilities(capabilities: Record<string, boolean>): void;
}

export function createRail(deps: RailDeps): Rail {
  const { doc, ui, router, signal, onError } = deps;
  const problem = actionProblem(ui, doc, signal);
  const win = doc.defaultView!;
  let capabilities: Record<string, boolean> = {};

  const el = ui.h('div');
  el.id = 'rail';
  // Its entries are links and its avatar a picture: the browser would let them be dragged out of the window.
  el.addEventListener('dragstart', (event) => event.preventDefault(), { signal });

  /* ---------- brand ---------- */
  const brand = ui.h('div', 'brand');
  const toggle = ui.h('button', 'companion-sidebar-toggle');
  toggle.type = 'button';
  toggle.setAttribute('aria-controls', 'companion-navigation');
  toggle.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/><path class="companion-sidebar-chevron" d="m16 9-3 3 3 3"/></svg>';
  brand.append(sidebarBrand(doc, signal));

  /* ---------- pages ---------- */
  const nav = ui.h('nav', 'stack');
  nav.id = 'companion-navigation';
  nav.setAttribute('aria-label', S.navAria);
  nav.addEventListener('scroll', () => nav.classList.toggle('is-scrolled', nav.scrollTop > 0), { signal });
  let entries: Array<{ item: HTMLAnchorElement; segments: readonly string[]; place?: Place; pageId?: string; lamps?: HTMLSpanElement }> = [];
  let lamps: Record<string, readonly WebUiLamp[]> = {};
  let navLife: AbortController | null = null;
  signal.addEventListener('abort', () => navLife?.abort(), { once: true });
  let route: Route | null = null;
  let mode: ConsoleMode = deps.mode;

  const addItem = (parent: HTMLElement, it: NavItem, itemSignal: AbortSignal): void => {
    const item = ui.h('a', 'navitem');
    item.href = buildHash(it.segments);
    item.setAttribute('aria-label', it.label);
    item.dataset.basic = String(it.basic);
    // a World instance has no icon of its own: the folded rail shows a generic one
    item.append(icon(doc, it.icon ?? 'boxes', it.icon ? 'navicon' : 'navicon companion-module-icon'));
    item.append(ui.h('span', 'lbl', it.label));
    const entry: (typeof entries)[number] = { item, segments: it.segments };
    if (it.pageId) {
      entry.pageId = it.pageId;
      entry.lamps = lampRow(doc, lamps[it.pageId] ?? it.lamps ?? []);
      item.append(entry.lamps);
      countLamps(entry.lamps);
    }
    // a modified or middle click keeps the browser's own behaviour; a plain one goes back to where this page was left
    item.addEventListener('click', (ev) => {
      if (ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      ev.preventDefault();
      if (entry.place) router.navigate(entry.place.segments, entry.place.query); else router.navigate(it.segments);
    }, { signal: itemSignal });
    parent.append(item);
    entries.push(entry);
  };

  const group = (cls: string, label: string, titled: boolean): HTMLElement => {
    const g = ui.h('div', `navgroup ${cls}`);
    g.setAttribute('role', 'group');
    g.setAttribute('aria-label', label);
    if (titled) g.append(ui.h('div', 'stacklabel', label));
    nav.append(g);
    return g;
  };

  /** Draws the groups in order; entries the normal mode does not list are hidden at once. */
  /** Pages listed by the last draw; a page new since then arrives with an animation. */
  let listedPages: Set<string> | null = null;
  /** How long a page takes to join or leave the sidebar. */
  const DEPART_MS = 200, ARRIVE_MS = 220;
  /** A page joining or leaving moves with its neighbours: its height, padding, a short slide and the fade together. */
  const move = (item: HTMLElement, open: boolean, duration: number) => fold(item, open, { duration, easing: 'cubic-bezier(.4, 0, .2, 1)', shift: -8, hide: false, clip: false });
  let departing: ReturnType<typeof setTimeout> | undefined;
  signal.addEventListener('abort', () => clearTimeout(departing), { once: true });
  /** Pages that leave the sidebar fold away first; the redraw follows. */
  const setNav = (groups: readonly NavGroup[]): void => {
    clearTimeout(departing); departing = undefined;
    const next = new Set(groups.flatMap((g) => [...g.items, ...(g.modules ?? [])]).flatMap((it) => it.pageId ? [it.pageId] : []));
    const leaving = entries.filter((entry) => entry.pageId && !next.has(entry.pageId) && !entry.item.hidden && entry.item.isConnected);
    const still = motionLevel(doc.defaultView) === 'low';
    if (!leaving.length || still) { drawNav(groups); return; }
    for (const { item } of leaving) { item.classList.add('companion-depart'); move(item, false, DEPART_MS); }
    departing = setTimeout(() => { departing = undefined; drawNav(groups); }, DEPART_MS);
  };
  /** Entries that change places slide from where they were; the ones that moved pass over the rest. */
  const REORDER_MS = 240;
  const drawNav = (groups: readonly NavGroup[]): void => {
    const before = listedPages;
    const still = motionLevel(doc.defaultView) === 'low';
    const was = new Map<string, number>();
    if (!still) for (const { item, pageId } of entries) {
      const rect = item.getBoundingClientRect();
      if (pageId && rect.height) was.set(pageId, rect.top);
    }
    const scroll = nav.scrollTop;
    navLife?.abort();
    navLife = new AbortController();
    const itemSignal = navLife.signal;
    entries = [];
    nav.replaceChildren();
    for (const g of groups) {
      if (!g.items.length && !g.modules?.length) continue;
      if (g.kind === 'primary') {
        for (const it of g.items) addItem(group('navgroup-framework navgroup-primary', it.label, false), it, itemSignal);
        continue;
      }
      const box = group(g.kind === 'persona' ? 'navgroup-persona navgroup-provider' : g.kind === 'world-tree' ? 'navgroup-world-tree' : 'navgroup-framework', g.label, g.kind !== 'world-tree');
      for (const it of g.items) addItem(box, it, itemSignal);
      if (g.modules?.length) {
        const list = ui.h('div', 'navmodule-list');
        list.setAttribute('role', 'group');
        list.setAttribute('aria-label', S.moduleInstancesAria);
        box.append(list);
        for (const it of g.modules) addItem(list, it, itemSignal);
      }
    }
    // marked before anything reads styles: an entry first styled without `active` would fade its highlight in
    applyRoute();
    // the lamps' and the folded icons' entrance (companion.css) plays on folding and unfolding only, not when a redraw rebuilds them
    for (const { item } of entries) for (const x of item.querySelectorAll('.navlamps, .companion-module-icon')) for (const motion of x.getAnimations()) motion.finish();
    filterNav(false);
    // emptying the list scrolled it to the top; the same list stays where it was
    nav.scrollTop = scroll;
    listedPages = new Set(entries.flatMap((entry) => entry.pageId ? [entry.pageId] : []));
    const arriving = !!before && [...listedPages].some((id) => !before.has(id));
    if (!arriving && was.size) slide(was);
    if (before && !still) for (const { item, pageId } of entries) if (pageId && !before.has(pageId) && !item.hidden) {
      item.classList.add('companion-arrive');
      move(item, true, ARRIVE_MS);
      setTimeout(() => item.classList.remove('companion-arrive'), ARRIVE_MS);
    }
  };

  const slide = (was: ReadonlyMap<string, number>): void => {
    const order = new Map([...was.keys()].map((id, index) => [id, index]));
    const now = entries.flatMap(({ item, pageId }) => {
      const rect = item.getBoundingClientRect(), top = pageId ? was.get(pageId) : undefined;
      return top === undefined || !rect.height ? [] : [{ item, dy: top - rect.top, rank: order.get(pageId!)! }];
    });
    if (!now.some(({ dy }) => Math.abs(dy) > .5)) return;
    const kept = new Set(steadiest(now.map(({ rank }) => rank)));
    const moved = now.filter(({ dy }) => Math.abs(dy) > .5);
    const motions = slideFrom(moved.map(({ item, dy }) => [item, 0, dy] as const), { duration: REORDER_MS, easing: 'cubic-bezier(.32, .72, 0, 1)', axis: 'y' });
    moved.forEach(({ item, rank }, i) => {
      const motion = motions[i];
      if (!motion || kept.has(rank)) return;
      // the entries that changed places pass over the rest
      item.classList.add('companion-reorder');
      void motion.finished.finally(() => item.classList.remove('companion-reorder')).catch(() => {});
    });
  };

  /**
   * Each entry remembers the last route inside its page (its sub-tab, a market section, an open article, …): coming back
   * from another page returns there, and the link points there too.
   */
  const placeScope = (segments: readonly string[]): string => `rail:${segments.join('/')}`;
  const applyRoute = (): void => {
    for (const entry of entries) {
      const { item, segments } = entry;
      const on = !!route && segments.every((s, i) => route!.segments[i] === s);
      item.classList.toggle('active', on);
      if (on) {
        item.setAttribute('aria-current', 'page');
        rememberRoute(win, placeScope(segments), route!);
      } else item.removeAttribute('aria-current');
      entry.place = recalledRoute(win, placeScope(segments), segments);
      item.href = entry.place ? buildHash(entry.place.segments, entry.place.query) : buildHash(segments);
    }
  };

  /** How long an entry takes to fade in or out when the mode changes (companion.css `.companion-enter`, `.companion-leave`). */
  const FADE_MS = 200;
  /** Shows or hides one entry or group; on a mode change it fades, at once otherwise. */
  const showEntry = (x: HTMLElement, show: boolean, animate: boolean): void => {
    x.classList.remove('companion-enter', 'companion-leave');
    if (!animate || show === !x.hidden) { x.hidden = !show; return; }
    if (show) {
      x.hidden = false;
      void x.offsetWidth;
      x.classList.add('companion-enter');
      x.addEventListener('animationend', () => x.classList.remove('companion-enter'), { once: true });
    } else {
      x.classList.add('companion-leave');
      setTimeout(() => { if (x.classList.contains('companion-leave')) { x.classList.remove('companion-leave'); x.hidden = true; } }, FADE_MS);
    }
  };
  /** In the normal mode only the entries marked basic show; a group with none of them goes as a whole. */
  const filterNav = (animate: boolean): void => {
    const shown = (item: HTMLElement) => mode === 'advanced' || item.dataset.basic === 'true';
    const fading = animate && !nav.querySelector('.companion-leave');
    for (const g of nav.querySelectorAll<HTMLElement>('.navgroup')) {
      const items = [...g.querySelectorAll<HTMLAnchorElement>('a.navitem')];
      const any = items.some(shown);
      // a group that goes as a whole fades as a whole, its entries untouched until it is gone; inside a group that
      // stays, each entry fades on its own
      if (!(animate && !any && !g.hidden)) for (const item of items) showEntry(item, shown(item), animate && any);
      showEntry(g, any, animate);
    }
    // entries going out shorten the list: scroll to where it will end up while they fade, rather than jump there after
    if (fading && nav.querySelector('.companion-leave')) {
      const from = nav.scrollTop;
      const leaving = [...nav.querySelectorAll<HTMLElement>('.companion-leave')];
      for (const x of leaving) x.style.display = 'none';
      const to = Math.max(0, Math.min(from, nav.scrollHeight - nav.clientHeight));
      for (const x of leaving) x.style.display = '';
      nav.scrollTop = from;
      // eased over the entries' fade; at low motion `tween` is at its end at once
      if (to < from) {
        const glide = tween(from, to, FADE_MS, { win });
        const step = (now: number): void => {
          nav.scrollTop = glide.at(now);
          if (!glide.done(now)) requestAnimationFrame(step);
        };
        if (glide.done(performance.now())) nav.scrollTop = to; else requestAnimationFrame(step);
      } else nav.scrollTop = to;
    }
  };

  const modeButton = ui.h('button', 'companion-mode');
  modeButton.type = 'button';
  modeButton.addEventListener('click', () => {
    // a short press animation on the button itself
    modeButton.classList.remove('companion-pressed');
    void modeButton.offsetWidth;
    modeButton.classList.add('companion-pressed');
    deps.onModeToggle();
  }, { signal });
  modeButton.addEventListener('animationend', () => modeButton.classList.remove('companion-pressed'), { signal });
  const renderMode = (animate: boolean): void => {
    const advanced = mode === 'advanced';
    modeButton.setAttribute('aria-description', advanced ? L.toNormalHint : L.toAdvancedHint);
    modeButton.setAttribute('aria-label', advanced ? L.toNormal : L.toAdvanced);
    modeButton.replaceChildren(icon(doc, advanced ? 'eye-off' : 'settings', 'navicon'), ui.h('span', 'lbl', advanced ? L.toNormal : L.toAdvanced));
    doc.body.classList.toggle('companion-normal', !advanced);
    filterNav(animate);
  };
  renderMode(false);

  /* ---------- foot ---------- */
  const foot = ui.h('div', 'railfoot');
  const avatar = createAvatarControl({ doc, ui, signal, onError });
  const name = ui.h('button', 'rail-name');
  name.type = 'button';
  name.setAttribute('aria-description', S.renameTitle);
  const nameText = ui.h('span', 'rail-name-text', DEFAULT_NAME);
  const nameEdit = ui.h('span', 'rail-name-edit');
  nameEdit.setAttribute('aria-hidden', 'true');
  nameEdit.append(icon(doc, 'pencil'));
  name.append(nameText, nameEdit);
  const ident = ui.h('div', 'rail-ident');
  ident.append(name);
  const who = ui.h('div', 'rail-who');
  who.append(avatar.el, ident);
  const actions = ui.h('div', 'rail-actions');
  const shutdown = ui.h('button', 'rail-action rail-shutdown');
  shutdown.type = 'button';
  shutdown.append(icon(doc, 'power'));
  const run = ui.h('button', 'rail-action rail-run');
  run.type = 'button';
  // the run state in words right of the pause/resume key, in the key's color; a click on it is a click on the key
  const runState = ui.h('span', 'companion-runstate');
  runState.setAttribute('aria-hidden', 'true');
  runState.addEventListener('click', () => run.click(), { signal });
  actions.append(shutdown, run, runState);
  foot.append(who, actions);

  el.append(brand, nav, modeButton, foot);

  let paused = false;
  let runPending = false;
  const renderRun = (): void => {
    const available = capabilities.run === true;
    run.disabled = !available || runPending;
    run.replaceChildren(icon(doc, paused ? 'play' : 'pause'));
    run.setAttribute('aria-label', paused ? S.runResume : S.runPause);
    run.classList.toggle('paused', paused);
    runState.textContent = paused ? L.paused : L.running;
    runState.classList.toggle('paused', paused);
    runState.hidden = !available;
  };
  run.addEventListener('click', () => {
    if (runPending || capabilities.run !== true) return;
    runPending = true;
    renderRun();
    void post<{ paused?: boolean; result?: string }>(paused ? '/api/run/resume' : '/api/run/pause', undefined, { signal })
      .then((out) => {
        paused = out.paused === true;
      })
      .catch((err: unknown) => {
        if ((err as { name?: string } | null)?.name === 'AbortError') return;
        onError(err);
        problem(run, err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        runPending = false;
        renderRun();
      });
  }, { signal });

  let shuttingDown = false;
  const renderPower = (): void => {
    const can = capabilities.shutdown === true;
    shutdown.hidden = !can;
    shutdown.disabled = !can || shuttingDown;
    shutdown.setAttribute('aria-label', S.shutdownAria);
    shutdown.setAttribute('aria-description', shuttingDown ? S.finishing : S.shutdownTitle);
  };
  shutdown.addEventListener('click', () => void (async () => {
    if (shuttingDown || capabilities.shutdown !== true) return;
    if (!await ui.confirm({ title: S.confirmShutdownTitle, body: S.shutdownBody, danger: true }) || signal.aborted) return;
    if (!await ui.confirm({ title: S.confirmShutdownAgainTitle, body: S.confirmShutdownAgainBody, danger: true }) || signal.aborted) return;
    shuttingDown = true;
    renderPower();
    shutdown.classList.add('is-working');
    try {
      const out = await post<{
        ok?: boolean; localComplete?: boolean; result?: string; error?: string;
        steps?: Array<{ label: string; ok: boolean; elapsedMs: number; detail?: string }>;
        externalChecks?: Array<{ status: 'verified-ended' | 'still-live' | 'unknown' }>;
      }>('/api/run/shutdown', undefined, { signal });
      if (out?.error) throw new Error(out.error);
      const steps = out?.steps ?? [];
      const localComplete = out?.localComplete ?? steps.every((step) => step.ok);
      const externalUnverified = (out?.externalChecks ?? []).some((check) => check.status !== 'verified-ended');
      const lines = steps.map((s) => `${s.ok ? '✓' : '✗'} ${s.label} · ${(s.elapsedMs / 1000).toFixed(1)}s${s.ok ? '' : ` — ${s.detail ?? S.stepIncomplete}`}`);
      void notice(ui, {
        title: !localComplete ? S.resultLocalIncomplete
          : externalUnverified ? S.resultExternalUnverified
          : out?.ok === false ? S.resultUnverified : S.doneShutdown,
        body: [out?.result ?? S.resultDefault, '', ...lines].join('\n'),
      });
    } catch (err) {
      if ((err as { name?: string } | null)?.name === 'AbortError') return;
      // the process can exit before its answer arrives: the result is unknown, not a failure
      onError(err);
      problem(shutdown, S.noReceipt(String((err as Error)?.message ?? err)));
    } finally {
      shutdown.classList.remove('is-working');
      shuttingDown = false;
      renderPower();
    }
  })(), { signal });

  /* ---------- the bot's name ---------- */
  let shownName = DEFAULT_NAME;
  const setName = (next: unknown): void => {
    shownName = typeof next === 'string' && next.trim() !== '' ? next.trim() : DEFAULT_NAME;
    nameText.textContent = shownName;
    avatar.setLabel(shownName);
    doc.title = S.docTitle(shownName);
  };
  // the name is `displayName` in Core's config; Enter or leaving the box saves it, Escape drops the edit
  name.addEventListener('click', () => {
    const field = ui.input({ value: shownName });
    field.className = 'field rail-rename';
    name.replaceWith(field);
    field.focus();
    field.select();
    let done = false;
    const finish = (save: boolean): void => {
      if (done) return;
      done = true;
      const next = field.value.trim();
      field.replaceWith(name);
      if (!save || !next || next === shownName) return;
      const previous = shownName;
      setName(next);
      name.disabled = true;
      void setConfig('core', { displayName: next }).catch((err) => {
          if (shownName === next) setName(previous);
          problem(name, S.renameFailed(String((err as Error)?.message ?? err)));
          onError(err);
        }).finally(() => { name.disabled = false; });
    };
    field.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') finish(true);
      else if (event.key === 'Escape') finish(false);
    }, { signal });
    field.addEventListener('blur', () => finish(true), { signal });
  }, { signal });
  onNameSaved(setName, signal);
  void get<{ displayName?: unknown; loop?: { paused?: unknown } } | null>('/api/status', { signal }).then((st) => {
    setName(st?.displayName);
    paused = st?.loop?.paused === true;
    renderRun();
  }).catch(() => { /* the name stays the default */ });

  /* ---------- folding ---------- */
  const backdrop = ui.h('button', 'companion-sidebar-backdrop');
  backdrop.type = 'button';
  backdrop.tabIndex = -1;
  backdrop.setAttribute('aria-label', L.collapseSidebar);
  const tooltip = ui.h('div', 'companion-sidebar-tooltip');
  tooltip.setAttribute('aria-hidden', 'true');
  tooltip.hidden = true;
  doc.body.append(tooltip);
  const hideTip = (): void => { tooltip.hidden = true; };

  const compact = win.matchMedia('(max-width: 1000px)');
  const narrow = win.matchMedia('(max-width: 720px)');
  let preference = deps.memo.get<unknown>(COLLAPSED_KEY, null) === true;
  let collapsed = false;

  /**
   * The foot changes layout when the rail folds (a row of keys over the avatar, or one column), which CSS can't
   * animate: grow or shrink its height and slide the keys from where they were (FLIP), the run state's words riding
   * along with the pause key as they fade. What fades out with the old layout (the names when folding, a World's own
   * items' icons when unfolding) is held where it stood: the new layout (companion.css) takes it out of the row and
   * would move it for the length of its fade.
   */
  const flip = (change: () => void): void => {
    const motion = typeof foot.animate === 'function' && motionLevel(win) !== 'low';
    const moving = motion
      ? Array.from(foot.querySelectorAll<HTMLElement>('.rail-who, .rail-action, .companion-runstate')).filter((x) => !x.hidden)
      : [];
    const fading = motion
      ? Array.from(nav.querySelectorAll<HTMLElement>(`.navitem:not([hidden]) > ${collapsed ? '.companion-module-icon' : '.lbl'}`))
      : [];
    const before = moving.map((x) => x.getBoundingClientRect());
    const fadingBefore = fading.map((x) => x.getBoundingClientRect());
    const height = foot.getBoundingClientRect().height;
    // clicked again mid-way: start from where things are on screen now, and measure the new layout without the old animations
    for (const x of motion ? [foot, ...moving] : []) for (const a of x.getAnimations()) a.cancel();
    // a hold from a switch made mid-way ends; the fades themselves (CSS) turn back from where they are
    if (motion) for (const x of nav.querySelectorAll<HTMLElement>('.navitem > :is(.lbl, .companion-module-icon)')) {
      for (const a of x.getAnimations()) if (!('transitionProperty' in a) && !('animationName' in a)) a.cancel();
    }
    change();
    if (!motion) return;
    const options: KeyframeAnimationOptions = { duration: 260, easing: 'cubic-bezier(.22, 1, .36, 1)' };
    fading.forEach((x, i) => {
      const now = x.getBoundingClientRect();
      // `translate` applies outside the fade's `scale`, which would otherwise shrink the hold too
      const held = { translate: `${fadingBefore[i]!.left - now.left}px ${fadingBefore[i]!.top - now.top}px` };
      x.animate([held, held], options);
    });
    foot.animate([{ height: `${height}px`, boxSizing: 'border-box' }, { height: `${foot.getBoundingClientRect().height}px`, boxSizing: 'border-box' }], options);
    const at = moving.indexOf(run);
    const runMove = at < 0 ? null : { x: run.getBoundingClientRect().left - before[at]!.left, y: run.getBoundingClientRect().top - before[at]!.top };
    moving.forEach((x, i) => {
      const now = x.getBoundingClientRect();
      const dx = before[i]!.left - now.left;
      const dy = before[i]!.top - now.top;
      // folded, the words have no place of their own (they are taken out of the column): they ride with the pause key
      if (runMove && x === runState) {
        const [from, to] = collapsed
          ? [[dx, dy], [dx + runMove.x, dy + runMove.y]]
          : [[-runMove.x, -runMove.y], [0, 0]];
        x.animate([{ transform: `translate(${from[0]}px, ${from[1]}px)` }, { transform: `translate(${to[0]}px, ${to[1]}px)` }], options);
        return;
      }
      slideFrom([[x, dx, dy]], options);
    });
  };

  const render = (next: boolean, animate = false): void => {
    if (animate && next !== collapsed) { flip(() => render(next)); return; }
    collapsed = next;
    el.classList.toggle('is-collapsed', collapsed);
    toggle.setAttribute('aria-expanded', String(!collapsed));
    toggle.setAttribute('aria-label', collapsed ? L.expandSidebar : L.collapseSidebar);
    toggle.title = collapsed ? L.expandSidebar : L.collapseSidebar;
    backdrop.hidden = collapsed || !narrow.matches;
    deps.content.inert = !backdrop.hidden;
    hideTip();
  };
  // a window narrowed or widened past a breakpoint folds or unfolds the rail as a click does
  const resize = (animate = false): void => render(compact.matches || preference, animate);
  toggle.addEventListener('click', () => {
    if (!narrow.matches) {
      preference = !collapsed;
      deps.memo.set(COLLAPSED_KEY, preference);
    }
    render(!collapsed, true);
  }, { signal });
  const close = (): void => { render(true, true); toggle.focus(); };
  backdrop.addEventListener('click', close, { signal });
  doc.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    hideTip();
    if (narrow.matches && !collapsed) close();
  }, { signal });
  nav.addEventListener('click', (event) => {
    if (narrow.matches && (event.target as Element).closest('a.navitem')) render(true, true);
  }, { signal });
  compact.addEventListener('change', () => resize(true), { signal });
  narrow.addEventListener('change', () => resize(true), { signal });

  const showTip = (event: Event): void => {
    const target = (event.target as Element).closest<HTMLElement>('a.navitem, .companion-mode, .rail-action, .rail-avatar');
    if (!collapsed || !target || target.hidden) return;
    const label = target.getAttribute('aria-label');
    if (!label) return;
    tooltip.textContent = label;
    tooltip.hidden = false;
    const rect = target.getBoundingClientRect();
    tooltip.style.left = `${el.getBoundingClientRect().right + 10}px`;
    tooltip.style.top = `${Math.max(8, Math.min(win.innerHeight - tooltip.offsetHeight - 8, rect.top + (rect.height - tooltip.offsetHeight) / 2))}px`;
  };
  el.addEventListener('pointerover', showTip, { signal });
  el.addEventListener('focusin', showTip, { signal });
  el.addEventListener('pointerout', hideTip, { signal });
  el.addEventListener('focusout', hideTip, { signal });
  nav.addEventListener('scroll', hideTip, { signal });
  el.addEventListener('click', hideTip, { signal });
  win.addEventListener('resize', hideTip, { signal });

  signal.addEventListener('abort', () => {
    tooltip.remove();
    backdrop.remove();
    deps.content.inert = false;
  }, { once: true });

  renderRun();
  renderPower();
  resize();

  return {
    el,
    toggle,
    backdrop,
    setRoute(next: Route): void {
      route = next;
      applyRoute();
    },
    setNav,
    setMode(next: ConsoleMode, animate: boolean): void {
      mode = next;
      renderMode(animate);
    },
    setLamps(next: Record<string, readonly WebUiLamp[]>): void {
      lamps = next;
      for (const entry of entries) if (entry.lamps && entry.pageId) paintLamps(entry.lamps, lamps[entry.pageId] ?? []);
    },
    setCapabilities(next: Record<string, boolean>): void {
      capabilities = next;
      renderRun();
      renderPower();
    },
  };
}
