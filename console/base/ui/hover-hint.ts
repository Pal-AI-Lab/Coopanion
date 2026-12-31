/**
 * The settings window's hover hints: the pet's (`web/hints.js`) in the console's own box (`.u-tip`), for titles and for
 * text cut short. The rail has its own rule: folded, its items are named at once beside it; open, only an item's
 * name cut short has a hint; any other title in it, such as a World status dot's, is only taken away.
 */
import { cutTextOf, mountHints, takeTitle } from 'cortico-world-coopanion/web/hints.js';
import { contentEdges } from '../../../shared/ui/content-edges.ts';
import { scrollerOf, wheelInto } from './problem.ts';

export { explain, plainHint } from 'cortico-world-coopanion/web/hints.js';

const RAIL_ITEM = 'a.navitem, .companion-mode, .rail-action, .rail-avatar';

export function mountHoverHints(doc: Document, signal: AbortSignal): void {
  mountHints(doc, {
    cutText: true, className: 'u-tip hover-hint', hiddenClass: 'hidden', outVar: '--tip-out', within: contentEdges, signal,
    wheel(el, event) { const under = scrollerOf(el); if (under) wheelInto(under, event); },
    pick(target) {
      const rail = target.closest?.('#rail');
      if (!rail) return target instanceof HTMLIFrameElement ? null : undefined;
      const titled = target.closest<HTMLElement>('[title]');
      if (titled) takeTitle(titled);
      const item = target.closest<HTMLElement>(RAIL_ITEM);
      if (!item) return null;
      if (rail.classList.contains('is-collapsed')) {
        return { el: item, text: item.getAttribute('aria-label') ?? '', side: 'right', now: true };
      }
      const name = item.querySelector<HTMLElement>('.lbl');
      return name && { el: name, over: item, text: cutTextOf(name) };
    },
  });
}
