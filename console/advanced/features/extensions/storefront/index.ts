/**
 * 扩展市场的店面：切换条(发现、分类、榜单、全部，放在页签「扩展市场」右侧)与前三个页面。「全部」是原来的目录面板(搜索、筛选与卡片),
 * 挂在 `allRoot` 里，由调用方创建；店面经 `connect` 拿到它的 `MarketAccess`,读市场列表、开详情、装扩展。
 *
 * 这一版不做个性化：每个用户看到的货架相同，只由市场列表、下载统计与编辑内容(editorial.ts)决定。
 * 页面和榜单类型记在路由里(`section`、`chart`),返回与刷新都回到原处。
 */
import { icon, type ConsoleIconName } from '../../../../base/ui/icons.ts';
import { motionLevel } from '../../../../base/motion.ts';
import type { FeatureContext } from '../../feature.ts';
import type { HitSort, ListedHit, MarketAccess } from '../index.ts';
import { inCatalogCategory, type CatalogCategory } from '../catalog.ts';
import { S as E } from '../strings.ts';
import { S } from './strings.ts';
import { CHART_KINDS, chart, ordered, type ChartKind, type Stats } from './rank.ts';
import { EMPTY_FEED, HERO_MAX, MATH_ATTRIBUTES, MATH_ELEMENTS, articleText, defaultCategoryShelves, defaultShelves, dotSizes, heroStory, shuffled, type ArticleBlock, type Feed, type HappeningKind, type HeroEntry, type ListItem, type MathNode, type PostAuthor, type Shelf, type ShelfStyle, type StoryEntry, type TextRun } from './editorial.ts';
import { fallbackHero } from './fallback.ts';
import { isSvgUrl } from './data.ts';
import { categoryArt, categoryTone } from './category-art.ts';
import { pageSheet } from './sheet.ts';
import { edgeArrow, edgeArrows } from './edges.ts';
import { keepScroll } from '../../../../base/places.ts';
import { get } from '../../../../base/api.ts';
import { listProblem } from '../../../../base/ui/problem.ts';

type Section = 'discover' | 'categories' | 'charts' | 'all';
const SECTIONS: readonly { id: Section; icon: ConsoleIconName }[] = [
  { id: 'discover', icon: 'compass' },
  { id: 'categories', icon: 'grid' },
  { id: 'charts', icon: 'trophy' },
  { id: 'all', icon: 'list' },
];
/** 榜单页每个榜单列出的名次(一排横着翻)。 */
const CHART_SIZE = 30;
/** 点榜单标题去「全部」页时用的筛选和排序，和这个榜的口径对上 */
const CHART_CATALOG: Record<ChartKind, { newOnly?: boolean; sort: HitSort }> = {
  hot: { sort: 'hot' }, rising: { sort: 'rising' }, new: { newOnly: true, sort: 'hot' }, rated: { sort: 'rating' },
};
/** 背景渗透在头图下面再铺多远：从头图下沿上方 40px 起，到这里淡回页面底色(storefront.css)。 */
const GLOW_BELOW = 220;
/** 发现页货架上的个数。 */
const SHELF_SIZE = 12;
/** 文章末尾「更多正在发生」列几篇。 */
const MORE_STORIES = 4;
/**
 * 每篇文章结尾「更多正在发生」抽到的稿子。点开一篇时重新随机抽；
 * 在文章之间退回、去别的设置页再回来照旧(离开 World 页时市场整个拆掉，所以记在模块里);在上的稿子变了才重抽。
 */
const morePicks = new Map<string, { from: string; ids: string[] }>();
/** 页面上一直没有位图加载出来时，SVG 头像最多等这么久就显示。 */
const SVG_WAIT_MS = 1500;

const isSection = (value: unknown): value is Section => SECTIONS.some(entry => entry.id === value);
/**
 * 地址里的类别(`category=`):类别由市场索引定义，索引读到之前认不出，先按样子收下，画的时候再看有没有。「全部」不算。
 */
const isCategoryId = (value: unknown): value is CatalogCategory => typeof value === 'string' && value !== 'all' && /^[a-z][a-z0-9-]*$/.test(value);
const isVideo = (src: string) => /\.(?:mp4|webm|m4v|mov)(?:[?#]|$)/i.test(src);
const isChart = (value: unknown): value is ChartKind => CHART_KINDS.includes(value as ChartKind);
/** 阅读时长：中日文按每分钟约 400 字，其他按每分钟约 220 个词。 */
const readingMinutes = (text: string) => Math.max(1, Math.round(/[\u3040-\u30ff\u4e00-\u9fff]/.test(text) ? text.replace(/\s/g, '').length / 400 : text.split(/\s+/).filter(Boolean).length / 220));

export interface Storefront {
  /** 切换条：调用方放进页签栏，只在扩展市场显示 */
  nav: HTMLElement;
  /** 「全部」页的根，原来的目录面板挂在这里 */
  allRoot: HTMLElement;
  /** 页面区，市场的出错提示放在它的开头 */
  stage: HTMLElement;
  connect(access: MarketAccess): void;
}

/** `root` 放切换条与页面；`page` 是整页(标题与页签所在),发现页头图的背景渗透铺在它里面。 */
export function mountStorefront({ ui, signal, lifecycle, router }: Pick<FeatureContext, 'ui' | 'signal' | 'lifecycle' | 'router'>, root: HTMLElement, page: HTMLElement): Storefront {
  const doc = root.ownerDocument, win = doc.defaultView!;

  const nav = ui.h('nav', 'sf-nav'); nav.setAttribute('aria-label', S.sectionsLabel); nav.hidden = true;
  const stage = ui.h('div', 'sf-stage');
  const pages = {
    discover: ui.h('div', 'sf-page sf-discover'),
    categories: ui.h('div', 'sf-page sf-categories'),
    charts: ui.h('div', 'sf-page sf-charts'),
    all: ui.h('div', 'sf-all'),
  } satisfies Record<Section, HTMLElement>;
  const navButtons = new Map<Section, HTMLButtonElement>();
  for (const { id, icon: name } of SECTIONS) {
    const button = ui.h('button', 'sf-nav-item'); button.type = 'button';
    button.append(icon(doc, name), ui.h('span', '', S.sections[id]));
    button.addEventListener('click', () => go(id), { signal });
    navButtons.set(id, button); nav.append(button);
  }
  stage.append(...Object.values(pages));
  // 每页的滚动位置在本次窗口会话里记着：切到别的页签、别的页面再回来，回到原处(base/places.ts)
  const scrolls = {
    discover: keepScroll(pages.discover, 'market:discover', signal),
    categories: keepScroll(pages.categories, 'market:categories', signal),
    charts: keepScroll(pages.charts, 'market:charts', signal),
  };
  root.append(stage);
  /**
   * SVG 的头像(没有图标时的 Cortico 标志、SVG 图标)几乎马上就画出来，会比别的图片早露面。先藏着(storefront.css),
   * 等页面上第一张位图或视频加载出来再一起显示；一直没有图片时(断网、没有图)SVG_WAIT_MS 后照常显示。只等一次。
   */
  root.dataset.sfMedia = 'wait';
  let svgTimer = 0;
  const mediaReady = () => {
    if (root.dataset.sfMedia !== 'wait') return;
    delete root.dataset.sfMedia;
    win.clearTimeout(svgTimer);
  };
  const isRaster = (target: EventTarget | null) =>
    target instanceof win.HTMLVideoElement || (target instanceof win.HTMLImageElement && !isSvgUrl(target.currentSrc || target.src));
  for (const type of ['load', 'loadeddata']) root.addEventListener(type, event => { if (isRaster(event.target)) mediaReady(); }, { capture: true, signal });
  lifecycle.add(() => win.clearTimeout(svgTimer));
  // 「正在发生」的文章：盖在页面区上面的整页(sheet.ts),路由里带 `story=` 时打开；返回和 Esc 退回上一篇
  const reader = pageSheet(doc, signal, root, 'sf-story-reader', { onToggle: open => { if (!open) playMedia(); }, onBack: () => leaveStory() });
  // 背景渗透：当前头图的模糊版从头图向四周铺到整页的边(标题、页签、切换条之下),在边上淡到透明。
  // 它在页面区外面，跟着头图的位置走；头图滚出页面区时一起淡出。
  const glow = ui.h('div', 'sf-glow'); glow.setAttribute('aria-hidden', 'true');
  page.prepend(glow); lifecycle.add(() => glow.remove());
  let heroBox: HTMLElement | undefined, glowFrame = 0;
  /** 头图里当前那张的序号；头图的视频只在它是当前张、发现页在显示时播放。 */
  let heroAt = 0;
  /**
   * 只播当前头图的视频(背景渗透用封面图，不跟着播);别的张、离开发现页、窗口在后台或动效为「低」时暂停在当前帧。
   */
  function playMedia() {
    const live = !nav.hidden && !pages.discover.hidden && reader.el.hidden && doc.visibilityState === 'visible' && motionLevel(win) !== 'low';
    pages.discover.querySelectorAll<HTMLElement>('.sf-hero').forEach((slide, i) => {
      const video = slide.querySelector<HTMLVideoElement>('.sf-hero-img video');
      if (!video) return;
      if (live && i === heroAt) { if (video.paused) void video.play().catch(() => undefined); }
      else if (!video.paused) video.pause();
    });
  }
  doc.addEventListener('visibilitychange', playMedia, { signal });
  const placeGlow = () => {
    glowFrame = 0;
    // 打开文章时渗透层熄掉(data-on),但头图的位置照量：头图贴着页签栏的排法(storefront.css)看 data-discover,不能因为开文章变
    const hero = heroBox?.isConnected && glow.hasAttribute('data-discover') ? heroBox.getBoundingClientRect() : undefined;
    glow.toggleAttribute('data-hero', !!hero?.width);
    if (!hero?.width) return;
    const slot = page.getBoundingClientRect(), view = pages.discover.getBoundingClientRect();
    const seen = Math.max(0, Math.min(hero.bottom, view.bottom) - Math.max(hero.top, view.top)) / hero.height;
    glow.style.height = `${Math.max(0, hero.bottom - slot.top + GLOW_BELOW)}px`;
    glow.style.setProperty('--sf-hx', `${hero.left - slot.left}px`);
    glow.style.setProperty('--sf-hy', `${hero.top - slot.top}px`);
    glow.style.setProperty('--sf-hw', `${hero.width}px`);
    glow.style.setProperty('--sf-hh', `${hero.height}px`);
    glow.style.setProperty('--sf-seen', seen.toFixed(3));
  };
  const queueGlow = () => { if (!glowFrame) glowFrame = win.requestAnimationFrame(placeGlow); };
  lifecycle.add(() => { for (const video of root.querySelectorAll('video')) { video.pause(); video.removeAttribute('src'); video.load(); } });
  pages.discover.addEventListener('scroll', queueGlow, { passive: true, signal });
  win.addEventListener('resize', queueGlow, { signal });
  if (win.ResizeObserver) { const size = new win.ResizeObserver(queueGlow); size.observe(page); signal.addEventListener('abort', () => size.disconnect(), { once: true }); }
  lifecycle.add(() => { if (glowFrame) win.cancelAnimationFrame(glowFrame); });

  let access: MarketAccess | undefined;
  const title = (hit: ListedHit) => access!.title(hit);
  let section: Section | undefined;
  /** 分类页里点开的类别(地址里的 `category=`);没有时分类页是类别网格 */
  let category: CatalogCategory | undefined;
  /** 点开类别前网格滚到的位置，返回时回到那里 */
  let gridScroll = 0, backToGrid = false;
  let chartKind: ChartKind = 'hot';
  /** 画货架时的下载统计(`MarketAccess.trend`);市场数据读不到时没有，要统计的货架与榜单不出 */
  let stats: Stats | undefined;
  /** 编辑内容，接上市场后读一次 */
  let feed: Feed = EMPTY_FEED;
  /** 编辑内容读到了(或确定读不到)没有；没读到前地址里的文章先不当作找不到 */
  let feedRead = false;
  /** 上次画的是哪一份：栏目、榜单、错误与列表(列表换了才是新的一份，统计跟着列表算)。编辑内容到了另外强制重画。 */
  let drawn: readonly unknown[] = [];
  /** 这次进发现页抽好的头图(打乱后最多 HERO_MAX 张);重画时沿用，离开市场或换到别的栏目再回来时重抽。`from` 是抽的时候在上的那些 */
  let heroPick: { from: string; ids: string[] } | undefined;
  let marketShown = false;
  /** 当前画着的安装按钮位，市场每次重画后换成新的按钮。 */
  let slots: { slot: HTMLElement; name: string }[] = [];

  function go(next: Section, query: Record<string, string> = {}) {
    router.navigate(['world'], { view: 'market', ...next === 'discover' ? {} : { section: next }, ...query });
  }
  function sync() {
    const shown = router.route.segments[0] === 'world' && router.route.query.view === 'market';
    glow.toggleAttribute('data-discover', shown && !isSection(router.route.query.section));
    glow.toggleAttribute('data-on', shown && !isSection(router.route.query.section) && !router.route.query.story);
    nav.hidden = !shown;
    queueGlow(); playMedia();
    const entering = shown && !marketShown;
    marketShown = shown;
    if (!shown) return;
    const { chart, ...rest } = router.route.query;
    const next: Section = isSection(rest.section) ? rest.section : 'discover';
    const nextCategory = next === 'categories' && isCategoryId(rest.category) ? rest.category : undefined;
    const changed = next !== section || nextCategory !== category;
    backToGrid = next === 'categories' && !!category && !nextCategory;
    // 每次进发现页重新抽头图(读文章、退回来不算)
    const reshuffle = next === 'discover' && (changed || entering) && !!heroPick;
    if (reshuffle) heroPick = undefined;
    // `chart=` (from a 「查看榜单」 link) asks to show that chart once: the page scrolls there, and the address drops it, so
    // coming back later keeps the place the user scrolled to instead of jumping to the chart again.
    const toChart = next === 'charts' && isChart(chart);
    if (toChart) { chartKind = chart; chartScroll = true; router.replace(['world'], rest); }
    section = next; category = nextCategory;
    for (const [id, button] of navButtons) button.setAttribute('aria-current', id === next ? 'page' : 'false');
    for (const [id, page] of Object.entries(pages)) page.hidden = id !== next;
    if (changed || toChart || reshuffle) draw(true);
    syncReader();
  }
  lifecycle.own(router.onChange(sync));

  // ---------- 数据 ----------
  const hits = () => access?.hits()?.filter(hit => !hit.supersededBy);
  const byName = () => new Map((hits() ?? []).map(hit => [hit.name, hit]));
  /** 市场索引的类别加上自己的「其他」;索引没读到时只有「其他」 */
  const categoryList = () => [...access?.categories() ?? [], { id: 'other', label: E.catalogCategories.other, hint: S.otherHint, tags: [] }];
  const categoryEntry = (id: CatalogCategory) => categoryList().find(entry => entry.id === id);
  const inCategory = (tags: readonly string[] | undefined, id: CatalogCategory) => inCatalogCategory(access?.categories(), tags, id);

  // ---------- 小部件 ----------
  /**
   * 图片或视频(按扩展名),加载完成前是占位底色(高动态时带微光),加载后淡入；`fallback` 是主图加载不上时换用的图片。视频静音循环，由 `playMedia` 决定播不播。
   * `onShown(primary)` 在显示出来时调用，`primary` 表示显示的是 `src` 而不是 `fallback`。
   * `lazyVideo`:视频先不下载，换到它(`preload` 改成 auto)或开始播时才取。`tint` 是加载前垫的底色(见 `tint`),
   * `first` 是首屏最显眼的那张，马上、优先取。
   */
  interface PictureOptions { fallback?: string; onShown?: (primary: boolean) => void; lazyVideo?: boolean; tint?: string | readonly string[]; first?: boolean }
  function picture(src: string | undefined, cls: string, { fallback, onShown, lazyVideo, tint: colors, first }: PictureOptions = {}) {
    const box = ui.h('span', `sf-img ${cls}`);
    if (lazyVideo) box.dataset.lazy = '';
    if (first) box.dataset.first = '';
    tint(box, colors);
    fill(box, src, fallback, onShown);
    return box;
  }
  function fill(box: HTMLElement, src: string | undefined, fallback: string | undefined, onShown: ((primary: boolean) => void) | undefined, primary = true) {
    const shown = () => { box.dataset.state = 'loaded'; onShown?.(primary); };
    const failed = () => { box.replaceChildren(); if (fallback) fill(box, fallback, undefined, onShown, false); else box.dataset.state = 'failed'; };
    if (!src) { failed(); return; }
    if (isVideo(src)) {
      const video = ui.h('video');
      video.muted = true; video.loop = true; video.playsInline = true; video.preload = box.dataset.lazy === undefined ? 'auto' : 'none';
      if (fallback && !isVideo(fallback)) video.poster = fallback;
      video.disablePictureInPicture = true; video.setAttribute('aria-hidden', 'true'); video.src = src;
      video.addEventListener('loadeddata', () => { shown(); playMedia(); }, { signal, once: true });
      video.addEventListener('error', failed, { signal, once: true });
      box.append(video);
    } else {
      // 首屏最显眼的那张(第一张头图)马上取、优先取;其余进视野再取
      const img = ui.h('img'); img.alt = ''; img.decoding = 'async';
      if (box.dataset.first !== undefined) { img.loading = 'eager'; img.fetchPriority = 'high'; } else img.loading = 'lazy';
      img.src = src;
      img.addEventListener('load', shown, { signal, once: true });
      img.addEventListener('error', failed, { signal, once: true });
      box.append(img);
    }
  }
  /**
   * 图片下载完之前垫的底色:一个颜色是平铺,四个是 2×2(左上、右上、左下、右下)从四角晕开。
   * 写在 `--sf-ph-color` / `--sf-ph` 上,微光(storefront.css)叠在它上面。
   */
  function tint(box: HTMLElement, colors: string | readonly string[] | undefined) {
    // Core 已核对过格式;截图没算出颜色的是空串
    const list = (typeof colors === 'string' ? [colors] : colors ?? []).filter(Boolean);
    if (list.length === 1) box.style.setProperty('--sf-ph-color', list[0]!);
    else if (list.length === 4) {
      const corners = ['0 0', '100% 0', '0 100%', '100% 100%'];
      box.style.setProperty('--sf-ph-color', `color-mix(in srgb, color-mix(in srgb, ${list[0]}, ${list[1]}), color-mix(in srgb, ${list[2]}, ${list[3]}))`);
      box.style.setProperty('--sf-ph', list.map((c, i) => `radial-gradient(at ${corners[i]}, ${c}, transparent 70%)`).join(', '));
    } else return;
    box.dataset.tinted = '';
  }
  /** 包的封面：有截图用截图，没有就用放大的图标叠在它自己的模糊底色上。 */
  function cover(hit: ListedHit, cls: string, shot = 0) {
    const at = hit.screenshots?.[shot] ? shot : 0;
    const src = hit.screenshots?.[at];
    if (src) return picture(src, cls, { tint: hit.screenshotColors?.[at] || undefined });
    const box = ui.h('span', `sf-img sf-art ${cls}`); box.dataset.state = 'loaded';
    const glow = access!.avatar(hit); glow.classList.add('sf-art-glow');
    box.append(glow, access!.avatar(hit));
    return box;
  }
  /** 安装按钮位；按钮本身由市场给，市场重画后换新。 */
  function getSlot(hit: ListedHit) {
    const slot = ui.h('span', 'sf-get');
    slot.append(access!.control(hit, () => slot.querySelector('.extension-get')));
    slots.push({ slot, name: hit.name });
    return slot;
  }
  function refreshSlots() {
    const latest = byName();
    slots = slots.filter(({ slot }) => slot.isConnected);
    for (const { slot, name } of slots) {
      const hit = latest.get(name);
      if (hit && !slot.contains(doc.activeElement)) slot.replaceChildren(access!.control(hit, () => slot.querySelector('.extension-get')));
    }
  }
  /** 卡片上名字下面的那句话：包的简介；装在别的设备上的写是哪台。 */
  function about(hit: ListedHit, cls: string) {
    const el = ui.h('span', cls, hit.device ? E.onDevice(hit.device) : hit.description);
    el.classList.toggle('is-device', !!hit.device);
    return el;
  }
  /** 一行：图标、名字、一句话，点开详情；右边是安装按钮。`rank` 给出时名字前写名次。 */
  function lockup(hit: ListedHit, rank?: number, meta?: string) {
    const row = ui.h('div', 'sf-lockup'); if (rank) row.dataset.rank = String(rank);
    const main = ui.h('button', 'sf-lockup-main'); main.type = 'button';
    const text = ui.h('span', 'sf-lockup-text');
    text.append(ui.h('span', 'sf-lockup-name', title(hit)), meta ? ui.h('span', 'sf-lockup-sub', meta) : about(hit, 'sf-lockup-sub'));
    main.append(...rank ? [ui.h('span', 'sf-lockup-rank', String(rank))] : [], access!.avatar(hit), text);
    main.addEventListener('click', () => access!.open(hit), { signal });
    row.append(main, getSlot(hit));
    return row;
  }
  /**
   * 一条货架：标题、可选的「查看全部」,内容横向滚动；左右翻页和头图一样，是贴在两侧留白里的竖条。
   * `link` 时没有「查看全部」,标题本身带个箭头，点了做 `more`(榜单页)。
   */
  function shelf(heading: string, items: HTMLElement[], opts: { sub?: string; more?: () => void; link?: boolean; cls?: string; tint?: string; color?: string } = {}) {
    const box = ui.h('section', `sf-shelf ${opts.cls ?? ''}`);
    // 有底色的货架放在一块淡淡的色底上，标题也带一点这个颜色
    if (opts.tint) { box.classList.add('sf-panel'); box.style.setProperty('--sf-tint', opts.tint); }
    // 布局给了文字颜色时，标题和「查看全部」都用它，盖过上面带的底色
    if (opts.color) { box.dataset.color = ''; box.style.setProperty('--sf-color', opts.color); }
    const head = ui.h('header', 'sf-shelf-head');
    const titles = ui.h('div', 'sf-shelf-titles');
    const h2 = ui.h('h2', 'sf-shelf-title');
    if (opts.link && opts.more) {
      const link = ui.h('button', 'sf-shelf-link'); link.type = 'button';
      link.append(ui.h('span', '', heading), icon(doc, 'chevron-right')); link.addEventListener('click', opts.more, { signal });
      h2.append(link);
    } else h2.textContent = heading;
    titles.append(h2, ...opts.sub ? [ui.h('p', 'sf-shelf-sub', opts.sub)] : []);
    head.append(titles);
    const row = ui.h('div', 'sf-shelf-row'); row.append(...items);
    if (opts.more && !opts.link) { const more = ui.h('button', 'sf-more', S.seeAll); more.type = 'button'; more.addEventListener('click', opts.more, { signal }); head.append(more); }
    const body = ui.h('div', 'sf-shelf-body'); body.append(row);
    // 翻一屏：可见宽度(去掉内边距)加一道间距，下一屏正好从第一张完整的开始。竖条在两侧留白里，指针进了这一块才露出来
    edgeArrows(row, body, signal, () => {
      const css = win.getComputedStyle(row);
      return row.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) + (parseFloat(css.columnGap) || 0);
    });
    box.append(head, body);
    return box;
  }
  /** 加载中的灰块。 */
  const bone = (cls: string) => ui.h('span', `sf-bone ${cls}`);
  function lockupBones(n: number) {
    return Array.from({ length: n }, () => {
      const row = ui.h('div', 'sf-lockup is-bone');
      const text = ui.h('span', 'sf-lockup-text'); text.append(bone('sf-bone-line'), bone('sf-bone-line is-short'));
      row.append(bone('sf-bone-avatar'), text);
      return row;
    });
  }
  /** 货架的行按列排：每列 `rows` 个。 */
  function columns(items: HTMLElement[], rows: number) {
    const out: HTMLElement[] = [];
    for (let i = 0; i < items.length; i += rows) { const col = ui.h('div', 'sf-column'); col.append(...items.slice(i, i + rows)); out.push(col); }
    return out;
  }

  /**
   * 搜索失败，或市场数据从没读到过(列表是 npm 的搜索结果)时的说明：和「全部」页一样是带「重试」的列表问题框
   * (listProblem)，放在页面内容的固定位置，不另起样式
   */
  function marketProblem(): HTMLElement | undefined {
    const text = access?.failure() || access?.unavailable();
    return text ? listProblem(doc, text, E.refresh, () => access!.retry()) : undefined;
  }

  // ---------- 发现 ----------
  function drawDiscover() {
    const page = pages.discover, list = hits();
    const keep = page.scrollTop;
    const content = ui.h('div', 'sf-discover-content');
    page.replaceChildren(content); glow.replaceChildren(); heroBox = undefined;
    // 读不到市场时也先放兜底头图，离线时页面上起码有东西
    const problem = marketProblem();
    if (!list && problem) { content.append(heroCarousel([fallbackHero()]), problem); return; }
    if (!list) {
      const hero = ui.h('div', 'sf-hero is-bone'); hero.append(bone('sf-bone-fill'));
      const row = ui.h('div', 'sf-shelf-row'); row.append(...Array.from({ length: 3 }, () => { const card = ui.h('div', 'sf-story is-bone'); card.append(bone('sf-bone-fill')); return card; }));
      const lines = ui.h('div', 'sf-shelf-row'); lines.append(...columns(lockupBones(9), 3));
      content.append(hero, bone('sf-bone-title'), row, bone('sf-bone-title'), lines);
      return;
    }
    const named = byName(), now = Date.now();
    // 头图固定在最上面;其余货架按布局排，没有布局时用默认顺序
    content.append(heroCarousel(liveHeroes(named)));
    // 刷新失败(还留着上次的列表)，或市场数据从没读到过(没有编辑内容、认证与下载统计，货架多半是空的)：在头图下说明
    if (problem) content.append(problem);
    for (const spec of feed.pages?.discover ?? defaultShelves(S.certified)) {
      const box = shelfFor(spec, list, named, now);
      if (box) content.append(box);
    }
    page.scrollTop = keep; queueGlow();
  }

  /** 布局里的一个货架；没有内容(或需要下载统计而还没有)时不画。认不出的类型不画。 */
  function shelfFor(spec: Shelf, list: ListedHit[], named: Map<string, ListedHit>, now: number): HTMLElement | undefined {
    const end = stats?.end ?? now;
    const look = { sub: spec.subtitle, tint: spec.tint, color: spec.color };
    switch (spec.type) {
      case 'happening': {
        // 正在发生：开发者的稿子(头图里的除外)、作者的活动，加最近一段有更新说明的新版本；点开是文章
        const kinds = spec.kinds;
        const cards = happenings(named, now).filter(item => !kinds || kinds.includes(item.kind)).map(storyCard);
        return cards.length ? shelf(spec.title ?? S.stories, cards, { ...look, cls: 'sf-stories' }) : undefined;
      }
      case 'collection': {
        const members = spec.packages.map(name => named.get(name)).filter((hit): hit is ListedHit => !!hit);
        return members.length ? row(spec.title, members, spec.style, look) : undefined;
      }
      case 'chart': {
        const top = chart(spec.chart, list, stats, end, SHELF_SIZE).map(entry => entry.hit);
        return top.length ? row(spec.title ?? (spec.chart === 'hot' ? S.hot : S.charts[spec.chart]), top, spec.style, { ...look, more: () => go('charts', { chart: spec.chart }) }) : undefined;
      }
      case 'packages': {
        const q = spec.query, sort = q.sort ?? 'hot';
        // 这个版本还不认识的类别：不知道哪些包算，整排不显示
        if (q.category !== undefined && !categoryEntry(q.category)) return undefined;
        const pool = list.filter(hit => (!q.category || inCategory(hit.tags, q.category)) && (!q.certified || hit.certified) && (!q.official || hit.official) && (q.tags ?? []).every(tag => hit.tags?.includes(tag)));
        const picked = ordered(sort, pool, stats, end).slice(0, q.limit ?? 9);
        const more = () => { access!.showCatalog({ category: q.category, certified: q.certified, official: q.official, tags: q.tags, ...CHART_CATALOG[sort] }); go('all'); };
        return picked.length ? row(spec.title, picked, spec.style, { ...look, more }) : undefined;
      }
      default: return undefined;
    }
  }
  /** 一排包，按样式画：两行小条、大卡片、带名次的三行小条。 */
  function row(heading: string, hits: ListedHit[], style: ShelfStyle, opts: { sub?: string; tint?: string; color?: string; more?: () => void }) {
    if (style === 'tiles') return shelf(heading, hits.map(hit => featureTile(hit)), { ...opts, cls: 'sf-tiles' });
    if (style === 'ranked') return shelf(heading, columns(hits.map((hit, i) => lockup(hit, i + 1)), 3), { ...opts, cls: 'sf-lockups sf-chart' });
    return shelf(heading, columns(hits.map(hit => lockup(hit)), 2), { ...opts, cls: 'sf-lockups' });
  }

  /**
   * 取头图上文字底下那一块的平均颜色：毛玻璃用它当底色(`--sf-hero-tint`),亮的话字换深色(is-light)。
   * 按图在头图里实际露出的样子(铺满、图片的焦点在 50% 30%)取文字块所在的那一块，缩成小图来算。
   * 媒体都经本机服务端(market-file)或随客户端打包，同源，读得到像素；读不到时(画布被禁用)留着封面底色算的那个。
   */
  function measureHero(slide: HTMLElement, copy: HTMLElement, media: HTMLImageElement | HTMLVideoElement | null) {
    if (!media) return;
    const read = (source: HTMLImageElement | HTMLVideoElement) => {
      const sw = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
      const sh = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
      const w = slide.clientWidth || 1000, h = slide.clientHeight || 560;
      if (!sw || !sh) return undefined;
      const scale = Math.max(w / sw, h / sh), vw = w / scale, vh = h / scale;
      const x0 = (sw - vw) * .5, y0 = (sh - vh) * (source instanceof HTMLVideoElement ? .5 : .3);
      const canvas = doc.createElement('canvas'); canvas.width = 32; canvas.height = 20;
      const pen = canvas.getContext('2d', { willReadFrequently: true });
      if (!pen) return undefined;
      // 文字块在头图里的位置；还没排出来时按左下角(横向前一半，纵向后 40%)
      const [rx, ry, rw, rh] = copy.offsetWidth ? [copy.offsetLeft, copy.offsetTop, copy.offsetWidth, copy.offsetHeight] : [0, h * .6, w * .5, h * .4];
      pen.drawImage(source, x0 + rx / scale, y0 + ry / scale, rw / scale, rh / scale, 0, 0, 32, 20);
      const data = pen.getImageData(0, 0, 32, 20).data;
      let r = 0, g = 0, b = 0;
      for (let i = 0; i < data.length; i += 4) { r += data[i]!; g += data[i + 1]!; b += data[i + 2]!; }
      const n = data.length / 4;
      return [r / n, g / n, b / n] as const;
    };
    const apply = (rgb: readonly [number, number, number] | undefined) => {
      if (!rgb) return;
      const [r, g, b] = rgb;
      slide.style.setProperty('--sf-hero-tint', `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`);
      slide.classList.toggle('is-light', (.2126 * r + .7152 * g + .0722 * b) / 255 > .6);
    };
    try { apply(read(media)); } catch { /* 留着封面底色算的 */ }
  }
  /**
   * 头图轮播。头图上只写编辑的文字，左下角垫一块模糊；点头图打开它连着的那篇文章。背景渗透的各层放进页面上的 `glow`。
   */
  function heroCarousel(entries: HeroEntry[]) {
    const named = byName();
    const list = entries.map(entry => ({ entry, name: entry.package ? (named.get(entry.package) ? title(named.get(entry.package)!) : '') : entry.author?.name ?? '' }));
    const stage = ui.h('section', 'sf-hero-stage');
    const box = ui.h('div', 'sf-hero-box');
    const track = ui.h('div', 'sf-hero-track');
    const dots = ui.h('div', 'sf-hero-dots');
    let at = 0, dotStart = 0;
    const slides = list.map(({ entry, name }, i) => {
      const slide = ui.h('article', 'sf-hero');
      // 封面到之前，毛玻璃先用封面左下角(文字所在)的底色
      if (entry.posterColors?.[2]) slide.style.setProperty('--sf-hero-tint', entry.posterColors[2]);
      const open = ui.h('button', 'sf-hero-open'); open.type = 'button'; open.setAttribute('aria-label', name ? `${entry.title} · ${name}` : entry.title); open.dataset.story = entry.id;
      open.addEventListener('click', () => openStory(entry.id, 'hero'), { signal });
      const copy = ui.h('div', 'sf-hero-copy');
      copy.append(ui.h('span', 'sf-hero-eyebrow', labelOf(entry)), ui.h('h2', 'sf-hero-title', entry.title), ui.h('p', 'sf-hero-sub', entry.subtitle));
      // 头图轮播一次只露一张：只有第一张的视频马上下载，别的换到时再取
      const art = picture(entry.video ?? entry.poster, 'sf-hero-img', { fallback: entry.poster, onShown: () => measureHero(slide, copy, art.querySelector('img, video')), lazyVideo: i > 0, tint: entry.posterColors, first: i === 0 });
      slide.append(art, ui.h('span', 'sf-hero-veil'), open, copy);
      const dot = ui.h('button', 'sf-hero-dot'); dot.type = 'button'; dot.setAttribute('aria-label', entry.title);
      dot.addEventListener('click', () => show(i), { signal });
      dots.append(dot);
      return slide;
    });
    // 背后的光晕先用封面的底色铺上,封面到了再换成封面
    const layers = list.map(({ entry }, i) => { const layer = picture(entry.poster, 'sf-glow-img', { tint: entry.posterColors, first: i === 0 }); glow.append(layer); return layer; });
    function show(i: number) {
      at = (i + slides.length) % slides.length;
      track.style.setProperty('--sf-at', String(at));
      slides.forEach((slide, j) => { slide.inert = j !== at; });
      const video = slides[at]!.querySelector('video');
      if (video && video.preload === 'none') video.preload = 'auto';
      layers.forEach((layer, j) => layer.classList.toggle('is-current', j === at));
      heroAt = at; playMedia();
      // 最多 DOTS_SHOWN 个正常大小的点；还有更多的那一边用小点、更小的点提示
      const sizes = dotSizes(slides.length, at, dotStart);
      dotStart = sizes.start;
      [...dots.children].forEach((dot, j) => {
        dot.setAttribute('aria-current', j === at ? 'true' : 'false');
        (dot as HTMLElement).dataset.size = String(sizes.sizes[j]);
      });
    }
    track.append(...slides);
    box.append(track);
    stage.append(box); heroBox = box;
    if (slides.length > 1) { box.append(dots); stage.append(edgeArrow(doc, signal, -1, () => show(at - 1)), edgeArrow(doc, signal, 1, () => show(at + 1))); }
    show(0);
    return stage;
  }
  /**
   * 稿子挂在谁名下：挂扩展的要在列表里(`hit`,署名与安装用它),不挂扩展的要有作者(`author`);都不成时不显示。
   */
  const attach = (story: { package?: string; author?: PostAuthor }, named: Map<string, ListedHit>): { hit: ListedHit } | { author: PostAuthor } | undefined => {
    if (story.package) { const hit = named.get(story.package); return hit && { hit }; }
    return story.author && { author: story.author };
  };
  /**
   * 这次进发现页显示的头图：在上的开发者头图(挂的扩展要在市场列表里)打乱顺序、最多 HERO_MAX 张，同一次进来里重画不变；
   * 一张都没有时是内置的兜底头图。
   */
  function liveHeroes(named: Map<string, ListedHit>): HeroEntry[] {
    const live = feed.heroes.filter(entry => attach(entry, named));
    const from = live.map(entry => entry.id).sort().join(' ');
    if (heroPick?.from !== from) heroPick = { from, ids: shuffled(live.map(entry => entry.id)).slice(0, HERO_MAX) };
    const picked = heroPick.ids.map(id => live.find(entry => entry.id === id)).filter((entry): entry is HeroEntry => !!entry);
    return picked.length ? picked : [fallbackHero()];
  }
  /** 稿子的署名：挂扩展的是扩展，不挂的是作者。 */
  const byline = (item: { hit?: ListedHit; author?: PostAuthor }) => (item.hit ? title(item.hit) : item.author?.name ?? '');
  const bylineAvatar = (item: { hit?: ListedHit; author?: PostAuthor }) => (item.hit ? access!.avatar(item.hit) : access!.avatarImage(item.author?.avatar));
  /**
   * 「正在发生」的条目：卡片和文章共用。挂扩展的有 `hit`(署名与安装用它),不挂扩展的稿子有 `author`。
   * `label` 是眉题(编辑挂的类型,没有时是介绍、活动),卡片、头图与文章里都显示它。
   */
  interface Happening { id: string; hit?: ListedHit; author?: PostAuthor; kind: HappeningKind; label: string; title: string; body: string; note?: string; cover?: string; coverColors?: string[]; article: ArticleBlock[] }
  /** 眉题的文字:兜底头图自带的，编辑挂的类型，认不出或没挂时是稿子的种类。 */
  const labelOf = (entry: { kind: HappeningKind; eyebrow?: string; label?: string }) =>
    entry.label ?? (entry.eyebrow && Object.hasOwn(S.eyebrows, entry.eyebrow) ? S.eyebrows[entry.eyebrow as keyof typeof S.eyebrows] : S.storyKind[entry.kind]);
  /** 活动的截止时间按本机时区写到分钟；秒不是 0 时也写上秒。 */
  const endsAt = (iso: string) => {
    const at = new Date(iso);
    return at.toLocaleString(doc.documentElement.lang || undefined, { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', ...at.getSeconds() ? { second: '2-digit' } : {} });
  };
  /** 一篇稿子(「正在发生」的或头图的)对应的条目;挂不上(见 `attach`)时 undefined。 */
  function happening(story: StoryEntry, named: Map<string, ListedHit>): Happening | undefined {
    const owner = attach(story, named);
    return owner && {
      id: story.id, ...owner, kind: story.kind, label: labelOf(story), title: story.title, body: story.body,
      ...story.kind === 'event' && story.ends ? { note: S.eventEnds(endsAt(story.ends)) } : {}, ...story.cover ? { cover: story.cover } : {}, ...story.coverColors ? { coverColors: story.coverColors } : {}, article: story.article,
    };
  }
  /** 「正在发生」:只有开发者走 PR 投的稿子(头图上的除外),不自动生成；一篇都没有时这一排不显示。 */
  function happenings(named: Map<string, ListedHit>, now: number): Happening[] {
    const out: Happening[] = [];
    for (const story of feed.stories) {
      // 页面开着时跨过了上线或下架时间
      if ((story.starts && Date.parse(story.starts) > now) || (story.ends && Date.parse(story.ends) <= now)) continue;
      const item = happening(story, named);
      if (item) out.push(item);
    }
    return out;
  }
  /** 稿子用自己的封面；最近更新的条目用包的第一张截图。 */
  const itemCover = (item: Happening, cls: string) => (item.cover || !item.hit ? picture(item.cover ?? '', cls, { tint: item.coverColors }) : cover(item.hit, cls));
  /** 卡片上不放安装按钮：点开先读文章，文章里再装。 */
  function storyCard(item: Happening) {
    const card = ui.h('article', 'sf-story');
    const open = ui.h('button', 'sf-story-open'); open.type = 'button'; open.setAttribute('aria-label', item.title); open.dataset.story = item.id;
    open.addEventListener('click', () => openStory(item.id, 'shelf'), { signal });
    const copy = ui.h('div', 'sf-story-copy');
    // 活动的截止时间和眉题同一行，靠右：标题和介绍各留足两行
    const meta = ui.h('div', 'sf-story-meta');
    meta.append(ui.h('span', 'sf-story-kind', item.label), ...item.note ? [ui.h('span', 'sf-story-note', item.note)] : []);
    copy.append(meta, ui.h('h3', 'sf-story-title', item.title), ui.h('p', 'sf-story-body', item.body));
    const app = ui.h('div', 'sf-story-app');
    app.append(bylineAvatar(item), ui.h('span', 'sf-story-name', byline(item)));
    card.append(itemCover(item, 'sf-story-img'), open, copy, app);
    return card;
  }

  // ---------- 文章 ----------
  /**
   * 读过的一串文章：从发现页(头图或「正在发生」)点进来的是第一篇，文章里点「更多正在发生」往后接一篇；
   * 返回一篇篇退回去，退完回到发现页。每篇记着滚到哪里，退回时回到原处。`pushed` 表示这一篇是这里点开、
   * 在浏览历史里新加的一条，返回时退一步历史(和浏览器的后退一致);否则(刷新、直接打开的地址)换掉当前地址。
   */
  let trail: { id: string; pushed: boolean; scroll: number }[] = [];
  let pending: { id: string; next: boolean } | undefined;
  let readerId = '';
  function moreStories(id: string, pool: Happening[], fresh: boolean): Happening[] {
    const posts = pool.filter(entry => entry.id !== id);
    const from = posts.map(entry => entry.id).sort().join(' ');
    let pick = morePicks.get(id);
    if (fresh || pick?.from !== from) morePicks.set(id, pick = { from, ids: shuffled(posts.map(entry => entry.id)).slice(0, MORE_STORIES) });
    return pick.ids.flatMap(other => posts.find(entry => entry.id === other) ?? []);
  }
  function openStory(id: string, from: 'hero' | 'shelf' | 'more') {
    pending = { id, next: from === 'more' };
    go('discover', { story: id });
  }
  function leaveStory() {
    const top = trail.at(-1), prev = trail.at(-2);
    if (top?.pushed) win.history.back();
    else router.replace(['world'], { view: 'market', ...prev ? { story: prev.id } : {} });
  }
  /**
   * 头图的文章和「正在发生」的条目合在一起找。`more` 是文章末尾「更多正在发生」从里面随机抽的:「正在发生」的稿子和在上的头图
   * (挂稿子时头图和「正在发生」分开，读完一篇往下翻时不分),兜底头图不算。
   */
  function readable(list: ListedHit[], named: Map<string, ListedHit>, now: number) {
    const shelf = happenings(named, now);
    const live = (story: StoryEntry) => !(story.starts && Date.parse(story.starts) > now) && !(story.ends && Date.parse(story.ends) <= now);
    const heroes = feed.heroes.map(heroStory).flatMap(story => { const item = happening(story, named); return item ? [{ item, live: live(story) }] : []; });
    // 头图的文章与兜底头图的文章不管在不在显示都能打开(地址可能是点进来时留下的)
    const fallback = happening(heroStory(fallbackHero()), named);
    return { more: [...shelf, ...heroes.filter(h => h.live).map(h => h.item)], all: [...shelf, ...heroes.map(h => h.item), ...fallback ? [fallback] : []] };
  }
  /** 按路由开关文章；市场列表还没到时先不开，到了再开；找不到这篇就回到发现页。 */
  function syncReader() {
    const route = router.route.query;
    const id = router.route.segments[0] === 'world' && route.view === 'market' && !isSection(route.section) && route.story ? route.story : '';
    if (!id) {
      pending = undefined;
      if (reader.isOpen) { trail = []; readerId = ''; reader.close(); }
      return;
    }
    if (id === readerId && reader.isOpen) return;
    // 列表还没到(连不上时要等到超时)也先按空列表找：不挂扩展的稿子(比如内置的兜底头图)用不着列表，马上打开；
    // 挂扩展的找不到就等列表到了再找。编辑内容还没读到时同样先等(从别的设置页回来时市场重新挂上，列表有缓存、编辑内容要重读)
    const list = hits();
    const { more, all } = readable(list ?? [], byName(), Date.now());
    const item = all.find(entry => entry.id === id);
    if (!item) { if (list && feedRead) { trail = []; router.replace(['world'], { view: 'market' }); } return; }
    const opening = !reader.isOpen;
    const clicked = pending?.id === id;
    // 接着读下一篇、退回上一篇，或从发现页重新开始一串
    const at = trail.findIndex(entry => entry.id === id);
    let back = false;
    if (pending?.id === id && pending.next && trail.length) {
      trail.at(-1)!.scroll = reader.el.scrollTop;
      trail.push({ id, pushed: true, scroll: 0 });
    } else if (at >= 0 && at < trail.length - 1) {
      trail.length = at + 1; back = true;
    } else if (at < 0 || opening) trail = [{ id, pushed: pending?.id === id, scroll: 0 }];
    pending = undefined;
    readerId = id;
    // 从发现页打开时整页升上来，正文比封面晚一点到；往下一篇时内容升上来，退回上一篇时从上面落回来。
    // 关上后焦点回到这一串第一篇在发现页上的卡片(发现页可能已经重画过)
    const origin = trail[0]!.id;
    const box = article(item, moreStories(id, more, clicked));
    reader.open(box, {
      opener: () => pages.discover.querySelector<HTMLElement>(`[data-story="${CSS.escape(origin)}"]`),
      from: back ? -16 : 24,
      parts: box.querySelectorAll<HTMLElement>(':scope>:not(.sf-article-cover)'),
    });
    if (back) reader.el.scrollTop = trail.at(-1)!.scroll;
    playMedia();
  }
  /**
   * 文章版式：所有块同一宽度，左右边齐。上面是封面(分类、标题、导语压在模糊垫子上),下面一行署名(扩展、作者、
   * 阅读时长、安装，点扩展开详情);正文里穿插配图、活动要点卡、引言和步骤；结尾是扩展卡(整张点开详情)和别的文章。
   * 返回按钮是整页自带的(sheet.ts)。
   */
  function article(item: Happening, others: Happening[]) {
    const { hit } = item;
    const box = ui.h('div', 'sf-article');

    const head = ui.h('header', 'sf-article-cover');
    const copy = ui.h('div', 'sf-article-headline');
    copy.append(ui.h('span', 'sf-article-kind', item.label), ui.h('h1', 'sf-article-title', item.title), ui.h('p', 'sf-article-dek', item.body));
    head.append(itemCover(item, 'sf-article-img'), ui.h('span', 'sf-article-veil'), copy);

    const blocks = item.article;
    const words = articleText(blocks) + item.body;
    // 署名：挂扩展的点开扩展详情、右边是安装；不挂扩展的只写作者，没有安装
    const line = ui.h('div', 'sf-article-byline');
    const by = ui.h(hit ? 'button' : 'div', 'sf-article-by');
    if (by instanceof win.HTMLButtonElement) by.type = 'button';
    const who = ui.h('span', 'sf-article-who');
    who.append(ui.h('span', 'sf-article-app', byline(item)), ui.h('span', 'sf-article-meta', [hit?.author, item.note, S.readingTime(readingMinutes(words))].filter(Boolean).join(' · ')));
    by.append(bylineAvatar(item), who);
    if (hit) { by.addEventListener('click', () => access!.open(hit), { signal }); line.append(by, getSlot(hit)); }
    else line.append(by);

    const body = ui.h('div', 'sf-article-body');
    appendBlocks(body, blocks);

    const end = ui.h('aside', 'sf-article-end');
    // 挂扩展的文章结尾放扩展卡
    if (hit) {
      const card = ui.h('div', 'sf-article-card');
      const open = ui.h('button', 'sf-article-card-open'); open.type = 'button'; open.setAttribute('aria-label', title(hit));
      open.addEventListener('click', () => access!.open(hit), { signal });
      const text = ui.h('div', 'sf-article-card-text');
      text.append(ui.h('span', 'sf-article-card-label', S.inThisStory), ui.h('strong', 'sf-article-card-name', title(hit)), about(hit, 'sf-article-card-desc'));
      card.append(open, access!.avatar(hit), text, getSlot(hit));
      end.append(card);
    }
    if (others.length) {
      const more = ui.h('nav', 'sf-article-more'); more.setAttribute('aria-label', S.moreStories);
      more.append(ui.h('h2', 'sf-article-more-title', S.moreStories));
      for (const other of others) {
        const row = ui.h('button', 'sf-article-next'); row.type = 'button';
        const words = ui.h('span', 'sf-article-next-text');
        words.append(ui.h('span', 'sf-article-next-kind', other.label), ui.h('span', 'sf-article-next-title', other.title));
        row.append(itemCover(other, 'sf-article-next-img'), words, icon(doc, 'chevron-right'));
        row.addEventListener('click', () => openStory(other.id, 'more'), { signal });
        more.append(row);
      }
      end.append(more);
    }
    box.append(head, line, body, ...end.childElementCount ? [end] : []);
    return box;
  }
  /**
   * 一段文字：加粗、斜体、删除线、行内代码照作者写的画；外部链接(只认 https)在系统浏览器里打开。文字里的 "\n" 是作者写的换行
   * (正文按 pre-line 显示)。
   */
  function rich(el: HTMLElement, runs: readonly TextRun[]) {
    for (const run of runs) {
      // 脚注标注:上标的序号，点了滚到文末那一条
      if (run.note) {
        const mark = ui.h('button', 'sf-article-fn', String(run.note)); mark.type = 'button';
        mark.setAttribute('aria-label', S.footnote(run.note));
        mark.addEventListener('click', () => {
          const note = mark.closest('.sf-article-body')?.querySelector<HTMLElement>(`.sf-article-notes > li:nth-child(${run.note})`);
          if (!note) return;
          note.scrollIntoView({ behavior: 'smooth', block: 'center' });
          note.classList.remove('is-flash'); void note.offsetWidth; note.classList.add('is-flash');
        });
        const sup = ui.h('sup'); sup.append(mark); el.append(sup);
        continue;
      }
      let node: Node = run.math ? mathNode(run.math, false) ?? doc.createTextNode(run.text) : doc.createTextNode(run.text);
      const wrap = (tag: 'code' | 'del' | 'em' | 'strong', cls = '') => { const outer = ui.h(tag, cls); outer.append(node); node = outer; };
      if (run.code) wrap('code', 'sf-article-code');
      if (run.del) wrap('del');
      if (run.em) wrap('em');
      if (run.strong) wrap('strong');
      if (run.href && /^https:\/\//.test(run.href)) {
        const link = ui.h('a', 'sf-article-link'); link.href = run.href; link.target = '_blank'; link.rel = 'noopener noreferrer';
        link.append(node); node = link;
      }
      el.append(node);
    }
    return el;
  }
  /** 照着 MathML 树建元素，浏览器自己画;元素与属性只认白名单上的(Core 已经滤过，这里再守一道)。 */
  function mathNode(tree: MathNode, display: boolean): Element | undefined {
    const build = (node: MathNode): Element | undefined => {
      if (!MATH_ELEMENTS.has(node.t)) return undefined;
      const el = doc.createElementNS('http://www.w3.org/1998/Math/MathML', node.t);
      for (const [k, v] of Object.entries(node.a ?? {})) if (MATH_ATTRIBUTES.has(k)) el.setAttribute(k, v);
      for (const child of node.c ?? []) {
        if (typeof child === 'string') { el.append(child); continue; }
        const kid = build(child);
        if (!kid) return undefined;
        el.append(kid);
      }
      return el;
    };
    const root = tree.t === 'math' ? build(tree) : undefined;
    if (!root) return undefined;
    if (display) root.setAttribute('display', 'block'); else root.removeAttribute('display');
    return root;
  }
  function appendBlocks(parent: HTMLElement, blocks: readonly ArticleBlock[], nested = false) {
    for (const block of blocks) { const node = blockNode(block, nested); if (node) parent.append(node); }
  }
  /** 列表的一项：第一段、任务列表的勾，后面的段落与嵌套的列表。 */
  function listItem(item: ListItem) {
    const li = ui.h('li');
    if (item.checked !== undefined) {
      li.className = 'sf-article-task';
      const box = ui.h('span', `sf-article-check${item.checked ? ' is-checked' : ''}`); box.setAttribute('aria-hidden', 'true');
      if (item.checked) box.append(icon(doc, 'check'));
      li.append(box);
    }
    const first = rich(ui.h('span', 'sf-article-item'), item.runs);
    if (item.checked !== undefined) first.setAttribute('aria-label', `${item.checked ? '☑' : '☐'} ${first.textContent ?? ''}`);
    li.append(first);
    if (item.blocks) appendBlocks(li, item.blocks, true);
    return li;
  }
  function blockNode(block: ArticleBlock, nested: boolean): HTMLElement | undefined {
    switch (block.kind) {
      case 'lede': return rich(ui.h('p', 'sf-article-lede'), block.runs);
      case 'p': return rich(ui.h('p', 'sf-article-p'), block.runs);
      case 'h': return rich(ui.h(`h${block.level}`, `sf-article-h sf-article-h${block.level}`), block.runs);
      case 'quote': {
        // 只有一段、不在别的块里的引用画成居中的大号引言
        const pull = block.blocks.length === 1 && block.blocks[0]!.kind === 'p' && !nested;
        const quote = ui.h('blockquote', `sf-article-quote${pull ? ' is-pull' : ''}`);
        appendBlocks(quote, block.blocks, true);
        return quote;
      }
      case 'steps': {
        const list = ui.h('ol', 'sf-article-steps');
        // 序号是 CSS 计数器画的，从 start 开始
        if (block.start !== undefined) { list.start = block.start; list.style.counterReset = `sf-step ${block.start - 1}`; }
        for (const item of block.items) list.append(listItem(item));
        return list;
      }
      case 'list': {
        const list = ui.h('ul', 'sf-article-list');
        for (const item of block.items) list.append(listItem(item));
        return list;
      }
      case 'table': {
        // 列多时表格可以横着滚，不撑宽正文
        const wrap = ui.h('div', 'sf-article-table');
        const table = ui.h('table');
        const row = (cells: readonly TextRun[][], tag: 'th' | 'td') => {
          const tr = ui.h('tr');
          cells.forEach((cell, i) => { const td = rich(ui.h(tag), cell); const align = block.align?.[i]; if (align) td.style.textAlign = align; tr.append(td); });
          return tr;
        };
        if (block.head) { const head = ui.h('thead'); head.append(row(block.head, 'th')); table.append(head); }
        const body = ui.h('tbody');
        for (const cells of block.rows) body.append(row(cells, 'td'));
        table.append(body);
        wrap.append(table);
        return wrap;
      }
      case 'image': {
        const figure = ui.h('figure', 'sf-article-figure');
        figure.append(picture(block.src, 'sf-article-shot', { tint: block.color }));
        if (block.caption) figure.append(ui.h('figcaption', '', block.caption));
        return figure;
      }
      case 'rule': return ui.h('hr', 'sf-article-rule');
      case 'math': {
        // 独占一段的公式：太宽时在自己的框里横着滚
        const math = mathNode(block.math, true);
        if (!math) return undefined;
        const box = ui.h('div', 'sf-article-math'); box.append(math);
        return box;
      }
      case 'notes': {
        const list = ui.h('ol', 'sf-article-notes');
        for (const item of block.items) list.append(rich(ui.h('li'), item.runs));
        return list;
      }
      default: return undefined;
    }
  }
  /**
   * 大卡片与榜单卡整张被点开用的按钮盖住，指针碰不到下面的文字，截断的文字也就没有悬停说明。指针在按钮上移动时按位置
   * 把进出文字的事件转给 `texts`,和别处一样：指到被截断的那段文字才显示它的全文(hover-hint.ts),点击照旧是按钮的。
   * 「正在发生」的稿子卡与文章末尾的扩展卡不要悬停说明，不用它。
   */
  function hintCut(open: HTMLElement, ...texts: HTMLElement[]) {
    let inside: HTMLElement | null = null;
    const move = (to: HTMLElement | null) => {
      if (to === inside) return;
      const from = inside; inside = to;
      from?.dispatchEvent(new win.MouseEvent('pointerout', { bubbles: true, relatedTarget: to ?? open }));
      to?.dispatchEvent(new win.MouseEvent('pointerover', { bubbles: true, relatedTarget: from ?? open }));
    };
    const at = (x: number, y: number) => texts.find(el => { const r = el.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; }) ?? null;
    open.addEventListener('pointermove', event => move(at(event.clientX, event.clientY)), { signal });
    open.addEventListener('pointerleave', () => move(null), { signal });
  }
  function featureTile(hit: ListedHit) {
    const tile = ui.h('article', 'sf-tile');
    const open = ui.h('button', 'sf-tile-open'); open.type = 'button'; open.setAttribute('aria-label', title(hit));
    open.addEventListener('click', () => access!.open(hit), { signal });
    const foot = ui.h('div', 'sf-tile-foot');
    const name = ui.h('span', 'sf-lockup-name', title(hit)), desc = about(hit, 'sf-lockup-sub');
    const text = ui.h('span', 'sf-lockup-text'); text.append(name, desc);
    foot.append(access!.avatar(hit), text, getSlot(hit));
    tile.append(cover(hit, 'sf-tile-img'), open, foot);
    hintCut(open, name, desc);
    return tile;
  }

  // ---------- 分类 ----------
  /** 分类页：每个类别一张卡片，上面是这一类的色块构成(category-art.ts),下面写名字和一句话；没有扩展的类别不显示。 */
  function drawCategories() {
    const page = pages.categories, list = hits();
    const keep = backToGrid ? gridScroll : page.scrollTop;
    backToGrid = false;
    const grid = ui.h('div', 'sf-category-grid');
    // 色调按类别在索引里的位置轮着取(已知的类别有自己的色调)，所以先编号再挑有扩展的
    // 类别跟着市场列表一起到(索引里定义);到之前是几张骨架卡片
    const shown = list ? categoryList().map((entry, at) => ({ ...entry, at })).filter(({ id }) => list.some(hit => inCategory(hit.tags, id))) : [];
    if (!list && !access?.failure()) for (let i = 0; i < 6; i++) {
      const card = ui.h('div', 'sf-category is-bone'), text = ui.h('span', 'sf-category-text');
      text.append(bone('sf-bone-line is-short'), bone('sf-bone-line'));
      card.append(bone('sf-category-art'), text); grid.append(card);
    }
    for (const { id, label, hint, at } of shown) {
      const card = ui.h('button', 'sf-category'); card.type = 'button'; card.dataset.category = id; card.dataset.tone = categoryTone(id, at);
      const art = ui.h('span', 'sf-category-art'); art.append(categoryArt(doc, id));
      const text = ui.h('span', 'sf-category-text');
      text.append(ui.h('span', 'sf-category-name', label), ui.h('span', 'sf-category-hint', hint));
      card.append(art, text);
      card.addEventListener('click', () => { gridScroll = page.scrollTop; page.scrollTop = 0; go('categories', { category: id }); }, { signal });
      grid.append(card);
    }
    // 从没读到市场数据时没有标签，只分得出「其他」：和别的页一样说明原因
    const problem = marketProblem();
    page.replaceChildren(...problem ? [problem] : [], grid);
    page.scrollTop = keep;
  }

  /**
   * 一个类别自己的页：左上角返回箭头(和从「我的 World」点进 World 页的一样)加类别名，下面按布局(`category:<id>`)堆货架，
   * 没写时是这个类别的热门、上升最快、新品；最后一个按钮进「全部」页看这个类别的全部扩展。
   * 编辑内容还没读到时先是骨架，免得先画默认货架、读到布局后又整页换掉。
   */
  function drawCategory(id: CatalogCategory) {
    const page = pages.categories, list = hits();
    // 索引里没有这个类别(地址是旧的，或类别被改掉了):回到类别网格
    if (list && !categoryEntry(id)) { router.replace(['world'], { view: 'market', section: 'categories' }); return; }
    const keep = page.scrollTop;
    const content = ui.h('div', 'sf-category-page');
    const head = ui.h('div', 'sf-page-head');
    const back = ui.h('button', 'pagetitle-back') as HTMLButtonElement; back.type = 'button';
    back.title = S.backToCategories; back.setAttribute('aria-label', S.backToCategories); back.append(icon(doc, 'arrow-left'));
    back.addEventListener('click', () => go('categories'), { signal });
    head.append(back, ui.h('h2', 'sf-page-title', categoryEntry(id)?.label ?? ''));
    content.append(head);
    page.replaceChildren(content);
    const problem = marketProblem();
    if (problem) content.append(problem);
    if (!list || !feedRead) {
      if (!problem) { const row = ui.h('div', 'sf-shelf-row'); row.append(...columns(lockupBones(9), 3)); content.append(bone('sf-bone-title'), row); }
      return;
    }
    const named = byName(), now = Date.now();
    let shown = 0;
    for (const spec of feed.pages?.[`category:${id}`] ?? defaultCategoryShelves(id, S.charts)) {
      const box = shelfFor(spec, list, named, now);
      if (box) { content.append(box); shown++; }
    }
    if (!shown && !problem) content.append(ui.h('p', 'sf-empty', S.categoryEmpty));
    if (list.some(hit => inCategory(hit.tags, id))) {
      const all = ui.button(S.categoryAll, { onClick: () => { access!.showCatalog({ category: id }); go('all'); } });
      all.classList.add('sf-category-all'); content.append(all);
    }
    page.scrollTop = keep;
  }

  // ---------- 榜单 ----------
  /** 路由里带 `chart=` 进来时，画完滚到那个榜单；之后重画(统计到了、安装状态变了)不再滚。 */
  let chartScroll = false;
  /**
   * 榜单页：四个榜单上下排，每个是一排横着翻的大卡片(名次、大图标、名字、一句话、指标、安装)。
   * 下载榜要下载统计，统计没到时那几排先放灰块；好评榜只看投票，不等统计。
   */
  function drawCharts() {
    const page = pages.charts, list = hits();
    const keep = page.scrollTop;
    const content = ui.h('div', 'sf-charts-content');
    page.replaceChildren(content);
    // 没有列表，或市场数据从没读到过(没有下载统计与评分，四个榜都排不出来)：只说明原因；刷新失败时说明放在榜单上面
    const problem = marketProblem();
    if (problem) { content.append(problem); if (!list || access?.unavailable()) return; }
    for (const kind of CHART_KINDS) {
      const opts = { more: () => { access!.showCatalog(CHART_CATALOG[kind]); go('all'); }, link: true, cls: 'sf-rank-shelf' };
      let box: HTMLElement;
      if (!list) box = shelf(S.charts[kind], rankBones(), opts);
      else {
        const ranked = chart(kind, list, stats, stats?.end ?? Date.now(), CHART_SIZE);
        box = shelf(S.charts[kind], ranked.map(({ hit }, i) => rankCard(hit, i + 1)), opts);
        if (!ranked.length) box.append(ui.h('p', 'sf-empty', S.chartEmpty));
      }
      box.dataset.chart = kind;
      content.append(box);
    }
    if (chartScroll && list) {
      // 刚打开市场时页面区可能还没排出来，等它有了高度再滚；期间重画了就交给新画的这一份
      const target = content.querySelector<HTMLElement>(`[data-chart="${chartKind}"]`);
      const scroll = (tries: number) => {
        if (!target?.isConnected || !chartScroll) return;
        if (page.clientHeight) { chartScroll = false; target.scrollIntoView({ block: 'start' }); scrolls.charts.hold(); }
        else if (tries) win.requestAnimationFrame(() => scroll(tries - 1));
      };
      scroll(60);
    } else page.scrollTop = keep;
  }
  /** 榜单的一张卡：左上角名次，正中大图标、名字、两行简介，底下安装；整张点开详情。 */
  function rankCard(hit: ListedHit, rank: number) {
    const card = ui.h('article', 'sf-rank-card'); card.dataset.rank = String(rank);
    const open = ui.h('button', 'sf-rank-open'); open.type = 'button'; open.setAttribute('aria-label', `${rank} · ${title(hit)}`);
    open.addEventListener('click', () => access!.open(hit), { signal });
    // 名字后面跟认证标，悬停它看说明
    const name = ui.h('span', 'sf-rank-name', title(hit)), desc = about(hit, 'sf-rank-desc');
    const head = ui.h('span', 'sf-rank-head'); head.append(name);
    if (hit.certified) head.append(access!.certifiedMark());
    card.append(open, ui.h('span', 'sf-rank-no', String(rank)), access!.avatar(hit), head, desc, getSlot(hit));
    hintCut(open, name, desc);
    return card;
  }
  function rankBones() {
    return Array.from({ length: 5 }, () => {
      const card = ui.h('div', 'sf-rank-card is-bone');
      card.append(bone('sf-bone-avatar'), bone('sf-bone-line'), bone('sf-bone-line is-short'));
      return card;
    });
  }

  // ---------- 重画 ----------
  function draw(force = false) {
    const list = hits();
    // 有内容可画了才开始计时：在这之前是骨架，没有头像。「全部」页也算，它的头像同样等着
    if ((list || access?.failure()) && !svgTimer && root.dataset.sfMedia === 'wait') svgTimer = win.setTimeout(mediaReady, SVG_WAIT_MS);
    if (!section || section === 'all') return;
    stats = access?.trend();
    // 列表没变时 access.hits() 给的是同一个数组(统计跟着列表算)
    const now = [section, category, access?.failure(), access?.hits()];
    if (!force && now.every((v, i) => v === drawn[i])) { refreshSlots(); return; }
    drawn = now;
    slots = slots.filter(({ slot }) => slot.isConnected && !pages[section!].contains(slot));
    if (section === 'discover') drawDiscover();
    else if (section === 'categories') { if (category) drawCategory(category); else drawCategories(); }
    else drawCharts();
  }

  return {
    nav, allRoot: pages.all, stage,
    connect(own) {
      access = own;
      const stop = own.subscribe(() => { draw(); syncReader(); });
      lifecycle.add(() => { stop(); });
      sync(); draw(true);
      // 读不到时(市场数据从没读到过)是空的编辑内容：发现页只剩自动的货架
      void get<Feed>('/api/extensions/feed', { signal }).catch(() => EMPTY_FEED).then(value => { if (signal.aborted) return; feed = value; feedRead = true; draw(true); syncReader(); });
    },
  };
}
