/** Opening and closing by height (fold.js). */
export interface FoldOptions {
  /** Which size opens and closes: the height (default) or the width. */
  axis?: 'x' | 'y';
  duration?: number;
  easing?: string;
  /** Pixels the content slides in from, or out to, along x. */
  shift?: number;
  /** Set `hidden` once a close ends (default). */
  hide?: boolean;
  /** Clip the content to the changing size (default). */
  clip?: boolean;
  /** Fade the content with the size (default). */
  fade?: boolean;
}
/** Opens or closes `el` by its own size, so what follows moves along; at low motion only `hidden` changes. */
export function fold(el: HTMLElement, open: boolean, opts?: FoldOptions): Animation | undefined;
/** Shows or hides a part as its state asks: the first call sets it, a later change folds. */
export function foldTo(el: HTMLElement, open: boolean, opts?: FoldOptions): void;
/** Clips `el` while `motion` runs: `hidden` holds its content's outer margins inside, `clip` leaves them. */
export function clipFor(el: HTMLElement, motion: Animation, how?: 'hidden' | 'clip'): void;
/** Moves `el` from the height `was` to its own. */
export function easeHeight(el: HTMLElement, was: number): void;
