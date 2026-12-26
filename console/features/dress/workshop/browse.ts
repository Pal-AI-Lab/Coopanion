/**
 * 全部: every item, by kind of character along the top, the other tags at the side, and a search; what is picked stands over
 * the list and pages below it, as in the extension market. One kind of character at a time; of the other groups any of the
 * tags picked will do, and the features are asked for together.
 * What is picked and the page are in the address, so coming back finds them.
 */
import type { WorkshopBrowse, WorkshopListing } from '../../../../packages/cortico-world-desktop-pet/src/workshop/api.ts';
import type { WorkshopSort } from '../../../../packages/cortico-world-desktop-pet/src/workshop/source.ts';
import { WORKSHOP_TAGS, TAG_GROUPS, tagsIn, type TagGroup, type WorkshopTag } from '../../../../packages/cortico-world-desktop-pet/src/workshop/tags.ts';
import { edgeArrows, revealChip, STRIP_FADE } from '../../../advanced/features/extensions/storefront/edges.ts';
import { wheelToList } from '../../../advanced/features/extensions/catalog-wheel.ts';
import { S as MARKET } from '../../../advanced/features/extensions/strings.ts';
import { pageStep } from '../../../../shared/ui/page-step.ts';
import { fold, foldTo, resize } from '../../../base/motion.ts';
import { createMemo } from '../../../base/memo.ts';
import { keepScroll } from '../../../base/places.ts';
import { atWidth } from '../../../base/ui/fit-row.ts';
import { icon, type ConsoleIconName } from '../../../base/ui/icons.ts';
import { readFeedback } from '../../../base/ui/problem.ts';
import { S as COMMON } from '../../../base/ui/strings.ts';
import type { Listing } from './index.ts';
import { cardBones, day, itemCard, nothing, type Kit } from './parts.ts';
import { S } from './strings.ts';

type Query = Record<string, string>;
const SIDE_GROUPS: readonly TagGroup[] = ['style', 'source', 'theme', 'feature'];
const SORTS: readonly WorkshopSort[] = ['trend', 'subscribed', 'rating', 'newest', 'updated'];
/** How long after the last key a search is asked for. */
const TYPING_MS = 350;
/** How many items a page shows, the extension market's choices; the one picked is kept. */
const SIZES = [10, 20, 30, 50], SIZE = 30;
const memo = createMemo('coopanion.workshop.');
const pageSize = () => { const kept = memo.get('size', SIZE); return SIZES.includes(kept) ? kept : SIZE; };
/** What 清除筛选 leaves of the query: only whether mature items show. */
const NOTHING = { tag: null, text: null, subscribed: null, sort: null };

/** `go` puts a new query in the address, which comes back through `show`. */
export function browse(kit: Kit, el: HTMLElement, go: (query: Query) => void): Listing {
  const { ui, signal, shop } = kit, doc = el.ownerDocument, win = doc.defaultView!;
  let query: Query = {}, tags: WorkshopTag[] = [], sorts: string[] = [];
  /** Another choice starts at its first page. */
  const change = (next: Partial<Record<string, string | null>>) => {
    const merged: Record<string, string | null | undefined> = { ...query, page: null, ...typed(), ...next };
    go(Object.fromEntries(Object.entries(merged).filter((e): e is [string, string] => !!e[1])));
  };
  const toggle = (group: TagGroup, tag: WorkshopTag) => {
    const others = tags.filter((t) => t !== tag && (group !== 'character' || !tagsIn(group, [t]).length));
    change({ tag: [...others, ...tags.includes(tag) ? [] : [tag]].join(',') });
  };

  const toolbar = ui.h('div', 'rowbar extension-toolbar');
  const tool = (mark: ConsoleIconName, label: string, run: () => void) => {
    const b = ui.h('button', 'world-catalog-toggle');
    b.type = 'button'; b.title = label; b.setAttribute('aria-label', label);
    b.append(icon(doc, mark));
    b.addEventListener('click', run, { signal });
    return b;
  };
  const search = ui.input({ type: 'search', placeholder: S.search });
  search.setAttribute('aria-label', S.search);
  /** Running while what stands in the field was not asked for yet; 0 otherwise. */
  let typing = 0;
  const settle = () => { win.clearTimeout(typing); typing = 0; };
  /** What the field asks for that the address does not: a search begins with the closest matches, and keeps the order picked since. */
  const words = (): Partial<Record<string, string | null>> => { const text = search.value.trim(); return text === (query.text ?? '') ? {} : { text, ...query.text ? {} : { sort: null } }; };
  /** Those words, when another choice comes before their time is up. */
  const typed = () => { if (!typing) return {}; settle(); return words(); };
  const searchNow = () => { settle(); const next = words(); if ('text' in next) change(next); };
  search.addEventListener('input', (e) => { settle(); if (!(e as InputEvent).isComposing) typing = win.setTimeout(searchNow, TYPING_MS); }, { signal });
  search.addEventListener('compositionend', searchNow, { signal });
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) searchNow(); }, { signal });
  const sort = ui.h('select', 'field');
  sort.setAttribute('aria-label', S.sort);
  sort.addEventListener('change', () => change({ sort: sort.value }), { signal });
  const clear = tool('close', MARKET.clearFilters, () => { search.value = ''; change(NOTHING); });
  clear.classList.add('extension-clear');
  const hideMature = tool('warning', S.hideMature, () => change({ mature: query.mature === '1' ? null : '1' }));
  const again = tool('refresh', S.refresh, () => void refresh());
  const size = ui.h('label', 'extension-size');
  size.append(ui.h('span', null, COMMON.perPage), ui.select({ value: String(pageSize()), options: SIZES.map((n) => ({ value: String(n), label: String(n) })), onChange: (n) => {
    memo.set('size', Number(n));
    if (query.page) change({}); else void read(true);
  } }));
  // beside the list the filters stand as they were left; over it, where the page is narrow (console/styles.css .is-narrow), folded
  const folded = () => memo.get('filtersFolded', false);
  const narrow = atWidth(el.closest<HTMLElement>('.dress-workshop') ?? el, signal, 720, () => layFilters());
  const layFilters = () => {
    body.classList.toggle('is-narrow', narrow());
    side.hidden = narrow() || folded();
    aside.setAttribute('aria-expanded', String(!side.hidden));
  };
  const aside = tool('sidebar', MARKET.filterSidebar, () => {
    const open = side.hidden;
    if (!narrow()) memo.set('filtersFolded', !open);
    fold(side, open, { axis: narrow() ? 'y' : 'x' });
    aside.setAttribute('aria-expanded', String(open));
  });
  const field = ui.h('div', 'world-catalog-query'), actions = ui.h('div', 'world-catalog-actions'), buttons = ui.h('div', 'world-catalog-buttons');
  field.append(search);
  buttons.append(aside, clear, hideMature, again);
  actions.append(sort, size, buttons);
  toolbar.append(field, actions);

  const chips = ui.h('div', 'world-catalog-categories'), bar = ui.h('div', 'extension-strip world-catalog-chipbar');
  chips.classList.add('extension-strip-list');
  chips.setAttribute('role', 'group');
  chips.setAttribute('aria-label', S.groups.character);
  bar.append(chips);
  edgeArrows(chips, bar, signal, STRIP_FADE);
  const side = ui.h('aside', 'world-catalog-filters'), sideTags = ui.h('div');
  const standing = ui.segmented([{ value: '', label: S.everything }, { value: 'yes', label: S.isSubscribed }, { value: 'no', label: S.notSubscribed }], { onSelect: (value) => change({ subscribed: value || null }) });
  standing.el.classList.add('world-catalog-installation');
  standing.el.setAttribute('role', 'group');
  standing.el.setAttribute('aria-label', S.subscription);
  side.append(standing.el, sideTags);
  const scroller = ui.h('div', 'world-catalog-scroll');
  const chosen = ui.h('div', 'extension-active-filters'), grid = ui.h('div', 'ws-grid'), none = ui.h('div'), foot = ui.rowbar();
  foot.classList.add('extension-pager');
  const reading = readFeedback(doc, { signal, retry: () => read() });
  scroller.append(chosen, reading.el, grid, none, foot);
  const body = ui.h('div', 'world-catalog-body');
  body.append(side, scroller);
  el.append(bar, toolbar, body);
  layFilters();
  wheelToList(el, scroller, signal);
  const kept = keepScroll(scroller, 'workshop:all', signal, { within: el });

  const press = (cls: string, label: string, on: boolean, run: () => void) => {
    const b = ui.h('button', cls);
    b.type = 'button'; b.dataset.key = `${cls}:${label}`;
    b.setAttribute('aria-pressed', String(on));
    b.addEventListener('click', run, { signal });
    b.append(ui.h('span', cls === 'btn' ? null : 'extension-tag-name', label));
    return b;
  };
  const filter = (label: string, on: boolean, run: () => void) => press(on ? 'extension-tag is-active' : 'extension-tag', label, on, run);
  /** The kind of character whose chip was last brought into view: another one is, the row is otherwise left where it was dragged. */
  let seen: string | undefined;
  function drawFilters(): void {
    const focused = el.contains(doc.activeElement) ? (doc.activeElement as HTMLElement).dataset.key?.split(':').at(-1) : undefined;
    const picked = tagsIn('character', tags)[0];
    chips.replaceChildren(
      press('btn', S.everything, !picked, () => { if (picked) toggle('character', picked); }),
      ...WORKSHOP_TAGS.character.map((tag) => press('btn', S.tags[tag], picked === tag, () => toggle('character', tag))),
    );
    if (picked !== seen && revealChip(chips, chips.querySelector<HTMLElement>('[aria-pressed=true]')!)) seen = picked;
    const group = (title: string, buttons: HTMLElement[]) => {
      const box = ui.h('div', 'extension-tagbar'), row = ui.h('div', 'extension-tag-row');
      box.setAttribute('role', 'group'); box.setAttribute('aria-label', title);
      row.append(...buttons);
      box.append(ui.h('span', 'extension-tagbar-label', title), row);
      return box;
    };
    standing.setValue(query.subscribed ?? '');
    sideTags.replaceChildren(
      ...SIDE_GROUPS.map((g) => group(S.groups[g], WORKSHOP_TAGS[g].map((tag) => filter(S.tags[tag], tags.includes(tag), () => toggle(g, tag))))),
    );
    hideMature.classList.toggle('is-open', query.mature !== '1');
    hideMature.setAttribute('aria-pressed', String(query.mature !== '1'));
    drawChosen();
    if (focused) [...el.querySelectorAll<HTMLElement>('[data-key]')].find((b) => b.dataset.key!.endsWith(`:${focused}`))?.focus({ preventScroll: true });
    const wanted = [...query.text ? ['relevance'] : [], ...SORTS];
    if (wanted.join() !== sorts.join()) {
      sorts = wanted;
      sort.replaceChildren(...wanted.map((value) => { const o = ui.h('option', null, S.sorts[value as WorkshopSort]); o.value = value; return o; }));
    }
    sort.value = wanted.includes(query.sort ?? '') ? query.sort! : wanted[0]!;
    if (doc.activeElement !== search) search.value = query.text ?? '';
  }

  /** The query last shown, null before the first. */
  let asked: string | null = null;
  /** What is picked, each with a cross that drops it; the row opens with the first and closes with the last. */
  function drawChosen(): void {
    const item = (label: string, drop: () => void) => {
      const b = ui.h('button', 'extension-active-item');
      b.type = 'button';
      b.setAttribute('aria-label', MARKET.removeFilter(label));
      b.append(ui.h('span', null, label), icon(doc, 'close'));
      b.addEventListener('click', drop, { signal });
      return b;
    };
    const items = [
      ...query.subscribed ? [item(query.subscribed === 'yes' ? S.isSubscribed : S.notSubscribed, () => change({ subscribed: null }))] : [],
      ...tags.map((tag) => item(S.tags[tag], () => toggle(TAG_GROUPS.find((g) => tagsIn(g, [tag]).length)!, tag))),
    ];
    clear.disabled = !items.length && !query.text;
    clear.title = clear.disabled ? MARKET.noFilters : MARKET.clearFilters;
    // closing, it keeps what it had until it has folded
    if (!items.length) { foldTo(chosen, false); return; }
    const row = ui.h('div', 'extension-active-row'), list = ui.h('div', 'extension-active-items');
    list.append(...items);
    row.append(ui.h('span', 'extension-active-label', MARKET.activeChosen), list);
    resize(chosen, () => chosen.replaceChildren(row));
    foldTo(chosen, true);
  }

  /** Counts the lists asked for: an answer to an earlier one is dropped. */
  let reads = 0;
  /** `fresh`: another list than the one shown, whose cards go at once. */
  async function read(fresh = false): Promise<void> {
    const mine = ++reads, page = Math.max(1, Math.trunc(Number(query.page)) || 1);
    if (fresh || !grid.childElementCount) { grid.replaceChildren(...cardBones(kit, 12)); none.replaceChildren(); foot.replaceChildren(); }
    const ask: WorkshopBrowse = {
      sort: sort.value as WorkshopSort, page, size: pageSize(), ...tags.length ? { tags } : {}, ...query.text ? { text: query.text } : {},
      ...query.mature === '1' ? { mature: true } : {}, ...query.subscribed ? { subscribed: query.subscribed === 'yes' } : {},
    };
    try {
      const { items, total } = await shop.call<WorkshopListing>('browse', ask);
      if (mine !== reads || signal.aborted) return;
      const last = Math.max(1, Math.ceil(total / ask.size!));
      // an address from when there were more
      // and read again on coming back when the section was left meanwhile
      if (page > last) { asked = null; change({ page: last === 1 ? null : String(last) }); return; }
      reading.ok();
      grid.replaceChildren(...items.map((i) => itemCard(kit, i, ask.sort === 'newest' ? day(i.created, true) : ask.sort === 'updated' ? day(i.updated, true) : undefined)));
      none.replaceChildren(...items.length ? [] : [empty()]);
      drawPages(page, last, items.length, total);
      kept.restore();
    } catch (err) {
      if (mine !== reads || !reading.failed(err)) return;
      if (grid.querySelector('.ws-bone')) grid.replaceChildren();
    }
  }
  function empty(): HTMLElement {
    const plain = !tags.length && !query.text && !query.subscribed;
    return plain ? nothing(kit, S.noItems) : nothing(kit, MARKET.noHitLines);
  }
  function drawPages(page: number, last: number, here: number, total: number): void {
    const from = (page - 1) * pageSize();
    // the ones left out are not in Steam's count
    const parts: HTMLElement[] = [ui.h('span', 'muted', here && query.subscribed !== 'no' ? MARKET.shown(from + 1, from + here, total) : ''), ui.h('span', 'grow')];
    if (last > 1) {
      const to = (n: number) => change({ page: n === 1 ? null : String(n) });
      const prev = pageStep(ui.button(COMMON.prevPage, { onClick: () => to(page - 1) }), 'prev'), next = pageStep(ui.button(COMMON.nextPage, { onClick: () => to(page + 1) }), 'next');
      prev.disabled = page === 1;
      next.disabled = page === last;
      parts.push(prev, ui.h('span', 'page-of', MARKET.pageOf(page, last)), next);
    }
    foot.replaceChildren(...parts);
  }
  signal.addEventListener('abort', settle, { once: true });

  async function refresh(): Promise<void> {
    if (again.classList.contains('is-spinning')) return;
    again.classList.add('is-spinning');
    await shop.call('refresh').catch(() => null);
    await read();
    // the turn is finished before it stops
    const still = () => again.classList.remove('is-spinning');
    if (again.querySelector('.icon')?.getAnimations?.().length) again.addEventListener('animationiteration', still, { once: true, signal }); else still();
  }
  return {
    show(next, entered, again) {
      const { section: _, item: __, ...own } = next;
      const key = JSON.stringify(own);
      if (key === asked && !again) {
        // typed just before the section was left
        if (entered) search.value = query.text ?? '';
        return;
      }
      query = own;
      const named = (own.tag ?? '').split(',');
      tags = TAG_GROUPS.flatMap((g) => tagsIn(g, named).slice(0, g === 'character' ? 1 : undefined));
      drawFilters();
      if (asked !== null && key !== asked) scroller.scrollTop = 0;
      asked = key;
      void read(true);
    },
  };
}
