/**
 * The shelves of 创意工坊's 发现 page, worked out from the Workshop's own numbers with nothing picked by hand.
 * While the Workshop has few items (`COLD`), only what is popular and what is new are shown.
 */
import { WORKSHOP_TAGS, type WorkshopTag } from './tags.ts';
import type { WorkshopItem, WorkshopPage, WorkshopQuery, WorkshopSort } from './source.ts';

export type ShelfKind = 'trend' | 'new' | 'subscribed' | 'tag' | 'rated' | 'updated' | 'friends' | 'followed';
/** `more`: what 全部 shows for 「查看全部」; absent where 全部 has no such list. */
export interface WorkshopShelf { kind: ShelfKind; tag?: WorkshopTag; items: WorkshopItem[]; more?: { sort: WorkshopSort; tag?: WorkshopTag } }

const COLD = 20;
const SHELF = 12;
const TAG_SHELVES = 3;
/** How many tags are asked for at once while looking for them; Steam took twelve queries at a time. */
const TAGS_AT_ONCE = 6;
/** A tag shelf needs this many items, and says nothing when more than this share of the Workshop carries the tag. */
const TAG_MIN = 6;
const TAG_SHARE_MAX = .4;
/** 好评: how many votes an item needs before its share of good ones counts, and how many such items a shelf needs. */
const VOTES_MIN = 10;
const RATED_MIN = 6;
const NEW_MIN = 4;
const UPDATED_MIN = 4;
const DAY = 86400000;

/** The lower bound of the 95% Wilson interval of the share of good votes: three good votes of three rank under ninety of a hundred. */
export function votesRank(up: number, down: number): number {
  const n = up + down;
  if (n === 0) return 0;
  const z = 1.96, p = up / n;
  return (p + z * z / (2 * n) - z * Math.sqrt((p * (1 - p) + z * z / (4 * n)) / n)) / (1 + z * z / n);
}

/** The tags a shelf may be of, in an order that starts elsewhere each day. */
function tagsOfDay(now: number): WorkshopTag[] {
  const all: WorkshopTag[] = [...WORKSHOP_TAGS.theme, ...WORKSHOP_TAGS.style, ...WORKSHOP_TAGS.character, ...WORKSHOP_TAGS.source]
    .filter((t) => !t.startsWith('Other '));
  const day = Math.floor(now / DAY);
  // a step that shares no factor with the length visits every tag before repeating
  const step = 7;
  return all.map((_, i) => all[(day * TAG_SHELVES * step + i * step) % all.length]!);
}

/**
 * `query` asks the Workshop, already held to the ratings the person wants to see. A shelf whose query fails is left out,
 * except the first: without it the Workshop is not reachable and the page says so.
 */
export async function discoverShelves(query: (q: WorkshopQuery) => Promise<WorkshopPage>, now: number): Promise<WorkshopShelf[]> {
  const none: WorkshopPage = { items: [], total: 0 };
  const ask = (q: WorkshopQuery) => query(q).catch(() => none);
  const trend = await query({ sort: 'trend' });
  const newest = await ask({ sort: 'newest' });
  const total = Math.max(trend.total, newest.total);
  const shown = new Set<string>();
  const shelves: WorkshopShelf[] = [];
  const add = (shelf: WorkshopShelf, least = 1) => {
    if (shelf.items.length < least) return;
    for (const i of shelf.items) shown.add(i.id);
    shelves.push(shelf);
  };
  const fresh = (items: WorkshopItem[]) => items.filter((i) => !shown.has(i.id)).slice(0, SHELF);
  add({ kind: 'trend', items: trend.items.slice(0, SHELF), more: { sort: 'trend' } });
  if (total < COLD) {
    add({ kind: 'new', items: fresh(newest.items), more: { sort: 'newest' } });
    return shelves;
  }
  const [subscribed, updated, friends, followed, rated] = await Promise.all([
    ask({ sort: 'subscribed' }), ask({ sort: 'updated' }), ask({ sort: 'newest', from: 'friends' }), ask({ sort: 'newest', from: 'followed' }), ask({ sort: 'rating' }),
  ]);
  add({ kind: 'new', items: fresh(newest.items), more: { sort: 'newest' } }, NEW_MIN);
  // a ranking is whole: items of the shelves above stay in it, and it takes none away from those below
  if (subscribed.items.length) shelves.push({ kind: 'subscribed', items: subscribed.items.slice(0, SHELF), more: { sort: 'subscribed' } });
  const candidates = tagsOfDay(now);
  for (let from = 0, tagged = 0; from < candidates.length && tagged < TAG_SHELVES; from += TAGS_AT_ONCE) {
    const pages = await Promise.all(candidates.slice(from, from + TAGS_AT_ONCE).map(async (tag) => ({ tag, ...await ask({ sort: 'trend', tags: [[tag]] }) })));
    for (const { tag, ...page } of pages) {
      if (tagged === TAG_SHELVES) break;
      const items = fresh(page.items);
      if (page.total > total * TAG_SHARE_MAX || items.length < TAG_MIN) continue;
      add({ kind: 'tag', tag, items, more: { sort: 'trend', tag } });
      tagged++;
    }
  }
  const good = rated.items.filter((i) => i.votesUp + i.votesDown >= VOTES_MIN).sort((a, b) => votesRank(b.votesUp, b.votesDown) - votesRank(a.votesUp, a.votesDown));
  add({ kind: 'rated', items: fresh(good), more: { sort: 'rating' } }, RATED_MIN);
  // an item never changed since it came is not an update
  add({ kind: 'updated', items: fresh(updated.items.filter((i) => i.updated - i.created > DAY)), more: { sort: 'updated' } }, UPDATED_MIN);
  add({ kind: 'friends', items: friends.items.slice(0, SHELF) });
  add({ kind: 'followed', items: followed.items.slice(0, SHELF) });
  return shelves;
}
