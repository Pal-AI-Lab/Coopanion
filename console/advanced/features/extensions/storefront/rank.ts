/**
 * 榜单与发现页规则货架的取舍。输入是市场列表与下载统计(data.ts),不看用户装了什么，也不看用户的使用记录。
 * 统计窗口的天数(下面的「一段」)由索引仓定(scripts/scan.mjs 的 TREND_DAYS),这里从统计的日期区间读出来。
 *
 * - 热门：最近一段的下载量。
 * - 上升最快：最近一段对比再往前一段的倍数，只比首发满两段、最近一段下载过 RISING_MIN 次的包;
 *   前一段太小时按 RISING_FLOOR 算，几次下载的起伏不算上升。
 * - 新品：最近一段里首发，按最近一段的下载量。
 * - 好评：赞占比的 Wilson 置信下界，至少 RATED_MIN_VOTES 票。投票只有累计数，这一榜不按窗口算。
 */

const DAY_MS = 86_400_000;
const RISING_MIN = 50, RISING_FLOOR = 25, RATED_MIN_VOTES = 3;

export interface Stats {
  /** 一段的天数 */
  days: number;
  /** 最近一段的最后一刻(UTC 那天的 23:59:59,毫秒):榜单按这时算包的年龄，不按打开页面的时间 */
  end: number;
  /** 最近一段的下载量 */
  recent: ReadonlyMap<string, number>;
  /** 再往前一段的下载量 */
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
  /** 当前版本写了更新说明 */
  notes?: boolean;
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
 * 上升的倍数：最近一段比再往前一段，前一段按至少 RISING_FLOOR 算；首发不满两段、最近一段不到 RISING_MIN 次的
 * 不算上升(0)。「全部」页按上升最快排序也用它。
 */
export function risingValue(stats: Pick<Stats, 'days' | 'recent' | 'previous' | 'created'>, name: string, now: number): number {
  const recent = stats.recent.get(name) ?? 0;
  if (recent < RISING_MIN || age(stats, name, now) < 2 * stats.days * DAY_MS) return 0;
  return recent / Math.max(stats.previous.get(name) ?? 0, RISING_FLOOR);
}
const byName = (a: Ranked, b: Ranked) => a.hit.name.localeCompare(b.hit.name);

/** 一个榜单的前 `limit` 名。下载榜要下载统计，没有时是空的；好评榜只看投票。 */
export function chart<H extends RankHit>(kind: ChartKind, hits: readonly H[], stats: Stats | undefined, now: number, limit: number): Ranked<H>[] {
  let ranked: Ranked<H>[];
  if (kind === 'rated') {
    ranked = hits.filter(hit => (hit.rating?.up ?? 0) + (hit.rating?.down ?? 0) >= RATED_MIN_VOTES)
      .map(hit => ({ hit, value: wilsonLower(hit.rating!.up, hit.rating!.down) }));
  } else if (!stats) return [];
  else {
    const recent = (hit: H) => stats.recent.get(hit.name) ?? 0;
    ranked = kind === 'hot' ? hits.filter(hit => recent(hit) > 0).map(hit => ({ hit, value: recent(hit) }))
      : kind === 'rising' ? hits.map(hit => ({ hit, value: risingValue(stats, hit.name, now) })).filter(entry => entry.value > 1)
      : hits.filter(hit => age(stats, hit.name, now) < stats.days * DAY_MS).map(hit => ({ hit, value: recent(hit) }));
  }
  return ranked.sort((a, b) => b.value - a.value || byName(a, b)).slice(0, limit);
}

/**
 * 按条件挑的货架：一组包按某个榜单的口径排，全都留着(榜单会去掉不够格的，这里排在后面),同值按名字。
 * 下载口径要下载统计，没有时按名字。
 */
export function ordered<H extends RankHit>(kind: ChartKind, hits: readonly H[], stats: Stats | undefined, now: number): H[] {
  const value = (hit: H): number => kind === 'rated' ? wilsonLower(hit.rating?.up ?? 0, hit.rating?.down ?? 0)
    : !stats ? 0
    : kind === 'rising' ? risingValue(stats, hit.name, now)
    : kind === 'new' ? -age(stats, hit.name, now)
    : stats.recent.get(hit.name) ?? 0;
  return hits.map(hit => ({ hit, value: value(hit) }))
    .sort((a, b) => b.value - a.value || byName(a, b))
    .map(entry => entry.hit);
}

/**
 * 最近一段里发了带更新说明的新版本、首发早于这一段的包，新发的在前。它们是活动货架里的「更新」卡。
 * 没有统计(市场数据读不到，列表来自 npm,也没有更新说明)时没有。
 */
export function recentUpdates<H extends RankHit>(hits: readonly H[], stats: Stats | undefined, now: number, limit: number): H[] {
  if (!stats) return [];
  const span = stats.days * DAY_MS;
  return hits.filter(hit => hit.date && now - Date.parse(hit.date) < span && hit.notes && age(stats, hit.name, now) >= span)
    .sort((a, b) => b.date!.localeCompare(a.date!))
    .slice(0, limit);
}
