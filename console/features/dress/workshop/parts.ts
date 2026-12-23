/** What the Workshop's lists and its detail page share: an item's picture, card and button, the empty list, and numbers in words. */
import type { WorkshopItem } from '../../../../packages/cortico-world-desktop-pet/src/workshop/source.ts';
import type { WebUi } from 'cortico/web/shared/client-panel.ts';
import { hintCut } from '../../../advanced/features/extensions/storefront/shelf.ts';
import { LANGUAGE } from '../../../base/language.ts';
import { COO_FACE_NAMES, cooFigure, icon, type ConsoleIconName } from '../../../base/ui/icons.ts';
import { progressRing, ringShare } from '../../../base/ui/ring.ts';
import { S as COMMON } from '../../../base/ui/strings.ts';
import type { Shop } from './shop.ts';
import { S } from './strings.ts';

export interface Kit {
  ui: WebUi;
  signal: AbortSignal;
  shop: Shop;
  /** Shows an item's page. */
  open(id: string): void;
  /** Shows 全部 with this query. */
  browse(query: Record<string, string>): void;
}

const count = new Intl.NumberFormat(LANGUAGE, { notation: 'compact', maximumFractionDigits: 1 });
export const number = (n: number): string => count.format(n);
export const date = (ms: number): string => new Date(ms).toLocaleDateString(LANGUAGE, { year: 'numeric', month: 'short', day: 'numeric' });
/** For a card, which has little room: this year's days go without the year. */
export const shortDate = (ms: number): string => new Date(ms).toLocaleDateString(LANGUAGE, { ...new Date(ms).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }, month: 'short', day: 'numeric' });
export const size = (bytes: number): string => bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${Math.round(bytes / 1048576)} MB`;
/** What went wrong as a sentence; Core puts the error's class before the World's. */
export const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err)).replace(/^Error: /, '');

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
export function itemButton({ ui, signal, shop }: Kit, item: Pick<WorkshopItem, 'id' | 'title'>): HTMLButtonElement {
  const button = ui.h('button', 'extension-get ws-act'), doc = button.ownerDocument;
  button.type = 'button';
  let shown: Act | null = null;
  const draw = () => {
    const at = shop.status.items[item.id];
    const act: Act = !at ? 'subscribe' : at.state !== 'ready' ? at.state : at.worn ? 'worn' : 'wear';
    const share = at?.state === 'downloading' && at.total ? at.done / at.total : null;
    if (act !== shown) {
      shown = button.dataset.act = act;
      button.replaceChildren(act === 'downloading' ? progressRing(doc) : icon(doc, MARKS[act]));
      button.classList.toggle('is-working', act === 'downloading');
      button.classList.toggle('is-installed', act === 'worn');
      button.classList.toggle('is-mark', act === 'worn');
    }
    if (act === 'downloading') ringShare(button.querySelector('svg')!, share);
    const label = act === 'downloading' ? share === null ? S.downloading : S.downloadingShare(Math.floor(share * 100)) : act === 'failed' ? COMMON.retry : S[act];
    button.title = act === 'failed' && at?.problem ? `${label}\n${at.problem}` : label;
    button.setAttribute('aria-label', `${label} · ${item.title}`);
    button.disabled = act === 'downloading';
  };
  button.addEventListener('click', () => {
    if (shown === 'downloading' || shown === 'worn') return;
    button.disabled = true;
    shop.act(shown === 'wear' ? 'wear' : 'subscribe', { id: item.id }).catch((err) => { if (!signal.aborted) ui.toast(messageOf(err), 'bad'); }).finally(draw);
  }, { signal });
  shop.follow(button, draw);
  return button;
}

/** An item in a list: its picture, name and `note`; the whole card opens its page. */
export function itemCard(kit: Kit, item: WorkshopItem, note = S.subscribers(number(item.subscribers))): HTMLElement {
  const { ui, signal } = kit;
  const card = ui.h('article', 'sf-tile ws-card');
  card.dataset.name = item.id;
  const open = ui.h('button', 'sf-tile-open');
  open.type = 'button';
  open.setAttribute('aria-label', item.title);
  open.addEventListener('click', () => kit.open(item.id), { signal });
  const foot = ui.h('div', 'sf-tile-foot'), text = ui.h('span', 'sf-lockup-text');
  const name = ui.h('span', 'sf-lockup-name', item.title), sub = ui.h('span', 'sf-lockup-sub', note);
  text.append(name, sub);
  foot.append(text, itemButton(kit, item));
  card.append(picture(kit, item.preview, 'sf-tile-img'), open, foot);
  hintCut(signal, open, name, sub);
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
  text.append(ui.h('span', 'sf-lockup-name', item.title), ui.h('span', 'sf-lockup-sub', S.subscribers(number(item.subscribers))));
  main.append(ui.h('span', 'sf-lockup-rank', String(rank)), picture(kit, item.preview, 'ws-row-img'), text);
  row.append(main, itemButton(kit, item));
  return row;
}

/** Nothing to show: Coo, what is the case, and what can be done about it. */
export function nothing({ ui }: Pick<Kit, 'ui'>, line: string, ...more: HTMLElement[]): HTMLElement {
  const box = ui.h('div', 'extension-empty-coo');
  box.append(cooFigure(box.ownerDocument, COO_FACE_NAMES[Math.floor(Math.random() * COO_FACE_NAMES.length)]), ui.h('p', null, line), ...more);
  return box;
}

/** Grey cards while a list is on its way. */
export const cardBones = ({ ui }: Pick<Kit, 'ui'>, n: number): HTMLElement[] => Array.from({ length: n }, () => ui.h('span', 'sf-bone ws-bone'));
