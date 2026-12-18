/** The extension market storefront's charts and rule-made shelves (`console/advanced/features/extensions/storefront/rank.ts`). */
import { describe, expect, it } from 'vitest';
import { chart, ordered, recentUpdates, wilsonLower, type RankHit, type Stats } from '../console/advanced/features/extensions/storefront/rank.ts';
import { statsOf } from '../console/advanced/features/extensions/storefront/data.ts';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-16T23:59:59Z');
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();
const hit = (name: string, extra: Partial<RankHit> = {}): RankHit => ({ name, version: '1.0.0', ...extra });
const stats = (rows: Record<string, [recent: number, previous: number, createdDaysAgo: number]>): Stats => ({
  days: 14, end: NOW,
  recent: new Map(Object.entries(rows).map(([name, [recent]]) => [name, recent])),
  previous: new Map(Object.entries(rows).map(([name, [, previous]]) => [name, previous])),
  created: new Map(Object.entries(rows).map(([name, [, , days]]) => [name, ago(days)])),
});

describe('storefront ranking', () => {
  it('ranks popular by the last two weeks\' downloads, leaving out packages nobody downloaded', () => {
    const hits = [hit('a'), hit('b'), hit('c')];
    const ranked = chart('hot', hits, stats({ a: [10, 900, 90], b: [50, 0, 90], c: [0, 5000, 90] }), NOW, 10);
    expect(ranked.map(entry => [entry.hit.name, entry.value])).toEqual([['b', 50], ['a', 10]]);
  });
  it('ranks rising by growth over the two weeks before, for packages at least four weeks old with real downloads', () => {
    const hits = [hit('steady'), hit('tiny'), hit('young'), hit('jump'), hit('falling')];
    const ranked = chart('rising', hits, stats({
      steady: [400, 200, 60],
      tiny: [40, 1, 60], // under the 50-download floor
      young: [900, 10, 20], // first published inside the four weeks
      jump: [300, 0, 60], // nothing before: measured against the floor of 25
      falling: [100, 300, 60],
    }), NOW, 10);
    expect(ranked.map(entry => [entry.hit.name, entry.value])).toEqual([['jump', 12], ['steady', 2]]);
  });
  it('lists as new only packages first published in the last two weeks', () => {
    const ranked = chart('new', [hit('fresh'), hit('older')], stats({ fresh: [5, 0, 3], older: [500, 0, 15] }), NOW, 10);
    expect(ranked.map(entry => entry.hit.name)).toEqual(['fresh']);
  });
  it('ranks rated by the Wilson lower bound, so a few votes do not beat many', () => {
    const hits = [hit('one', { rating: { up: 3, down: 0 } }), hit('many', { rating: { up: 70, down: 5 } }), hit('two', { rating: { up: 2, down: 0 } })];
    // Votes only: it ranks before the download counts arrive, which the download charts wait for.
    expect(chart('rated', hits, undefined, NOW, 10).map(entry => entry.hit.name)).toEqual(['many', 'one']);
    expect(chart('hot', hits, undefined, NOW, 10)).toEqual([]);
    expect(wilsonLower(0, 0)).toBe(0);
    expect(wilsonLower(10, 0)).toBeLessThan(1);
  });
  it('orders a query shelf by a chart\'s measure but keeps every package, those the chart would leave out last', () => {
    const hits = [hit('quiet'), hit('busy'), hit('mid'), hit('voted', { rating: { up: 9, down: 0 } })];
    const s = stats({ quiet: [0, 0, 90], busy: [90, 0, 90], mid: [10, 0, 3] });
    expect(ordered('hot', hits, s, NOW).map(entry => entry.name)).toEqual(['busy', 'mid', 'quiet', 'voted']);
    // Newest first; a package with no first-publish date goes last.
    expect(ordered('new', hits, s, NOW).map(entry => entry.name)).toEqual(['mid', 'busy', 'quiet', 'voted']);
    expect(ordered('rated', hits, s, NOW)[0]!.name).toBe('voted');
    // Without the download counts the order is by name.
    expect(ordered('hot', hits, undefined, NOW).map(entry => entry.name)).toEqual(['busy', 'mid', 'quiet', 'voted']);
  });
  it('lists update cards for releases with notes from packages older than one window', () => {
    const updates = [
      hit('noted', { version: '2.0.0', date: ago(1), notes: true }),
      hit('silent', { version: '2.0.0', date: ago(1) }),
      hit('stale', { version: '2.0.0', date: ago(20), notes: true }),
      hit('brandnew', { version: '1.0.0', date: ago(1), notes: true }),
    ];
    expect(recentUpdates(updates, stats({ noted: [0, 0, 90], brandnew: [0, 0, 2] }), NOW, 10).map(entry => entry.name)).toEqual(['noted']);
  });
  it('reads the window length from the index\'s dates, so only the index decides it', () => {
    const hits = [{ name: 'a', downloads: { recent: 5, previous: 1 }, created: ago(10) }];
    const week = statsOf(hits, { from: '2026-12-10', to: '2026-12-16', previousFrom: '2026-12-03', previousTo: '2026-12-09' })!;
    expect(week.days).toBe(7);
    expect(week.end).toBe(NOW);
    // 首发 10 天:两周的窗口里算新品，一周的窗口里不算
    expect(chart('new', [hit('a')], { ...week, days: 14 }, NOW, 10).map(entry => entry.hit.name)).toEqual(['a']);
    expect(chart('new', [hit('a')], week, NOW, 10)).toEqual([]);
    expect(recentUpdates([hit('a', { date: ago(1), notes: true })], undefined, NOW, 10)).toEqual([]);
  });
});
