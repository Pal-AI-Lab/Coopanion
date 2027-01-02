/**
 * Opening and closing by height, so what follows moves along instead of jumping: `fold` for one change, `foldTo` for a
 * part whose state a page sets again and again. Shared by the settings window (console/base/motion.ts), the panels
 * and the pet's pages.
 */
import { growFrom, motionTiming } from './motion-frames.js';
import { motionLevel } from './motion-level.js';

/**
 * @typedef {object} FoldOptions
 * @property {'x' | 'y'} [axis] Which size opens and closes: the height (default) or the width.
 * @property {number} [duration]
 * @property {string} [easing]
 * @property {number} [shift] Pixels the content slides in from, or out to, along x.
 * @property {boolean} [hide] Set `hidden` once a close ends (default). Without it the closed size holds until the caller removes the element.
 * @property {boolean} [clip] Clip the content to the changing size (default). Off when the caller's own style clips it.
 * @property {boolean} [fade] Fade the content with the size (default). Off for a box that only opens and closes.
 */

/**
 * Opens or closes `el` by its own measured size, with a fade alongside, so its neighbours move with
 * it. The size and every padding and margin on the axis go to zero, so the closed frame takes the
 * space `hidden` takes and the open frame the space the element ends at: nothing jumps when the
 * animation hands over to the stylesheet. Borders keep their width (the browser draws any width under
 * a pixel as a whole one); the far margin gives their width back, and the gap a flex box puts beside the
 * element. A grid's track does not go under zero, so there the row above gives the gap back (`rowAbove`).
 * Interrupted, it carries on from the size it had reached. With low motion it only toggles `hidden`.
 * @param {HTMLElement} el
 * @param {boolean} open
 * @param {FoldOptions} [opts]
 * @returns {Animation | undefined}
 */
export function fold(el, open, opts = {}) {
  const timing = motionTiming(el, 'base', 'out');
  const { axis = 'y', duration = timing.duration, easing = timing.easing, shift = 0, hide = true, clip = true, fade = true } = opts;
  const win = el.ownerDocument.defaultView;
  const properties = axis === 'y' ? PROPERTIES.y : PROPERTIES.x;
  /** Where a fold still running has got to, read before it is cancelled. @type {Keyframe | undefined} */
  let reached;
  if (folding.has(el)) {
    const now = win.getComputedStyle(el);
    reached = { opacity: now.opacity, transform: now.transform };
    for (const property of properties) reached[camel(property)] = now.getPropertyValue(property);
  }
  const above = folding.get(el) ?? new Map();
  const aboveAt = new Map([...above.keys()].map((item) => [item, win.getComputedStyle(item).marginBottom]));
  for (const running of [...(el.getAnimations?.() ?? []), ...above.values()]) running.cancel();
  folding.delete(el);
  if (motionLevel(win) === 'low' || !el.animate) { if (hide) el.hidden = !open; return undefined; }
  el.hidden = false;
  // Clipped, `el` holds its content's outer margins; unclipped they may reach past it. Measured as it will move, both ends agree.
  const overflow = el.style.overflow;
  if (clip) el.style.overflow = 'hidden';
  const style = win.getComputedStyle(el);
  const sides = axis === 'y' ? ['top', 'bottom'] : ['left', 'right'];
  /** @type {Keyframe} */
  const full = fade ? { opacity: 1, transform: 'none' } : { transform: 'none' };
  /** @type {Keyframe} */
  const none = { ...(fade ? { opacity: 0 } : {}), transform: shift ? `translateX(${shift}px)` : 'none' };
  for (const property of properties) {
    const key = camel(property);
    // A min size of auto cannot be interpolated and would flip halfway; from zero it grows with the size.
    const value = style.getPropertyValue(property);
    full[key] = value === 'auto' ? '0px' : value; none[key] = '0px';
  }
  if (clip) el.style.overflow = overflow;
  const borders = sides.reduce((sum, side) => sum + (parseFloat(style.getPropertyValue(`border-${side}-width`)) || 0), 0);
  const back = borders + (hide ? gapBeside(el, win, axis) : 0);
  if (back) none[axis === 'y' ? 'marginBottom' : 'marginRight'] = `${-back}px`;
  const from = open ? none : full, to = open ? full : none;
  if (reached && !fade) delete reached.opacity;
  const motion = el.animate([reached ?? from, to], { duration, easing, fill: !open && !hide ? 'forwards' : 'none' });
  const rows = hide && axis === 'y' ? rowAbove(el, win) : { gap: 0, items: [] };
  const alongside = new Map(rows.items.map((item) => {
    const own = win.getComputedStyle(item).marginBottom, less = `${(parseFloat(own) || 0) - rows.gap}px`;
    return [item, item.animate([{ marginBottom: aboveAt.get(item) ?? (open ? less : own) }, { marginBottom: open ? own : less }], { duration, easing })];
  }));
  folding.set(el, alongside);
  if (clip) clipFor(el, motion);
  void motion.finished.then(() => { folding.delete(el); if (!open && hide) el.hidden = true; }, () => undefined);
  return motion;
}

const PROPERTIES = {
  y: ['height', 'min-height', 'padding-top', 'margin-top', 'padding-bottom', 'margin-bottom'],
  x: ['width', 'min-width', 'padding-left', 'margin-left', 'padding-right', 'margin-right'],
};
const camel = (property) => property.replace(/-./g, (part) => part[1].toUpperCase());

/** The elements folding now, each with the animations of the grid row above it. @type {WeakMap<HTMLElement, Map<HTMLElement, Animation>>} */
const folding = new WeakMap();

/**
 * In a grid, the items of the row above `el` and the row gap between: with that much less margin under them, the space
 * the gap takes closes with `el`. Nothing outside a grid, or where `el` is in the first row.
 */
function rowAbove(el, win) {
  const none = { gap: 0, items: /** @type {HTMLElement[]} */ ([]) };
  const parent = el.parentElement;
  if (!parent) return none;
  const style = win.getComputedStyle(parent);
  const gap = /grid/.test(style.display) ? parseFloat(style.rowGap) || 0 : 0;
  if (!gap) return none;
  const before = [];
  for (let item = el.previousElementSibling; item; item = item.previousElementSibling) if (/** @type {HTMLElement} */ (item).offsetHeight > 0) before.push(item);
  if (!before.length) return none;
  const last = before[0].getBoundingClientRect(), own = el.getBoundingClientRect();
  if (last.bottom > own.top + 1) return none;
  return { gap, items: before.filter((item) => { const r = item.getBoundingClientRect(); return r.bottom > last.top && r.top < last.bottom; }) };
}

/** The gap that goes with `el` when it is hidden: its parent lays its children out along `axis` and shows another one. */
function gapBeside(el, win, axis) {
  const parent = el.parentElement;
  if (!parent) return 0;
  const style = win.getComputedStyle(parent);
  if (!/flex/.test(style.display) || !style.flexDirection.startsWith(axis === 'y' ? 'column' : 'row') || ![...parent.children].some((other) => other !== el && /** @type {HTMLElement} */ (other).offsetHeight > 0)) return 0;
  return parseFloat(axis === 'y' ? style.rowGap : style.columnGap) || 0;
}

/** @type {WeakMap<HTMLElement, boolean>} */
const shown = new WeakMap();
/**
 * Shows or hides a part of a page as its state asks: the first call only sets it, a later one that changes it folds, and
 * one that does not leaves a running fold alone. A part inside something hidden is set at once.
 * @param {HTMLElement} el
 * @param {boolean} open
 * @param {FoldOptions} [opts]
 */
export function foldTo(el, open, opts) {
  const was = shown.get(el);
  if (was === open) return;
  shown.set(el, open);
  if (was === undefined || !el.parentElement?.getClientRects().length) { el.hidden = !open; return; }
  fold(el, open, opts);
}

/**
 * Eases `el` from the height it had (`was`) to the one its new content gives it, clipped on the way. The element
 * holds its content's margins (`display: flow-root`), or they come at once.
 * @param {HTMLElement} el
 * @param {number} was
 * @param {'base' | 'slow'} [time]
 */
export function easeHeight(el, was, time = 'base') {
  const motion = growFrom(el, { h: was }, motionTiming(el, time));
  if (motion) clipFor(el, motion);
}

/** @type {WeakMap<HTMLElement, { overflow: string, runs: number }>} */
const clipped = new WeakMap();
/**
 * Clips `el` while `motion` runs. Its own overflow comes back after the last of motions that overlap (a fold clicked
 * again halfway): each would otherwise keep the clip the one before set as the overflow to restore. `hidden` holds the
 * content's outer margins inside `el`; `clip` leaves them where they are without it.
 * @param {HTMLElement} el
 * @param {Animation} motion
 * @param {'hidden' | 'clip'} [how]
 */
export function clipFor(el, motion, how = 'hidden') {
  const entry = clipped.get(el) ?? { overflow: el.style.overflow, runs: 0 };
  entry.runs++; clipped.set(el, entry);
  el.style.overflow = how;
  const done = () => { if (--entry.runs) return; el.style.overflow = entry.overflow; clipped.delete(el); };
  void motion.finished.then(done, done);
}
