/**
 * 扩展市场的编辑内容：头图、「正在发生」里的稿子，以及发现页与各类别页的货架。写在索引仓的 editorial/ 里(稿子由开发者走 PR 投稿，
 * 货架与布局由官方维护),Action 校验后随市场数据发布;Core 按界面语言取好文字、把媒体换成本机地址，
 * 经 `GET /api/extensions/feed` 给出(形状同 `MarketFeed`)。引用的包不在市场列表里时，那一项不显示。
 */
import type { ChartKind } from './rank.ts';
import type { CatalogCategory } from '../catalog.ts';

/**
 * 一截文字:`href` 是外部链接(https,编辑合并前审过),在系统浏览器里打开;`strong`、`em`、`del`、`code` 是加粗、斜体、
 * 删除线、行内代码;文字里的 "\n" 是作者写的换行。
 */
/** 公式的 MathML 树(索引仓用 Temml 从 TeX 转好，Core 按白名单读过):`t` 元素名,`a` 属性,`c` 子节点或文字。 */
export interface MathNode { t: string; a?: Record<string, string>; c?: Array<MathNode | string> }

/** 页面认的 MathML 元素与属性(和 Core 的白名单一样;属性值、类名与样式 Core 已经滤过)。 */
export const MATH_ELEMENTS: ReadonlySet<string> = new Set([
  'math', 'mrow', 'mi', 'mn', 'mo', 'ms', 'mtext', 'mspace', 'msup', 'msub', 'msubsup', 'mfrac', 'msqrt', 'mroot',
  'mover', 'munder', 'munderover', 'mmultiscripts', 'mprescripts', 'none', 'mtable', 'mtr', 'mtd', 'mstyle',
  'mpadded', 'mphantom', 'menclose', 'merror', 'semantics', 'mlabeledtr',
]);
export const MATH_ATTRIBUTES: ReadonlySet<string> = new Set([
  'display', 'displaystyle', 'scriptlevel', 'mathvariant', 'mathcolor', 'mathbackground', 'form', 'fence', 'separator',
  'stretchy', 'symmetric', 'largeop', 'movablelimits', 'accent', 'accentunder', 'lspace', 'rspace', 'minsize', 'maxsize',
  'linethickness', 'width', 'height', 'depth', 'voffset', 'notation', 'columnalign', 'rowalign', 'columnspacing',
  'rowspacing', 'columnlines', 'rowlines', 'frame', 'framespacing', 'rowspan', 'columnspan', 'upstrike', 'class', 'style',
]);

/** 一截文字;`note` 是脚注标注的序号,对应文末 `notes` 的第几条;`math` 是行内公式(文字是 TeX 源码)。 */
export interface TextRun { text: string; href?: string; strong?: true; em?: true; del?: true; code?: true; note?: number; math?: MathNode }

/** 列表的一项:`runs` 是第一段,`blocks` 是后面的段落与嵌套的列表;`checked` 是任务列表的勾。 */
export interface ListItem { runs: TextRun[]; checked?: boolean; blocks?: ArticleBlock[] }

/**
 * 文章的一块,索引仓从作者的 Markdown 解析出来(scripts/markdown.mjs),Core 读过一遍。`lede` 是导语;`h` 的 `level` 是 2、3、4;
 * `steps` 是有序列表(`start` 是第一项的序号)、`list` 是无序列表;`table` 的 `head` 是表头;`math` 是独占一段的公式;`notes` 是文末的脚注;`quote` 里面还是块。
 */
export type ArticleBlock =
  | { kind: 'lede' | 'p'; runs: TextRun[] }
  | { kind: 'h'; level: 2 | 3 | 4; runs: TextRun[] }
  | { kind: 'quote'; blocks: ArticleBlock[] }
  | { kind: 'list'; items: ListItem[] }
  | { kind: 'steps'; start?: number; items: ListItem[] }
  | { kind: 'table'; head?: TextRun[][]; align?: Array<'left' | 'center' | 'right' | null>; rows: TextRun[][][] }
  | { kind: 'image'; src: string; caption?: string; color?: string }
  | { kind: 'rule' }
  | { kind: 'math'; tex: string; math: MathNode }
  | { kind: 'notes'; items: Array<{ runs: TextRun[] }> };

/**
 * 内置文章(兜底头图)在各语言文字里的写法:纯文字,换成 `ArticleBlock` 见 `fromSimple`。
 * 步骤里「写入：把……」这样的一步，冒号前的词加粗。
 */
export type SimpleBlock =
  | { kind: 'lede' | 'h' | 'p'; text: string; runs?: { text: string; href?: string }[] }
  | { kind: 'image'; src: string; caption?: string; color?: string }
  | { kind: 'steps' | 'list'; items: string[] };
export function fromSimple(block: SimpleBlock): ArticleBlock {
  switch (block.kind) {
    case 'lede': case 'p': return { kind: block.kind, runs: block.runs ?? [{ text: block.text }] };
    case 'h': return { kind: 'h', level: 2, runs: [{ text: block.text }] };
    case 'image': return block;
    case 'list': return { kind: 'list', items: block.items.map(text => ({ runs: [{ text }] })) };
    case 'steps': return {
      kind: 'steps',
      items: block.items.map(text => { const m = /^([^：:]{1,16})([：:]\s*.+)$/s.exec(text); return { runs: m ? [{ text: m[1]!, strong: true as const }, { text: m[2]! }] : [{ text }] }; }),
    };
  }
}

/** 一串块里的所有文字(算阅读时长用)。 */
export function articleText(blocks: readonly ArticleBlock[]): string {
  const runs = (list: readonly TextRun[] | undefined) => (list ?? []).map(run => run.text).join('');
  return blocks.map((block): string => {
    switch (block.kind) {
      case 'lede': case 'p': case 'h': return runs(block.runs);
      case 'quote': return articleText(block.blocks);
      case 'list': case 'steps': return block.items.map(item => runs(item.runs) + articleText(item.blocks ?? [])).join('');
      case 'table': return [...block.head ?? [], ...block.rows.flat()].map(runs).join('');
      case 'notes': return block.items.map(item => runs(item.runs)).join('');
      case 'math': return block.tex;
      default: return '';
    }
  }).join('');
}

/** 不挂扩展的稿子的署名：名字和头像。 */
export interface PostAuthor { name: string; avatar?: string }

/**
 * 头图：每张连着一篇稿子，标题和介绍就是头图上的标题和副标题；它不再上「正在发生」。挂扩展的有 `package`,
 * 不挂扩展的有 `author`。
 */
export interface HeroEntry {
  /** 稿子在路由里的名字(`story=`) */
  id: string;
  package?: string;
  author?: PostAuthor;
  /** 介绍或活动;认不出眉题时显示它 */
  kind: HappeningKind;
  /** 编辑挂的眉题类型(`S.eyebrows` 的键);文章里也显示同一个 */
  eyebrow?: string;
  /** 内置兜底头图自带的眉题文字,不走类型 */
  label?: string;
  title: string;
  subtitle: string;
  starts?: string;
  ends?: string;
  /** 封面图(WebP),背后的渗透层也用它 */
  poster: string;
  /** 封面下载完之前垫的 2×2 底色(左上、右上、左下、右下) */
  posterColors?: string[];
  /** 静音循环的 AV1 视频;播不了时显示封面 */
  video?: string;
  article: ArticleBlock[];
}

/** 「正在发生」的一张卡和点开后的文章：开发者的介绍或活动(带截止日期)。 */
export interface StoryEntry {
  /** 路由里用的名字(`story=`) */
  id: string;
  package?: string;
  author?: PostAuthor;
  kind: 'story' | 'event';
  /** 编辑挂的眉题类型,同 `HeroEntry.eyebrow` */
  eyebrow?: string;
  /** 内置兜底头图的眉题文字 */
  label?: string;
  title: string;
  body: string;
  /** 上线与下架时间(UTC,`YYYY-MM-DDTHH:MM:SSZ`);活动的卡片上按本地时间写到什么时候 */
  starts?: string;
  ends?: string;
  /** 封面图;最近更新的条目没有，用包的截图 */
  cover?: string;
  /** 封面的 2×2 底色,同 `HeroEntry.posterColors` */
  coverColors?: string[];
  article: ArticleBlock[];
}

/** 一排包的样式：两行小条、大卡片、带名次的三行小条。 */
export type ShelfStyle = 'lockups' | 'tiles' | 'ranked';

/** 所有货架都可以有的：换掉默认的标题、副标题，底色(`#rrggbb`;页面内置的默认货架也可以给 CSS 颜色)。 */
interface ShelfLook { title?: string; subtitle?: string; tint?: string; color?: string }
export type HappeningKind = 'story' | 'event';
/**
 * 页面上的一个货架。货架在索引里定义一次(`id`),发现页与各类别页都可以放同一个。内容从哪来：`happening` 是开发者走 PR 投的稿子
 * (不自动生成，没有在上的稿子时整排不显示);`collection` 是编辑挑的包；`packages` 按条件现挑(`category` 是「全部」页的类别)；`chart` 是榜单。
 * 认不出的类型不显示(Core 已经换成了它的 fallback)。
 */
export type Shelf = { id: string } & (
  | ({ type: 'happening'; kinds?: HappeningKind[] } & ShelfLook)
  | ({ type: 'collection'; title: string; packages: readonly string[]; style: ShelfStyle } & ShelfLook)
  | ({ type: 'chart'; chart: ChartKind; style: ShelfStyle } & ShelfLook)
  | ({ type: 'packages'; title: string; style: ShelfStyle; query: { category?: CatalogCategory; tags?: string[]; certified?: boolean; official?: boolean; sort?: ChartKind; limit?: number } } & ShelfLook));

export interface Feed {
  heroes: HeroEntry[];
  stories: StoryEntry[];
  /** 页面(`discover`、`category:<类别 id>`)→ 货架;某页没有时用它的默认货架 */
  pages?: Record<string, Shelf[]>;
}

export const EMPTY_FEED: Feed = { heroes: [], stories: [] };

/** 没有布局时发现页的货架：正在发生、Coo 认证(认证徽标色的底)、热门榜。`certified` 是 Coo 认证那一排的标题。 */
export function defaultShelves(certified: string): Shelf[] {
  return [
    { id: 'happening', type: 'happening' },
    { id: 'certified', type: 'packages', title: certified, style: 'tiles', tint: 'var(--extension-badge)', query: { certified: true, limit: 12 } },
    { id: 'hot', type: 'chart', chart: 'hot', style: 'ranked' },
  ];
}

/** 布局里没写的类别页：这个类别的热门、上升最快(大卡片)、新品。`titles` 是这三排的标题(榜单的名字)。 */
export function defaultCategoryShelves(category: CatalogCategory, titles: Record<'hot' | 'rising' | 'new', string>): Shelf[] {
  return (['hot', 'rising', 'new'] as const).map(sort => ({
    id: `${category}-${sort}`, type: 'packages', title: titles[sort], style: sort === 'rising' ? 'tiles' : 'lockups', query: { category, sort, limit: sort === 'rising' ? 6 : 12 },
  }));
}

/** 头图最多同时几张；在上的更多时每次进发现页随机挑。 */
export const HERO_MAX = 10;
/** 头图的圆点最多几个是正常大小；更多时两头各用一个小点、一个更小的点提示还有。 */
export const DOTS_SHOWN = 5;

/** 打乱顺序(Fisher–Yates);`random` 给测试用。 */
export function shuffled<T>(list: readonly T[], random = Math.random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!]; }
  return out;
}

/**
 * 圆点窗口：`count` 个点里正常大小的一段从 `start` 起 `DOTS_SHOWN` 个，`at` 跑出去时窗口跟着挪一格(像 iOS 的翻页点)。
 * 返回新的 `start` 和每个点的大小：0 正常，1 小，2 更小，3 不显示。
 */
export function dotSizes(count: number, at: number, start: number): { start: number; sizes: number[] } {
  if (count <= DOTS_SHOWN) return { start: 0, sizes: Array.from({ length: count }, () => 0) };
  let from = Math.min(Math.max(start, 0), count - DOTS_SHOWN);
  if (at < from) from = at;
  else if (at >= from + DOTS_SHOWN) from = at - DOTS_SHOWN + 1;
  const sizes = Array.from({ length: count }, (_, i) => {
    const out = i < from ? from - i : i - (from + DOTS_SHOWN - 1);
    return out <= 0 ? 0 : Math.min(out, 3);
  });
  return { start: from, sizes };
}


/** 头图连着的那篇稿子，按「正在发生」的文章打开。 */
export const heroStory = (hero: HeroEntry): StoryEntry => ({
  id: hero.id, ...hero.package ? { package: hero.package } : {}, ...hero.author ? { author: hero.author } : {}, kind: hero.kind,
  ...hero.eyebrow ? { eyebrow: hero.eyebrow } : {}, ...hero.label ? { label: hero.label } : {}, title: hero.title, body: hero.subtitle,
  ...hero.starts ? { starts: hero.starts } : {}, ...hero.ends ? { ends: hero.ends } : {}, cover: hero.poster, ...hero.posterColors ? { coverColors: hero.posterColors } : {}, article: hero.article,
});
