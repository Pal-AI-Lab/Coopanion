/** What the Workshop's lists and its detail page share: an item's picture, card and button, the empty list and days. */
import type { WorkshopItem } from '../../../../packages/cortico-world-coopanion/src/workshop/source.ts';
import type { WebUi } from 'cortico/web/shared/client-panel.ts';
import { hintCut } from '../../../advanced/features/extensions/storefront/shelf.ts';
import { errText } from '../../../../shared/ui/errors.ts';
import { calendarDay } from '../../../base/ui/format.ts';
import { COO_FACE_NAMES, cooFigure, icon, type ConsoleIconName } from '../../../base/ui/icons.ts';
import { S as COMMON } from '../../../base/ui/strings.ts';
import type { Shop } from './shop.ts';
import { named } from '../../../base/ui/punctuation.ts';
import { S } from './strings.ts';

export interface Kit {
  ui: WebUi;
  signal: AbortSignal;
  shop: Shop;
  /** Says beside `anchor` why what it started failed. */
  problem(anchor: Element, why: string): void;
  /** Shows an item's page. */
  open(id: string): void;
  /** Leaves the page of an item that was deleted, and has every list read again. */
  gone(): void;
  /** Lets the person import packs and calls `done` with the ids of the installed ones; false while the pet's page is not up. */
  importPacks(done: (packs: string[]) => void): boolean;
  /** Shows 全部 with this query. */
  browse(query: Record<string, string>): void;
}

/** The day of a moment on this computer's clock; this year's without the year when `short`. */
export function day(ms: number, short = false): string {
  const at = new Date(ms), two = (n: number) => String(n).padStart(2, '0');
  return calendarDay(`${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`, !short || at.getFullYear() !== new Date().getFullYear());
}

export function picture({ ui, signal }: Pick<Kit, 'ui' | 'signal'>, src: string | null, cls: string): HTMLElement {
  const box = ui.h('span', `sf-img ${cls}`);
  if (!src) { box.dataset.state = 'failed'; return box; }
  const img = ui.h('img');
  img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.referrerPolicy = 'no-referrer'; img.src = src;
  img.addEventListener('load', () => { box.dataset.state = 'loaded'; }, { signal, once: true });
  img.addEventListener('error', () => { box.dataset.state = 'failed'; }, { signal, once: true });
  box.append(img);
  return box;
}

type Act = 'subscribe' | 'downloading' | 'failed' | 'wear' | 'worn';
const MARKS: Record<Exclude<Act, 'downloading'>, ConsoleIconName> = { subscribe: 'download', failed: 'refresh', wear: 'shirt', worn: 'check' };

/**
 * The item's one round button, the extension market's: 订阅, a ring for how far the download is, 换上, a tick for 使用中,
 * and 重试 after a failure. Its hint says which, and why it failed.
 */
export function itemButton({ ui, signal, shop, problem }: Kit, item: Pick<WorkshopItem, 'id' | 'title'>): HTMLButtonElement {
  const button = ui.h('button', 'extension-get ws-act'), doc = button.ownerDocument;
  button.type = 'button';
  let shown: Act | null = null;
  const draw = () => {
    const at = shop.status.items[item.id];
    const act: Act = !at ? 'subscribe' : at.state !== 'ready' ? at.state : at.worn ? 'worn' : 'wear';
    const share = at?.state === 'downloading' && at.total ? at.done / at.total : null;
    if (act !== shown) {
      shown = button.dataset.act = act;
      if (act !== 'downloading') button.replaceChildren(icon(doc, MARKS[act]));
      button.classList.toggle('is-working', act === 'downloading');
      button.classList.toggle('is-installed', act === 'worn');
      button.classList.toggle('is-mark', act === 'worn');
    }
    if (act === 'downloading') {
      const cls = share === null ? 'spinner' : 'ws-share';
      if (!button.querySelector(`.${cls}`)) button.replaceChildren(ui.h('span', cls));
      if (share !== null) (button.firstElementChild as HTMLElement).style.setProperty('--ws-share', `${share * 100}%`);
    }
    const label = act === 'downloading' ? share === null ? S.downloading : S.downloadingShare(Math.floor(share * 100)) : act === 'failed' ? COMMON.retry : S[act];
    button.title = act === 'failed' && at?.problem ? `${label}\n${at.problem}` : label;
    button.setAttribute('aria-label', named(label, item.title));
    button.disabled = act === 'downloading';
  };
  button.addEventListener('click', () => {
    if (shown === 'downloading' || shown === 'worn') return;
    button.disabled = true;
    shop.act(shown === 'wear' ? 'wear' : 'subscribe', { id: item.id }).catch((err) => problem(button, errText(err))).finally(draw);
  }, { signal });
  shop.follow(button, draw);
  return button;
}

/** A card: a picture, a name, `note` and `buttons`; the rest of it does `go`. */
export function tile(kit: Pick<Kit, 'ui' | 'signal'>, item: Pick<WorkshopItem, 'title' | 'preview'>, note: string, go: () => void, ...buttons: HTMLElement[]): HTMLElement {
  const { ui, signal } = kit;
  const card = ui.h('article', 'sf-tile ws-card');
  const open = ui.h('button', 'card-open sf-tile-open');
  open.type = 'button';
  open.setAttribute('aria-label', item.title);
  open.addEventListener('click', go, { signal });
  const foot = ui.h('div', 'sf-tile-foot'), text = ui.h('span', 'sf-lockup-text');
  const name = ui.h('span', 'sf-lockup-name', item.title), sub = ui.h('span', 'sf-lockup-sub', note);
  text.append(name, sub);
  foot.append(text, ...buttons);
  card.append(picture(kit, item.preview, 'sf-tile-img'), open, foot);
  hintCut(signal, open, name, sub);
  return card;
}

/** An item in a list; the card opens its page. */
export function itemCard(kit: Kit, item: WorkshopItem, note = S.subscribers(kit.ui.fmt.count(item.subscribers))): HTMLElement {
  const card = tile(kit, item, note, () => kit.open(item.id), itemButton(kit, item));
  card.dataset.name = item.id;
  return card;
}

/** An item in a ranking: its place, picture and name in one row. */
export function itemRow(kit: Kit, item: WorkshopItem, rank: number): HTMLElement {
  const { ui, signal } = kit;
  const row = ui.h('div', 'sf-lockup');
  row.dataset.rank = String(rank);
  const main = ui.h('button', 'sf-lockup-main'), text = ui.h('span', 'sf-lockup-text');
  main.type = 'button';
  main.addEventListener('click', () => kit.open(item.id), { signal });
  text.append(ui.h('span', 'sf-lockup-name', item.title), ui.h('span', 'sf-lockup-sub', S.subscribers(ui.fmt.count(item.subscribers))));
  main.append(ui.h('span', 'sf-lockup-rank', String(rank)), picture(kit, item.preview, 'ws-row-img'), text);
  row.append(main, itemButton(kit, item));
  return row;
}

/** Nothing to show: Coo, what is the case (or a line for each of its faces), and what can be done about it. */
export function nothing({ ui }: Pick<Kit, 'ui'>, line: string | readonly string[], ...more: HTMLElement[]): HTMLElement {
  const box = ui.h('div', 'extension-empty-coo ws-none'), face = Math.floor(Math.random() * COO_FACE_NAMES.length);
  box.append(cooFigure(box.ownerDocument, COO_FACE_NAMES[face]), ui.h('p', null, typeof line === 'string' ? line : line[face]), ...more);
  return box;
}

/** Grey cards while a list is on its way. */
export const cardBones = ({ ui }: Pick<Kit, 'ui'>, n: number): HTMLElement[] => Array.from({ length: n }, () => ui.h('span', 'sf-bone ws-bone'));
