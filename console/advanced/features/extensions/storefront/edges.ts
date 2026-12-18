/**
 * 横着滚的一排两头的翻页竖条(storefront.css 的 `.sf-edge-arrow`):货架、头图，详情页的标签条和「全部」页的类别条共用。
 */
import { icon } from '../../../../base/ui/icons.ts';
import { motionLevel } from '../../../../base/motion.ts';
import { S } from './strings.ts';

/** 一根翻页竖条，`dir` 是方向；翻不动时设 `disabled`(样式里看不见)。 */
export function edgeArrow(doc: Document, signal: AbortSignal, dir: -1 | 1, run: () => void): HTMLButtonElement {
  const label = dir < 0 ? S.prev : S.next;
  const button = doc.createElement('button'); button.type = 'button'; button.className = `sf-edge-arrow ${dir < 0 ? 'is-prev' : 'is-next'}`;
  button.setAttribute('aria-label', label); button.title = label;
  button.append(icon(doc, dir < 0 ? 'chevron-left' : 'chevron-right'));
  button.addEventListener('click', run, { signal });
  return button;
}

/**
 * `row` 两头的一对翻页竖条，放进 `bar`(它是定位容器):点了横着滚 `step()` 那么远，滚到头的那一边收起；`bar` 的
 * `can-prev`、`can-next` 说哪边还有(`.extension-strip` 拿它做两头渐隐)。`row` 的内容变了而大小没变时调 `paint`。
 */
export function edgeArrows(row: HTMLElement, bar: HTMLElement, signal: AbortSignal, step: () => number): { paint(): void } {
  const doc = row.ownerDocument, win = doc.defaultView!;
  const scroll = (dir: -1 | 1) => row.scrollBy({ left: dir * step(), behavior: motionLevel(win) === 'low' ? 'instant' : 'smooth' });
  const prev = edgeArrow(doc, signal, -1, () => scroll(-1)), next = edgeArrow(doc, signal, 1, () => scroll(1));
  const paint = () => {
    prev.disabled = row.scrollLeft < 4;
    next.disabled = row.scrollLeft + row.clientWidth > row.scrollWidth - 4;
    bar.classList.toggle('can-prev', !prev.disabled); bar.classList.toggle('can-next', !next.disabled);
  };
  row.addEventListener('scroll', paint, { passive: true, signal });
  // Its first report comes once the row is laid out, a hidden one's when it shows.
  if (win.ResizeObserver) { const size = new win.ResizeObserver(paint); size.observe(row); signal.addEventListener('abort', () => size.disconnect(), { once: true }); }
  else win.requestAnimationFrame(paint);
  bar.append(prev, next);
  return { paint };
}
