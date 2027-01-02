/** 横向滚动的货架：扩展市场的店面和创意工坊的发现页共用，样式是 storefront.css 的 `.sf-shelf`。 */
import type { WebUi } from 'cortico/web/shared/client-panel.ts';
import { icon } from '../../../../base/ui/icons.ts';
import { edgeArrows } from './edges.ts';
import { S } from './strings.ts';

export interface ShelfOptions { sub?: string; more?: () => void; link?: boolean; cls?: string; tint?: string; color?: string }

/**
 * 一条货架：标题、可选的「查看全部」,内容横向滚动；左右翻页和头图一样，是贴在两侧留白里的竖条。
 * `link` 时没有「查看全部」,标题本身带个箭头，点了做 `more`(榜单页)。
 */
export function shelfOf(ui: Pick<WebUi, 'h'>, signal: AbortSignal, heading: string, items: HTMLElement[], opts: ShelfOptions = {}): HTMLElement {
  const row = ui.h('div', 'sf-shelf-row'), doc = row.ownerDocument;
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
  row.append(...items);
  if (opts.more && !opts.link) { const more = ui.h('button', 'sf-more', S.seeAll); more.type = 'button'; more.addEventListener('click', opts.more, { signal }); head.append(more); }
  const body = ui.h('div', 'sf-shelf-body'); body.append(row);
  edgeArrows(row, body, signal);
  box.append(head, body);
  return box;
}

/**
 * 大卡片与榜单卡整张被点开用的按钮盖住，指针碰不到下面的文字，截断的文字也就没有悬停说明。指针在按钮上移动时按位置
 * 把进出文字的事件转给 `texts`,和别处一样：指到被截断的那段文字才显示它的全文(hover-hint.ts),点击照旧是按钮的。
 * 「正在发生」的稿子卡与文章末尾的扩展卡不要悬停说明，不用它。
 */
export function hintCut(signal: AbortSignal, open: HTMLElement, ...texts: HTMLElement[]): void {
  const win = open.ownerDocument.defaultView!;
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
