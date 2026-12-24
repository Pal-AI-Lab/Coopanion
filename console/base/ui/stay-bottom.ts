/** A scroller that follows its end: while it is at the end new content keeps it there, scrolled up it stays, with a button back. */

/** This close to the end, in pixels, a scroller counts as at the end. */
export const STICK_PX = 60;

/** scrollTop 可能含小数，使用容差判断是否贴底。未溢出或缺少有效读数时返回 true；负容差按 0 处理。 */
export function shouldStick(
  scrollTop: number,
  scrollHeight: number,
  clientHeight: number,
  threshold: number = STICK_PX,
): boolean {
  const rest = scrollHeight - clientHeight - scrollTop;
  if (!Number.isFinite(rest)) return true;
  return rest <= Math.max(0, threshold);
}

export interface StayBottom {
  /** Whether it was at the end at its last scroll, or was sent there since. */
  readonly stuck: boolean;
  /** Whether it is at the end now; content added since the last scroll counts. */
  near(): boolean;
  /** After new content: to the end if it was there. */
  follow(): void;
  toEnd(): void;
}

/** `jump` shows only away from the end, and leads back to it. */
export function stayBottom(scroll: HTMLElement, signal: AbortSignal, opts: { jump?: HTMLElement; threshold?: number } = {}): StayBottom {
  let stuck = true;
  const near = () => shouldStick(scroll.scrollTop, scroll.scrollHeight, scroll.clientHeight, opts.threshold);
  const paint = () => opts.jump?.classList.toggle('hidden', stuck);
  const toEnd = () => { stuck = true; scroll.scrollTop = scroll.scrollHeight; paint(); };
  // setting scrollTop scrolls too, and is found at the end
  scroll.addEventListener('scroll', () => { stuck = near(); paint(); }, { signal });
  opts.jump?.addEventListener('click', toEnd, { signal });
  paint();
  return { get stuck() { return stuck; }, near, follow() { if (stuck) toEnd(); }, toEnd };
}
