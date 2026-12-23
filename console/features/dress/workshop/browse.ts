/**
 * 全部: every item, by kind of character along the top, the other tags at the side, and a search; what is picked stands over
 * the list, as in the extension market. One tag of a group at a
 * time: Steam can be asked for either of two (`AddRequiredTagGroup`), steamworks.js cannot. The features are asked for
 * together. What is picked is in the address, so coming back finds it. The next page is read as the end of the list
 * comes into view.
 */
import type { WorkshopBrowse, WorkshopListing } from '../../../../packages/cortico-world-desktop-pet/src/workshop/api.ts';
import { WORKSHOP_PAGE, type WorkshopSort } from '../../../../packages/cortico-world-desktop-pet/src/workshop/source.ts';
import { WORKSHOP_TAGS, TAG_GROUPS, tagsIn, type TagGroup, type WorkshopTag } from '../../../../packages/cortico-world-desktop-pet/src/workshop/tags.ts';
import { edgeArrows } from '../../../advanced/features/extensions/storefront/edges.ts';
import { S as MARKET } from '../../../advanced/features/extensions/strings.ts';
import { fold, resize } from '../../../base/motion.ts';
import { keepScroll } from '../../../base/places.ts';
import { icon, type ConsoleIconName } from '../../../base/ui/icons.ts';
import { listProblem } from '../../../base/ui/problem.ts';
import { S as COMMON } from '../../../base/ui/strings.ts';
import type { Listing } from './index.ts';
import { cardBones, itemCard, messageOf, nothing, shortDate, type Kit } from './parts.ts';
import { S } from './strings.ts';

type Query = Record<string, string>;
const SIDE_GROUPS: readonly TagGroup[] = ['style', 'source', 'theme', 'feature'];
const SORTS: readonly WorkshopSort[] = ['trend', 'subscribed', 'rating', 'newest', 'updated'];
/** How long after the last key a search is asked for. */
const TYPING_MS = 350;
/** How far from the end of the list the next page is read, in pixels. */
const AHEAD = 600;

/** `go` puts a new query in the address, which comes back through `show`. */
export function browse(kit: Kit, el: HTMLElement, go: (query: Query) => void): Listing {
  const { ui, signal, shop } = kit, doc = el.ownerDocument, win = doc.defaultView!;
  let query: Query = {}, tags: WorkshopTag[] = [], sorts: string[] = [];
  const change = (next: Partial<Record<string, string | null>>) => {
    const merged = { ...query, ...next };
    go(Object.fromEntries(Object.entries(merged).filter((e): e is [string, string] => !!e[1])));
  };
  const toggle = (group: TagGroup, tag: WorkshopTag) => {
    const others = tags.filter((t) => t !== tag && (group === 'feature' || !tagsIn(group, [t]).length));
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
  let typing = 0;
  const searchNow = () => { win.clearTimeout(typing); if (search.value.trim() !== (query.text ?? '')) change({ text: search.value.trim(), sort: search.value.trim() ? 'relevance' : null }); };
  search.addEventListener('input', (e) => { win.clearTimeout(typing); if (!(e as InputEvent).isComposing) typing = win.setTimeout(searchNow, TYPING_MS); }, { signal });
  search.addEventListener('compositionend', searchNow, { signal });
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) searchNow(); }, { signal });
  const sort = ui.h('select', 'field');
  sort.setAttribute('aria-label', S.sort);
  sort.addEventListener('change', () => change({ sort: sort.value }), { signal });
  const again = tool('refresh', S.refresh, () => void refresh());
  const aside = tool('sidebar', MARKET.filterSidebar, () => {
    const open = aside.getAttribute('aria-expanded') !== 'true';
    // under this width the filters stand over the list (console/styles.css .world-catalog-body)
    fold(side, open, { axis: win.matchMedia?.('(max-width: 760px)').matches ? 'y' : 'x' });
    aside.setAttribute('aria-expanded', String(open));
  });
  aside.setAttribute('aria-expanded', 'true');
  toolbar.append(search, sort, aside, again);

  const chips = ui.h('div', 'world-catalog-categories'), bar = ui.h('div', 'extension-strip world-catalog-chipbar');
  chips.classList.add('extension-strip-list');
  chips.setAttribute('role', 'group');
  chips.setAttribute('aria-label', S.groups.character);
  bar.append(chips);
  edgeArrows(chips, bar, signal, () => chips.clientWidth * .8);
  const side = ui.h('aside', 'world-catalog-filters'), sideTags = ui.h('div');
  const standing = ui.segmented([{ value: '', label: S.everything }, { value: 'yes', label: S.isSubscribed }, { value: 'no', label: S.notSubscribed }], { onSelect: (value) => change({ subscribed: value || null }) });
  standing.el.classList.add('world-catalog-installation');
  standing.el.setAttribute('role', 'group');
  standing.el.setAttribute('aria-label', S.subscription);
  side.append(standing.el, sideTags);
  const scroller = ui.h('div', 'world-catalog-scroll');
  const chosen = ui.h('div', 'extension-active-filters'), total = ui.h('p', 'ws-total'), grid = ui.h('div', 'ws-grid'), foot = ui.h('div', 'ws-foot');
  total.setAttribute('role', 'status');
  chosen.hidden = true;
  scroller.append(chosen, total, grid, foot);
  const body = ui.h('div', 'world-catalog-body');
  body.append(side, scroller);
  el.append(bar, toolbar, body);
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
  function drawFilters(): void {
    const focused = el.contains(doc.activeElement) ? (doc.activeElement as HTMLElement).dataset.key?.split(':').at(-1) : undefined;
    const picked = tagsIn('character', tags)[0];
    chips.replaceChildren(
      press('btn', S.everything, !picked, () => { if (picked) toggle('character', picked); }),
      ...WORKSHOP_TAGS.character.map((tag) => press('btn', S.tags[tag], picked === tag, () => toggle('character', tag))),
    );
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
      ui.checkbox(S.mature, { checked: query.mature === '1', onChange: (on) => change({ mature: on ? '1' : null }) }).el,
    );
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
  let choosing = false;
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
    const was = choosing;
    choosing = items.length > 0;
    if (!choosing) { if (was) fold(chosen, false); return; }
    const row = ui.h('div', 'extension-active-row'), list = ui.h('div', 'extension-active-items');
    list.append(...items);
    if (items.length > 1) {
      const all = ui.h('button', 'sf-more', S.clear);
      all.type = 'button';
      all.addEventListener('click', () => change({ tag: null, subscribed: null }), { signal });
      list.append(all);
    }
    row.append(ui.h('span', 'extension-active-label', MARKET.activeChosen), list);
    if (was) { resize(chosen, () => chosen.replaceChildren(row)); return; }
    chosen.replaceChildren(row);
    // there from the start when the address brought it
    if (asked === null) chosen.hidden = false; else fold(chosen, true);
  }

  /** Counts the lists asked for: an answer to an earlier one is dropped. */
  let reading = 0, page = 0, pages = 1, busy = false;
  const shown = new Set<string>();
  async function read(): Promise<void> {
    if (busy || page >= pages) return;
    busy = true;
    const mine = reading, first = page === 0;
    foot.replaceChildren();
    const bones = cardBones(kit, first ? 12 : 4);
    grid.append(...bones);
    const ask: WorkshopBrowse = {
      sort: sort.value as WorkshopSort, page: page + 1, ...tags.length ? { tags } : {}, ...query.text ? { text: query.text } : {},
      ...query.mature === '1' ? { mature: true } : {}, ...query.subscribed ? { subscribed: query.subscribed === 'yes' } : {},
    };
    try {
      const got = await shop.call<WorkshopListing>('browse', ask);
      if (mine !== reading) return;
      page++;
      pages = Math.ceil(got.total / WORKSHOP_PAGE);
      // an item may move to a later page while the list is read
      const items = got.items.filter((i) => !shown.has(i.id));
      for (const i of items) shown.add(i.id);
      grid.append(...items.map((i) => itemCard(kit, i, ask.sort === 'newest' ? shortDate(i.created) : ask.sort === 'updated' ? shortDate(i.updated) : undefined)));
      // the ones left out are not in Steam's count
      total.textContent = query.subscribed === 'no' ? '' : S.total(got.total);
      if (!shown.size && page >= pages) empty();
    } catch (err) {
      if (mine !== reading || signal.aborted) return;
      foot.replaceChildren(listProblem(doc, messageOf(err), COMMON.retry, () => read()));
    } finally {
      for (const bone of bones) bone.remove();
      if (mine === reading) busy = false;
    }
    if (first) kept.restore();
    if (!foot.childElementCount) near();
  }
  function empty(): void {
    const plain = !tags.length && !query.text && !query.subscribed;
    foot.replaceChildren(plain ? nothing(kit, S.noItems) : nothing(kit, S.noMatch, ui.button(S.clear, { size: 'sm', onClick: () => { search.value = ''; change({ tag: null, text: null, subscribed: null, sort: null }); } })));
  }
  const near = () => { if (scroller.clientHeight && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < AHEAD) void read(); };
  scroller.addEventListener('scroll', near, { passive: true, signal });
  const seen = new win.ResizeObserver(near);
  seen.observe(scroller);
  signal.addEventListener('abort', () => { seen.disconnect(); win.clearTimeout(typing); }, { once: true });

  async function restart(): Promise<void> {
    reading++; page = 0; pages = 1; busy = false;
    shown.clear();
    grid.replaceChildren();
    total.textContent = '';
    await read();
  }
  async function refresh(): Promise<void> {
    if (again.classList.contains('is-spinning')) return;
    again.classList.add('is-spinning');
    await shop.call('refresh').catch(() => null);
    await restart();
    // the turn is finished before it stops
    const still = () => again.classList.remove('is-spinning');
    if (again.querySelector('.icon')?.getAnimations?.().length) again.addEventListener('animationiteration', still, { once: true, signal }); else still();
  }
  return {
    show(next) {
      const { section: _, item: __, publish: ___, ...own } = next;
      const key = JSON.stringify(own);
      if (key === asked) return;
      query = own;
      const named = (own.tag ?? '').split(',');
      tags = TAG_GROUPS.flatMap((g) => tagsIn(g, named).slice(0, g === 'feature' ? undefined : 1));
      drawFilters();
      if (asked !== null) scroller.scrollTop = 0;
      asked = key;
      void restart();
    },
  };
}
