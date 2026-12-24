/**
 * A row that scrolls sideways and is turned a view at a time: the market's shelves and pictures, its rows of categories, the
 * dressing page's favourites. A turn ends with a whole item at the row's edge.
 */
import { motionLevel } from './motion-level.js';

/** How long a row turned by the wheel lies still before it comes to rest on a whole item, in milliseconds. */
const REST_MS = 140;

/**
 * Turns `row`, whose items are `items()` (its children). `ends(back, forward)` hears whether there is more to each side.
 * `inset`: pixels at each end where the row fades, which an item there keeps clear of. `wheel`: the wheel turns the row
 * sideways too, and it then comes to rest on a whole item, unless `held()`. `paint()` is for a change of the items that
 * keeps the row's own size.
 */
export function strip(row, { signal, ends = () => {}, items = () => [...row.children], inset = 0, wheel = false, held = () => false }) {
  const win = row.ownerDocument.defaultView;
  const most = () => row.scrollWidth - row.clientWidth;
  /** Where the row is scrolled to for each item to stand at its start. */
  const starts = () => {
    const from = row.getBoundingClientRect().left + parseFloat(win.getComputedStyle(row).paddingLeft || '0') + inset - row.scrollLeft;
    return items().map((item) => item.getBoundingClientRect().left - from);
  };
  const go = (left) => row.scrollTo({ left: Math.max(0, Math.min(left, most())), behavior: motionLevel(win) === 'low' ? 'auto' : 'smooth' });
  function turn(dir) {
    const at = starts(), all = items(), now = row.scrollLeft, css = win.getComputedStyle(row);
    const view = row.clientWidth - parseFloat(css.paddingLeft || '0') - parseFloat(css.paddingRight || '0') - 2 * inset;
    if (dir > 0) {
      // the first one not wholly in view, or the next one when that is wider than the view
      const next = at.findIndex((left, i) => left > now + 1 && left + all[i].getBoundingClientRect().width > now + view + 1);
      go(next < 0 ? most() : at[next]);
    } else {
      const before = at.filter((left) => left < now - 1);
      go(before.find((left) => left >= now - view - 1) ?? before.at(-1) ?? 0);
    }
  }
  const paint = () => ends(row.scrollLeft > 3, row.scrollLeft < most() - 3);
  let resting;
  function rest() {
    if (held() || row.scrollLeft >= most() - 1) return;
    const near = starts().reduce((best, left) => (Math.abs(left - row.scrollLeft) < Math.abs(best - row.scrollLeft) ? left : best), Infinity);
    if (Number.isFinite(near) && Math.abs(near - row.scrollLeft) > 1) go(near);
  }
  row.addEventListener('scroll', () => { paint(); if (wheel) { clearTimeout(resting); resting = setTimeout(rest, REST_MS); } }, { passive: true, signal });
  if (wheel) wheelTurns(row, () => row, signal);
  // its first report comes once the row is laid out, a hidden one's when it shows
  if (win.ResizeObserver) {
    const size = new win.ResizeObserver(paint);
    size.observe(row);
    signal?.addEventListener('abort', () => size.disconnect(), { once: true });
  } else win.requestAnimationFrame(paint);
  signal?.addEventListener('abort', () => clearTimeout(resting), { once: true });
  return { paint, turn };
}

/** A wheel over `area` turns the row `rowAt(event)` sideways; at its end what is around it scrolls on. */
export function wheelTurns(area, rowAt, signal) {
  area.addEventListener('wheel', (e) => {
    const row = rowAt(e);
    if (!row || e.deltaX || !e.deltaY) return;
    const from = row.scrollLeft;
    row.scrollLeft += e.deltaY;
    if (row.scrollLeft !== from) e.preventDefault();
  }, { passive: false, signal });
}
