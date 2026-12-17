/**
 * 榜单与发现页规则货架的取舍。输入是市场列表与两周下载统计(data.ts),不看用户装了什么，也不看用户的使用记录。
 *
 * - 热门：最近 14 天下载量。
 * - 上升最快：最近 14 天对比再往前 14 天的倍数，只比首发满 28 天、最近 14 天下载过 RISING_MIN 次的包;
 *   前一段太小时按 RISING_FLOOR 算，几次下载的起伏不算上升。
 * - 新品：最近 14 天首发，按最近 14 天下载量。
 * - 好评：赞占比的 Wilson 置信下界，至少 RATED_MIN_VOTES 票。投票只有累计数，这一榜不按两周算。
 */

/** 榜单的统计天数。 */
export const WINDOW_DAYS = 14;
const DAY_MS = 86_400_000;
const RISING_MIN = 50, RISING_FLOOR = 25, RATED_MIN_VOTES = 3;

export interface Stats {
  /** 最近一段的起止日期(UTC,含两端) */
  from: string;
  to: string;
  /** 最近 14 天的下载量 */
  recent: ReadonlyMap<string, number>;
  /** 再往前 14 天的下载量 */
  previous: ReadonlyMap<string, number>;
  /** 首次发布时间(ISO) */
  created: ReadonlyMap<string, string>;
}

export type ChartKind = 'hot' | 'rising' | 'new' | 'rated';
export const CHART_KINDS: readonly ChartKind[] = ['hot', 'rising', 'new', 'rated'];

/** 排名要看的包字段；市场列表的条目都有。 */
export interface RankHit {
  name: string;
  version: string;
  date?: string;
  icon?: string;
  screenshots?: string[];
  certified?: boolean;
  rating?: { up: number; down: number };
  changelog?: { versions: string[] };
}

export interface Ranked<H extends RankHit = RankHit> { hit: H; value: number }

/** 赞占比的 Wilson 置信下界(95%):票少的包不会因为一两票全赞排到前面。没有票时是 0。 */
export function wilsonLower(up: number, down: number): number {
  const n = up + down;
  if (!n) return 0;
  const z = 1.96, p = up / n, z2 = z * z;
  return (p + z2 / (2 * n) - z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / (1 + z2 / n);
}

const age = (stats: Pick<Stats, 'created'>, name: string, now: number) => {
  const created = stats.created.get(name);
  return created ? now - Date.parse(created) : Infinity;
};

/**
 * 上升的倍数：最近 14 天比再往前 14 天，前一段按至少 RISING_FLOOR 算；首发不满 28 天、最近 14 天不到 RISING_MIN 次的
 * 不算上升(0)。「全部」页按上升最快排序也用它。
 */
export function risingValue(stats: Pick<Stats, 'recent' | 'previous' | 'created'>, name: string, now: number): number {
  const recent = stats.recent.get(name) ?? 0;
  if (recent < RISING_MIN || age(stats, name, now) < 2 * WINDOW_DAYS * DAY_MS) return 0;
  return recent / Math.max(stats.previous.get(name) ?? 0, RISING_FLOOR);
}
const byName = (a: Ranked, b: Ranked) => a.hit.name.localeCompare(b.hit.name);

/** 一个榜单的前 `limit` 名。 */
export function chart<H extends RankHit>(kind: ChartKind, hits: readonly H[], stats: Stats, now: number, limit: number): Ranked<H>[] {
  const recent = (hit: H) => stats.recent.get(hit.name) ?? 0;
  let ranked: Ranked<H>[];
  switch (kind) {
    case 'hot':
      ranked = hits.filter(hit => recent(hit) > 0).map(hit => ({ hit, value: recent(hit) }));
      break;
    case 'rising':
      ranked = hits.map(hit => ({ hit, value: risingValue(stats, hit.name, now) }))
        .filter(entry => entry.value > 1);
      break;
    case 'new':
      ranked = hits.filter(hit => age(stats, hit.name, now) < WINDOW_DAYS * DAY_MS).map(hit => ({ hit, value: recent(hit) }));
      break;
    case 'rated':
      ranked = hits.filter(hit => (hit.rating?.up ?? 0) + (hit.rating?.down ?? 0) >= RATED_MIN_VOTES)
        .map(hit => ({ hit, value: wilsonLower(hit.rating!.up, hit.rating!.down) }));
      break;
  }
  return ranked.sort((a, b) => b.value - a.value || byName(a, b)).slice(0, limit);
}

/**
 * 本周新品精选：最近 7 天首发、不带警示标签的包，有截图的在前，其次有图标的，再按最近 14 天下载量。
 * `warned` 判断一个包带不带警示标签。
 */
export function newPicks<H extends RankHit>(hits: readonly H[], stats: Stats, now: number, warned: (hit: H) => boolean, limit: number): H[] {
  return hits.filter(hit => age(stats, hit.name, now) < 7 * DAY_MS && !warned(hit))
    .sort((a, b) => Number(!!b.screenshots?.length) - Number(!!a.screenshots?.length) || Number(!!b.icon) - Number(!!a.icon) || (stats.recent.get(b.name) ?? 0) - (stats.recent.get(a.name) ?? 0) || a.name.localeCompare(b.name))
    .slice(0, limit);
}

/** Coo 认证的包，按最近 14 天下载量；统计没回来时按名字。 */
export function certified<H extends RankHit>(hits: readonly H[], stats: Stats | undefined): H[] {
  return hits.filter(hit => hit.certified)
    .sort((a, b) => (stats?.recent.get(b.name) ?? 0) - (stats?.recent.get(a.name) ?? 0) || a.name.localeCompare(b.name));
}

/**
 * 最近 14 天发了带更新说明的新版本、首发早于这 14 天的包，新发的在前。它们是活动货架里的「更新」卡。
 */
export function recentUpdates<H extends RankHit>(hits: readonly H[], stats: Stats | undefined, now: number, limit: number): H[] {
  return hits.filter(hit => hit.date && now - Date.parse(hit.date) < WINDOW_DAYS * DAY_MS
    && hit.changelog?.versions.includes(hit.version)
    && (!stats || age(stats, hit.name, now) >= WINDOW_DAYS * DAY_MS))
    .sort((a, b) => b.date!.localeCompare(a.date!))
    .slice(0, limit);
}
