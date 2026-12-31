/**
 * 「其他设备」, a section of the 「习惯」 page (features/pet): whether a phone or another computer may connect to this Core
 * (Cortico Link), the pairing code to give it, and the devices paired so far. Core listens for other devices only while
 * the switch is on. The page leaves the section out when Core has no `link` capability.
 *
 * A code is good for one device and a few minutes. Core decides when it is over, so the card closes when the state read
 * every few seconds (base/link.ts) no longer has a code; the countdown is this window's clock and only shown. Core does
 * not give a code twice, so the card is only in the window that made the code.
 */
import { get, post } from '../../base/api.ts';
import { deviceName, watchLink, type LinkHubView, type LinkStateView } from '../../base/link.ts';
import { fold, measureReflow, motionLevel, resize } from '../../base/motion.ts';
import type { PageContext } from '../../base/page.ts';
import { confirm } from '../../base/ui/overlay.ts';
import { actionProblem } from '../../base/ui/problem.ts';
import { joined } from '../../base/ui/punctuation.ts';
import { qrCode } from '../../base/ui/qr.ts';
import { cssMs } from 'cortico-world-coopanion/web/motion-frames.js';
import { S } from './strings.ts';

/** `POST /api/link/code`; `uri` is null when there is no address to put in it. */
interface PairingCodeView { code: string; expiresAt: string; addresses: string[]; uri: string | null }
interface DeviceRow { el: HTMLElement; paint(hub: LinkHubView): void }
/** One row of the 「习惯」 page: the label column, the setting, what it means under it. */
type Row = (label: string, control: HTMLElement, hint?: readonly string[]) => HTMLElement;

const errText = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const nameOf = (hub: LinkHubView): string => deviceName({ id: hub.id, device: hub.device, app: hub.app.name });

export function devicesSection(ctx: PageContext, row: Row): { el: HTMLElement } {
  const { ui, signal, lifecycle } = ctx;
  const doc = ctx.root.ownerDocument;
  const problem = actionProblem(ui, doc, signal);
  const locale = doc.documentElement.lang || undefined;

  const sheet = ui.sheet({ title: S.title });
  const toggle = ui.checkbox(S.allow, { onChange: (on) => void setEnabled(on) });
  toggle.input.disabled = true;
  const allowRow = row(S.allowLabel, toggle.el, [S.allowHint, S.networkHint]);
  /** Why no device can connect, or why the state could not be read; under the switch's hints. */
  const trouble = ui.h('p', 'home-note bad');
  trouble.setAttribute('role', 'alert');
  trouble.hidden = true;
  allowRow.querySelector('.setting-control')!.append(trouble);

  const create = ui.button(S.create, { onClick: () => void createCode(create) });
  const ended = ui.h('span', 'device-ended');
  ended.setAttribute('role', 'status');
  const createRow = ui.h('div', 'device-create');
  createRow.append(create, ended);
  const card = ui.h('div', 'device-card');
  card.tabIndex = -1;
  card.hidden = true;
  const countdown = ui.h('span', 'device-countdown');
  const pairBox = ui.h('div', 'device-pair');
  pairBox.append(createRow, card);

  const list = ui.h('div', 'device-list');
  const none = ui.h('p', 'device-none', S.none);

  /** What only means something while other devices may connect. */
  const opened = ui.h('div');
  opened.hidden = true;
  opened.append(row(S.add, pairBox), row(S.paired, list));
  sheet.body.append(allowRow, opened);

  let state: LinkStateView | null = null;
  /** The code on the card, and the devices that were paired before it was made. */
  let pairing: { expiresAtMs: number; known: ReadonlySet<string> } | null = null;
  let switching = false;
  const rows = new Map<string, DeviceRow>();
  /** World names by id; the link state has ids only. */
  const labels = new Map<string, string>();

  const link = watchLink(doc, lifecycle, {
    wanted: () => !switching,
    onState: render,
    onError: (err) => setTrouble(S.loadFailed(errText(err))),
  });
  lifecycle.interval(paintCountdown, 1000);
  void link.refresh();

  function setTrouble(text: string): void {
    trouble.textContent = text;
    trouble.hidden = !text;
  }

  function render(next: LinkStateView): void {
    const before = state;
    state = next;
    toggle.input.disabled = false;
    toggle.setChecked(next.enabled);
    if (!before) opened.hidden = !next.enabled;
    else if (before.enabled !== next.enabled) fold(opened, next.enabled, { duration: cssMs(opened, '--motion-base', 200) });
    setTrouble(next.enabled && !next.listening ? S.portClosed(next.port) : '');
    create.disabled = !next.listening;
    if (pairing && !next.pairing) {
      const added = next.hubs.find((hub) => !pairing!.known.has(hub.id));
      closeCard();
      if (added) ui.toast(S.pairDone(nameOf(added)), 'ok');
      else if (next.enabled) ended.textContent = S.pairEnded;
    }
    paintDevices(next.hubs, !!before);
    void readLabels(next.hubs.flatMap((hub) => hub.worlds));
    // a World that a device brought in, or took with it, has its own page in the rail
    const ids = (from: LinkStateView) => from.worlds.map((world) => world.id).sort().join(' ');
    if (before && ids(before) !== ids(next)) void ctx.refreshNav?.().catch(ctx.onError);
  }

  /** The rows keep their nodes, so the one under the pointer or the focus stays. With `animate`, the others make room as rows come and go. */
  function paintDevices(hubs: readonly LinkHubView[], animate: boolean): void {
    const reflow = animate ? measureReflow(list, '.device-row', (el) => el.dataset.device) : null;
    for (const id of [...rows.keys()]) if (!hubs.some((hub) => hub.id === id)) rows.delete(id);
    for (const hub of hubs) {
      const known = rows.get(hub.id);
      if (known) known.paint(hub);
      else rows.set(hub.id, deviceRow(hub));
    }
    const nodes = hubs.length ? hubs.map((hub) => rows.get(hub.id)!.el) : [none];
    if (nodes.length !== list.childElementCount || nodes.some((node, i) => list.children[i] !== node)) list.replaceChildren(...nodes);
    reflow?.play();
  }

  async function readLabels(ids: readonly string[]): Promise<void> {
    if (ids.every((id) => labels.has(id))) return;
    try {
      const { worlds } = await get<{ worlds: Array<{ id: string; label?: string }> }>('/api/worlds', { signal });
      for (const world of worlds) if (world.label) labels.set(world.id, world.label);
      if (state && !signal.aborted) for (const hub of state.hubs) rows.get(hub.id)?.paint(hub);
    } catch { /* the ids stand in for the names */ }
  }

  function deviceRow(hub: LinkHubView): DeviceRow {
    let shown = hub;
    const el = ui.h('div', 'device-row');
    el.dataset.device = hub.id;
    const name = ui.h('div', 'device-name');
    const about = ui.h('div', 'device-about');
    const gives = ui.h('div', 'device-about');
    const info = ui.h('div', 'device-info');
    info.append(name, about, gives);
    const status = ui.h('div', 'device-status');
    const remove = ui.button(S.remove, { size: 'sm', onClick: () => void removeDevice(shown, remove) });
    el.append(info, status, remove);
    const paint = (next: LinkHubView): void => {
      shown = next;
      name.textContent = nameOf(next);
      const app = [next.app.name, next.app.version].filter(Boolean).join(' ');
      about.textContent = joined(app, S.pairedOn(new Date(next.pairedAt).toLocaleDateString(locale)));
      const names = worldNames(next);
      gives.textContent = names && S.gives(names);
      gives.hidden = !names;
      status.replaceChildren(ui.pill(next.connected ? S.online : S.offline, next.connected ? 'on' : 'off'));
    };
    paint(hub);
    return { el, paint };
  }

  function worldNames(hub: LinkHubView): string {
    return new Intl.ListFormat(locale, { type: 'conjunction', style: 'narrow' }).format(hub.worlds.map((id) => labels.get(id) ?? id));
  }

  async function setEnabled(enabled: boolean): Promise<void> {
    const lock = ui.disable(toggle.input);
    switching = true;
    ended.textContent = '';
    try {
      const next = await post<LinkStateView>('/api/link/settings', { enabled }, { signal });
      link.invalidate();
      lock.dispose();
      render(next);
    } catch (err) {
      lock.dispose();
      if (signal.aborted) return;
      toggle.setChecked(!enabled);
      problem(toggle.el, S.failed(errText(err)));
    } finally {
      switching = false;
    }
  }

  async function createCode(anchor: HTMLButtonElement): Promise<void> {
    const lock = ui.disable(anchor);
    try {
      const known = new Set(state!.hubs.map((hub) => hub.id));
      const code = await post<PairingCodeView>('/api/link/code', undefined, { signal });
      // a read sent before the code was made says there is none, and would close the card
      link.invalidate();
      pairing = { expiresAtMs: Date.parse(code.expiresAt), known };
      showCard(code);
    } catch (err) {
      if (!signal.aborted) problem(anchor, S.failed(errText(err)));
    } finally {
      lock.dispose();
    }
  }

  function showCard({ code, addresses, uri }: PairingCodeView): void {
    const facts = ui.h('dl', 'device-facts');
    const fact = (label: string, ...lines: HTMLElement[]) => {
      const value = ui.h('dd');
      value.append(...lines);
      facts.append(ui.h('dt', '', label), value);
    };
    const copyable = (text: HTMLElement, value: string) => {
      const line = ui.h('div', 'device-copy');
      line.append(text, ui.copyButton(value));
      return line;
    };
    const digits = ui.h('span', 'device-code');
    digits.append(ui.h('span', '', code.slice(0, 3)), ui.h('span', '', code.slice(3)));
    fact(S.pairCode, copyable(digits, code));
    fact(S.pairAddress, ...addresses.map((address) => copyable(ui.h('code', '', address), address)),
      ...!addresses.length ? [ui.h('p', 'home-note bad', S.pairNoAddress)] : addresses.length > 1 ? [ui.h('p', 'home-note', S.pairManyAddresses)] : []);
    const again = ui.button(S.renew, { size: 'sm', onClick: () => void createCode(again) });
    const life = ui.h('div', 'device-life');
    life.append(countdown, again);
    const text = ui.h('div', 'device-card-text');
    // without an address there is nothing to scan or enter yet
    text.append(...uri ? [ui.h('p', 'device-help', S.pairHelp)] : [], facts, life, ...uri ? [ui.h('p', 'home-note', S.pairTrouble)] : []);
    resize(pairBox, () => {
      card.replaceChildren(...(uri ? [qrCode(doc, uri, S.pairQr)] : []), text);
      paintCountdown();
      card.hidden = false;
      createRow.hidden = true;
      ended.textContent = '';
    }, { duration: cssMs(pairBox, '--motion-base', 200), arriving: [card] });
    card.focus({ preventScroll: true });
    card.scrollIntoView?.({ block: 'nearest', behavior: motionLevel(doc.defaultView) === 'low' ? 'auto' : 'smooth' });
  }

  function paintCountdown(): void {
    if (!pairing) return;
    const left = Math.max(0, Math.ceil((pairing.expiresAtMs - Date.now()) / 1000));
    countdown.textContent = S.pairExpiresIn(`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`);
  }

  function closeCard(): void {
    pairing = null;
    const focused = card.contains(doc.activeElement);
    resize(pairBox, () => {
      card.hidden = true;
      card.replaceChildren();
      createRow.hidden = false;
    }, { duration: cssMs(pairBox, '--motion-base', 200), arriving: [createRow] });
    if (focused) create.focus({ preventScroll: true });
  }

  async function removeDevice(hub: LinkHubView, button: HTMLButtonElement): Promise<void> {
    if (!await confirm({ doc, host: doc.body, signal }, { title: S.removeTitle(nameOf(hub)), body: S.removeBody(worldNames(hub)), ok: S.remove, danger: true }) || signal.aborted) return;
    const lock = ui.disable(button);
    try {
      await post(`/api/link/hubs/${encodeURIComponent(hub.id)}/remove`, undefined, { signal });
    } catch (err) {
      lock.dispose();
      if (!signal.aborted) problem(button, S.failed(errText(err)));
      return;
    }
    link.invalidate();
    await link.refresh();
  }

  return { el: sheet.el };
}
