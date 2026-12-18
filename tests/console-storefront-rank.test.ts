/** The extension market storefront's charts and rule-made shelves (`console/advanced/features/extensions/storefront/rank.ts`). */
import { describe, expect, it } from 'vitest';
import { certified, chart, newPicks, recentUpdates, wilsonLower, type RankHit, type Stats } from '../console/advanced/features/extensions/storefront/rank.ts';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-16T23:59:59Z');
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();
const hit = (name: string, extra: Partial<RankHit> = {}): RankHit => ({ name, version: '1.0.0', ...extra });
const stats = (rows: Record<string, [recent: number, previous: number, createdDaysAgo: number]>): Stats => ({
  from: '2026-12-03', to: '2026-12-16',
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
  it('picks this week\'s new packages without warnings, those with screenshots first', () => {
    const hits = [hit('plain'), hit('shot', { screenshots: ['s.png'] }), hit('warned'), hit('lastweek', { screenshots: ['s.png'] })];
    const picks = newPicks(hits, stats({ plain: [100, 0, 2], shot: [1, 0, 2], warned: [999, 0, 2], lastweek: [999, 0, 9] }), NOW, entry => entry.name === 'warned', 10);
    expect(picks.map(entry => entry.name)).toEqual(['shot', 'plain']);
  });
  it('orders certified packages by recent downloads and update cards by their release', () => {
    const hits = [hit('x', { certified: true }), hit('y', { certified: true }), hit('z')];
    expect(certified(hits, stats({ x: [1, 0, 90], y: [9, 0, 90] })).map(entry => entry.name)).toEqual(['y', 'x']);
    const updates = [
      hit('noted', { version: '2.0.0', date: ago(1), changelog: { versions: ['2.0.0'] } }),
      hit('silent', { version: '2.0.0', date: ago(1) }),
      hit('stale', { version: '2.0.0', date: ago(20), changelog: { versions: ['2.0.0'] } }),
      hit('brandnew', { version: '1.0.0', date: ago(1), changelog: { versions: ['1.0.0'] } }),
    ];
    expect(recentUpdates(updates, stats({ noted: [0, 0, 90], brandnew: [0, 0, 2] }), NOW, 10).map(entry => entry.name)).toEqual(['noted']);
  });
});
