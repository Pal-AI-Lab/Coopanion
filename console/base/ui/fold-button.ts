/** A button that opens and closes a body by its height, for the keyboard and screen readers too. */
import { fold } from '../motion.ts';

/**
 * Makes `head` the button of `body`, which starts as `open` says. `toggled` runs once the state is set and before the
 * body moves: it paints what else shows the state, or fills a body made on first opening.
 */
export function foldButton(head: HTMLButtonElement, body: HTMLElement, opts: { open: boolean; signal: AbortSignal; toggled?(open: boolean): void }): void {
  let open = opts.open;
  head.type = 'button';
  const paint = () => head.setAttribute('aria-expanded', String(open));
  paint();
  body.hidden = !open;
  head.addEventListener('click', () => {
    open = !open;
    paint();
    opts.toggled?.(open);
    fold(body, open, { fade: false });
  }, { signal: opts.signal });
}
