import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { setMotionChoice } from '../packages/cortico-world-desktop-pet/web/motion-level.js';
import { motionTiming } from '../packages/cortico-world-desktop-pet/web/motion-frames.js';
import { dragGrid } from '../packages/cortico-world-desktop-pet/web/drag-grid.js';

/**
 * The dressing page's favourites in a window at `level`: tiles of 80×90px, 8px apart, three to a line, laid out by their
 * order in the grid (jsdom has no layout); a tile's `shift` (px) stands for a slide it is in the middle of.
 */
function board(level = 'high') {
  const { window } = new JSDOM('<!doctype html><html><body><div id="slot"><div class="looks"></div></div></body></html>', { pretendToBeVisual: true });
  setMotionChoice(window, level);
  const doc = window.document, row = doc.querySelector('.looks');
  for (const id of ['a', 'b', 'c', 'd']) { const t = doc.createElement('div'); t.className = 'look-tile'; t.dataset.id = id; row.append(t); }
  const animations = [];
  window.HTMLElement.prototype.animate = function (frames, opts) { animations.push([this.dataset.id, frames[0].transform, opts.duration]); return { id: opts.id, cancel() {} }; };
  window.HTMLElement.prototype.getBoundingClientRect = function () {
    if (this === doc.querySelector('#slot')) return { left: 0, right: 264, top: 0, bottom: 400, width: 264, height: 400 };
    if (this.classList.contains('look-drag-copy')) { const left = parseFloat(this.style.left) || 0, top = parseFloat(this.style.top) || 0; return { left, right: left + 80, top, bottom: top + 90, width: 80, height: 90 }; }
    const i = [...row.children].filter((el) => !el.classList.contains('look-drag-copy')).indexOf(this), left = (i % 3) * 88 + (this.shift ?? 0), top = Math.floor(i / 3) * 98;
    return { left, right: left + 80, top, bottom: top + 90, width: 80, height: 90 };
  };
  const drops = [];
  dragGrid(doc.querySelector('#slot'), { item: (t) => t.closest('.looks > .look-tile'), key: (t) => t.dataset.id, scroller: () => doc.querySelector('#slot'), copyClass: 'look-drag-copy', drop: (order) => drops.push(order) });
  const pointer = (type, target, x, y = 40) => { const e = new window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }); Object.defineProperty(e, 'pointerId', { value: 1 }); target.dispatchEvent(e); };
  const tile = (id) => row.querySelector(`[data-id="${id}"]`);
  const order = () => [...row.children].filter((el) => !el.classList.contains('look-drag-copy')).map((el) => el.dataset.id);
  return { window, doc, row, tile, order, drops, animations, pointer };
}

describe('the favourites drag', () => {
  it('moves the lifted tile past the middle of the tiles the pointer crosses, and reports the new order', () => {
    const s = board();
    s.pointer('pointerdown', s.tile('a'), 40);
    s.pointer('pointermove', s.window, 50);
    expect(s.doc.documentElement.classList.contains('is-list-dragging')).toBe(true);
    expect(s.row.querySelector('.look-drag-copy')).toBeNull();
    expect(s.doc.querySelector('.look-drag-copy')).not.toBeNull();
    // past b's middle (88 + 40) and c's (176 + 40), on the first line
    s.pointer('pointermove', s.window, 230);
    expect(s.order()).toEqual(['b', 'c', 'a', 'd']);
    // the tiles it passed slid aside
    expect(s.animations.map(([id]) => id)).toEqual(expect.arrayContaining(['b', 'c']));
    s.pointer('pointerup', s.window, 230);
    expect(s.drops).toEqual([['b', 'c', 'a', 'd']]);
    expect(s.doc.querySelector('.look-drag-copy')).toBeNull();
    expect(s.doc.documentElement.classList.contains('is-list-dragging')).toBe(false);
  });

  it('moves to another line', () => {
    const s = board();
    s.pointer('pointerdown', s.tile('d'), 40, 130);
    s.pointer('pointermove', s.window, 60, 40);
    // past the middle of a, on the line above
    expect(s.order()).toEqual(['a', 'd', 'b', 'c']);
    s.pointer('pointerup', s.window, 60, 40);
    expect(s.drops).toEqual([['a', 'd', 'b', 'c']]);
  });

  it('scrolls a row sideways while the tile is held at its end', () => {
    const s = board(), slot = s.doc.querySelector('#slot'), frames = [];
    s.window.requestAnimationFrame = (step) => frames.push(step);
    let left = 0;
    Object.defineProperty(slot, 'scrollLeft', { get: () => left, set: (to) => { left = Math.max(0, Math.min(20, to)); } });
    s.pointer('pointerdown', s.tile('a'), 40);
    s.pointer('pointermove', s.window, 250, 200);
    for (let i = 0; i < 10 && frames.length; i++) frames.shift()();
    expect(left).toBe(20);
    // at the end it asks for no more frames
    expect(frames).toEqual([]);
    s.pointer('pointerup', s.window, 250, 200);
  });

  it('reports nothing when the order is the same', () => {
    const s = board();
    s.pointer('pointerdown', s.tile('b'), 120);
    s.pointer('pointermove', s.window, 126);
    s.pointer('pointerup', s.window, 126);
    expect(s.drops).toEqual([]);
  });

  it('slides the tile and the tiles it passed back where they were on Esc', () => {
    const s = board();
    s.pointer('pointerdown', s.tile('a'), 40);
    s.pointer('pointermove', s.window, 230);
    expect(s.order()).toEqual(['b', 'c', 'a', 'd']);
    s.animations.length = 0;
    s.doc.dispatchEvent(new s.window.KeyboardEvent('keydown', { key: 'Escape' }));
    expect(s.order()).toEqual(['a', 'b', 'c', 'd']);
    const { duration } = motionTiming(s.tile('a'), 'fast');
    expect(s.animations).toEqual(expect.arrayContaining([['a', 'translate(176px, 0px)', duration], ['b', 'translate(-88px, 0px)', duration], ['c', 'translate(-88px, 0px)', duration]]));
    expect(s.drops).toEqual([]);
  });

  it('moves without sliding at low motion', () => {
    const s = board('low');
    s.pointer('pointerdown', s.tile('a'), 40);
    s.pointer('pointermove', s.window, 230);
    s.pointer('pointerup', s.window, 230);
    expect(s.drops).toEqual([['b', 'c', 'a', 'd']]);
    expect(s.animations).toEqual([]);
  });

  it('places the gap by where the tiles settle, not where a slide shows them', () => {
    const s = board();
    s.window.getComputedStyle = () => ({ transform: 'matrix(1, 0, 0, 1, -60, 0)' });
    s.window.DOMMatrixReadOnly = class { constructor() { this.m41 = -60; this.m42 = 0; } };
    // b shows 60px to the left of where it settles (its middle at 68 instead of 128): a pointer at 100 has not passed it
    s.tile('b').shift = -60;
    s.pointer('pointerdown', s.tile('a'), 40);
    s.pointer('pointermove', s.window, 100);
    expect(s.order()).toEqual(['a', 'b', 'c', 'd']);
  });
});
