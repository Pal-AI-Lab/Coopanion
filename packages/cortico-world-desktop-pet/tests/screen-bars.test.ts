import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

/** `host/` is plain CommonJS outside the TypeScript project: coverArea is reached through this facade. */
const require_ = createRequire(import.meta.url);
interface Rect { x: number; y: number; width: number; height: number }
interface Bar { size: number; reach: (() => number) | null; id?: string }
type Edges = Partial<Record<'left' | 'top' | 'right' | 'bottom', Bar>>;
interface Area extends Rect { below: number; rise: (() => number) | null }
const { coverArea, dockSize, sameBars, AUTOHIDE_TASKBAR_GAP: GAP } = require_('../host/screen-bars.cjs') as {
  dockSize: (tile: number) => number;
  coverArea: (d: { bounds: Rect; workArea: Rect }, overTaskbar: boolean, bars: { on(d: unknown): Edges } | null, platform?: string) => Area;
  sameBars: (a: Edges, b: Edges) => boolean;
  AUTOHIDE_TASKBAR_GAP: number;
};

const bounds = { x: 0, y: 0, width: 2560, height: 1440 };
const whole = { bounds, workArea: bounds };
const bars = (edges: Edges) => ({ on: () => edges });
const rect = (a: Area): Rect => ({ x: a.x, y: a.y, width: a.width, height: a.height });

describe('coverArea', () => {
  it('reaches down over a taskbar that stays, on Windows with the setting on', () => {
    const d = { bounds, workArea: { ...bounds, height: 1392 } };
    const over = coverArea(d, true, null, 'win32'), off = coverArea(d, false, null, 'win32');
    expect(off).toMatchObject({ ...d.workArea, below: 0, rise: null });
    expect(over.height - over.below).toBe(1392);
    expect(over.y + over.height).toBeLessThan(1440);
    expect(coverArea(d, true, null, 'darwin').below).toBe(0);
  });

  it('ends short of the bottom edge a hiding taskbar waits on, and rises with it as it comes out', () => {
    let reach = 2;
    const a = coverArea(whole, true, bars({ bottom: { size: 48, reach: () => reach } }), 'win32');
    expect(rect(a)).toEqual({ ...bounds, height: 1440 - GAP });
    expect(a.below).toBe(0);
    expect(a.rise!()).toBe(0);
    reach = 25.4;
    expect(a.rise!()).toBe(Math.round(25.4 - GAP));
    reach = 48;
    expect(a.rise!()).toBe(48 - GAP);
  });

  it('keeps off a hiding bar on a side or at the top for its whole size', () => {
    const reach = () => 0;
    expect(rect(coverArea(whole, true, bars({ left: { size: 62, reach } }), 'win32'))).toEqual({ ...bounds, x: 62, width: 2560 - 62 });
    expect(rect(coverArea(whole, true, bars({ right: { size: 62, reach } }), 'win32'))).toEqual({ ...bounds, width: 2560 - 62 });
    const top = coverArea(whole, true, bars({ top: { size: 48, reach } }), 'win32');
    expect(rect(top)).toEqual({ ...bounds, y: 48, height: 1440 - 48 });
    expect(top.rise).toBeNull();
  });

  it('keeps off a bottom bar whose place cannot be read for its whole size, from the display edge', () => {
    const dock = bars({ bottom: { size: 64, reach: null } });
    const a = coverArea(whole, true, dock, 'darwin');
    expect(rect(a)).toEqual({ ...bounds, height: 1440 - 64 });
    expect(a.rise).toBeNull();
    // a work area that already keeps a few points off that edge
    expect(rect(coverArea({ bounds, workArea: { ...bounds, height: 1436 } }, true, dock, 'darwin'))).toEqual(rect(a));
  });

  it('leaves an edge alone where the work area stops short of the display', () => {
    const d = { bounds, workArea: { ...bounds, height: 1392 } };
    const a = coverArea(d, false, bars({ bottom: { size: 48, reach: () => 48 } }), 'win32');
    expect(rect(a)).toEqual(d.workArea);
    expect(a.rise!()).toBe(0);
  });
});

describe('dockSize', () => {
  it('adds the margin the Dock keeps round its icons, wider from 48 points up', () => {
    expect([16, 37, 47, 48, 56].map(dockSize)).toEqual([36, 57, 67, 74, 82]);
  });
});

describe('sameBars', () => {
  const reach = () => 0;
  it('tells a bar that registered, moved edge, changed size or came back with another window', () => {
    const now: Edges = { bottom: { size: 48, reach, id: '1' } };
    expect(sameBars(now, { bottom: { size: 48.2, reach: () => 48, id: '1' } })).toBe(true);
    expect(sameBars({}, now)).toBe(false);
    expect(sameBars(now, { left: { size: 48, reach, id: '1' } })).toBe(false);
    expect(sameBars(now, { bottom: { size: 72, reach, id: '1' } })).toBe(false);
    expect(sameBars(now, { bottom: { size: 48, reach, id: '2' } })).toBe(false);
  });
});
