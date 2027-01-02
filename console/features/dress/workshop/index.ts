/**
 * 创意工坊: 发现 (discover.ts), 全部 (browse.ts) and 我发布的 (published.ts), with an item's page (detail.ts) and the publishing
 * form (publish.ts) as sheets over them. Which one shows is in the address after `#/dress/workshop`: `section`,
 * the query of 全部, `item` (its id), `publish` (a new item from the pack of that id, or from one chosen in the form when empty)
 * and `update` (the id of the person's own item to update). Without a connection to Steam, what is missing for one shows in place
 * of all of it (account.ts); the address and a form being filled in stay as they are.
 */
import { pageSheet } from '../../../advanced/features/extensions/storefront/sheet.ts';
import type { PageContext } from '../../../base/page.ts';
import { icon, type ConsoleIconName } from '../../../base/ui/icons.ts';
import type { PageTabs } from '../../../base/ui/page-tabs.ts';
import { actionProblem } from '../../../base/ui/problem.ts';
import { accountButton, gate } from './account.ts';
import { browse } from './browse.ts';
import { detail } from './detail.ts';
import { discover } from './discover.ts';
import type { Kit } from './parts.ts';
import { publishForm, type PublishGoal } from './publish.ts';
import { published } from './published.ts';
import { createShop } from './shop.ts';
import { S } from './strings.ts';

type Section = 'discover' | 'all' | 'mine';
const SECTIONS: ReadonlyArray<{ id: Section; icon: ConsoleIconName }> = [{ id: 'discover', icon: 'compass' }, { id: 'all', icon: 'grid' }, { id: 'mine', icon: 'shirt' }];

/**
 * One section; `show` is called each time the address changes while it is in front, `entered` when it just came there,
 * `again` when what it read before may be another account's, have failed for want of a connection or hold an item deleted since.
 */
export interface Listing { show(query: Record<string, string>, entered: boolean, again: boolean): void }
export interface WorkshopView {
  /** The address's query, or null while the other tab shows. */
  show(query: Record<string, string> | null): void;
}

export function mountWorkshop(ctx: Pick<PageContext, 'ui' | 'signal' | 'lifecycle' | 'router'>, box: HTMLElement, tabs: PageTabs, importPacks: Kit['importPacks']): WorkshopView {
  const { ui, signal, router } = ctx, doc = box.ownerDocument;
  const shop = createShop(ctx.lifecycle);
  const go = (query: Record<string, string>) => router.navigate(['dress', 'workshop'], query);
  /** The address without the sheet over the section, and that sheet alone. */
  const under = () => { const { item: _, publish: __, update: ___, ...rest } = router.route.query; return rest; };
  const over = () => Object.fromEntries(Object.entries(router.route.query).filter(([key]) => ['item', 'publish', 'update'].includes(key)));
  const gone = () => { for (const { id } of SECTIONS) stale.add(id); go(under()); };
  const kit: Kit = { ui, signal, shop, importPacks, gone, problem: actionProblem(ui, doc, signal), open: (id) => go({ ...under(), item: id }), browse: (query) => go({ section: 'all', ...query }) };
  const publish = (goal: PublishGoal) => go({ ...under(), ...goal });

  const nav = ui.h('nav', 'sf-nav');
  nav.setAttribute('aria-label', S.sectionsLabel);
  const buttons = new Map<Section, HTMLButtonElement>();
  for (const { id, icon: name } of SECTIONS) {
    const button = ui.h('button', 'sf-nav-item');
    button.type = 'button';
    button.append(icon(doc, name), ui.h('span', null, S.sections[id]));
    button.addEventListener('click', () => go(id === 'discover' ? {} : { section: id }), { signal });
    buttons.set(id, button);
    nav.append(button);
  }
  const account = accountButton(kit);
  tabs.el.append(nav, account);
  tabs.giveWay(4, '.sf-nav-item, .ws-account');

  const stage = ui.h('div', 'sf-stage');
  const boxes: Record<Section, HTMLElement> = {
    discover: ui.h('div', 'sf-page sf-discover'), all: ui.h('div', 'sf-all world-catalog'), mine: ui.h('div', 'sf-page ws-published'),
  };
  stage.append(...Object.values(boxes));
  box.append(stage);
  // beside the box: a sheet hides what it covers
  const closed = gate(kit);
  box.before(closed);
  const lists: Record<Section, Listing> = {
    discover: discover(kit, boxes.discover),
    all: browse(kit, boxes.all, (query) => { if (front === 'all') router.replace(['dress', 'workshop'], { ...over(), section: 'all', ...query }); }),
    mine: published(kit, boxes.mine, publish),
  };

  const sheet = pageSheet(doc, signal, box, 'ws-sheet', { onBack: () => go(under()) });
  /** What the sheet shows, and what ends it. */
  let shown: { key: string; end(): void } | null = null;
  const cover = (what: string | null, make: (kit: Kit) => HTMLElement) => {
    // another account's form or item is not taken over
    const key = what && `${person} ${what}`;
    if ((shown?.key ?? null) === key) return;
    shown?.end();
    shown = null;
    if (key === null) { sheet.close(); return; }
    const life = new AbortController();
    const until = AbortSignal.any([signal, life.signal]);
    const el = make({ ...kit, signal: until, problem: actionProblem(ui, doc, until) });
    shown = { key, end: () => life.abort() };
    sheet.open(el);
  };

  let front: Section | null = null, query: Record<string, string> | null = null;
  /** The account the sections were last shown to; undefined while there is none. */
  let person: string | undefined;
  const stale = new Set<Section>();
  const draw = () => {
    const at = query;
    const now = shop.account?.state === 'connected' ? shop.account.person?.id ?? '' : undefined;
    closed.hidden = !at || (!shop.account && !shop.trouble) || now !== undefined;
    nav.hidden = account.hidden = !at || now === undefined;
    box.classList.toggle('is-away', now === undefined);
    if (now !== person) { person = now; front = null; for (const { id } of SECTIONS) stale.add(id); }
    if (!at || now === undefined) { front = null; return; }
    const section = SECTIONS.find(({ id }) => id === at.section)?.id ?? 'discover';
    for (const { id } of SECTIONS) {
      boxes[id].hidden = id !== section;
      if (id === section) buttons.get(id)!.setAttribute('aria-current', 'page'); else buttons.get(id)!.removeAttribute('aria-current');
    }
    const entered = section !== front;
    front = section;
    lists[section].show(at, entered, stale.delete(section));
    const { item, publish: pack, update } = at;
    if (item) cover(`item ${item}`, (own) => detail(own, item));
    else if (update) cover(`update ${update}`, (own) => publishForm(own, { update }, router, () => go({ section: 'mine' })));
    else if (pack !== undefined) cover(`publish ${pack}`, (own) => publishForm(own, { publish: pack }, router, () => go({ section: 'mine' })));
    else cover(null, () => box);
  };
  /** The account the page was last drawn for. */
  let drawn = '';
  shop.follow(box, () => {
    const now = `${shop.account?.state} ${shop.account?.person?.id} ${shop.trouble}`;
    if (now !== drawn) { drawn = now; draw(); }
  });
  return {
    show(next) {
      query = next;
      shop.watch(!!query);
      draw();
    },
  };
}
