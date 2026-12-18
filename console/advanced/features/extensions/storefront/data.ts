/**
 * 榜单要的下载统计：市场列表里每个包的 `downloads.recent`(最近一段)、`downloads.previous`(再往前一段)与首次发布时间，
 * 窗口在搜索回应的 `index.window`。索引仓的 Action 每次扫描时按 npm 的逐日下载量算好，页面不再自己问 npm;
 * 一段几天也由它定，这里从窗口的日期读出来。
 */
import type { Stats } from './rank.ts';

/** 地址指的是 SVG(`…/x.svg`,或市场文件 `market-file?path=a%2F….svg`):头像据此等页面上第一张位图到了再显示。 */
export const isSvgUrl = (src: string) => /\.svg(\?|#|$)|%2[Ff][^&]*\.svg/.test(src);

/** 统计只用到的那几个字段；不引扩展页的类型，Node 侧的测试也能直接引这个文件 */
interface StatsHit { name: string; downloads: { recent?: number; previous?: number }; created?: string }

/** 没有窗口(市场数据读不到、列表退回 npm 搜索)时是 undefined:榜单与按热门、上升排序都不出。 */
export function statsOf(hits: readonly StatsHit[], window: { from: string; to: string } | undefined): Stats | undefined {
  if (!window) return undefined;
  const recent = new Map<string, number>(), previous = new Map<string, number>(), created = new Map<string, string>();
  for (const hit of hits) {
    recent.set(hit.name, hit.downloads.recent ?? 0);
    previous.set(hit.name, hit.downloads.previous ?? 0);
    if (hit.created) created.set(hit.name, hit.created);
  }
  const days = Math.round((Date.parse(window.to) - Date.parse(window.from)) / 86_400_000) + 1;
  return { days, end: Date.parse(`${window.to}T23:59:59Z`), recent, previous, created };
}
