/**
 * 榜单要的两周下载统计与首次发布时间。演示版读 scratch/market-redesign/storefront-feed.ts(不入库) 生成的快照(feed.ts);
 * 正式版由索引仓的 Action 定时生成同样的数据，经 GitHub Pages 与 npm 镜像下发，页面只读这一份文件。
 * 页面不直接连 npm 下载统计：带 scope 的包只能一个一个问，几十个请求就会被限流(429)。
 */
import { FEED } from './feed.ts';
import type { Stats } from './rank.ts';

export function loadStats(): Promise<Stats> {
  const recent = new Map<string, number>(), previous = new Map<string, number>(), created = new Map<string, string>();
  for (const [name, late, early, first] of FEED.packages) {
    recent.set(name, late); previous.set(name, early);
    if (first) created.set(name, first);
  }
  return Promise.resolve({ from: FEED.from, to: FEED.to, recent, previous, created });
}
