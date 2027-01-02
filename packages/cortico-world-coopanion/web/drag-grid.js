/**
 * Reordering tiles of a grid by dragging: drag.js with the copy fixed in the window and kept inside the scroller. The
 * pressed tile lifts out as a copy that follows the pointer, and stays behind as an empty place the grid moves to where
 * it would land, the tiles it passes sliding aside. Esc, a cancelled pointer or the window losing focus puts the tile
 * and the ones it passed back. `drop(order)` gets the tiles' keys in their new order when it changed.
 */
import { dragItems, moveGap, settledBox, slideIn } from './drag.js';

/**
 * Wired once on `root`, which outlives the grids drawn in it: `item(target)` is the tile a press on `target` lifts, or
 * null (a button in it), its parent being the grid; `key(el)` a tile's key; `scroller()` what scrolls near its ends;
 * `copyClass` the lifted copy's class. `signal` ends it.
 */
export function dragGrid(root, { item, key, scroller, copyClass, drop }, signal) {
  let lifted = null, grid = null, home = null, before = '';
  const items = () => [...grid.children];
  const others = () => items().filter((el) => el !== lifted);
  dragItems(root, {
    across: true,
    pick(target) {
      const el = item(target);
      if (el) { lifted = el; grid = el.parentElement; }
      return el;
    },
    scroller,
    copyClass,
    lifted() {
      home = lifted.nextElementSibling;
      before = items().map(key).join('\n');
    },
    /** The empty place goes before the first tile the pointer is not past, reading the grid line by line. */
    locate(y, x) {
      const next = others().find((el) => { const b = settledBox(el); return y < b.top || (y < b.bottom && x < b.left + b.width / 2); }) ?? null;
      moveGap(lifted, grid, next, others(), true);
    },
    drop(el, top, left) {
      const box = el.getBoundingClientRect();
      slideIn(el, top - box.top, left - box.left);
      const order = items().map(key);
      if (order.join('\n') !== before) drop(order);
    },
    cancel() {
      const was = lifted.getBoundingClientRect();
      moveGap(lifted, grid, home, others(), true);
      const now = lifted.getBoundingClientRect();
      slideIn(lifted, was.top - now.top, was.left - now.left);
    },
  }, signal);
}
