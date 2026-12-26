/**
 * 横着滚的一排两头的翻页竖条(storefront.css 的 `.sf-edge-arrow`):货架、头图，详情页的标签条和「全部」页的类别条共用。
 */
import { icon } from '../../../../base/ui/icons.ts';
import { strip } from 'cortico-world-desktop-pet/web/strip.js';
import { S } from './strings.ts';

/** `.extension-strip` 两头渐隐的宽度，px(console/styles.css)。 */
export const STRIP_FADE = 32;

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
 * `row` 两头的一对翻页竖条，放进 `bar`(它是定位容器):点了翻一屏，停在完整的一格上(web/strip.js)，滚到头的那一边收起；
 * `bar` 的 `can-prev`、`can-next` 说哪边还有(`.extension-strip` 拿它做两头渐隐，渐隐的宽度是 `inset`)。`row` 的内容变了
 * 而大小没变时调 `paint`。
 */
export function edgeArrows(row: HTMLElement, bar: HTMLElement, signal: AbortSignal, inset = 0): { paint(): void } {
  const doc = row.ownerDocument;
  const { paint, turn } = strip(row, { signal, inset, ends: (back, forward) => {
    prev.disabled = !back; next.disabled = !forward;
    bar.classList.toggle('can-prev', back); bar.classList.toggle('can-next', forward);
  } });
  const prev = edgeArrow(doc, signal, -1, () => turn(-1)), next = edgeArrow(doc, signal, 1, () => turn(1));
  bar.append(prev, next);
  return { paint };
}

/** 把 `list` 里的 `chip` 滚进看得见的地方，两头留出渐隐的宽度；`list` 还没排出来时什么也不做，返回 false。 */
export function revealChip(list: HTMLElement, chip: HTMLElement): boolean {
  if (!list.clientWidth) return false;
  const room = STRIP_FADE + 4, box = list.getBoundingClientRect(), at = chip.getBoundingClientRect();
  const shift = at.left < box.left + room ? at.left - box.left - room : at.right > box.right - room ? at.right - box.right + room : 0;
  if (shift) list.scrollLeft += shift;
  return true;
}
