import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

/** `host/` is plain CommonJS outside the TypeScript project: the helper is reached through this facade. */
const require_ = createRequire(import.meta.url);
interface Rect { x: number; y: number; width: number; height: number }
const { showInPlace } = require_('../host/show-in-place.cjs') as {
  showInPlace(win: FakeWindow, rect: Rect): void;
};

/**
 * A window under a window manager that, as the window comes on screen, moves it right of a strip
 * at the display's left edge (macOS: the Dock and Stage Manager's thumbnails), keeping its size.
 */
class FakeWindow {
  visible = false;
  constructor(public bounds: Rect, readonly strip: number) {}
  getBounds() { return { ...this.bounds }; }
  setBounds(rect: Rect) { this.bounds = { ...rect }; }
  hide() { this.visible = false; }
  showInactive() {
    if (!this.visible && this.bounds.x < this.strip) this.bounds = { ...this.bounds, x: this.strip };
    this.visible = true;
  }
}

const AREA: Rect = { x: 0, y: 33, width: 1512, height: 949 };

describe('showing the pet window', () => {
  it('puts the window back on its area after the window manager moved it on screen', () => {
    const win = new FakeWindow({ ...AREA }, 221);
    showInPlace(win, AREA);
    expect(win.visible).toBe(true);
    expect(win.getBounds()).toEqual(AREA);
  });

  it('puts it back again when it is hidden and shown again', () => {
    const win = new FakeWindow({ ...AREA }, 221);
    showInPlace(win, AREA);
    win.hide();
    showInPlace(win, AREA);
    expect(win.getBounds()).toEqual(AREA);
  });

  it('sets no bounds on a window that came on screen where it was', () => {
    const area = { ...AREA, x: 221, width: 1291 };
    const win = new FakeWindow({ ...area }, 221);
    let sets = 0;
    const setBounds = win.setBounds.bind(win);
    win.setBounds = (rect) => { sets++; setBounds(rect); };
    showInPlace(win, area);
    expect(win.getBounds()).toEqual(area);
    expect(sets).toBe(0);
  });
});
