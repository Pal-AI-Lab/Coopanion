/**
 * 内置的兜底头图：没有开发者头图在上时(市场数据里一张都没有、都下架了，或断网读不到)放在发现页顶上，
 * 介绍扩展市场和怎么投稿。图片随客户端打包(scripts/stage.ts 把 .webp 当文件输出),离线也能显示。
 */
import avatar from './assets/pal-ai-lab.webp';
import cover from './assets/coo-market.webp';
import submit from './assets/coo-submit.webp';
import { fromSimple, type HeroEntry } from './editorial.ts';
import { S } from './strings.ts';

/** 兜底头图的稿子 id;路由里的 `story=` 用它。索引仓里 `_` 开头的目录不发布，不会和投稿撞名。 */
export const FALLBACK_HERO_ID = '_market-guide';
const IMAGES: Record<string, { src: string; color: string }> = { 'coo-submit': { src: submit, color: '#425a50' } };
/** 封面的 2×2 底色,和发布时给稿子算的一样(scripts/publish.mjs 的 tone) */
const COVER_COLORS = ['#446a59', '#425e57', '#0e243d', '#2b5a58'];

/** 署名：官方的名字不随界面语言变，所以不放进各语言的文字里。 */
const AUTHOR = { name: 'Pal AI Lab', avatar };

/** 按界面语言取好的兜底头图。 */
export function fallbackHero(): HeroEntry {
  const text = S.fallbackHero;
  return {
    id: FALLBACK_HERO_ID, author: AUTHOR, kind: 'story', label: S.eyebrows.guide, title: text.title, subtitle: text.subtitle, poster: cover, posterColors: COVER_COLORS,
    article: text.article.map(block => fromSimple(block.kind === 'image' && IMAGES[block.src] ? { ...block, ...IMAGES[block.src] } : block)),
  };
}
