// The dressing page's preview (web/dress.js `frame`): the frame rate it asks the frame loop for, by what the body does.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RESTING_FPS } from '../packages/cortico-world-desktop-pet/web/frame-loop.js';

const dress = readFileSync(new URL('../packages/cortico-world-desktop-pet/web/dress.js', import.meta.url), 'utf8');
const section = dress.slice(dress.indexOf('/* ---------- frames ---------- */'));

/** The page's frame code around a body, with the pet window's frame rate settings; `next(steps)` runs one frame. */
function preview(rates) {
  const body = { layout: { moving: false, cursor: '' }, drawn: [], tick(dt, draw) { this.drawn.push(draw); } };
  const clock = { t: 0 };
  const page = new Function('body', 'spot', 'rates', 'RESTING_FPS', 'performance', `
    let smoothUntil = -Infinity, frameOf = null;
    const drawn = { moving: false, step: () => false }, learnReach = () => {};
    const runFrames = (frame) => { frameOf = frame; };
    ${section}
    return { next: (steps) => frameOf(steps), smoothUntil: (ms) => { smoothUntil = ms; } };
  `)(body, { style: {} }, rates, RESTING_FPS, { now: () => clock.t });
  return { ...page, body, clock };
}

describe('dressing page preview frames', () => {
  it('draws a body at rest at the resting rate, by timer, whatever the frame rate setting', () => {
    for (const frameRate of [0, 60, 144]) {
      const page = preview({ frameRate, lockFrameRate: false });
      expect(page.next([.03])).toEqual({ fps: RESTING_FPS, refresh: false });
    }
  });

  it('draws a moving body at the frame rate setting, on display refreshes', () => {
    const page = preview({ frameRate: 144, lockFrameRate: false });
    page.body.layout.moving = true;
    expect(page.next([.007])).toEqual({ fps: 144, refresh: true });
  });

  it('draws at the frame rate setting while a switch of figure or look is under way, and at rest with the rate locked', () => {
    const switching = preview({ frameRate: 60, lockFrameRate: false });
    switching.smoothUntil(280);
    switching.clock.t = 100;
    expect(switching.next([.016])).toEqual({ fps: 60, refresh: true });
    switching.clock.t = 300;
    expect(switching.next([.016])).toEqual({ fps: RESTING_FPS, refresh: false });
    expect(preview({ frameRate: 60, lockFrameRate: true }).next([.016])).toEqual({ fps: 60, refresh: true });
  });

  it('draws the body once in a frame of several steps', () => {
    const page = preview({ frameRate: 60, lockFrameRate: false });
    page.next([.05, .05, .05]);
    expect(page.body.drawn).toEqual([false, false, true]);
  });
});
