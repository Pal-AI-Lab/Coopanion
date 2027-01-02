/** 发现: shelves the World works out from the Workshop's numbers (src/workshop/shelves.ts), nothing picked by hand. */
import type { ShelfKind, WorkshopShelf } from '../../../../packages/cortico-world-coopanion/src/workshop/shelves.ts';
import type { WorkshopItem } from '../../../../packages/cortico-world-coopanion/src/workshop/source.ts';
import { shelfOf } from '../../../advanced/features/extensions/storefront/shelf.ts';
import { keepScroll } from '../../../base/places.ts';
import { readFeedback } from '../../../base/ui/problem.ts';
import type { Listing } from './index.ts';
import { cardBones, day, itemCard, itemRow, nothing, type Kit } from './parts.ts';
import { joined } from '../../../base/ui/punctuation.ts';
import { S } from './strings.ts';

const RANKED_ROWS = 3;

export function discover(kit: Kit, el: HTMLElement): Listing {
  const { ui, signal, shop } = kit, doc = el.ownerDocument;
  const content = ui.h('div', 'sf-discover-content');
  const reading = readFeedback(doc, { signal, body: content, retry: () => read() });
  el.append(reading.el, content);
  const scroll = keepScroll(el, 'workshop:discover', signal);

  /** The first shelf's cards are the large ones, with their authors. */
  function card(kind: ShelfKind, item: WorkshopItem): HTMLElement {
    if (kind === 'trend') return itemCard(kit, item, joined(item.author.name, S.subscribers(ui.fmt.count(item.subscribers))));
    return itemCard(kit, item, kind === 'new' ? day(item.created, true) : kind === 'updated' ? day(item.updated, true) : undefined);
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

  async function read(): Promise<void> {
    if (!content.childElementCount) content.append(bones('ws-large', 4), bones('ws-small', 6), bones('ws-small', 6));
    try {
      const { shelves } = await shop.call<{ shelves: WorkshopShelf[] }>('discover');
      if (signal.aborted) return;
      content.replaceChildren(...shelves.length ? shelves.map(shelf) : [nothing(kit, S.noItems)]);
      reading.ok();
      scroll.restore();
    } catch (err) { reading.failed(err); }
  }
  let asked = false;
  return { show(_query, _entered, again) { if (!asked || again) { asked = true; void read(); } } };
}
