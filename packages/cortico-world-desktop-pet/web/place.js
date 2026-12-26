/**
 * Where a floating box goes beside the control it belongs to: below or above it (whichever has room), or to its right,
 * inside the window. Hover hints (hints.js), and bundled into the settings window its menus, popups and dropdown lists.
 */
/** The gap between a control and its box, and between a box and the window's edge. */
export const PLACE_GAP = 6;
export const PLACE_EDGE = 8;

const hold = (v, lo, hi) => Math.max(lo, Math.min(v, hi));

/**
 * Places `box` (`position: fixed`, already shown) beside `anchor` and returns the side it took. `within` narrows the
 * window to a column's left and right edges, unless the box is wider than the column; beside a control at the column's
 * end, a box meant for its right goes below.
 * @param {HTMLElement} box
 * @param {Element} anchor
 * @param {{ side?: 'below' | 'above' | 'right', align?: 'start' | 'center' | 'end', within?: { left: number, right: number } }} [opts]
 */
export function placeNear(box, anchor, { side = 'below', align = 'start', within } = {}) {
  const win = box.ownerDocument.defaultView;
  const at = anchor.getBoundingClientRect();
  const { width, height } = box.getBoundingClientRect();
  const along = (from, to, size) => (align === 'start' ? from : align === 'end' ? to - size : from + (to - from - size) / 2);
  const lowest = win.innerHeight - PLACE_EDGE - height;
  if (within && width > within.right - within.left) within = undefined;
  if (side === 'right' && within && at.right + PLACE_GAP + width > within.right) side = 'below';
  if (side === 'right') {
    box.style.left = `${hold(at.right + PLACE_GAP, PLACE_EDGE, Math.max(PLACE_EDGE, win.innerWidth - PLACE_EDGE - width))}px`;
    box.style.top = `${hold(along(at.top, at.bottom, height), PLACE_EDGE, Math.max(PLACE_EDGE, lowest))}px`;
    return side;
  }
  const left = Math.max(PLACE_EDGE, within?.left ?? 0), right = Math.min(win.innerWidth - PLACE_EDGE, within?.right ?? Infinity);
  const below = at.bottom + PLACE_GAP, above = at.top - PLACE_GAP - height;
  const fits = { below: below <= lowest, above: above >= PLACE_EDGE };
  const other = side === 'below' ? 'above' : 'below';
  const took = fits[side] || !fits[other] ? side : other;
  box.style.left = `${Math.max(left, Math.min(along(Math.max(at.left, left), Math.min(at.right, right), width), right - width))}px`;
  box.style.top = `${Math.max(PLACE_EDGE, took === 'below' ? below : above)}px`;
  return took;
}
