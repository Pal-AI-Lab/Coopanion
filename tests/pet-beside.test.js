import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { holdControls, layBeside, PREVIEW_FILL, previewFit, shrinkToBox } from '../packages/cortico-world-desktop-pet/web/ui.js';

const doc = new JSDOM('').window.document;
/** A grid of buttons `w` wide; jsdom lays nothing out, so the width is given. */
const grid = (w) => Object.defineProperty(doc.createElement('div'), 'offsetWidth', { value: w });

describe('buttons laid beside the body', () => {
  it('go on the right of the given edges, with their columns left to right while they fit there', () => {
    const el = grid(100);
    expect(layBeside(el, 440, 560, 1000)).toBe(true);
    expect([el.style.left, el.style.direction]).toEqual(['560px', '']);
  });

  it('go on the left when the right leaves no room', () => {
    const el = grid(100);
    expect(layBeside(el, 870, 960, 1000)).toBe(false);
    expect([el.style.left, el.style.direction]).toEqual(['770px', 'rtl']);
    layBeside(el, 440, 560, 1000);
    expect(el.style.direction).toBe('');
  });
});

describe('where the controls around the body are held', () => {
  /** A layout as body-host.js reads it: a side given only its `reach` reaches that far both ways. */
  const body = (o = {}) => {
    const l = { x: 500, mode: 'idle', side: { x: 500, y: 350, reach: 40 }, box: { x: 450, y: 300, w: 100, h: 100 }, ...o };
    return { ...l, side: { reachLeft: l.side.reach, reachRight: l.side.reach, ...l.side } };
  };

  it('sit its widest side out from where it stands, at its side point, over its head', () => {
    expect(holdControls(null, body({ head: { x: 505, y: 290 } }))).toMatchObject({ left: 450, right: 550, y: 350, top: 300, head: { x: 505, y: 290 } });
    expect(holdControls(null, body()).head).toEqual({ x: 500, y: 300 });
  });

  it('sit each side as far out as the body reaches on that side', () => {
    expect(holdControls(null, body({ side: { x: 500, y: 350, reach: 150, reachLeft: 60, reachRight: 150 } }))).toMatchObject({ left: 430, right: 660 });
  });

  it('keep their place across while the body breathes, squashes or swings in place, rise and fall with its side point, and move out at once when its widest side grows', () => {
    const held = holdControls(null, body());
    const squash = holdControls(held, body({ side: { x: 500, y: 344, reach: 40 }, box: { x: 430, y: 320, w: 140, h: 80 }, head: { x: 503, y: 286 } }));
    expect(squash).toMatchObject({ left: 450, right: 550, y: 344, top: 300, head: held.head, taken: false });
    const wider = holdControls(squash, body({ side: { x: 500, y: 350, reach: 90 } }));
    expect([wider.left, wider.right]).toEqual([400, 600]);
    expect(holdControls(wider, body()).right).toBe(600);
  });

  it('move as far as the body moves, keeping their distance from it while its outline changes on the way', () => {
    let held = holdControls(null, body({ side: { x: 500, y: 350, reach: 90 } }));
    const offsets = [];
    for (let i = 1; i <= 20; i++) {
      const x = 500 + 7 * i;
      held = holdControls(held, body({ x, side: { x, y: 350 + (i % 3), reach: i % 2 ? 40 : 60 }, box: { x: x - 70, y: 300 + (i % 4), w: 140, h: 100 } }));
      offsets.push([held.left - x, held.right - x]);
    }
    expect(new Set(offsets.map(String)).size).toBe(1);
    expect(offsets[0]).toEqual([-100, 100]);
  });

  it('are taken anew once the body comes to rest, so a reach that grew on the way does not keep them out', () => {
    let held = holdControls(null, body());
    held = holdControls(held, body({ moving: true, side: { x: 500, y: 350, reach: 120 } }));
    expect(held.right).toBe(630);
    expect(holdControls(held, body())).toMatchObject({ right: 550, taken: true });
  });

  it('are taken anew at another body, so a flying one\'s height does not carry them off the one after it', () => {
    const flying = {}, standing = {};
    const held = holdControls(null, body({ y: 380 }), flying);
    const next = body({ box: { x: 450, y: 340, w: 100, h: 60 }, head: { x: 500, y: 345 } });
    expect(holdControls(held, next, standing)).toMatchObject({ top: 340, head: { x: 500, y: 345 }, taken: true });
    expect(holdControls(holdControls(null, next, standing), body({ y: 380 }), flying)).toMatchObject({ top: 300, taken: true });
  });

  it('are taken anew when a body starts or stops giving its height', () => {
    const landed = holdControls(holdControls(null, body({ y: 380 })), body());
    expect(landed).toMatchObject({ top: 300, taken: true });
    expect(holdControls(landed, body({ y: 380 }))).toMatchObject({ top: 300, taken: true });
  });

  it('are taken anew when the body is picked up, and move with its side point while it is carried', () => {
    const held = holdControls(null, body({ side: { x: 500, y: 350, reach: 90 } }));
    const picked = holdControls(held, body({ mode: 'drag', side: { x: 510, y: 330, reach: 40 } }));
    expect([picked.right, picked.y]).toEqual([560, 330]);
    expect(holdControls(picked, body({ mode: 'drag', side: { x: 610, y: 300, reach: 40 } }))).toMatchObject({ right: 660, y: 300 });
  });
});

describe("a body's size in a preview", () => {
  it('is the base scale, or smaller for a pack drawn larger than the room holds', () => {
    expect(previewFit(.5, 300, 1)).toBe(.5);
    const S = previewFit(.5, 300, 3.2);
    expect(256 * 3.2 * S).toBeCloseTo(PREVIEW_FILL * 300);
  });

  it('shrinks further for a body whose box comes out larger, and holds for one within 3%', () => {
    const fill = PREVIEW_FILL * 300;
    expect(shrinkToBox(.5, 300, { w: 2 * fill, h: 100 })).toBeCloseTo(.25);
    expect(shrinkToBox(.5, 300, { w: 1.02 * fill, h: 100 })).toBe(.5);
  });
});

it("draws a tail's line as wide as the border is drawn: whole device pixels of the 2.5px border, at least one", async () => {
  const { BUBBLE_BORDER, tailLine } = await import('../packages/cortico-world-desktop-pet/web/ui.js');
  expect(tailLine(1)).toBe(Math.floor(BUBBLE_BORDER));
  expect(tailLine(2)).toBe(BUBBLE_BORDER);
  expect(tailLine(1.25) * 1.25).toBe(Math.floor(BUBBLE_BORDER * 1.25));
  expect(tailLine(.25)).toBe(4);
});

it("keeps a tail's base on a bubble's straight bottom edge, off the rounded corners, at any bubble size", async () => {
  const { TAIL_EDGE, tailAt } = await import('../packages/cortico-world-desktop-pet/web/ui.js');
  const css = readFileSync(new URL('../packages/cortico-world-desktop-pet/web/pet.css', import.meta.url), 'utf8');
  const unit = (re) => Number(css.match(re)?.[1]);
  // pet.css: the corner's radius, the narrowest bubble, and the tail's base either side of its tip, all at size 1
  const radius = unit(/\.bubble\{[^}]*border-radius:calc\((\d+(?:\.\d+)?)px \* var\(--bubble-size/);
  const narrowest = unit(/\.bubble\{[^}]*min-width:calc\((\d+(?:\.\d+)?)px \* var\(--bubble-size/);
  const base = 11 - unit(/\.bubble::before\{[^}]*path\('M(\d+(?:\.\d+)?) /);
  expect(TAIL_EDGE - base).toBeGreaterThanOrEqual(radius);
  expect(narrowest).toBeGreaterThanOrEqual(2 * TAIL_EDGE);
  for (const size of [.8, 1, 1.6]) {
    // Coo past either side of a wide bubble: the tip stops short of the corner
    expect(tailAt(300, -50, size)).toBeCloseTo(TAIL_EDGE * size);
    expect(tailAt(300, 400, size)).toBeCloseTo(300 - TAIL_EDGE * size);
    // in between, it sits over Coo; the narrowest bubble points from its middle
    expect(tailAt(300, 150, size)).toBe(150);
    expect(tailAt(narrowest * size, 0, size)).toBeCloseTo(narrowest * size / 2);
  }
});

describe('balancedWidth', () => {
  /** An element `text` wide on one line that wraps at its width (at most `max`), each line LINE high; jsdom lays nothing out. */
  const LINE = 20;
  function wrapping(text, max) {
    const el = doc.createElement('div');
    const px = (v) => (v ? parseFloat(v) : Infinity);
    const width = () => Math.min(max, px(el.style.width), px(el.style.maxWidth), text);
    Object.defineProperty(el, 'offsetWidth', { get: width });
    Object.defineProperty(el, 'offsetHeight', { get: () => Math.ceil(text / width()) * LINE });
    return el;
  }
  it('narrows a wrapped line to the least width that keeps its number of lines, and leaves its width as it was', async () => {
    const { balancedWidth } = await import('../packages/cortico-world-desktop-pet/web/ui.js');
    const el = wrapping(100, 60);
    el.style.width = '7px';
    el.style.maxWidth = '9px';
    // 100 at 60 a line is two lines; two lines of 50 hold it (the search stops within a pixel, on the side that holds)
    const w = balancedWidth(el);
    expect(w).toBeGreaterThanOrEqual(50);
    expect(w).toBeLessThanOrEqual(51);
    expect([el.style.width, el.style.maxWidth]).toEqual(['7px', '9px']);
  });
  it('keeps a line that does not wrap as wide as its text', async () => {
    const { balancedWidth } = await import('../packages/cortico-world-desktop-pet/web/ui.js');
    expect(balancedWidth(wrapping(40, 60))).toBe(40);
  });
  it('holds a line whose width offsetWidth rounds down: checked as a max-width, it grows past the rounded width', async () => {
    const { balancedWidth } = await import('../packages/cortico-world-desktop-pet/web/ui.js');
    // 40.4 wide: offsetWidth says 40, and at 40 the line wraps
    const el = doc.createElement('div');
    const px = (v) => (v ? parseFloat(v) : Infinity);
    const laid = () => Math.min(60, px(el.style.width), px(el.style.maxWidth), 40.4);
    Object.defineProperty(el, 'offsetWidth', { get: () => Math.floor(laid()) });
    Object.defineProperty(el, 'offsetHeight', { get: () => Math.ceil(40.4 / laid() - 1e-9) * 20 });
    expect(balancedWidth(el)).toBe(41);
  });
});
