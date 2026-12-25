/** A long text on a package's or a Workshop item's page: folded at a fixed height (storefront.css `.extension-page-fold`), with a switch under it when there is more. */
import { cssMs } from 'cortico-world-desktop-pet/web/motion-frames.js';
import type { WebUi } from 'cortico/web/shared/client-panel.ts';
import { resize } from '../../../base/motion.ts';
import { S } from './strings.ts';

export function longText(ui: Pick<WebUi, 'h'>, signal: AbortSignal, words: HTMLElement, open = false): HTMLElement[] {
  const fold = ui.h('div', 'extension-page-fold'), more = ui.h('button', 'extension-page-more');
  fold.classList.toggle('is-open', open);
  fold.append(words);
  more.type = 'button'; more.hidden = true;
  const isOpen = () => fold.classList.contains('is-open');
  const say = () => { more.textContent = isOpen() ? S.commentCollapse : S.commentExpand; more.setAttribute('aria-expanded', String(isOpen())); };
  more.addEventListener('click', () => { resize(words, () => fold.classList.toggle('is-open'), { duration: cssMs(words, '--motion-slow', 280) }); say(); }, { signal });
  say();
  fold.ownerDocument.defaultView!.requestAnimationFrame(() => {
    if (!words.isConnected) return;
    const long = words.scrollHeight > words.clientHeight + 4 || isOpen();
    more.hidden = !long; fold.classList.toggle('is-long', long);
  });
  return [fold, more];
}
