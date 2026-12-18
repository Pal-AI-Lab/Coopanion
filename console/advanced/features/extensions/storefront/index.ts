/**
 * 扩展市场的店面：切换条(发现、分类、榜单、全部，放在页签「扩展市场」右侧)与前三个页面。「全部」是原来的目录面板(搜索、筛选与卡片),
 * 挂在 `allRoot` 里，由调用方创建；店面经 `connect` 拿到它的 `MarketAccess`,读市场列表、开详情、装扩展。
 *
 * 这一版不做个性化：每个用户看到的货架相同，只由市场列表、两周下载统计与编辑内容(editorial.ts)决定。
 * 页面和榜单类型记在路由里(`section`、`chart`),返回与刷新都回到原处。
 */
import { icon, type ConsoleIconName } from '../../../../base/ui/icons.ts';
import { motionLevel } from '../../../../base/motion.ts';
import type { FeatureContext } from '../../feature.ts';
import type { HitSort, ListedHit, MarketAccess } from '../index.ts';
import { CATALOG_CATEGORY_IDS, inCatalogCategory, type CatalogCategory } from '../catalog.ts';
import { S as E } from '../strings.ts';
import { S } from './strings.ts';
import { loadStats } from './data.ts';
import { CHART_KINDS, certified, chart, newPicks, recentUpdates, type ChartKind, type Stats } from './rank.ts';
import { collections, heroStories, heroes, stories, type ArticleBlock } from './editorial.ts';
import { CATEGORY_TONES, categoryArt } from './category-art.ts';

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
/** 文章进场、退场时边缘羽化的宽度(px)。 */
const FEATHER = 80;
/** 文章末尾「更多正在发生」列几篇。 */
const MORE_STORIES = 4;

const isSection = (value: unknown): value is Section => SECTIONS.some(entry => entry.id === value);
const isVideo = (src: string) => /\.(?:mp4|webm|m4v|mov)(?:[?#]|$)/i.test(src);
const isChart = (value: unknown): value is ChartKind => CHART_KINDS.includes(value as ChartKind);
/** 统计区间的结束时刻：新品与上升按它算，快照旧了也不会把新品算老。 */
const windowEnd = (stats: Stats) => Date.parse(`${stats.to}T23:59:59Z`);
/** 阅读时长：中日文按每分钟约 400 字，其他按每分钟约 220 个词。 */
const readingMinutes = (text: string) => Math.max(1, Math.round(/[\u3040-\u30ff\u4e00-\u9fff]/.test(text) ? text.replace(/\s/g, '').length / 400 : text.split(/\s+/).filter(Boolean).length / 220));
const title = (hit: ListedHit) => hit.displayName || hit.name.replace(/^cortico-world-/, '');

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
  const smooth = (): ScrollBehavior => motionLevel(win) === 'low' ? 'instant' : 'smooth';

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
  // 「正在发生」的文章：盖在页面区上面，路由里带 `story=` 时打开
  const reader = ui.h('section', 'sf-reader'); reader.hidden = true;
  root.append(stage, reader);
  // 背景渗透：当前头图的模糊版从头图向四周铺到整页的边(标题、页签、切换条之下),在边上淡到透明。
  // 它在页面区外面，跟着头图的位置走；头图滚出页面区时一起淡出。
  const glow = ui.h('div', 'sf-glow'); glow.setAttribute('aria-hidden', 'true');
  page.prepend(glow); lifecycle.add(() => glow.remove());
  let heroBox: HTMLElement | undefined, glowFrame = 0;
  /** 头图里当前那张的序号；头图的视频与背景渗透里的同一段视频只在它是当前张、发现页在显示时播放。 */
  let heroAt = 0;
  /**
   * 只播当前头图的视频(和渗透层里同一段，对齐到同一时刻);别的张、离开发现页、窗口在后台或动效为「低」时暂停在当前帧。
   */
  function playMedia() {
    const live = !nav.hidden && !pages.discover.hidden && reader.hidden && doc.visibilityState === 'visible' && motionLevel(win) !== 'low';
    const slides = pages.discover.querySelectorAll<HTMLElement>('.sf-hero');
    const layers = glow.querySelectorAll<HTMLElement>('.sf-glow-img');
    slides.forEach((slide, i) => {
      const front = slide.querySelector<HTMLVideoElement>('.sf-hero-img video'), back = layers[i]?.querySelector('video');
      for (const video of [front, back]) {
        if (!video) continue;
        if (live && i === heroAt) {
          if (video === back && front) video.currentTime = front.currentTime;
          if (video.paused) void video.play().catch(() => undefined);
        } else if (!video.paused) video.pause();
      }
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
  lifecycle.add(() => { for (const video of [...root.querySelectorAll('video'), ...glow.querySelectorAll('video')]) { video.pause(); video.removeAttribute('src'); video.load(); } });
  pages.discover.addEventListener('scroll', queueGlow, { passive: true, signal });
  win.addEventListener('resize', queueGlow, { signal });
  if (win.ResizeObserver) { const size = new win.ResizeObserver(queueGlow); size.observe(page); signal.addEventListener('abort', () => size.disconnect(), { once: true }); }
  lifecycle.add(() => { if (glowFrame) win.cancelAnimationFrame(glowFrame); });

  let access: MarketAccess | undefined;
  let section: Section | undefined;
  let chartKind: ChartKind = 'hot';
  let stats: Stats | undefined, statsError = '', statsLoading = false, statsFor = '';
  /** 上次画货架时的数据；变了才重画，只是安装状态变了时只换安装按钮。 */
  let drawnKey = '';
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
    if (!shown) return;
    const next: Section = isSection(router.route.query.section) ? router.route.query.section : 'discover';
    const kind: ChartKind = isChart(router.route.query.chart) ? router.route.query.chart : 'hot';
    const changed = next !== section || kind !== chartKind;
    if (changed && next === 'charts' && isChart(router.route.query.chart)) chartScroll = true;
    section = next; chartKind = kind;
    for (const [id, button] of navButtons) button.setAttribute('aria-current', id === next ? 'page' : 'false');
    for (const [id, page] of Object.entries(pages)) page.hidden = id !== next;
    if (changed) draw(true);
    syncReader();
  }
  lifecycle.own(router.onChange(sync));

  // ---------- 数据 ----------
  const hits = () => access?.hits()?.filter(hit => !hit.supersededBy);
  const byName = () => new Map((hits() ?? []).map(hit => [hit.name, hit]));
  function requestStats() {
    const list = hits();
    if (!list?.length || statsLoading) return;
    const key = list.map(hit => hit.name).join(',');
    if (key === statsFor && (stats || statsError)) return;
    statsLoading = true; statsError = ''; statsFor = key;
    loadStats().then(
      value => { stats = value; access?.setTrend({ ...value, end: windowEnd(value) }); },
      (err: unknown) => { statsError = err instanceof Error ? err.message : String(err); },
    ).finally(() => { statsLoading = false; if (!signal.aborted) draw(); });
  }
  const warned = (hit: ListedHit) => (hit.tags ?? []).some(id => access?.tags()[id]?.style === 'warning');

  // ---------- 小部件 ----------
  /** 图片：加载完成前是占位底色(高动态时带微光),加载后淡入；加载失败留占位底色。 */
  /**
   * 图片或视频(按扩展名);`fallback` 是主图加载不上时换用的图片。视频静音循环，由 `playMedia` 决定播不播。
   * `onShown(primary)` 在显示出来时调用，`primary` 表示显示的是 `src` 而不是 `fallback`。
   */
  function picture(src: string | undefined, cls: string, fallback?: string, onShown?: (primary: boolean) => void) {
    const box = ui.h('span', `sf-img ${cls}`);
    fill(box, src, fallback, onShown);
    return box;
  }
  function fill(box: HTMLElement, src: string | undefined, fallback: string | undefined, onShown: ((primary: boolean) => void) | undefined, primary = true) {
    const shown = () => { box.dataset.state = 'loaded'; onShown?.(primary); };
    const failed = () => { box.replaceChildren(); if (fallback) fill(box, fallback, undefined, onShown, false); else box.dataset.state = 'failed'; };
    if (!src) { failed(); return; }
    if (isVideo(src)) {
      const video = ui.h('video');
      video.muted = true; video.loop = true; video.playsInline = true; video.preload = 'auto';
      video.disablePictureInPicture = true; video.setAttribute('aria-hidden', 'true'); video.src = src;
      video.addEventListener('loadeddata', () => { shown(); playMedia(); }, { signal, once: true });
      video.addEventListener('error', failed, { signal, once: true });
      box.append(video);
    } else {
      const img = ui.h('img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.src = src;
      img.addEventListener('load', shown, { signal, once: true });
      img.addEventListener('error', failed, { signal, once: true });
      box.append(img);
    }
  }
  /** 包的封面：有截图用截图，没有就用放大的图标叠在它自己的模糊底色上。 */
  function cover(hit: ListedHit, cls: string, shot = 0) {
    const src = hit.screenshots?.[shot] ?? hit.screenshots?.[0];
    if (src) return picture(src, cls);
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
  /** 一行：图标、名字、一句话，点开详情；右边是安装按钮。`rank` 给出时名字前写名次。 */
  function lockup(hit: ListedHit, rank?: number, meta?: string) {
    const row = ui.h('div', 'sf-lockup'); if (rank) row.dataset.rank = String(rank);
    const main = ui.h('button', 'sf-lockup-main'); main.type = 'button';
    const text = ui.h('span', 'sf-lockup-text');
    text.append(ui.h('span', 'sf-lockup-name', title(hit)), ui.h('span', 'sf-lockup-sub', meta ?? hit.description));
    main.append(...rank ? [ui.h('span', 'sf-lockup-rank', String(rank))] : [], access!.avatar(hit), text);
    main.addEventListener('click', () => access!.open(hit), { signal });
    row.append(main, getSlot(hit));
    return row;
  }
  /**
   * 一条货架：标题、可选的「查看全部」,内容横向滚动；左右翻页和头图一样，是贴在两侧留白里的竖条。
   * `link` 时没有「查看全部」,标题本身带个箭头，点了做 `more`(榜单页)。
   */
  function shelf(heading: string, items: HTMLElement[], opts: { sub?: string; more?: () => void; link?: boolean; cls?: string } = {}) {
    const box = ui.h('section', `sf-shelf ${opts.cls ?? ''}`);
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
    // 翻一屏：可见宽度(去掉内边距)加一道间距，下一屏正好从第一张完整的开始
    const page = (dir: number) => {
      const css = win.getComputedStyle(row);
      const span = row.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) + (parseFloat(css.columnGap) || 0);
      row.scrollBy({ left: dir * span, behavior: smooth() });
    };
    const prev = edgeArrow(-1, () => page(-1)), next = edgeArrow(1, () => page(1));
    const paint = () => { prev.disabled = row.scrollLeft < 4; next.disabled = row.scrollLeft + row.clientWidth > row.scrollWidth - 4; };
    row.addEventListener('scroll', paint, { passive: true, signal });
    win.requestAnimationFrame(paint);
    if (win.ResizeObserver) { const size = new win.ResizeObserver(paint); size.observe(row); signal.addEventListener('abort', () => size.disconnect(), { once: true }); }
    const body = ui.h('div', 'sf-shelf-body'); body.append(row, prev, next);
    box.append(head, body);
    return box;
  }
  /** 翻页的竖条：放在内容两侧的留白里，指针进了那一块(头图或货架连同两边留白)才露出来；翻不动时不显示。 */
  function edgeArrow(dir: -1 | 1, run: () => void) {
    const label = dir < 0 ? S.prev : S.next;
    const button = ui.h('button', `sf-edge-arrow ${dir < 0 ? 'is-prev' : 'is-next'}`); button.type = 'button'; button.setAttribute('aria-label', label); button.title = label;
    button.append(icon(doc, dir < 0 ? 'chevron-left' : 'chevron-right')); button.addEventListener('click', run, { signal });
    return button;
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
  function problem(text: string, retry: () => void) {
    const box = ui.h('div', 'sf-problem');
    box.append(ui.h('span', '', text), ui.button(S.retry, { size: 'sm', onClick: retry }));
    return box;
  }

  // ---------- 发现 ----------
  function drawDiscover() {
    const page = pages.discover, list = hits();
    const keep = page.scrollTop;
    const content = ui.h('div', 'sf-discover-content');
    page.replaceChildren(content); glow.replaceChildren(); heroBox = undefined;
    if (!list && access?.failure()) { content.append(ui.h('p', 'sf-problem', access.failure())); return; }
    if (!list) {
      const hero = ui.h('div', 'sf-hero is-bone'); hero.append(bone('sf-bone-fill'));
      const row = ui.h('div', 'sf-shelf-row'); row.append(...Array.from({ length: 3 }, () => { const card = ui.h('div', 'sf-story is-bone'); card.append(bone('sf-bone-fill')); return card; }));
      const lines = ui.h('div', 'sf-shelf-row'); lines.append(...columns(lockupBones(9), 3));
      content.append(hero, bone('sf-bone-title'), row, bone('sf-bone-title'), lines);
      return;
    }
    const named = byName(), now = Date.now();
    // 头图
    const heroList = heroes().map(entry => ({ entry, hit: named.get(entry.package) })).filter((pair): pair is { entry: typeof pair.entry; hit: ListedHit } => !!pair.hit);
    if (heroList.length) content.append(heroCarousel(heroList));
    // 正在发生：编辑写的专题、作者的活动，加最近两周有更新说明的新版本；点开是文章
    const storyCards = happenings(list, named, now).map(storyCard);
    if (storyCards.length) content.append(shelf(S.stories, storyCards, { cls: 'sf-stories' }));
    // 主题合集：前两个之后插 Coo 认证，再接剩下的
    const themed = collections().map(collection => {
      const members = collection.packages.map(name => named.get(name)).filter((hit): hit is ListedHit => !!hit);
      return members.length ? shelf(collection.title, columns(members.map(hit => lockup(hit)), 2), { sub: collection.subtitle, cls: 'sf-lockups' }) : undefined;
    }).filter((box): box is HTMLElement => !!box);
    content.append(...themed.slice(0, 2));
    const coo = certified(list, stats).slice(0, SHELF_SIZE);
    if (coo.length) content.append(shelf(S.certified, coo.map(hit => featureTile(hit)), { more: () => { access!.showCatalog({ certified: true }); go('all'); }, cls: 'sf-tiles sf-certified' }));
    content.append(...themed.slice(2));
    // 热门榜、本周新品精选：要两周统计
    if (stats) {
      const end = windowEnd(stats);
      const top = chart('hot', list, stats, end, SHELF_SIZE);
      if (top.length) content.append(shelf(S.hot, columns(top.map((entry, i) => lockup(entry.hit, i + 1)), 3), { more: () => go('charts', { chart: 'hot' }), cls: 'sf-lockups sf-chart' }));
      const picks = newPicks(list, stats, end, warned, 8);
      if (picks.length) content.append(shelf(S.newPicks, picks.map(hit => featureTile(hit)), { cls: 'sf-tiles' }));
    } else if (statsError) content.append(problem(S.statsFailed(statsError), retryStats));
    else {
      const lines = ui.h('div', 'sf-shelf-row'); lines.append(...columns(lockupBones(9), 3));
      content.append(bone('sf-bone-title'), lines);
    }
    page.scrollTop = keep; queueGlow();
  }
  function retryStats() { statsError = ''; statsFor = ''; draw(true); requestStats(); }

  /**
   * 取头图上文字底下那一块的平均颜色：毛玻璃用它当底色(`--sf-hero-tint`),亮的话字换深色(is-light)。
   * 按图在头图里实际露出的样子(铺满、图片的焦点在 50% 30%)取文字块所在的那一块，缩成小图来算。
   * 别的站的图不让读像素时，用允许跨站的副本再试；还是不行就当暗图，底色用黑。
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
    try { apply(read(media)); return; } catch { /* 跨站的图不让读，下面换副本 */ }
    if (media instanceof HTMLVideoElement) return;
    const probe = new win.Image(); probe.crossOrigin = 'anonymous';
    probe.addEventListener('load', () => { try { apply(read(probe)); } catch { /* 当暗处理 */ } }, { signal, once: true });
    probe.src = media.currentSrc || media.src;
  }
  /**
   * 头图轮播。头图上只写编辑的文字，左下角垫一块模糊；点头图打开它连着的那篇文章。背景渗透的各层放进页面上的 `glow`。
   */
  function heroCarousel(list: { entry: ReturnType<typeof heroes>[number]; hit: ListedHit }[]) {
    const stage = ui.h('section', 'sf-hero-stage');
    const box = ui.h('div', 'sf-hero-box');
    const track = ui.h('div', 'sf-hero-track');
    const dots = ui.h('div', 'sf-hero-dots');
    let at = 0;
    const slides = list.map(({ entry, hit }, i) => {
      const slide = ui.h('article', 'sf-hero');
      const open = ui.h('button', 'sf-hero-open'); open.type = 'button'; open.setAttribute('aria-label', `${entry.title} · ${title(hit)}`); open.dataset.story = entry.story;
      open.addEventListener('click', () => openStory(entry.story, 'hero'), { signal });
      const copy = ui.h('div', 'sf-hero-copy');
      copy.append(ui.h('span', 'sf-hero-eyebrow', entry.eyebrow), ui.h('h2', 'sf-hero-title', entry.title), ui.h('p', 'sf-hero-sub', entry.subtitle));
      const art = picture(entry.media ?? hit.screenshots?.[0], 'sf-hero-img', hit.screenshots?.[0], () => measureHero(slide, copy, art.querySelector('img, video')));
      slide.append(art, ui.h('span', 'sf-hero-veil'), open, copy);
      const dot = ui.h('button', 'sf-hero-dot'); dot.type = 'button'; dot.setAttribute('aria-label', entry.title);
      dot.addEventListener('click', () => show(i), { signal });
      dots.append(dot);
      return slide;
    });
    const layers = list.map(({ entry, hit }) => { const layer = picture(entry.media ?? hit.screenshots?.[0], 'sf-glow-img', hit.screenshots?.[0]); glow.append(layer); return layer; });
    function show(i: number) {
      at = (i + slides.length) % slides.length;
      track.style.setProperty('--sf-at', String(at));
      slides.forEach((slide, j) => { slide.inert = j !== at; });
      layers.forEach((layer, j) => layer.classList.toggle('is-current', j === at));
      heroAt = at; playMedia();
      [...dots.children].forEach((dot, j) => dot.setAttribute('aria-current', j === at ? 'true' : 'false'));
    }
    track.append(...slides);
    box.append(track);
    stage.append(box); heroBox = box;
    if (slides.length > 1) { box.append(dots); stage.append(edgeArrow(-1, () => show(at - 1)), edgeArrow(1, () => show(at + 1))); }
    show(0);
    return stage;
  }
  /** 「正在发生」的条目：卡片和文章共用。 */
  interface Happening { id: string; hit: ListedHit; kind: 'story' | 'event' | 'update'; title: string; body: string; note?: string; article?: ArticleBlock[] }
  function happenings(list: ListedHit[], named: Map<string, ListedHit>, now: number): Happening[] {
    const today = new Date(now).toISOString().slice(0, 10);
    const out: Happening[] = [];
    for (const story of stories()) {
      const hit = named.get(story.package);
      if (!hit || (story.ends && story.ends < today)) continue;
      out.push({ id: story.id, hit, kind: story.kind, title: story.title, body: story.body, ...story.ends ? { note: S.eventEnds(story.ends) } : {}, article: story.article });
    }
    for (const hit of recentUpdates(list, stats, now, 4))
      out.push({ id: `update:${hit.name}`, hit, kind: 'update', title: title(hit), body: hit.description, note: `${S.updated(hit.version)} · ${hit.date!.slice(0, 10)}` });
    return out;
  }
  /** 卡片上不放安装按钮：点开先读文章，文章里再装。 */
  function storyCard(item: Happening) {
    const card = ui.h('article', 'sf-story');
    const open = ui.h('button', 'sf-story-open'); open.type = 'button'; open.setAttribute('aria-label', item.title); open.dataset.story = item.id;
    open.addEventListener('click', () => openStory(item.id, 'shelf'), { signal });
    const copy = ui.h('div', 'sf-story-copy');
    copy.append(ui.h('span', 'sf-story-kind', S.storyKind[item.kind]), ui.h('h3', 'sf-story-title', item.title), ui.h('p', 'sf-story-body', item.body), ...item.note ? [ui.h('span', 'sf-story-note', item.note)] : []);
    const app = ui.h('div', 'sf-story-app');
    app.append(access!.avatar(item.hit), ui.h('span', 'sf-story-name', title(item.hit)));
    card.append(cover(item.hit, 'sf-story-img', 1), open, copy, app);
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
  /** 关闭文章的动画；动画中又打开文章时取消它。 */
  let leaving: Animation | undefined;
  function openStory(id: string, from: 'hero' | 'shelf' | 'more') {
    pending = { id, next: from === 'more' };
    go('discover', { story: id });
  }
  function leaveStory() {
    const top = trail.at(-1), prev = trail.at(-2);
    if (top?.pushed) win.history.back();
    else router.replace(['world'], { view: 'market', ...prev ? { story: prev.id } : {} });
  }
  /** 头图的文章和「正在发生」的条目合在一起找。 */
  function readable(list: ListedHit[], named: Map<string, ListedHit>, now: number) {
    const shelf = happenings(list, named, now);
    const fixed = heroStories().flatMap((story): Happening[] => { const hit = named.get(story.package); return hit ? [{ id: story.id, hit, kind: story.kind, title: story.title, body: story.body, article: story.article }] : []; });
    return { shelf, all: [...shelf, ...fixed] };
  }
  /** 按路由开关文章；市场列表还没到时先不开，到了再开；找不到这篇就回到发现页。 */
  function syncReader() {
    const route = router.route.query;
    const id = router.route.segments[0] === 'world' && route.view === 'market' && !isSection(route.section) && route.story ? route.story : '';
    if (!id) {
      pending = undefined;
      if (!reader.hidden && !leaving) {
        const origin = trail[0]?.id ?? readerId;
        trail = []; readerId = '';
        const focused = reader.contains(doc.activeElement) || doc.activeElement === doc.body;
        const done = () => {
          leaving = undefined;
          reader.classList.remove('is-moving');
          reader.hidden = true; reader.replaceChildren();
          playMedia();
          if (focused) pages.discover.querySelector<HTMLElement>(`[data-story="${CSS.escape(origin)}"]`)?.focus({ preventScroll: true });
        };
        if (motionLevel(win) === 'low' || !reader.animate) done();
        else {
          // 落下时边缘一起羽化开(storefront.css 的 is-moving),看不到整块的硬边
          reader.classList.add('is-moving');
          leaving = reader.animate([{ opacity: 1, transform: 'none', '--sf-feather': '0px' }, { '--sf-feather': `${FEATHER}px`, offset: .3 }, { opacity: 0, transform: 'translateY(24px)', '--sf-feather': `${FEATHER}px` }], { duration: 170, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
          void leaving.finished.then(() => { leaving?.cancel(); done(); }, () => undefined);
        }
      }
      return;
    }
    if (id === readerId && !leaving) return;
    const list = hits();
    if (!list) return;
    const { shelf, all } = readable(list, byName(), Date.now());
    const item = all.find(entry => entry.id === id);
    if (!item) { trail = []; router.replace(['world'], { view: 'market' }); return; }
    const opening = reader.hidden || !!leaving;
    if (leaving) { leaving.cancel(); leaving = undefined; }
    // 接着读下一篇、退回上一篇，或从发现页重新开始一串
    const at = trail.findIndex(entry => entry.id === id);
    let back = false;
    if (pending?.id === id && pending.next && trail.length) {
      trail.at(-1)!.scroll = reader.scrollTop;
      trail.push({ id, pushed: true, scroll: 0 });
    } else if (at >= 0 && at < trail.length - 1) {
      trail.length = at + 1; back = true;
    } else if (at < 0 || opening) trail = [{ id, pushed: pending?.id === id, scroll: 0 }];
    pending = undefined;
    readerId = id;
    reader.replaceChildren(...article(item, shelf.filter(entry => entry.id !== id)));
    reader.hidden = false;
    reader.scrollTop = back ? trail.at(-1)!.scroll : 0;
    fitBack(true);
    playMedia();
    enter(opening ? 'open' : back ? 'back' : 'next');
    reader.querySelector<HTMLElement>('.sf-reader-back')?.focus({ preventScroll: true });
  }
  /**
   * 进场：从发现页打开时整页从下面升上来、渐显(底下的发现页透出来又被盖住);文章里往下一篇时内容升上来，
   * 退回上一篇时内容从上面落回来。低动态不动；中动态只渐显。
   */
  function enter(how: 'open' | 'next' | 'back') {
    const level = motionLevel(win);
    if (level === 'low') return;
    const rise = level === 'high';
    const target = how === 'open' ? reader : reader.querySelector<HTMLElement>('.sf-article');
    if (!target?.animate) return;
    // 升起用长一点、收尾很缓的曲线；渐显短一些、匀一些，升到一半时已经看清
    const play = (el: HTMLElement, from: number, duration: number, delay = 0) => {
      if (rise) el.animate([{ transform: `translateY(${from}px)` }, { transform: 'none' }], { duration, delay, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards' });
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: Math.round(duration * .7), delay, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'backwards' });
    };
    if (how === 'open') {
      play(reader, 40, 300);
      // 升起时整块的上边和左右边是羽化的，快落定、已经不透明时才收成直边(storefront.css 的 is-moving)
      reader.classList.add('is-moving');
      void reader.animate([{ '--sf-feather': `${FEATHER}px` }, { '--sf-feather': `${FEATHER}px`, offset: .2 }, { '--sf-feather': '0px' }], { duration: 240, easing: 'cubic-bezier(.4,0,.2,1)' })
        .finished.then(() => { if (!leaving) reader.classList.remove('is-moving'); }, () => undefined);
      // 正文比封面晚一点到
      reader.querySelectorAll<HTMLElement>('.sf-article>:not(.sf-article-cover)').forEach(part => play(part, 16, 280, 40));
    } else play(target, how === 'back' ? -16 : 24, 300);
  }
  /**
   * 返回按钮放不放得下字：文章左边的留白(从内容左边到文章左边)装不下整个 pill 时收成圆形(storefront.css 的 is-compact)。
   * 字宽按当前语言量，所以各语言在各自该收的时候收。
   */
  function fitBack(initial = false) {
    const back = reader.querySelector<HTMLElement>('.sf-reader-back'), label = back?.querySelector<HTMLElement>('.sf-reader-back-label');
    const text = reader.querySelector<HTMLElement>('.sf-article');
    if (!back || !label || !text || reader.hidden) return;
    const room = text.getBoundingClientRect().left - back.parentElement!.getBoundingClientRect().left;
    // pill 的宽：左右内边距、箭头、字和字前的间距
    const compact = label.scrollWidth + 40 + 12 > room;
    if (compact === back.classList.contains('is-compact')) return;
    // 刚打开的文章直接是该有的样子；窗口变宽变窄时才有收起、展开的过渡
    const parts = [back, label];
    if (initial) for (const part of parts) part.style.transition = 'none';
    back.classList.toggle('is-compact', compact);
    if (initial) { void back.offsetWidth; for (const part of parts) part.style.transition = ''; }
  }
  if (win.ResizeObserver) { const size = new win.ResizeObserver(() => fitBack()); size.observe(reader); signal.addEventListener('abort', () => size.disconnect(), { once: true }); }
  reader.addEventListener('keydown', event => {
    // 文章上开着弹窗(详情、确认)时 Esc 归弹窗关
    if (event.key === 'Escape' && !event.defaultPrevented && !doc.querySelector('.modal[aria-modal="true"]')) { event.preventDefault(); leaveStory(); }
  }, { signal });

  /**
   * 文章版式：所有块同一宽度，左右边齐。上面是封面(分类、标题、导语压在模糊垫子上),下面一行署名(扩展、作者、
   * 阅读时长、安装，点扩展开详情);正文里穿插配图、活动要点卡、引言和步骤；结尾是扩展卡(整张点开详情)和别的文章。
   * 返回按钮在文章左边的留白里，和封面上沿对齐，滚动时停在那里；留白放不下字时收成圆形按钮，贴在文章左边。
   * 文章两边始终给圆形按钮留着位置，按钮不出内容区。
   */
  function article(item: Happening, others: Happening[]) {
    const { hit } = item;
    const box = ui.h('div', 'sf-article');
    const bar = ui.h('div', 'sf-reader-bar');
    const back = ui.h('button', 'sf-reader-back'); back.type = 'button'; back.setAttribute('aria-label', S.back);
    back.append(icon(doc, 'chevron-left'), ui.h('span', 'sf-reader-back-label', S.back));
    back.addEventListener('click', leaveStory, { signal });
    bar.append(back);

    const head = ui.h('header', 'sf-article-cover');
    const copy = ui.h('div', 'sf-article-headline');
    copy.append(ui.h('span', 'sf-article-kind', S.storyKind[item.kind]), ui.h('h1', 'sf-article-title', item.title), ui.h('p', 'sf-article-dek', item.body));
    head.append(cover(hit, 'sf-article-img', item.kind === 'update' ? 0 : 1), ui.h('span', 'sf-article-veil'), copy);

    const blocks = item.article ?? updateArticle(hit);
    const words = blocks.map(block => 'text' in block ? block.text : block.kind === 'steps' ? block.items.join('') : block.kind === 'facts' ? block.items.map(f => f.value).join('') : '').join('') + item.body;
    const byline = ui.h('div', 'sf-article-byline');
    const by = ui.h('button', 'sf-article-by'); by.type = 'button';
    const who = ui.h('span', 'sf-article-who');
    who.append(ui.h('span', 'sf-article-app', title(hit)), ui.h('span', 'sf-article-meta', [hit.author, item.note, S.readingTime(readingMinutes(words))].filter(Boolean).join(' · ')));
    by.append(access!.avatar(hit), who);
    by.addEventListener('click', () => access!.open(hit), { signal });
    byline.append(by, getSlot(hit));

    const body = ui.h('div', 'sf-article-body');
    for (const block of blocks) {
      const node = blockNode(hit, block);
      if (node) body.append(node);
    }

    const end = ui.h('aside', 'sf-article-end');
    const card = ui.h('div', 'sf-article-card');
    const open = ui.h('button', 'sf-article-card-open'); open.type = 'button'; open.setAttribute('aria-label', title(hit));
    open.addEventListener('click', () => access!.open(hit), { signal });
    const text = ui.h('div', 'sf-article-card-text');
    text.append(ui.h('span', 'sf-article-card-label', S.inThisStory), ui.h('strong', 'sf-article-card-name', title(hit)), ui.h('p', 'sf-article-card-desc', hit.description));
    card.append(open, access!.avatar(hit), text, getSlot(hit));
    end.append(card);
    if (others.length) {
      const more = ui.h('nav', 'sf-article-more'); more.setAttribute('aria-label', S.moreStories);
      more.append(ui.h('h2', 'sf-article-more-title', S.moreStories));
      for (const other of others.slice(0, MORE_STORIES)) {
        const row = ui.h('button', 'sf-article-next'); row.type = 'button';
        const words = ui.h('span', 'sf-article-next-text');
        words.append(ui.h('span', 'sf-article-next-kind', S.storyKind[other.kind]), ui.h('span', 'sf-article-next-title', other.title));
        row.append(cover(other.hit, 'sf-article-next-img', other.kind === 'update' ? 0 : 1), words, icon(doc, 'chevron-right'));
        row.addEventListener('click', () => openStory(other.id, 'more'), { signal });
        more.append(row);
      }
      end.append(more);
    }
    box.append(head, byline, body, end);
    return [bar, box];
  }
  /** 新版本的文章：说明在包详情的「更新说明」里，这里放一句话和截图，再领去详情。 */
  function updateArticle(hit: ListedHit): ArticleBlock[] {
    return [
      { kind: 'lede', text: hit.description },
      ...(hit.screenshots ?? []).slice(0, 3).map((_, shot): ArticleBlock => ({ kind: 'figure', shot })),
      { kind: 'p', text: S.updateNotes },
    ];
  }
  function blockNode(hit: ListedHit, block: ArticleBlock): HTMLElement | undefined {
    switch (block.kind) {
      case 'lede': return ui.h('p', 'sf-article-lede', block.text);
      case 'h': return ui.h('h2', 'sf-article-h', block.text);
      case 'p': return ui.h('p', 'sf-article-p', block.text);
      case 'quote': { const quote = ui.h('blockquote', 'sf-article-quote'); quote.append(ui.h('p', '', block.text)); return quote; }
      case 'steps': {
        const list = ui.h('ol', 'sf-article-steps');
        // 「写入：把……」这样的一步，冒号前的词加粗
        for (const item of block.items) {
          const li = ui.h('li'), split = /^([^：:]{1,16})[：:]\s*(.+)$/s.exec(item);
          const words = ui.h('span');
          if (split) words.append(ui.h('strong', '', split[1]), split[2]); else words.textContent = item;
          li.append(words);
          list.append(li);
        }
        return list;
      }
      case 'facts': {
        const facts = ui.h('dl', 'sf-article-facts');
        for (const item of block.items) { const row = ui.h('div', 'sf-article-fact'); row.append(ui.h('dt', '', item.label), ui.h('dd', '', item.value)); facts.append(row); }
        return facts;
      }
      case 'figure': {
        const src = hit.screenshots?.[block.shot];
        if (!src) return undefined;
        const figure = ui.h('figure', 'sf-article-figure');
        figure.append(picture(src, 'sf-article-shot'));
        if (block.caption) figure.append(ui.h('figcaption', '', block.caption));
        return figure;
      }
    }
  }
  function featureTile(hit: ListedHit) {
    const tile = ui.h('article', 'sf-tile');
    const open = ui.h('button', 'sf-tile-open'); open.type = 'button'; open.setAttribute('aria-label', title(hit));
    open.addEventListener('click', () => access!.open(hit), { signal });
    const foot = ui.h('div', 'sf-tile-foot');
    const text = ui.h('span', 'sf-lockup-text'); text.append(ui.h('span', 'sf-lockup-name', title(hit)), ui.h('span', 'sf-lockup-sub', hit.description));
    foot.append(access!.avatar(hit), text, getSlot(hit));
    tile.append(cover(hit, 'sf-tile-img'), open, foot);
    return tile;
  }

  // ---------- 分类 ----------
  /** 每个类别一块色块插画(category-art.ts),下面写名字、一句话和个数；没有扩展的类别不显示。 */
  /** 分类页：一块一块的卡片，上面是这一类的色块图形，下面写名字和一句话。 */
  function drawCategories() {
    const page = pages.categories, list = hits();
    const keep = page.scrollTop;
    const grid = ui.h('div', 'sf-category-grid');
    const shown = CATALOG_CATEGORY_IDS.filter((id): id is Exclude<CatalogCategory, 'all'> => id !== 'all' && (!list || list.some(hit => inCatalogCategory(hit.tags, id))));
    for (const id of shown) {
      const card = ui.h('button', 'sf-category'); card.type = 'button'; card.dataset.category = id; card.dataset.tone = CATEGORY_TONES[id];
      const art = ui.h('span', 'sf-category-art'); art.append(categoryArt(doc, id));
      const text = ui.h('span', 'sf-category-text');
      text.append(ui.h('span', 'sf-category-name', E.catalogCategories[id]), ui.h('span', 'sf-category-hint', S.categoryHints[id] ?? ''));
      card.append(art, text);
      card.addEventListener('click', () => { access!.showCatalog({ category: id }); go('all'); }, { signal });
      grid.append(card);
    }
    page.replaceChildren(grid);
    page.scrollTop = keep;
  }

  // ---------- 榜单 ----------
  /** 路由里带 `chart=` 进来时，画完滚到那个榜单；之后重画(统计到了、安装状态变了)不再滚。 */
  let chartScroll = false;
  /**
   * 榜单页：四个榜单上下排，每个是一排横着翻的大卡片(名次、大图标、名字、一句话、指标、安装)。
   * 下载榜要两周统计，统计没到时那几排先放灰块；好评榜只看投票，不等统计。
   */
  function drawCharts() {
    const page = pages.charts, list = hits();
    const keep = page.scrollTop;
    const content = ui.h('div', 'sf-charts-content');
    page.replaceChildren(content);
    if (!list && access?.failure()) { content.append(ui.h('p', 'sf-problem', access.failure())); return; }
    for (const kind of CHART_KINDS) {
      const needsStats = kind !== 'rated';
      const opts = { more: () => { access!.showCatalog(CHART_CATALOG[kind]); go('all'); }, link: true, cls: 'sf-rank-shelf' };
      let box: HTMLElement;
      if (!list || (needsStats && !stats && !statsError)) box = shelf(S.charts[kind], rankBones(), opts);
      else if (needsStats && !stats) { box = shelf(S.charts[kind], [], opts); box.append(problem(S.statsFailed(statsError), retryStats)); }
      else {
        const ranked = chart(kind, list, stats ?? { from: '', to: '', recent: new Map(), previous: new Map(), created: new Map() }, stats ? windowEnd(stats) : Date.now(), CHART_SIZE);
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
        if (page.clientHeight) { chartScroll = false; target.scrollIntoView({ block: 'start' }); }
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
    const head = ui.h('span', 'sf-rank-head'); head.append(ui.h('span', 'sf-rank-name', title(hit)));
    if (hit.certified) head.append(access!.certifiedMark());
    card.append(open, ui.h('span', 'sf-rank-no', String(rank)), access!.avatar(hit), head, ui.h('span', 'sf-rank-desc', hit.description), getSlot(hit));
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
    if (!section || section === 'all') return;
    const list = hits();
    const key = `${section}|${chartKind}|${access?.failure() ?? ''}|${list ? list.length + (list[0]?.name ?? '') + (list.at(-1)?.name ?? '') : '-'}|${stats ? stats.to : statsError ? 'x' : '-'}`;
    if (!force && key === drawnKey) { refreshSlots(); return; }
    drawnKey = key;
    slots = slots.filter(({ slot }) => slot.isConnected && !pages[section!].contains(slot));
    if (section === 'discover') drawDiscover();
    else if (section === 'categories') drawCategories();
    else drawCharts();
  }

  return {
    nav, allRoot: pages.all, stage,
    connect(own) {
      access = own;
      const stop = own.subscribe(() => { requestStats(); draw(); syncReader(); });
      lifecycle.add(() => { stop(); });
      requestStats(); sync(); draw(true);
    },
  };
}
