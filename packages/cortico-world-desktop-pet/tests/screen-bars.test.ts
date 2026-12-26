import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

/** `host/` is plain CommonJS outside the TypeScript project: it is reached through this facade. */
const require_ = createRequire(import.meta.url);
interface Rect { x: number; y: number; width: number; height: number }
interface Bar { size: number; reach: () => number }
type Edges = Partial<Record<'left' | 'top' | 'right' | 'bottom', Bar>>;
interface Area extends Rect { below: number; rise: (() => number) | null; barTop: number | null }
interface Dock {
  list(): number[];
  state(id: number): { shown: boolean; bounds: Rect } | null;
  settings(): { autohide: boolean; edge: string; tile: number | null };
}
const { coverArea, windowsBar, dockNative, AUTOHIDE_TASKBAR_GAP: GAP } = require_('../host/screen-bars.cjs') as {
  coverArea: (d: { bounds: Rect; workArea: Rect }, overTaskbar: boolean, bars: { on(d: unknown): Edges } | null, platform?: string) => Area;
  windowsBar: (name: string, size: number, across: number, reach: () => number) => Bar;
  dockNative: (domain?: string) => Dock | null;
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
    expect(a.barTop).toBe(1440 - 48);
  });

  it('keeps off a hiding bar on a side or at the top for its whole size', () => {
    const reach = () => 0;
    expect(rect(coverArea(whole, true, bars({ left: { size: 62, reach } }), 'win32'))).toEqual({ ...bounds, x: 62, width: 2560 - 62 });
    expect(rect(coverArea(whole, true, bars({ right: { size: 62, reach } }), 'win32'))).toEqual({ ...bounds, width: 2560 - 62 });
    const top = coverArea(whole, true, bars({ top: { size: 48, reach } }), 'win32');
    expect(rect(top)).toEqual({ ...bounds, y: 48, height: 1440 - 48 });
    expect(top.rise).toBeNull();
    expect(top.barTop).toBeNull();
  });

  it('leaves an edge alone where the work area stops short of the display', () => {
    const d = { bounds, workArea: { ...bounds, height: 1392 } };
    const a = coverArea(d, false, bars({ bottom: { size: 48, reach: () => 48 } }), 'win32');
    expect(rect(a)).toEqual(d.workArea);
    expect(a.rise!()).toBe(0);
  });
});

describe('windowsBar', () => {
  const reach = () => 40;

  it("keeps a taskbar's size and follows it, up to half the display", () => {
    for (const name of ['Shell_TrayWnd', 'Shell_SecondaryTrayWnd']) {
      expect(windowsBar(name, 48, 1440, reach)).toEqual({ size: 48, reach });
      expect(windowsBar(name, 720, 1440, reach)).toEqual({ size: 720, reach });
    }
  });

  it("leaves the window its room beside another program's bar and a taskbar deeper than half the display", () => {
    for (const bar of [windowsBar('Dock', 48, 1440, reach), windowsBar('Dock', 1300, 1440, reach), windowsBar('Shell_TrayWnd', 1300, 1440, reach)]) {
      expect(rect(coverArea(whole, true, bars({ top: bar }), 'win32'))).toEqual({ ...bounds, y: GAP, height: 1440 - GAP });
      const bottom = coverArea(whole, true, bars({ bottom: bar }), 'win32');
      expect(rect(bottom)).toEqual({ ...bounds, height: 1440 - GAP });
      expect(bottom.rise!()).toBe(0);
    }
  });
});

// The CoreGraphics, CoreFoundation and libproc calls are declared by hand, and one declared wrongly ends the process
// instead of throwing: this is where they run against the real libraries.
describe.skipIf(process.platform !== 'darwin')('dockNative', () => {
  const domain = 'cortico-world-desktop-pet.screen-bars-test';
  // made once, on macOS only: koffi keeps the struct it declares for the process
  let made: Dock | null = null;
  const dock = () => (made ??= dockNative(domain)!);
  const write = (...value: string[]) => execFileSync('defaults', ['write', domain, ...value]);

  it('reads a boolean, a number and a string preference as `defaults write` leaves them', () => {
    write('autohide', '-bool', 'true');
    write('tilesize', '-float', '37.6');
    write('orientation', '-string', 'left');
    try {
      expect(dock().settings()).toEqual({ autohide: true, edge: 'left', tile: 38 });
      write('autohide', '-int', '0');
      write('tilesize', '-string', 'large');
      expect(dock().settings()).toEqual({ autohide: false, edge: 'left', tile: null });
    } finally {
      execFileSync('defaults', ['delete', domain]);
    }
    expect(dock().settings()).toEqual({ autohide: false, edge: 'bottom', tile: null });
  });

  it.skipIf(spawnSync('pgrep', ['-x', 'Dock']).status !== 0)("finds the Dock's windows by its process and reads where they are", () => {
    const states = dock().list().map((id) => dock().state(id));
    expect(states.length).toBeGreaterThan(0);
    for (const state of states) expect([typeof state?.shown, typeof state?.bounds.width]).toEqual(['boolean', 'number']);
  });
});
