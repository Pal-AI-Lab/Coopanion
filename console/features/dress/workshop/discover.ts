/** 发现: shelves the World works out from the Workshop's numbers (src/workshop/shelves.ts), nothing picked by hand. */
import type { ShelfKind, WorkshopShelf } from '../../../../packages/cortico-world-desktop-pet/src/workshop/shelves.ts';
import type { WorkshopItem } from '../../../../packages/cortico-world-desktop-pet/src/workshop/source.ts';
import { shelfOf } from '../../../advanced/features/extensions/storefront/shelf.ts';
import { keepScroll } from '../../../base/places.ts';
import { listProblem } from '../../../base/ui/problem.ts';
import { S as COMMON } from '../../../base/ui/strings.ts';
import type { Listing } from './index.ts';
import { cardBones, itemCard, itemRow, messageOf, nothing, number, shortDate, type Kit } from './parts.ts';
import { S } from './strings.ts';

const RANKED_ROWS = 3;

export function discover(kit: Kit, el: HTMLElement): Listing {
  const { ui, signal, shop } = kit, doc = el.ownerDocument;
  const content = ui.h('div', 'sf-discover-content');
  el.append(content);
  const scroll = keepScroll(el, 'workshop:discover', signal);

  /** The first shelf's cards are the large ones, with their authors. */
  function card(kind: ShelfKind, item: WorkshopItem): HTMLElement {
    if (kind === 'trend') return itemCard(kit, item, [item.author.name, S.subscribers(number(item.subscribers))].filter(Boolean).join(' · '));
    return itemCard(kit, item, kind === 'new' ? shortDate(item.created) : kind === 'updated' ? shortDate(item.updated) : undefined);
  }
  function shelf({ kind, tag, items, more: next }: WorkshopShelf): HTMLElement {
    const more = next && (() => kit.browse({ sort: next.sort, ...next.tag ? { tag: next.tag } : {} }));
    const heading = kind === 'tag' ? S.tags[tag!] : S.shelves[kind];
    if (kind !== 'subscribed') return shelfOf(ui, signal, heading, items.map((i) => card(kind, i)), { more, cls: kind === 'trend' ? 'ws-large' : 'ws-small' });
    const columns = [];
    for (let i = 0; i < items.length; i += RANKED_ROWS) {
      const column = ui.h('div', 'sf-column');
      column.append(...items.slice(i, i + RANKED_ROWS).map((item, n) => itemRow(kit, item, i + n + 1)));
      columns.push(column);
    }
    return shelfOf(ui, signal, heading, columns, { more, cls: 'sf-lockups sf-chart ws-chart' });
  }
  function bones(cls: string, n: number): HTMLElement {
    const box = ui.h('section', `sf-shelf ${cls}`), row = ui.h('div', 'sf-shelf-row');
    row.append(...cardBones(kit, n));
    box.append(ui.h('span', 'sf-bone sf-bone-title'), row);
    return box;
  }

  let reading = 0;
  async function read(): Promise<void> {
    const mine = ++reading;
    if (!content.childElementCount) content.append(bones('ws-large', 4), bones('ws-small', 6), bones('ws-small', 6));
    let boxes: HTMLElement[];
    try {
      const { shelves } = await shop.call<{ shelves: WorkshopShelf[] }>('discover');
      boxes = shelves.length ? shelves.map(shelf) : [nothing(kit, S.noItems)];
    } catch (err) {
      boxes = [listProblem(doc, messageOf(err), COMMON.retry, () => read())];
    }
    if (mine !== reading || signal.aborted) return;
    content.replaceChildren(...boxes);
    scroll.restore();
  }
  let asked = false;
  return { show() { if (!asked) { asked = true; void read(); } } };
}
