/** Motion helpers shared by the settings window's pages. */
import { motionLevel } from 'cortico-world-desktop-pet/web/motion-level.js';

export { motionLevel };

/**
 * An easing the stylesheet defines on the root (`--motion-pop`, `--motion-out`, styles.css), for script animations that
 * should ease as the CSS ones do: below full motion `--motion-pop` is a steady curve there, so a script reading it
 * stops overshooting with the rest. `fallback` where the stylesheet has none (the tests).
 */
export function cssEasing(win: Window | null | undefined, name: string, fallback: string): string {
  const value = win?.getComputedStyle?.(win.document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

export interface FoldOptions {
  /** Which size opens and closes: the height (default) or the width. */
  axis?: 'x' | 'y';
  duration?: number;
  easing?: string;
  /** Pixels the content slides in from, or out to, along x. */
  shift?: number;
  /** Set `hidden` once a close ends (default). Without it the closed size holds until the caller removes the element. */
  hide?: boolean;
  /** Clip the content to the changing size (default). Off when the caller's own style clips it. */
  clip?: boolean;
  /** Fade the content with the size (default). Off for a box that only opens and closes. */
  fade?: boolean;
}

/**
 * Opens or closes `el` by its own measured size, with a fade alongside, so its neighbours move with
 * it. The size and every padding and margin on the axis go to zero, so the closed frame takes the
 * space `hidden` takes and the open frame the space the element ends at: nothing jumps when the
 * animation hands over to the stylesheet. Borders keep their width (the browser draws any width under
 * a pixel as a whole one), and the far margin gives their width back instead. With low motion it
 * only toggles `hidden`.
 */
export function fold(el: HTMLElement, open: boolean, opts: FoldOptions = {}): Animation | undefined {
  const { axis = 'y', duration = 170, easing = 'cubic-bezier(.32,.72,0,1)', shift = 0, hide = true, clip = true, fade = true } = opts;
  const win = el.ownerDocument.defaultView;
  for (const running of el.getAnimations?.() ?? []) running.cancel();
  if (motionLevel(win) === 'low' || !el.animate) { if (hide) el.hidden = !open; return undefined; }
  el.hidden = false;
  const style = win!.getComputedStyle(el);
  const [size, min, sides] = axis === 'y' ? ['height', 'min-height', ['top', 'bottom']] as const : ['width', 'min-width', ['left', 'right']] as const;
  const full: Keyframe = fade ? { opacity: 1, transform: 'none' } : { transform: 'none' };
  const none: Keyframe = { ...(fade ? { opacity: 0 } : {}), transform: shift ? `translateX(${shift}px)` : 'none' };
  for (const property of [size, min, ...sides.flatMap(side => [`padding-${side}`, `margin-${side}`])]) {
    const key = property.replace(/-./g, part => part[1].toUpperCase());
    // A min size of auto cannot be interpolated and would flip halfway; from zero it grows with the size.
    const value = style.getPropertyValue(property);
    full[key] = value === 'auto' ? '0px' : value; none[key] = '0px';
  }
  const borders = sides.reduce((sum, side) => sum + (parseFloat(style.getPropertyValue(`border-${side}-width`)) || 0), 0);
  if (borders) none[axis === 'y' ? 'marginBottom' : 'marginRight'] = `${-borders}px`;
  const overflow = el.style.overflow;
  if (clip) el.style.overflow = 'hidden';
  const motion = el.animate(open ? [none, full] : [full, none], { duration, easing, fill: !open && !hide ? 'forwards' : 'none' });
  const restore = () => { if (clip) el.style.overflow = overflow; };
  void motion.finished.then(() => { restore(); if (!open && hide) el.hidden = true; }, restore);
  return motion;
}

const resizeOverflow = new WeakMap<HTMLElement, string>();

export interface ResizeOptions {
  duration?: number;
  easing?: string;
  /** What `change` brought in: it fades in as the box grows or shrinks to it. */
  arriving?: Iterable<HTMLElement>;
}

/**
 * Makes `change` (new content, a panel swapped, a clamp lifted or put back) ease `el`'s height from what it was to
 * what it becomes, so what follows moves once and in one direction: nothing jumps, and a swap of two panels does not
 * dip and come back (which, at the bottom of a scrolled page, shakes the whole page). A clamp (`max-height`) is lifted
 * while it runs, so a box folding back to its clamp shrinks to it too. Interrupted, it carries on from the height it had
 * reached. With low motion only `change` runs.
 */
export function resize(el: HTMLElement, change: () => void, opts: ResizeOptions = {}): void {
  const { duration = 200, easing = 'cubic-bezier(.32,.72,0,1)', arriving = [] } = opts;
  const win = el.ownerDocument.defaultView;
  const from = el.getBoundingClientRect().height;
  for (const running of el.getAnimations?.() ?? []) if (running.id === 'resize') running.cancel();
  change();
  if (motionLevel(win) === 'low' || !el.animate) return;
  const to = el.getBoundingClientRect().height;
  if (Math.abs(to - from) >= .5) {
    // The box's own overflow, kept from before the first of resizes that interrupt one another.
    if (!resizeOverflow.has(el)) resizeOverflow.set(el, el.style.overflow);
    el.style.overflow = 'hidden';
    const box = (height: number): Keyframe => ({ height: `${height}px`, minHeight: '0px', maxHeight: 'none' });
    const motion = el.animate([box(from), box(to)], { id: 'resize', duration, easing });
    const restore = () => {
      if (el.getAnimations().some(running => running.id === 'resize' && running !== motion) || !resizeOverflow.has(el)) return;
      el.style.overflow = resizeOverflow.get(el)!; resizeOverflow.delete(el);
    };
    void motion.finished.then(restore, restore);
  }
  for (const part of arriving) part.animate([{ opacity: 0 }, { opacity: 1 }], { duration, easing: 'cubic-bezier(.4,0,.2,1)' });
}

export interface SlideOptions extends KeyframeAnimationOptions {
  /**
   * Below full motion: keep sliding (`slide`, for moves the pointer made, as a drop or a reorder), land at once
   * (`jump`), or land at once and fade in there (`fade`). At low motion nothing animates.
   */
  medium?: 'slide' | 'jump' | 'fade';
  /** Moves along one axis only: written as `translateX`/`translateY` instead of `translate`. */
  axis?: 'x' | 'y';
}

/**
 * Slides each element from where it was (`dx`, `dy` pixels from where it is now) to its place, and returns the
 * animations, one per element in the order given (none for an element that did not move or that does not animate).
 * The callers measure: before a change, the rects; after it, the offsets.
 */
export function slideFrom(moves: readonly (readonly [HTMLElement, number, number])[], opts: SlideOptions = {}): (Animation | undefined)[] {
  const { medium = 'slide', axis, ...timing } = opts;
  const level = moves.length ? motionLevel(moves[0][0].ownerDocument.defaultView) : 'high';
  return moves.map(([el, dx, dy]) => {
    if (level === 'low' || (!dx && !dy) || !el.animate) return undefined;
    if (level === 'medium' && medium === 'jump') return undefined;
    if (level === 'medium' && medium === 'fade') return el.animate([{ opacity: 0 }, { opacity: 1 }], timing);
    const from = axis === 'x' ? `translateX(${dx}px)` : axis === 'y' ? `translateY(${dy}px)` : `translate(${dx}px, ${dy}px)`;
    return el.animate([{ transform: from }, { transform: 'none' }], timing);
  });
}

export interface Reflow {
  /** Animates from the measured layout to the current one, in `container` or the one measured. */
  play(container?: HTMLElement): void;
}

const REFLOW_MS = 200, EXIT_MS = 130, ASIDE = 24, REFLOW_EASING = 'cubic-bezier(.32,.72,0,1)';

/**
 * Measures the items in `container` (those matching `selector`, keyed by `key`) before a change, so
 * the change can then play as motion, in steps so that nothing crosses anything: what went slides
 * sideways as it fades, as a copy where it stood; then the rest close the gap; and what appears
 * slides in from the other side as they arrive (it takes its final place at once, which the rest
 * are crossing until then). Only items in the window are animated, and an item that does not move
 * does not animate. An item is "there" while it has a box; hidden or filtered-out items count as
 * gone. With low motion `play` does nothing.
 */
export function measureReflow(container: HTMLElement, selector: string, key: (el: HTMLElement) => string | undefined): Reflow {
  const win = container.ownerDocument.defaultView;
  const before = new Map<string, { el: HTMLElement; parent: HTMLElement | null; rect: DOMRect; display: string }>();
  // Rects include a running slide, so an interrupted reflow continues from where the items are.
  if (motionLevel(win) !== 'low') for (const el of container.querySelectorAll<HTMLElement>(selector)) {
    const id = key(el), rect = el.getBoundingClientRect();
    if (id && rect.height) before.set(id, { el, parent: el.parentElement, rect, display: win!.getComputedStyle(el).display });
  }
  for (const ghost of container.querySelectorAll('.motion-ghost')) ghost.remove();
  return {
    play(target = container) {
      if (!before.size || !win || !target.animate) return;
      // below full motion nothing slides: what stays jumps to its place, and what comes and goes only fades
      const slide = motionLevel(win) === 'high';
      const inView = (rect: DOMRect) => rect.bottom > 0 && rect.top < win.innerHeight;
      const now = new Map<string, { el: HTMLElement; rect: DOMRect }>();
      for (const el of target.querySelectorAll<HTMLElement>(selector)) {
        for (const running of el.getAnimations()) if (running.id === 'reflow') running.cancel();
        const id = key(el), rect = el.getBoundingClientRect();
        if (id && rect.height) now.set(id, { el, rect });
      }
      // Items that change places with others would cross them if they slid. Only the largest set
      // that keeps its order slides; the rest leave where they were and arrive where they are.
      const order = [...before.keys()], rank = new Map(order.map((id, index) => [id, index]));
      const kept = new Set(steadiest([...now.keys()].filter(id => rank.has(id)).map(id => rank.get(id)!)).map(index => order[index]));
      const gone = [...before].filter(([id, was]) => !kept.has(id) && inView(was.rect)).map(([, was]) => was);
      // The rest wait, where they were, until what went has left; what appears waits until they have
      // (nearly) arrived.
      const moves: [HTMLElement, number, number][] = [], arrivals: HTMLElement[] = [];
      for (const [id, { el, rect }] of now) {
        const was = kept.has(id) ? before.get(id) : undefined;
        if (!was) { if (inView(rect)) arrivals.push(el); continue; }
        const dx = was.rect.left - rect.left, dy = was.rect.top - rect.top;
        if ((Math.abs(dx) > .5 || Math.abs(dy) > .5) && (inView(rect) || inView(was.rect))) moves.push([el, dx, dy]);
      }
      const exit = gone.length ? EXIT_MS : 0, enter = exit + (slide && moves.length ? REFLOW_MS * .8 : 0);
      const timing = (delay: number) => ({ id: 'reflow', duration: REFLOW_MS, easing: REFLOW_EASING, delay, fill: 'backwards' as const });
      slideFrom(moves, { ...timing(exit), medium: 'jump' });
      for (const el of arrivals) el.animate([{ opacity: 0, transform: slide ? `translateX(${-ASIDE}px)` : 'none' }, { opacity: 1, transform: 'none' }], timing(enter));
      // What went leaves as a copy where it stood: in its own parent while that is still shown, so
      // the styles it had there still apply.
      for (const was of gone) {
        const host = was.parent?.isConnected && was.parent.getClientRects().length && target.contains(was.parent) ? was.parent : target;
        const box = host.getBoundingClientRect();
        if (win.getComputedStyle(host).position === 'static') host.style.position = 'relative';
        const ghost = was.el.cloneNode(true) as HTMLElement;
        ghost.classList.add('motion-ghost'); ghost.inert = true; ghost.setAttribute('aria-hidden', 'true');
        // The copy must not answer to lookups meant for the real item.
        for (const attr of ['id', 'data-name', 'data-key']) for (const node of [ghost, ...ghost.querySelectorAll(`[${attr}]`)]) node.removeAttribute(attr);
        Object.assign(ghost.style, {
          position: 'absolute', display: was.display, margin: '0', pointerEvents: 'none', boxSizing: 'border-box',
          left: `${was.rect.left - box.left - host.clientLeft + host.scrollLeft}px`, top: `${was.rect.top - box.top - host.clientTop + host.scrollTop}px`,
          width: `${was.rect.width}px`, height: `${was.rect.height}px`,
        });
        host.append(ghost);
        const out = ghost.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: slide ? `translateX(${ASIDE}px)` : 'none' }], { duration: EXIT_MS, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
        void out.finished.then(() => ghost.remove(), () => ghost.remove());
      }
    },
  };
}

/** The longest run of `values` that increases (not necessarily adjacent), as values. */
export function steadiest(values: readonly number[]): number[] {
  const tails: number[] = [], links = new Array<number>(values.length);
  values.forEach((value, index) => {
    let low = 0, high = tails.length;
    while (low < high) { const mid = (low + high) >> 1; if (values[tails[mid]] < value) low = mid + 1; else high = mid; }
    links[index] = low ? tails[low - 1] : -1; tails[low] = index;
  });
  const run: number[] = [];
  for (let index = tails.length ? tails[tails.length - 1] : -1; index >= 0; index = links[index]) run.unshift(values[index]);
  return run;
}
