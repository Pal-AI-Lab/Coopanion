/** The wheel over what stands around a catalog's list (its categories, its toolbar) scrolls the list: the extension market's 「全部」 and 创意工坊's. */
import { scrollerOf, wheelInto } from '../../../base/ui/problem.ts';

/** `list` is within `root`. The list, the filters and anything else that scrolls by itself keep their own wheel. */
export function wheelToList(root: HTMLElement, list: HTMLElement, signal: AbortSignal): void {
  root.addEventListener('wheel', event => {
    const target = event.target as Element;
    if (target.closest('.world-catalog-scroll, .world-catalog-filters, select, textarea')) return;
    const own = scrollerOf(target); if (own && root.contains(own) && own !== root) return;
    wheelInto(list, event);
  }, { passive: false, signal });
}
