/**
 * 盖在页面区上面的整页(文章和扩展详情共用):白底的一层，左上角一个返回按钮，内容在中间一栏。
 * 进场时整层从下面升上来、渐显，边缘先羽化再收成直边；退场时往下落、淡出。样式在 storefront.css 的 `.sf-reader`。
 */
import { icon } from '../../../../base/ui/icons.ts';
import { motionLevel } from '../../../../base/motion.ts';
import { S } from './strings.ts';

/** 进场、退场时边缘羽化的宽度(px)。 */
export const FEATHER = 80;

/**
 * 一块从下面升上来(`from` px)、渐显；动效为「中」时只渐显，「低」时不动。
 * 升起用长一点、收尾很缓的曲线；渐显短一些、匀一些(默认升起时长的七成),升到一半时已经看清。
 */
export function rise(win: Window, el: HTMLElement, from: number, duration: number, delay = 0, fade = Math.round(duration * .7)) {
  const level = motionLevel(win);
  if (level === 'low' || !el.animate) return;
  if (level === 'high') el.animate([{ transform: `translateY(${from}px)` }, { transform: 'none' }], { duration, delay, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards' });
  el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: fade, delay, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'backwards' });
}

/**
 * 整层进场：升起时整块的上边和左右边是羽化的，快落定、已经不透明时才收成直边(storefront.css 的 is-moving);
 * `parts` 是比整层晚一点到的内容。`moving()` 为假时(又在退场)不去掉 is-moving。
 */
export function sheetIn(win: Window, sheet: HTMLElement, parts: Iterable<HTMLElement>, moving: () => boolean = () => false) {
  if (motionLevel(win) === 'low' || !sheet.animate) return;
  // 整层的底色很快就不透明，先把底下的页面挡住；不然前一两百毫秒里底下的标题、卡片比这一页自己的内容还清楚，
  // 看着像压在它上面。内容(`parts`)照常晚一点升上来。
  rise(win, sheet, 40, 300, 0, 90);
  sheet.classList.add('is-moving');
  void sheet.animate([{ '--sf-feather': `${FEATHER}px` }, { '--sf-feather': `${FEATHER}px`, offset: .2 }, { '--sf-feather': '0px' }], { duration: 240, easing: 'cubic-bezier(.4,0,.2,1)' })
    .finished.then(() => { if (!moving()) sheet.classList.remove('is-moving'); }, () => undefined);
  for (const part of parts) rise(win, part, 16, 280, 40);
}

/** 整层退场：往下落、淡出，边缘一起羽化开，看不到整块的硬边。动效为「低」时返回 `undefined`,调用方直接收起。 */
export function sheetOut(win: Window, sheet: HTMLElement): Animation | undefined {
  if (motionLevel(win) === 'low' || !sheet.animate) return undefined;
  sheet.classList.add('is-moving');
  return sheet.animate([{ opacity: 1, transform: 'none', '--sf-feather': '0px' }, { '--sf-feather': `${FEATHER}px`, offset: .3 }, { opacity: 0, transform: 'translateY(24px)', '--sf-feather': `${FEATHER}px` }], { duration: 170, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
}

/** 停在左上角的返回按钮那一行(`.sf-reader-bar`)。 */
export function backBar(doc: Document, signal: AbortSignal, onBack: () => void) {
  const bar = doc.createElement('div'); bar.className = 'sf-reader-bar';
  const back = doc.createElement('button'); back.type = 'button'; back.className = 'sf-reader-back'; back.setAttribute('aria-label', S.back);
  const label = doc.createElement('span'); label.className = 'sf-reader-back-label'; label.textContent = S.back;
  back.append(icon(doc, 'chevron-left'), label);
  back.addEventListener('click', onBack, { signal });
  bar.append(back);
  return bar;
}

/**
 * 返回按钮放不放得下字：内容左边的留白(从整层内容左边到中间那一栏左边)装不下整个 pill 时收成圆形(storefront.css 的 is-compact)。
 * 字宽按当前语言量，所以各语言在各自该收的时候收。刚打开(`initial`)时直接是该有的样子，窗口变宽变窄时才有过渡。
 */
export function fitBack(sheet: HTMLElement, column: Element | null, initial = false) {
  const back = sheet.querySelector<HTMLElement>('.sf-reader-back'), label = back?.querySelector<HTMLElement>('.sf-reader-back-label');
  if (!back || !label || !column || sheet.hidden) return;
  const room = column.getBoundingClientRect().left - back.parentElement!.getBoundingClientRect().left;
  // pill 的宽：左右内边距、箭头、字和字前的间距
  const compact = label.scrollWidth + 40 + 12 > room;
  if (compact === back.classList.contains('is-compact')) return;
  const parts = [back, label];
  if (initial) for (const part of parts) part.style.transition = 'none';
  back.classList.toggle('is-compact', compact);
  if (initial) { void back.offsetWidth; for (const part of parts) part.style.transition = ''; }
}

export interface PageSheet {
  el: HTMLElement;
  /** 打开一页放 `content`(中间一栏)。已经开着时换内容，内容升上来；`opener` 是关上后拿回焦点的控件。 */
  open(content: HTMLElement, opener?: HTMLElement | null): void;
  /** 关上；`content` 给了时只在它还是当前这页时关。 */
  close(content?: HTMLElement): void;
  readonly isOpen: boolean;
}

/**
 * 一层可开可关的整页，放进 `host`(它要是定位容器)。返回、Esc 都关上它；`onToggle` 在开、关时通知调用方
 * (比如把背景渗透熄掉)。
 */
export function pageSheet(doc: Document, signal: AbortSignal, host: HTMLElement, cls: string, onToggle?: (open: boolean) => void): PageSheet {
  const win = doc.defaultView!;
  const el = doc.createElement('section'); el.className = `sf-reader ${cls}`; el.hidden = true;
  const column = doc.createElement('div'); column.className = 'sf-sheet-column';
  el.append(backBar(doc, signal, () => close()), column);
  host.append(el);
  let current: HTMLElement | undefined, opener: HTMLElement | null | undefined, leaving: Animation | undefined;
  function open(content: HTMLElement, from?: HTMLElement | null) {
    const opening = el.hidden || !!leaving;
    if (leaving) { leaving.cancel(); leaving = undefined; }
    if (opening) opener = from ?? (doc.activeElement instanceof HTMLElement ? doc.activeElement : null);
    current = content;
    column.replaceChildren(content);
    el.hidden = false; el.scrollTop = 0;
    fitBack(el, column, true);
    if (opening) { onToggle?.(true); sheetIn(win, el, [column], () => !!leaving); }
    else rise(win, column, 24, 300);
    el.querySelector<HTMLElement>('.sf-reader-back')?.focus({ preventScroll: true });
  }
  function close(content?: HTMLElement) {
    if (el.hidden || leaving || (content && content !== current)) return;
    const focused = el.contains(doc.activeElement) || doc.activeElement === doc.body;
    const done = () => {
      leaving = undefined; current = undefined;
      el.classList.remove('is-moving');
      el.hidden = true; column.replaceChildren();
      onToggle?.(false);
      if (focused && opener?.isConnected) opener.focus({ preventScroll: true });
      opener = undefined;
    };
    leaving = sheetOut(win, el);
    if (!leaving) done();
    else void leaving.finished.then(() => { leaving?.cancel(); done(); }, () => undefined);
  }
  if (win.ResizeObserver) { const size = new win.ResizeObserver(() => fitBack(el, column)); size.observe(el); signal.addEventListener('abort', () => size.disconnect(), { once: true }); }
  el.addEventListener('keydown', event => {
    // 页上开着弹窗(确认框)时 Esc 归弹窗关
    if (event.key === 'Escape' && !event.defaultPrevented && !doc.querySelector('.modal[aria-modal="true"]')) { event.preventDefault(); close(); }
  }, { signal });
  signal.addEventListener('abort', () => el.remove(), { once: true });
  return { el, open, close, get isOpen() { return !el.hidden && !leaving; } };
}
