/** Both World views keep the same avatar nodes and row geometry. */
import { named } from '../../../base/ui/punctuation.ts';
import { S as COMMON } from '../../../base/ui/strings.ts';
import { renameIn } from 'cortico-world-coopanion/web/rename.js';
import { errText, isAbort } from '../../../../shared/ui/errors.ts';
import { pageIdFor } from '../../../base/protocol.ts';
import type { WebUiBadge, WebUiLamp, WebUiLink } from 'cortico/web/shared/webui-protocol.ts';
import { get, post } from '../../../base/api.ts';
import { deviceName, remoteWorlds, watchLink, type RemoteWorldView } from '../../../base/link.ts';
import { PROVIDER_ROUTE } from '../../console-pages/host.ts';
import { markReturn, navHidden, setNavHidden, setNavOrder } from '../../../base/world-nav.ts';
import { actionProblem, problemPopover, listProblem } from '../../../base/ui/problem.ts';
import { brandMark, icon, type ConsoleIconName } from '../../../base/ui/icons.ts';
import { lampRow, subscribeLamps } from '../../../base/ui/lamp.ts';
import { dismissable, placeNear } from '../../../base/ui/popover.ts';
import { pageIntro } from '../../../base/ui/page.ts';
import { atWidth } from '../../../base/ui/fit-row.ts';
import { pageTabs } from '../../../base/ui/page-tabs.ts';
import { fitColumn } from '../../../base/ui/fit-column.ts';
import type { FeatureContext, FrameworkFeature } from '../feature.ts';
import { mountExtensionContent, iconUrl, removalBlockReason, type ExtensionView, type ExtensionController } from '../extensions/index.ts';
import { S as E } from '../extensions/strings.ts';
import { worldLibrary, needsRestart, updatePending, type WorldLibraryItem } from './library.ts';
import { addGroup, arrangeLayout, forgetItem, groupToken, layoutKeys, layoutOf, moveGroup, moveItem, readLegacyLayout, removeGroup, LAYOUT_FILE_NAME, LAYOUT_VERSION, type WorldGroup, type WorldLayout } from './groups.ts';
import { downloadJson } from '../../../base/download.ts';
import { S } from './strings.ts';
import { S as UI } from '../../../base/ui/strings.ts';
import { fadeIn, fold, measureReflow, motionLevel, motionTiming, foldTo } from '../../../base/motion.ts';
import { dragList, moveGap, settledBox } from '../../../base/drag.ts';
import { foldText, searchTerms } from '../extensions/search.ts';
import { mountStorefront } from '../extensions/storefront/index.ts';
import { pageSheet } from '../extensions/storefront/sheet.ts';
import { pendingCart, type PendingCart } from './cart.ts';
import { cssMs } from 'cortico-world-coopanion/web/motion-frames.js';
import { recalledRoute, rememberRoute } from '../../../base/places.ts';

/** Where the 扩展市场 tab was left (base/places.ts). */
const MARKET_PLACE = 'world:market';

const worldPageId = (id: string) => pageIdFor('world', id);
/** The icon of a World on another device, which that device sent with its declaration. */
const linkIconUrl = (world: RemoteWorldView) => `/api/link/worlds/${encodeURIComponent(world.id)}/icon?v=${encodeURIComponent(world.package.version)}`;
/** Row controls, left to right. */
const ACTION_SLOTS = ['sidebar', 'remove', 'visibility', 'power'] as const;
/** Controls outside the action columns. */
type ControlSlot = typeof ACTION_SLOTS[number];
type ActionSlot = typeof ACTION_SLOTS[number];
export interface WorldView {
  id: string;
  status: 'active' | 'inactive' | 'missing';
  /** World 自报的状态灯,一条链路一颗(仅 active 有意义)。 */
  lamps?: WebUiLamp[];
  /** 人类可读名;没有就退回 id。 */
  label?: string;
  /** Persona定义的渠道;false = 部署侧选配的外挂;undefined = 没说。 */
  declared?: boolean;
  /** 当前对 agent 可见(仅 active 有意义)。 */
  visible?: boolean;
  /** 可见性已改,但当前 system 前缀还是按旧的烘出来的。 */
  prefixDrifted?: boolean;
  /** 装不上的原因(仅 missing)。原样显示,这一页不改写措辞。 */
  reason?: string;
  envPromptError?: string;
  workspace?: string;
  tools?: string[];
  badges?: WebUiBadge[];
  links?: WebUiLink[];
}

/** Sent on the window when an uninstall ends after its page was left; an open World page takes it by cancelling it. */
const REMOVED_EVENT = 'coopanion:world-extension-removed';


/** Takes a change out of a layout, and says why it was not saved. */
interface LayoutUndo { takeBack(layout: WorldLayout): void; say(why: string): void }
/** What the World list is read from; each failure shows above it on its own. */
type ListSource = 'worlds' | 'extensions' | 'layout';

export function mountWorlds(ctx: FeatureContext): void {
  const { ui, root, signal, lifecycle, router } = ctx;
  const doc = root.ownerDocument, win = doc.defaultView!;
  const canToggleVisibility = ctx.capabilities.worldVisibility === true;
  const canActivate = ctx.capabilities.worldActivation === true;
  const canBrowse = ctx.capabilities.extensions === true;
  const canLink = ctx.capabilities.link === true;
  let worlds: WorldView[] = [], extensions: readonly ExtensionView[] = [];
  let selected = '', current = '', generation = 0, focusRequested = false;
  let market: ExtensionController | undefined;
  const recent: string[] = [];
  /** The package just installed from the market, landing in the rail on its next render. */
  let arrival: { key: string } | undefined;
  let worldsReady = !ctx.capabilities.worlds, extensionsReady = !canBrowse, layoutReady = false, linkReady = !canLink;
  /** Worlds that other devices bring in, by World id. */
  let remote: ReadonlyMap<string, RemoteWorldView> = new Map();
  const remoteOf = (item: WorldLibraryItem) => item.extension || !item.world ? undefined : remote.get(item.world.id);
  /** The extension list arrived, so a World without a package and not on another device is built in. */
  let extensionsListed = false;
  /** Installed packages with an update, by name, as the market last reported them. */
  let updatable: ReadonlyMap<string, { installedVersion: string; latestVersion: string }> = new Map();
  const layoutKey = `coopanion.world-layout:${win.location.origin}`;
  let savedLayout: { positions: [string, number][]; scroll: number; at: number } | undefined;
  try {
    const value = JSON.parse(win.sessionStorage.getItem(layoutKey) || 'null');
    win.sessionStorage.removeItem(layoutKey);
    if (value && Number.isFinite(value.at) && Date.now() - value.at < 120000 && Number.isFinite(value.scroll)
      && Array.isArray(value.positions) && value.positions.every((pair: unknown) => Array.isArray(pair) && pair.length === 2 && typeof pair[0] === 'string' && Number.isFinite(pair[1]))) savedLayout = value;
  } catch { /* Storage may be unavailable. */ }

  const lampNodes = new Map<string, HTMLSpanElement>();
  const railNodes = new Map<string, HTMLButtonElement>();
  const movements = new Set<Animation>();
  lifecycle.add(() => { for (const animation of movements) animation.cancel(); });
  lifecycle.own(subscribeLamps(doc, lamps => {
    for (const [id, el] of lampNodes) paintSignals(el, lamps[id] ?? []);
  }));
  const intro = pageIntro(ui, S.introTitle);
  const tabs = pageTabs(doc, signal, [
    { value: 'mine', label: S.myWorlds },
    ...(canBrowse ? [{ value: 'market', label: S.marketTab }] : []),
  ], {
    onSelect: value => {
      // 扩展市场 opens where it was left (its section, chart, article; only market routes are kept); My World is one page.
      router.navigate(['world'], value === 'market' ? recalledRoute(win, MARKET_PLACE, ['world'])?.query ?? { view: 'market' } : undefined);
    },
  });
  lifecycle.own(router.onChange(route => { if (route.segments[0] === 'world' && route.query.view === 'market') rememberRoute(win, MARKET_PLACE, route); }));
  intro.append(tabs.el);
  const workspace = ui.h('div', 'world-workspace');
  const rail = ui.h('section', 'world-library'); rail.setAttribute('aria-label', S.extensionList);
  const railList = ui.h('div', 'world-library-list');
  const pendingGroup = ui.h('div', 'world-pending-group');
  const pendingList = ui.h('div', 'world-pending-list');
  const restartRoot = ui.h('div', 'world-restart-footer');
  const readyList = ui.h('div', 'world-ready-list');
  const readyGroup = ui.h('div', 'world-ready-group');
  const restartStatus = ui.h('span', 'world-restart-status');
  const restartRow = ui.h('div', 'world-restart-row'); restartRow.append(restartRoot, ui.h('span', 'world-restart-note', S.pendingNote), restartStatus);
  pendingGroup.append(ui.h('h2', 'world-library-heading', E.statePendingRestart), pendingList, restartRow); pendingGroup.hidden = true;
  const readyHeading = ui.h('h2', 'world-library-heading', S.extensionList);
  readyGroup.append(readyHeading, readyList);
  railList.append(pendingGroup, readyGroup);
  // narrow, what a World says about itself goes under its name (styles.css)
  atWidth(workspace, signal, 760, () => fadeIn(railList.querySelectorAll<HTMLElement>('.world-blade-signals')));
  // My World's filter row and groups: filtering, collapsing and dragging.
  let layout: WorldLayout | undefined;
  /** The serialized layout that needs no save: the one the deployment last stored, or the default order while it has none. `undefined` while saving is off. */
  let savedText: string | undefined;
  let saving = false;
  let filterText = '', filterState = 'all';
  const filtering = () => !!filterText.trim() || filterState !== 'all';
  const tools = ui.h('div', 'world-library-tools');
  const search = ui.input({ type: 'search', placeholder: S.filterByName, onInput: value => { filterText = value; applyFilter(true); } });
  search.setAttribute('aria-label', S.filterByName);
  const stateFilter = ui.select({ value: 'all', options: [
    { value: 'all', label: S.allStates }, { value: 'attached', label: S.modeAttached }, { value: 'running', label: S.modeRunning },
    { value: 'offline', label: S.stateOffline }, { value: 'inactive', label: S.modeOff }, { value: 'pending', label: E.statePendingRestart }, { value: 'failed', label: E.stateFailed },
  ], onChange: value => { filterState = value; applyFilter(true); } });
  const newGroup = ui.button('', { size: 'sm', onClick: () => createGroup() });
  newGroup.classList.add('world-new-group'); newGroup.append(icon(doc, 'plus'), ui.h('span', '', S.newGroup));
  const menuButton = iconButton('more', S.groupMenu, 'world-group-menu-button', () => { if (groupMenu.hidden) openGroupMenu(); else closeGroupMenu(); });
  menuButton.setAttribute('aria-haspopup', 'menu'); menuButton.setAttribute('aria-expanded', 'false');
  tools.append(search, stateFilter, newGroup, menuButton);
  const outcome = actionProblem(ui, doc, signal);
  readyHeading.after(tools);
  const groupMenu = ui.h('div', 'combo-list world-group-menu'); groupMenu.setAttribute('role', 'menu'); groupMenu.hidden = true;
  const menuItem = (name: ConsoleIconName, label: string, run: () => void) => {
    const item = ui.h('button', 'combo-option'); item.type = 'button'; item.setAttribute('role', 'menuitem');
    item.append(icon(doc, name), ui.h('span', 'combo-label', label));
    item.addEventListener('click', () => { closeGroupMenu(true); run(); }, { signal });
    return item;
  };
  const picker = doc.createElement('input'); picker.type = 'file'; picker.accept = '.json,application/json';
  picker.addEventListener('change', () => { const file = picker.files?.[0]; picker.value = ''; if (file) void importGroups(file); }, { signal });
  const exportItem = menuItem('download', S.exportGroups, exportGroups);
  groupMenu.append(exportItem, menuItem('folder-open', S.importGroups, () => picker.click()));
  doc.body.append(groupMenu); lifecycle.add(() => groupMenu.remove());
  function openGroupMenu() {
    // A layout that could not be read has nothing to export; importing one replaces it. Without both
    // lists, what is installed is unknown.
    const listFailed = listErrors.has('layout') || listErrors.has('worlds') || listErrors.has('extensions');
    exportItem.disabled = savedText === undefined || !worldsReady || !extensionsListed || listFailed;
    exportItem.title = !exportItem.disabled ? '' : listFailed ? S.exportListFailed : S.exportReading;
    groupMenu.hidden = false; menuButton.setAttribute('aria-expanded', 'true');
    placeNear(groupMenu, menuButton, { align: 'end' });
    groupMenu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }
  function closeGroupMenu(refocus = false) {
    if (groupMenu.hidden) return;
    groupMenu.hidden = true; menuButton.setAttribute('aria-expanded', 'false');
    if (refocus) menuButton.focus();
  }
  dismissable(doc, signal, { box: () => (groupMenu.hidden ? null : groupMenu), trigger: () => menuButton, close: () => closeGroupMenu() });
  groupMenu.addEventListener('focusout', event => { const next = event.relatedTarget as Node | null; if (next && !groupMenu.contains(next) && !menuButton.contains(next)) closeGroupMenu(); }, { signal });
  groupMenu.addEventListener('keydown', event => {
    const items = [...groupMenu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const at = items.indexOf(doc.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') items[(at + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
    else return;
    event.preventDefault(); event.stopPropagation();
  }, { signal });
  const noMatches = ui.h('p', 'world-no-matches', S.noMatches); noMatches.hidden = true; readyGroup.append(noMatches);
  const groupNodes = new Map<string, { el: HTMLElement; head: HTMLElement; name: HTMLElement; count: HTMLElement; list: HTMLElement }>();
  const catalog = ui.h('div', 'world-pane world-market');
  const feedback = ui.h('div', 'world-list-feedback');
  /** The market hides the rail, so the World list's own failure shows above the market's pages too. */
  const marketFeedback = ui.h('div', 'world-list-feedback');
  const listErrors = new Map<ListSource, string>();
  tools.after(feedback); catalog.append(marketFeedback);
  rail.append(railList);
  workspace.append(rail, catalog); root.append(intro, workspace);
  const reduceMotion = () => motionLevel(win) === 'low';
  /** The market's cart at the tabs' right end (made below, once the market is). */
  let cart: PendingCart | undefined;
  const show = () => {
    if (signal.aborted || router.route.segments[0] !== 'world') return;
    const next = canBrowse && router.route.query.view === 'market' ? 'market' : 'mine';
    if (next === current) return;
    current = next;
    // The market (storefront) hides the rail and puts it out of reach; the rows keep My World's layout behind it, so
    // going back shows them as they were.
    workspace.dataset.view = next;
    tabs.setValue(next);
    rail.inert = next === 'market'; syncDraggable();
    if (next === 'mine' && catalog.contains(doc.activeElement)) tabs.el.querySelector<HTMLButtonElement>('[aria-current=page]')?.focus();
    if (next === 'mine' && focusRequested) focusSelected();
    catalog.hidden = next !== 'market';
    // The cart belongs to the market: My World lists the same downloads itself.
    cart?.showIn(next === 'market');
    market?.activate();
  };
  lifecycle.own(router.onChange(show)); show();
  // The market is a storefront: its switch bar and pages, with the catalog (search, filters and cards) as its 「全部」 page.
  const store = canBrowse ? mountStorefront(ctx, catalog, root) : undefined;
  if (store) { store.stage.prepend(marketFeedback); tabs.el.append(store.nav); }
  // A package's information opens as a page over the workspace (both views), as the market's articles do; the glow behind
  // the discover page's hero goes out meanwhile (storefront.css), and any change of route closes it.
  const detailSheet = pageSheet(doc, signal, workspace, 'world-detail-page', { onToggle: open => root.toggleAttribute('data-detail', open) });
  lifecycle.own(router.onChange(() => detailSheet.close()));
  if (store) market = mountExtensionContent({ ...ctx, root: store.allRoot }, 'world', {
    restartRoot, restartStatus,
    beforeReload: () => {
      try { win.sessionStorage.setItem(layoutKey, JSON.stringify({ positions: [...railNodes].filter(([, node]) => node.parentElement!.dataset.state === 'pending').map(([key, node]) => [key, node.parentElement!.getBoundingClientRect().top]), scroll: railList.scrollTop, at: Date.now() })); } catch { /* Storage may be unavailable. */ }
    },
    onChange: items => { extensions = items; extensionsReady = true; extensionsListed = true; listError('extensions', ''); render(); void load(); },
    onLoadError: text => { extensionsReady = true; listError('extensions', text); render(); },
    onUpdates: next => { updatable = next; render(); },
    reveal: name => { const item = worldLibrary(worlds, extensions, recent).find(entry => entry.key === name || remoteOf(entry)?.package.name === name); if (item) reveal(item); },
    onRemoved: name => {
      if (!signal.aborted) forget(name);
      else if (win.dispatchEvent(new CustomEvent(REMOVED_EVENT, { detail: name, cancelable: true }))) void forgetStored(name);
    },
    onAdded: name => { const previous = recent.indexOf(name); if (previous >= 0) recent.splice(previous, 1); recent.unshift(name); selected = name; arrival = { key: name }; railList.scrollTop = 0; },
  }, detailSheet.page);
  if (store && market) store.connect(market.access);
  if (canLink) void watchLink(doc, lifecycle, {
    onState: state => {
      const next = new Map(remoteWorlds(state).map(world => [world.id, world]));
      // A World that a device just brought in, or took away, is not in the list read before it.
      const relisted = linkReady && (next.size !== remote.size || [...next.keys()].some(id => !remote.has(id)));
      remote = next; linkReady = true;
      market?.setRemote([...next.values()]);
      if (relisted) { void load(); void ctx.refreshNav?.().catch(ctx.onError); } else render();
    },
    // Only the first read holds the page back; a later one that fails leaves the devices as last read.
    onError: error => { if (linkReady) return; ctx.onError(error); linkReady = true; render(); },
  }).refresh();
  // The cart at the tabs' right end: the Worlds downloaded and not installed yet.
  if (market) {
    const owner = market;
    cart = pendingCart(ctx, doc, { remove: (name, anchor) => owner.remove(name, anchor, { ask: false }), details: name => owner.details(name) });
    cart.showIn(current === 'market');
    tabs.el.append(cart.el);
    tabs.giveWay(4, '.sf-nav-item, .world-cart');
  }
  function listError(source: ListSource, text: string): void {
    if ((listErrors.get(source) ?? '') === text) return;
    if (text) listErrors.set(source, text); else listErrors.delete(source);
    const reads = { worlds: load, layout: loadLayout, extensions: () => market!.refresh() };
    const problem = (source: ListSource, text: string) => listProblem(doc, text, undefined, reads[source]);
    feedback.replaceChildren(...[...listErrors].map(([source, text]) => problem(source, text)));
    // The catalog shows the extension list's failure itself.
    const worldsError = listErrors.get('worlds');
    marketFeedback.replaceChildren(...worldsError ? [problem('worlds', worldsError)] : []);
  }
  function worldProblem(id: string, action: ActionSlot, text: string) {
    problems.show(() => controlOf(id, action) ?? railList.querySelector(`.world-blade[data-world="${CSS.escape(id)}"] .world-name`), text);
  }

  async function reloadPrefix(id: string): Promise<void> {
    try {
      await post('/api/session/reload-prefix', undefined, { signal });
      if (!signal.aborted) await load();
    } catch (err) {
      if (isAbort(err) || signal.aborted) return;
      worldProblem(id, 'visibility', S.prefixReloadFailed(errText(err)));
    }
  }

  const problems = problemPopover(doc, signal);
  /** The row control an action on World `id` started from, as it is after the row re-renders. */
  const controlOf = (id: string, slotName: ActionSlot) => railList.querySelector(`.world-blade[data-world="${CSS.escape(id)}"] [data-slot="${slotName}"]`);
  const changingWorlds = new Set<string>();
  async function changeWorld(m: WorldView, action: 'activation' | 'visibility', value: boolean): Promise<void> {
    if (changingWorlds.has(m.id)) return;
    changingWorlds.add(m.id); problems.hide(); render();
    let drifted = false, problem: string | undefined;
    try {
      if (action === 'activation' && !value && (!await ui.confirm({ title: S.deactivateTitle(m.label || m.id), body: S.deactivateBody, danger: true }) || signal.aborted)) return;
      // Visibility is asked first too, so Cancel leaves it as it was.
      if (action === 'visibility' && (!await ui.confirm({ title: S.visibilityTitle(m.label || m.id, value), body: S.visibilityBody(value) }) || signal.aborted)) return;
      const out = await post<{ driftedWorlds?: string[] }>(`/api/worlds/${action}`, action === 'activation' ? { id: m.id, enabled: value } : { id: m.id, visible: value }, { signal });
      drifted = action === 'visibility' && !!out.driftedWorlds?.length;
      if (!signal.aborted) void ctx.refreshNav?.().catch(ctx.onError);
    } catch (error) {
      if (!isAbort(error) && !signal.aborted) problem = S.toggleFailed(errText(error));
    } finally {
      changingWorlds.delete(m.id);
      if (!signal.aborted) await load();
    }
    if (problem !== undefined) { worldProblem(m.id, action === 'activation' ? 'power' : 'visibility', problem); return; }
    // The confirmation said the current conversation takes the change at once.
    if (drifted && !signal.aborted) await reloadPrefix(m.id);
  }

  /** Takes a World of an unconnected device off this Core. */
  async function takeOff(world: RemoteWorldView, label: string): Promise<void> {
    if (changingWorlds.has(world.id) || !await ui.confirm({ title: S.takeOffTitle(label), body: S.takeOffBody(deviceName(world.hub)), danger: true }) || signal.aborted) return;
    changingWorlds.add(world.id); problems.hide();
    let problem: string | undefined;
    try { await post(`/api/link/worlds/${encodeURIComponent(world.id)}/remove`, undefined, { signal }); }
    catch (error) { if (signal.aborted) return; problem = S.takeOffFailed(errText(error)); }
    finally { changingWorlds.delete(world.id); }
    void ctx.refreshNav?.().catch(ctx.onError);
    await load();
    if (problem !== undefined) worldProblem(world.id, 'remove', problem);
  }

  const slot = (name: ControlSlot, button: HTMLButtonElement) => { button.dataset.slot = name; return button; };
  function iconButton(
    name: ConsoleIconName,
    label: string,
    cls: string,
    onClick: () => void,
  ): HTMLButtonElement {
    const btn = ui.h('button', `iobtn ${cls}`);
    btn.type = 'button';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.appendChild(icon(doc, name));
    btn.addEventListener('click', onClick, { signal: ctx.signal });
    return btn;
  }


  function avatarSrc(item: WorldLibraryItem): string {
    const elsewhere = remoteOf(item);
    if (elsewhere) return linkIconUrl(elsewhere);
    return item.extension?.icon ? iconUrl(item.extension.name, item.extension.installedVersion ?? item.extension.version) : '';
  }
  /**
   * Packages without an icon, or whose icon fails to load, show the Cortico mark. While the icon loads the box draws nothing
   * (`data-state="loading"`, styles.css) but keeps its place and stays clickable.
   */
  function avatar(item: WorldLibraryItem): HTMLElement {
    const box = ui.h('span', 'world-avatar'), src = avatarSrc(item);
    box.dataset.src = src;
    const fallback = () => { delete box.dataset.state; box.classList.add('is-default'); box.replaceChildren(brandMark(doc)); };
    if (src) {
      const img = ui.h('img'); img.alt = ''; img.draggable = false; img.src = src;
      if (!(img.complete && img.naturalWidth)) box.dataset.state = 'loading';
      img.addEventListener('load', () => { delete box.dataset.state; }, { once: true, signal });
      img.addEventListener('error', fallback, { once: true, signal }); box.append(img);
    } else fallback();
    return box;
  }
  /** The new avatar pops in where it lands. */
  function land(node: HTMLElement) {
    const entry = node.parentElement!, face = node.querySelector<HTMLElement>('.world-avatar')!;
    const height = entry.getBoundingClientRect().height;
    entry.animate?.([{ height: '0px', minHeight: '0px', marginBottom: '0px', opacity: 0 }, { height: `${height}px`, minHeight: `${height}px`, opacity: 1 }], motionTiming(entry, 'fast'));
    // the flight and the pop past full size are full motion only; below it the avatar grows in where it lands
    const full = motionLevel(win) === 'high';
    const pop = () => face.animate?.(full
      ? [{ transform: 'scale(.6)', opacity: 0 }, { transform: 'scale(1.12)', opacity: 1, offset: .6 }, { transform: 'scale(1)' }]
      : [{ transform: 'scale(.6)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], motionTiming(face, 'slow'));
    pop();
  }
  /** An avatar opens its package's extension info, as the name beside it does; a World with no package shows its row. */
  function select(item: WorldLibraryItem) {
    const name = item.extension?.name ?? remoteOf(item)?.package.name;
    if (name && market) market.details(name); else reveal(item);
  }
  function reveal(item: WorldLibraryItem) {
    selected = item.key; focusRequested = true;
    router.navigate(['world']);
    for (const [key, node] of railNodes) node.setAttribute('aria-current', key === selected ? 'true' : 'false');
    if (current === 'mine') focusSelected();
  }
  function focusSelected() {
    focusRequested = false;
    const row = Array.from(railList.querySelectorAll<HTMLElement>('.world-blade')).find(row => row.dataset.key === selected);
    if (row) { row.scrollIntoView?.({ block: 'nearest', behavior: reduceMotion() ? 'instant' : 'smooth' }); row.focus({ preventScroll: true }); }
  }
  /** Orders `container`'s children as `nodes`, moving only what is out of place. */
  function placeChildren(container: HTMLElement, nodes: readonly HTMLElement[]) {
    let cursor = container.firstElementChild;
    for (const node of nodes) {
      while (cursor && cursor.classList.contains('placeholder')) cursor = cursor.nextElementSibling;
      if (node === cursor) { cursor = cursor.nextElementSibling; continue; }
      container.insertBefore(node, cursor);
    }
  }
  function groupNode(group: WorldGroup) {
    let node = groupNodes.get(group.id);
    if (!node) {
      const el = ui.h('section', 'world-group'); el.dataset.group = group.id;
      const head = ui.h('div', 'world-group-head');
      const toggle = ui.h('button', 'world-group-toggle') as HTMLButtonElement; toggle.type = 'button';
      const name = ui.h('span', 'world-group-name'), count = ui.h('span', 'world-group-count');
      toggle.append(ui.h('span', 'chev'), name, count);
      toggle.addEventListener('click', () => { const own = layout?.groups[group.id]; if (!own || !layout) return; own.collapsed = !own.collapsed; void saveLayout(); paintGroup(own, true); syncDraggable(); }, { signal });
      head.append(toggle,
        iconButton('pencil', S.renameGroup, 'world-group-action', () => renameGroup(group.id)),
        iconButton('trash', S.deleteGroup, 'world-group-action', () => { if (!layout) return; removeGroup(layout, group.id); void saveLayout(); groupNodes.get(group.id)?.el.remove(); groupNodes.delete(group.id); reorder(); }));
      head.dataset.group = group.id;
      const list = ui.h('div', 'world-group-list');
      el.append(head, list);
      node = { el, head, name, count, list }; groupNodes.set(group.id, node);
    }
    return node;
  }
  /** Paints a group's head; its rows fold away or open when `animate` (the user's own toggle), else they are just set. */
  function paintGroup(group: WorldGroup, animate = false) {
    const node = groupNode(group);
    node.name.textContent = group.name; node.count.textContent = String(node.list.childElementCount);
    node.el.classList.toggle('is-collapsed', group.collapsed); node.list.inert = group.collapsed;
    if (node.list.hidden !== group.collapsed) {
      if (animate) fold(node.list, !group.collapsed, { duration: cssMs(node.list, '--motion-slow', 280) });
      else node.list.hidden = group.collapsed;
    }
    node.head.querySelector('.world-group-toggle')!.setAttribute('aria-expanded', String(!group.collapsed));
  }
  /** Places the ready rows and the groups by the saved layout, recording every row it places. */
  function placeReady(ready: readonly WorldLibraryItem[]) {
    const labels = new Map(ready.map(item => [item.key, item.label]));
    const arranged = arrangeLayout(layout, ready.map(item => item.key), key => labels.get(key) ?? key);
    // With no record in the deployment or in this window, the default order is stored only once something
    // changes it: the old record may sit under another origin, and is handed over when the page opens there.
    if (!layout && savedText === '') savedText = JSON.stringify(arranged.layout);
    layout = arranged.layout; void saveLayout();
    // The sidebar lists the World pages in this order, groups opened up in place.
    const worldOf = new Map(ready.map(item => [item.key, item.world?.id]));
    setNavOrder(win, arranged.entries.flatMap(entry => 'key' in entry ? [entry.key] : entry.keys).flatMap(key => { const id = worldOf.get(key); return id ? [worldPageId(id)] : []; }));
    const entryOf = (key: string) => railNodes.get(key)!.parentElement as HTMLElement;
    const live = new Set<string>();
    placeChildren(readyList, arranged.entries.map(entry => {
      if ('key' in entry) return entryOf(entry.key);
      live.add(entry.group.id);
      const node = groupNode(entry.group);
      placeChildren(node.list, entry.keys.map(entryOf));
      return node.el;
    }));
    // Counted once every row is placed: a row that left a group drawn earlier is out of its list by now.
    for (const entry of arranged.entries) if (!('key' in entry)) paintGroup(entry.group);
    for (const [id, node] of groupNodes) if (!live.has(id)) { node.el.remove(); groupNodes.delete(id); }
    applyFilter(); syncDraggable();
  }
  /** Re-renders after a layout change, sliding rows and groups from where they were, or from `from`. */
  function reorder(from?: ReadonlyMap<HTMLElement, number>) {
    const tracked = [...readyList.querySelectorAll<HTMLElement>('.world-library-entry:not(.motion-ghost), .world-group-head:not(.motion-ghost)')];
    const before = new Map(tracked.map(el => [el, from?.get(el) ?? el.getBoundingClientRect().top]));
    render();
    if (reduceMotion()) return;
    for (const [el, top] of before) {
      if (!el.isConnected) continue;
      const delta = top - el.getBoundingClientRect().top;
      if (delta) el.animate?.([{ transform: `translateY(${delta}px)` }, { transform: 'none' }], motionTiming(el, 'fast'));
    }
  }
  function createGroup() {
    if (!layout) return;
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    addGroup(layout, S.groupDefaultName, id); void saveLayout();
    reorder(); renameGroup(id);
  }
  /** Layout changes to take back if the next save fails. */
  let undos: LayoutUndo[] = [];
  function renameGroup(id: string) {
    const group = layout?.groups[id], node = groupNodes.get(id);
    if (!group || !node) return;
    const input = ui.input({ value: group.name }); input.classList.add('world-group-rename'); input.setAttribute('aria-label', S.renameGroup);
    const was = group.name;
    // a render while the name was being typed replaces the layout with a copy
    const live = () => layout?.groups[id] ?? group;
    const paint = (name: string) => { live().name = name; paintGroup(live()); };
    node.name.replaceWith(input);
    renameIn(input, {
      was, signal,
      close: () => { input.replaceWith(node.name); paintGroup(live()); },
      save: (name) => {
        paint(name);
        void saveLayout({
          // back to the name the deployment has: the one shown before may not have been saved either
          takeBack: (from) => {
            const own = from.groups[id];
            if (own?.name === name) own.name = (savedText ? JSON.parse(savedText) as WorldLayout : null)?.groups[id]?.name ?? was;
          },
          say: (why) => { paintGroup(live()); outcome(node.name, why); },
        });
      },
    });
  }
  /** My World's rows, group headers, headings and restart row, for animating what a render or filter changes. */
  const RAIL_ITEMS = '.world-library-entry, .world-group-head, .world-library-heading, .world-restart-row';
  const railKey = (el: HTMLElement) => el.closest('.world-drag-copy') ? undefined : el.classList.contains('world-library-entry') ? `row:${el.dataset.key}`
    : el.classList.contains('world-group-head') ? `group:${el.closest<HTMLElement>('.world-group')?.dataset.group}`
    : el.classList.contains('world-restart-row') ? 'restart' : `heading:${el.closest('.world-pending-group') ? 'pending' : 'ready'}`;
  /** Only the rows view reflows: in the market the rail is hidden. */
  const measureRail = () => current === 'mine' ? measureReflow(railList, RAIL_ITEMS, railKey) : undefined;
  function applyFilter(animate = false) {
    const reflow = animate ? measureRail() : undefined;
    const terms = searchTerms(filterText), active = filtering();
    for (const entry of readyList.querySelectorAll<HTMLElement>('.world-library-entry')) {
      entry.classList.toggle('is-filtered-out', active && !(terms.every(term => entry.dataset.name?.includes(term)) && (filterState === 'all' || entry.dataset.state === filterState)));
    }
    for (const node of groupNodes.values()) node.el.classList.toggle('is-filtered-out', active && !node.list.querySelector('.world-library-entry:not(.is-filtered-out)'));
    foldTo(noMatches, active && !readyList.querySelector('.world-library-entry:not(.is-filtered-out)'));
    syncDraggable();
    reflow?.play();
  }
  /** Rows and groups can be moved in the rows view while no filter hides any of them. */
  function canMove() { return current === 'mine' && !filtering(); }
  function syncDraggable() {
    const on = canMove();
    for (const entry of readyList.querySelectorAll<HTMLElement>('.world-library-entry')) entry.classList.toggle('is-movable', on);
    for (const node of groupNodes.values()) node.head.classList.toggle('is-movable', on);
  }
  // Dragging (console/base/drag.ts). A row over a group's header joins the group at its top (the header
  // lights up); otherwise a row or group lands before or after the row under the pointer, by which half
  // the pointer is over.
  let dragging: { kind: 'item'; key: string } | { kind: 'group'; id: string } | undefined;
  let dropAt: { group: string | null; before: string | null; head?: HTMLElement } | undefined;
  let gap: HTMLElement | undefined;
  const tokenOf = (el: Element | null): string | null => !el ? null : el.classList.contains('world-group') ? groupToken((el as HTMLElement).dataset.group!) : (el as HTMLElement).dataset.key ?? null;
  /** The row or group after `el`, past the dragged element's own empty place and any ghost or placeholder. */
  const nextToken = (el: Element) => {
    let next = el.nextElementSibling;
    while (next && (next.classList.contains('is-dragging') || next.classList.contains('motion-ghost') || next.classList.contains('placeholder'))) next = next.nextElementSibling;
    return tokenOf(next);
  };
  const elementOf = (token: string): HTMLElement | undefined => token.startsWith('group:') ? groupNodes.get(token.slice('group:'.length))?.el : railNodes.get(token)?.parentElement ?? undefined;
  function clearDrop() {
    dropAt = undefined;
    for (const node of groupNodes.values()) node.head.classList.remove('is-drop-target');
  }
  /** Where a drop at `y` would land; the empty place moves there. */
  function locateDrop(y: number) {
    if (!dragging) return;
    // Over its own empty place the target stays where the last one put it: read again from the rows beside
    // the place, it would flip between a row and a group while the pointer stays still.
    if (gap?.offsetParent && dropAt) { const r = settledBox(gap); if (y >= r.top && y <= r.bottom) return; }
    clearDrop();
    const shown = (el: Element): el is HTMLElement => (el as HTMLElement).offsetParent !== null && !el.classList.contains('is-dragging');
    if (dragging.kind === 'item') {
      const head = [...groupNodes.values()].map(node => node.head).find(el => { const r = settledBox(el); return y >= r.top && y <= r.bottom; });
      if (head && y < settledBox(head).top + head.offsetHeight / 3) { dropAt = { group: null, before: groupToken(head.dataset.group!) }; placeGap(); return; }
      const first = [...readyList.children].find(shown);
      if (!head && first && y < settledBox(first).top) { dropAt = { group: null, before: tokenOf(first) }; placeGap(); return; }
      if (head) { const group = layout?.groups[head.dataset.group!]; dropAt = { group: head.dataset.group!, before: group?.items.find(key => key !== (dragging as { key: string }).key) ?? null, head }; head.classList.add('is-drop-target'); placeGap(); return; }
      const rows = [...readyList.querySelectorAll<HTMLElement>('.world-library-entry:not(.motion-ghost)')].filter(el => shown(el) && !el.closest('.world-group.is-collapsed'));
      let over = rows.find(el => { const r = settledBox(el); return y >= r.top && y <= r.bottom; });
      if (!over) {
        // In an open group's own padding (under its header, under its last row) the row joins that group,
        // before the next row of it or at its end.
        const inside = [...groupNodes.values()].find(node => !node.el.classList.contains('is-collapsed') && shown(node.el) && (r => y >= r.top && y <= r.bottom)(settledBox(node.el)));
        if (inside) {
          const next = rows.find(el => inside.list.contains(el) && settledBox(el).top > y);
          dropAt = { group: inside.el.dataset.group!, before: next?.dataset.key ?? null, head: inside.head };
          inside.head.classList.add('is-drop-target'); placeGap(); return;
        }
        // Between boxes the row lands before whatever comes next, a group's header included, so the margin
        // above a group puts it before that group.
        const heads = [...groupNodes.values()].map(node => node.head).filter(shown);
        const next = [...rows, ...heads].map(el => ({ el, top: settledBox(el).top })).filter(c => c.top > y).sort((a, b) => a.top - b.top)[0]?.el;
        if (!next) { dropAt = { group: null, before: null }; placeGap(); return; }
        if (next.classList.contains('world-group-head')) { dropAt = { group: null, before: groupToken(next.dataset.group!) }; placeGap(); return; }
        over = next;
      }
      const r = settledBox(over), after = y > r.top + r.height / 2 && y <= r.bottom;
      const groupEl = over.parentElement!.classList.contains('world-group-list') ? over.parentElement!.parentElement as HTMLElement : null;
      dropAt = { group: groupEl?.dataset.group ?? null, before: after ? nextToken(over) : over.dataset.key! };
      placeGap(); return;
    }
    const nodes = [...readyList.children].filter(shown).filter(el => !el.classList.contains('placeholder'));
    const over = nodes.find(el => { const r = settledBox(el); return y >= r.top && y <= r.bottom; }) ?? nodes.find(el => settledBox(el).top > y);
    if (!over) { dropAt = { group: null, before: null }; placeGap(); return; }
    const r = settledBox(over), after = y > r.top + r.height / 2 && y <= r.bottom;
    dropAt = { group: null, before: after ? nextToken(over) : tokenOf(over) };
    placeGap();
  }
  /** Moves the dragged element's empty place to the drop target. */
  function placeGap() {
    if (!gap || !dropAt || !dragging) return;
    const inGroup = dragging.kind === 'item' && dropAt.group ? groupNodes.get(dropAt.group) : undefined;
    const next = dropAt.before && !(inGroup && dropAt.before.startsWith('group:')) ? elementOf(dropAt.before) ?? null : null;
    moveGap(gap, inGroup ? inGroup.list : readyList, next, [...readyList.querySelectorAll<HTMLElement>('.world-library-entry:not(.motion-ghost), .world-group-head')]);
  }
  /** Ends a drag; the layout puts every row and group where it belongs, sliding them there. */
  function settleDrag(from?: ReadonlyMap<HTMLElement, number>) { dragging = undefined; gap = undefined; clearDrop(); reorder(from); }
  dragList(readyGroup, {
    pick(target) {
      if (!canMove()) return null;
      // A group moves by its header (its name toggles it on a plain click); a row by anywhere but its controls.
      // The avatar is a button too, but it moves its row like the rest of the card (a plain click still opens the info).
      const head = target.closest<HTMLElement>('.world-group-head');
      if (head ? target.closest('.world-group-action, input') : target.closest('button:not(.world-library-item), a, input, select, textarea')) return null;
      return head ? head.parentElement : target.closest<HTMLElement>('.world-library-entry');
    },
    lifted(el) {
      gap = el;
      dragging = el.classList.contains('world-group') ? { kind: 'group', id: el.dataset.group! } : { kind: 'item', key: el.dataset.key! };
      // Until the pointer leaves its place, the element would land where it was.
      const list = el.parentElement!;
      dropAt = { group: list.classList.contains('world-group-list') ? (list.parentElement as HTMLElement).dataset.group! : null, before: nextToken(el) };
    },
    locate: locateDrop,
    drop(el, copyTop) {
      if (!dragging || !dropAt || !layout) { settleDrag(); return; }
      if (dragging.kind === 'item') moveItem(layout, dragging.key, dropAt.group, dropAt.group ? (dropAt.before && !dropAt.before.startsWith('group:') ? dropAt.before : null) : dropAt.before);
      else moveGroup(layout, dragging.id, dropAt.before);
      void saveLayout();
      // The dropped row or group slides into place from where its copy was.
      const moved = dragging.kind === 'group' ? el.querySelector<HTMLElement>('.world-group-head') ?? el : el;
      settleDrag(new Map([[moved, copyTop]]));
    },
    cancel: () => settleDrag(),
    layer: readyGroup, scroller: railList, copyClass: 'drag-copy world-drag-copy',
  }, signal);

  function renderRail(items: readonly WorldLibraryItem[]) {
    const restored = worldsReady && extensionsReady ? savedLayout : undefined;
    const positions = new Map(restored?.positions);
    if (restored) savedLayout = undefined;
    // Rows that appear, go or change lists move as a reflow, unless the rail is restoring its layout
    // or landing an arrival, which move on their own. The first fill after the page opens is no change and stays still.
    const reflow = restored || arrival || !railNodes.size ? undefined : measureRail();
    pendingGroup.hidden = !items.some(needsRestart);
    for (const [key, node] of railNodes) if (!items.some(item => item.key === key)) { node.parentElement?.remove(); railNodes.delete(key); }
    const cursors = new Map<HTMLElement, Element | null>([[pendingList, pendingList.firstElementChild]]);
    for (const item of items) {
      let node = railNodes.get(item.key);
      if (!node) {
        node = ui.h('button', 'world-library-item'); node.type = 'button';
        node.append(avatar(item));
        const own = node;
        node.addEventListener('click', () => { const current = worldLibrary(worlds, extensions, recent).find(entry => entry.key === own.dataset.key); if (current) select(current); }, { signal });
        node.dataset.key = item.key; railNodes.set(item.key, node);
      }
      // An updated package has a new icon, and a World that moved here from another device has this computer's.
      const face = node.querySelector<HTMLElement>('.world-avatar')!;
      if (face.dataset.src !== avatarSrc(item)) face.replaceWith(avatar(item));
      node.setAttribute('aria-label', item.label); node.title = item.label; node.setAttribute('aria-current', item.key === selected ? 'true' : 'false');
      const row = worldRow(item);
      let entry = node.parentElement;
      if (!entry) { entry = ui.h('div', 'world-library-entry'); entry.append(node, row); }
      else entry.querySelector('.world-blade')!.replaceWith(row);
      entry.dataset.state = row.dataset.state; entry.dataset.key = item.key;
      entry.dataset.name = foldText(`${item.label} ${item.key}`);
      if (!needsRestart(item)) { if (!entry.parentElement) readyList.append(entry); continue; }
      const cursor = cursors.get(pendingList)!;
      if (entry !== cursor) pendingList.insertBefore(entry, cursor);
      cursors.set(pendingList, entry.nextElementSibling);
    }
    placeReady(items.filter(item => !needsRestart(item)));
    if (restored) railList.scrollTop = restored.scroll;
    const landing = arrival && railNodes.get(arrival.key);
    if (landing && arrival) { arrival = undefined; if (!reduceMotion()) land(landing); }
    for (const [key, node] of railNodes) {
      const before = positions.get(key), delta = before === undefined ? 0 : before - node.parentElement!.getBoundingClientRect().top;
      if (delta && node.parentElement!.parentElement !== pendingList && node.parentElement!.dataset.state !== 'failed' && !reduceMotion()) {
        const animation = node.parentElement!.animate?.([{ transform: `translateY(${delta}px)` }, { transform: 'translateY(0)' }], motionTiming(node, 'slow'));
        if (animation) { movements.add(animation); void animation.finished.then(() => movements.delete(animation), () => movements.delete(animation)); }
      }
    }
    reflow?.play();
  }
  function paintSignals(host: HTMLElement, lamps: readonly WebUiLamp[]): void {
    const signature = JSON.stringify(lamps);
    if (host.dataset.lamps === signature) return;
    host.dataset.lamps = signature;
    host.replaceChildren(...lamps.map(lamp => {
      const reading = ui.h('span', 'world-signal');
      const text = named(lamp.label, lamp.hint || UI.lamp[lamp.state]);
      reading.title = text; reading.append(lampRow(doc, [lamp]), ui.h('span', '', text)); return reading;
    }));
    host.hidden = !lamps.length;
  }
  function worldRow(item: WorldLibraryItem): HTMLElement {
    const row = ui.h('article', 'world-blade'); row.dataset.key = item.key; row.tabIndex = -1;
    const { world: m, extension: pack } = item, elsewhere = remoteOf(item), device = elsewhere && deviceName(elsewhere.hub);
    const packageName = pack?.name ?? elsewhere?.package.name;
    const pending = needsRestart(item);
    const active = m ? m.status === 'active' : pack?.enabled === true;
    const hiddenFromAgent = m ? m.visible === false : pack?.hidden === true;
    const failed = pack?.state === 'failed' || m?.status === 'missing';
    const offline = !pending && !failed && !!elsewhere && !elsewhere.connected;
    row.dataset.state = pending ? 'pending' : failed ? 'failed' : offline ? 'offline' : active ? hiddenFromAgent ? 'running' : 'attached' : 'inactive';
    const identity = ui.h('div', 'world-blade-identity');
    const heading = ui.h('h3');
    // The name opens the package's extension info, as the avatar does.
    if (packageName && market) {
      const owner = market, details = ui.h('button', 'world-name', item.label) as HTMLButtonElement; details.type = 'button';
      details.addEventListener('click', () => owner.details(packageName), { signal }); heading.append(details);
    } else heading.append(ui.h('span', 'world-name', item.label));
    // Where it runs, when that is not with this app: an icon after the name, the device on hover.
    const where = elsewhere ? S.onDevice(device!) : pack?.place === 'core' ? S.onCoreMachine : '';
    if (where) {
      const place = ui.h('span', 'world-place'); place.title = where; place.tabIndex = 0;
      place.setAttribute('role', 'img'); place.setAttribute('aria-label', where);
      place.append(icon(doc, 'monitor')); heading.append(place);
    }
    // An installed update waits for the restart, which its icon offers; an available one shows beside
    // the name and opens the same page, where the update is.
    if (pack && market && updatePending(item)) {
      const owner = market;
      heading.append(iconButton('refresh', S.updatePendingRestart(pack.version ?? '?', pack.installedVersion ?? '?'), 'world-name-update world-name-pending', () => void owner.restart()));
    } else if (pack && market) {
      const owner = market, update = updatable.get(pack.name);
      if (update) heading.append(iconButton('update', S.updateAvailable(update.installedVersion, update.latestVersion), 'world-name-update', () => owner.details(pack.name)));
    }
    identity.append(heading, ui.h('code', '', m?.id ?? pack?.worldId ?? pack?.name ?? item.key));
    const signals = ui.h('div', 'world-blade-signals');
    const state = pending ? E.stateInstalledPendingRestart : failed ? E.stateFailed : offline ? S.stateOffline : active ? hiddenFromAgent ? S.modeRunning : S.modeAttached : S.modeOff;
    // While its device is away, the state says so and no reading is current.
    if (m?.status === 'active' && !offline) {
      const lamps = ui.h('span', 'world-signals'); paintSignals(lamps, m.lamps ?? []); signals.append(lamps); lampNodes.set(worldPageId(m.id), lamps);
    }
    if (m?.prefixDrifted) signals.append(ui.pill(S.prefixPending));
    // Left to right: sidebar, uninstall, agent visibility, power.
    const actions = ui.h('div', 'world-blade-actions');
    if ((pack && market || elsewhere) && m?.status === 'active') {
      // Whether the active World has its own entry in the sidebar; kept in this window's storage.
      const hidden = navHidden(win).has(worldPageId(m.id));
      actions.append(slot('sidebar', iconButton(hidden ? 'radio-off' : 'radio-on', hidden ? S.showInSidebar : S.hideFromSidebar, hidden ? '' : 'iobtn-visible', () => { setNavHidden(win, worldPageId(m.id), !hidden); render(); })));
    }
    // An unavailable uninstall stays visible, greyed, with the reason on hover. A World on another device is uninstalled
    // there; while that device is away it can be taken off here.
    const owner = market, key = item.key;
    const reason = elsewhere ? S.uninstallOnDevice(device!) : removalBlockReason(pack, m ? m.status === 'active' || changingWorlds.has(m.id) : pack?.enabled) || (!owner ? E.remove : '');
    const remove = slot('remove', iconButton('trash', E.remove, 'iobtn-remove', () => { if (!reason && pack && owner) void owner.remove(pack.name, () => railList.querySelector(`.world-blade[data-key="${CSS.escape(key)}"] .iobtn-remove`)); }));
    if (reason) { remove.setAttribute('aria-disabled', 'true'); remove.title = reason; remove.setAttribute('aria-label', `${E.remove}: ${reason}`); }
    actions.append(elsewhere && !elsewhere.connected ? slot('remove', iconButton('trash', S.takeOff, 'iobtn-remove', () => void takeOff(elsewhere, item.label))) : remove);
    const configure = (id: string) => { markReturn(win, worldPageId(id)); router.navigate([PROVIDER_ROUTE, worldPageId(id)]); };
    if (m && !pending && !failed) {
      const runtime: HTMLButtonElement[] = [];
      // Built-in Worlds stay on and visible; their off switches are greyed with the reason.
      const builtin = pack ? !!pack.builtin : extensionsListed && !elsewhere;
      const locked = (button: HTMLButtonElement) => { button.setAttribute('aria-disabled', 'true'); button.title = S.builtinAlwaysOn; button.setAttribute('aria-label', `${button.getAttribute('aria-label')}: ${S.builtinAlwaysOn}`); return button; };
      if (m.status === 'active' && builtin) {
        if (canToggleVisibility) runtime.push(m.visible === false
          ? slot('visibility', iconButton('eye-off', S.showToAgent, '', () => void changeWorld(m, 'visibility', true)))
          : slot('visibility', locked(iconButton('eye', S.hideFromAgent, 'iobtn-visible', () => {}))));
        if (canActivate) runtime.push(slot('power', locked(iconButton('power', S.deactivateWorld, 'iobtn-power is-on', () => {}))));
      } else if (m.status === 'active') {
        if (canToggleVisibility) runtime.push(slot('visibility', iconButton(m.visible === false ? 'eye-off' : 'eye', m.visible === false ? S.showToAgent : S.hideFromAgent, m.visible === false ? '' : 'iobtn-visible', () => void changeWorld(m, 'visibility', m.visible === false))));
        if (canActivate) runtime.push(slot('power', iconButton('power', S.deactivateWorld, 'iobtn-power is-on', () => void changeWorld(m, 'activation', false))));
      } else if (canActivate) runtime.push(slot('power', iconButton('power', S.activateWorld, 'iobtn-power', () => void changeWorld(m, 'activation', true))));
      if (changingWorlds.has(m.id)) for (const button of runtime) button.disabled = true;
      actions.append(...runtime);
    }
    // The controls keep their order and pack to the right, so a missing one leaves no gap at the row's end.
    const placed = [...actions.querySelectorAll<HTMLButtonElement>('button')].sort((x, y) => ACTION_SLOTS.indexOf(x.dataset.slot as ActionSlot) - ACTION_SLOTS.indexOf(y.dataset.slot as ActionSlot));
    placed.forEach((button, index) => { button.style.setProperty('--slot', String(ACTION_SLOTS.length - placed.length + index + 1)); });
    // A click on the row, outside its controls, opens the World's configuration page.
    if (m) {
      row.classList.add('is-configurable');
      row.dataset.world = m.id;
      // A state or a device mark that has a hint is only read.
      row.addEventListener('click', event => { if (!(event.target as Element).closest('button, a, .world-state[tabindex], .world-place')) configure(m.id); }, { signal });
    }
    // Why it failed to load, could not read its prompt or is out of reach is the hint on its state.
    const why = m?.envPromptError || (failed ? m?.reason || pack?.reason || S.missingReasonDefault : offline ? S.offlineNote(device!) : '');
    const stateNode = ui.h('span', 'world-state', state);
    if (why) { stateNode.title = why; stateNode.tabIndex = 0; stateNode.setAttribute('role', 'note'); stateNode.setAttribute('aria-label', named(state, why)); }
    if (m?.envPromptError) stateNode.classList.add('is-warned');
    row.append(identity, stateNode, signals, actions);
    return row;
  }
  /** The state column fits the widest state shown, so every row keeps the same columns. */
  let fitStates: (() => void) | undefined;
  function fitStateColumn(): void {
    if (fitStates) { fitStates(); return; }
    if (!workspace.isConnected) return;
    fitStates = fitColumn(workspace, '--world-state-width', () => {
      const shown = new Map<string, HTMLElement>();
      for (const node of railList.querySelectorAll<HTMLElement>('.world-blade .world-state')) if (!shown.has(node.textContent ?? '')) shown.set(node.textContent ?? '', node.cloneNode(true) as HTMLElement);
      return [...shown.values()];
    });
  }
  /**
   * Reads the deployment's layout, or this window's older record when the deployment has none.
   * A layout that could not be read is never saved over: the page keeps the default order.
   */
  async function loadLayout(): Promise<void> {
    try {
      const read = await get<{ layout: WorldLayout | null }>('/api/worlds/layout', { signal });
      layout = read.layout ?? readLegacyLayout(win.localStorage); savedText = read.layout ? JSON.stringify(read.layout) : '';
      listError('layout', '');
    } catch (error) {
      if (signal.aborted) return;
      listError('layout', S.layoutLoadFailed(errText(error)));
    }
    layoutReady = true; render();
  }
  /**
   * Sends the layout when it differs from what the deployment holds, one request at a time. A save
   * outlives the page, so a drop just before leaving still lands. `undo` takes back the change this save is for and
   * says why, when it fails; without one a notification says it.
   */
  async function saveLayout(undo?: LayoutUndo): Promise<void> {
    if (undo) undos.push(undo);
    if (saving || !layout || savedText === undefined) return;
    const text = JSON.stringify(layout), mine = undos;
    undos = [];
    if (text === savedText) return;
    saving = true;
    let kept = text;
    try {
      await post('/api/worlds/layout', layout);
    } catch (error) {
      if (!signal.aborted) {
        const why = S.layoutSaveFailed(errText(error));
        if (mine.length) {
          // what changed since this was sent is still to be saved
          const sent = JSON.parse(text) as WorldLayout;
          for (const { takeBack, say } of mine) { takeBack(sent); if (layout) takeBack(layout); say(why); }
          kept = JSON.stringify(sent);
        } else ui.toast(why, 'bad');
      }
    } finally {
      // A failed save is not retried until the layout changes again.
      savedText = kept; saving = false;
    }
    void saveLayout();
  }
  function forget(name: string): void {
    const at = recent.indexOf(name); if (at >= 0) recent.splice(at, 1);
    if (layout) { forgetItem(layout, name); void saveLayout(); }
  }
  win.addEventListener(REMOVED_EVENT, event => { event.preventDefault(); forget((event as CustomEvent<string>).detail); void market?.refresh(); }, { signal });
  /**
   * Takes an item out of the deployment's layout once this page is gone. The layout is read again:
   * another page may have changed it since. A failure leaves the item in, with no page to report it on.
   */
  async function forgetStored(name: string): Promise<void> {
    try {
      const { layout: stored } = await get<{ layout: WorldLayout | null }>('/api/worlds/layout');
      if (!stored || !layoutKeys(stored).includes(name)) return;
      forgetItem(stored, name);
      await post('/api/worlds/layout', stored);
    } catch { /* No page is left to show it. */ }
  }
  const installedKeys = () => new Set(worldLibrary(worlds, extensions, recent).filter(item => item.extension?.state !== 'removed').map(item => item.key));
  /** Downloads the layout, with the installed extensions only. */
  function exportGroups() {
    if (layout && savedText !== undefined) downloadJson(doc, LAYOUT_FILE_NAME, { version: LAYOUT_VERSION, ...layoutOf(layout, installedKeys()) });
  }
  /**
   * Replaces the deployment's layout with the file's, once confirmed. Keys of extensions not installed
   * here stay in it, and their count is reported; installed extensions the file lacks go first.
   */
  async function importGroups(file: File) {
    let value: unknown;
    try { value = JSON.parse(await file.text()); } catch { outcome(menuButton, S.importNotJson); return; }
    if (signal.aborted || !await ui.confirm({ title: S.importTitle, body: S.importBody }) || signal.aborted) return;
    try {
      const out = await post<{ layout: WorldLayout }>('/api/worlds/layout', value, { signal });
      if (signal.aborted) return;
      layout = out.layout; savedText = JSON.stringify(out.layout);
      listError('layout', '');
      const installed = installedKeys();
      const missing = layoutKeys(layout).filter(key => !installed.has(key)).length;
      reorder();
      if (missing) outcome(menuButton, S.importedMissing(missing), 'ok');
    } catch (error) {
      if (!isAbort(error) && !signal.aborted) outcome(menuButton, S.importFailed(errText(error)));
    }
  }
  function render(): void {
    if (!worldsReady || !extensionsReady || !layoutReady || !linkReady || signal.aborted) return;
    // A row or group being dragged keeps the list as it is; the drop renders it again.
    if (readyList.querySelector('.is-dragging')) return;
    const items = worldLibrary(worlds, extensions, recent);
    readyList.querySelector('.placeholder')?.remove();
    lampNodes.clear(); renderRail(items); fitStateColumn();
    cart?.update(items.filter(needsRestart).map(item => ({
      name: item.extension!.name, label: item.label,
      description: item.extension!.metadata?.description ?? item.extension!.description ?? '',
      avatar: () => avatar(item),
    })));
    if (!items.length) readyList.replaceChildren(...listErrors.size ? [] : [ui.placeholder(S.noWorlds)]);
    readyGroup.hidden = !listErrors.size && !!items.length && !items.some(item => !needsRestart(item));
  }
  async function load(): Promise<void> {
    if (!ctx.capabilities.worlds) { render(); return; }
    const own = ++generation;
    try {
      const data = await get<{ worlds: WorldView[] }>('/api/worlds', { signal });
      if (signal.aborted || own !== generation) return;
      worlds = data.worlds; worldsReady = true; listError('worlds', ''); render();
    } catch (error) {
      if (!signal.aborted && own === generation) { worldsReady = true; listError('worlds', S.listLoadFailed(errText(error))); render(); }
    }
  }
  readyList.append(ui.placeholder(COMMON.loading));
  void loadLayout();
  void load();
}

export const worldsFeature: FrameworkFeature = {
  route: 'world', label: S.navLabel, icon: 'boxes', navMode: 'world-root',
  needsAny: ['worlds', 'extensions'], mount: mountWorlds,
};
