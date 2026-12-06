/**
 * Bars that hide at an edge of a display and come out over the windows there, which a display's work area leaves
 * no room for: on Windows a taskbar (or another app bar) set to hide itself, on macOS the Dock set to hide itself.
 * `coverArea` is the part of a display the pet window covers around them.
 *
 * `createScreenBars({ screen })` returns null where no such bar can be read (Linux, or koffi not loading on
 * Windows), else `{ on(display) }`: the bars on that display's edges as `{ left, top, right, bottom }`, each null or
 * `{ size, reach, id }`. `size`: the DIP the bar covers from its edge once out. `reach()`: the DIP it covers now, 0
 * while hidden; null where that cannot be read. `id`: the bar's windows, which change when Explorer or the Dock restarts.
 */
const { execFileSync } = require('node:child_process');

const EDGES = ['left', 'top', 'right', 'bottom'];

/**
 * DIP the window keeps off the display edge an auto-hidden taskbar waits on. Windows treats a
 * window covering a whole display as a full-screen app and keeps the taskbar from showing over it;
 * Chromium leaves 2 physical pixels on that edge of a maximized window for this. The display's
 * size in DIP is rounded and Electron rounds a window's far edge outward to whole pixels, so a gap
 * of g DIP comes out as at least (g − ½) × scale pixels rounded down: 3 DIP leaves 2 pixels from
 * 100% up, 2 DIP can leave 1 at 125%.
 */
const AUTOHIDE_TASKBAR_GAP = 3;

/**
 * DIP the window stays off the bottom of the display when it reaches down over a taskbar there: a window
 * covering the whole display would be taken for a full-screen app (see AUTOHIDE_TASKBAR_GAP).
 */
const OVERHANG_GAP = 3;

/**
 * The part of display `d` the window covers, `{ x, y, width, height, below, rise, bars }`: its work area, kept off the
 * bars of `bars.on(d)`. A bar on the left, top or right is kept off for its whole size, and so is a bottom bar whose
 * reach cannot be read; a bottom bar whose reach can be read comes out over the window, which ends
 * AUTOHIDE_TASKBAR_GAP short of the display's bottom.
 * On Windows with `overTaskbar`, over a taskbar at the bottom it reaches down past the work area by `below` DIP, so
 * what a figure draws under the floor (legs hanging over the edge while it sits) shows over the taskbar; the page
 * keeps the floor at the work area's bottom. `rise()`: how far a bottom bar that comes out over the window reaches
 * above the window's bottom now, in whole DIP, for the page to lift its floor by; null without one. `bars`: what
 * `bars.on(d)` said, for `sameBars`.
 */
function coverArea(d, overTaskbar, bars, platform = process.platform) {
  const b = d.bounds, on = bars?.on(d) ?? {};
  let left = d.workArea.x, top = d.workArea.y, right = left + d.workArea.width, bottom = top + d.workArea.height;
  // the work area may already stop short of the edge (the strip macOS keeps for the Dock, a bar that stays)
  if (on.left) left = Math.max(left, b.x + on.left.size);
  if (on.top) top = Math.max(top, b.y + on.top.size);
  if (on.right) right = Math.min(right, b.x + b.width - on.right.size);
  if (on.bottom) bottom = Math.min(bottom, b.y + b.height - (on.bottom.reach ? AUTOHIDE_TASKBAR_GAP : on.bottom.size));
  const strip = b.y + b.height - bottom;
  const below = overTaskbar && platform === 'win32' ? Math.max(0, strip - OVERHANG_GAP) : 0;
  const bar = on.bottom?.reach ? on.bottom : null;
  const rise = bar && (() => Math.max(0, Math.round(bar.reach() - strip)));
  return { x: left, y: top, width: right - left, height: bottom - top + below, below, rise, bars: on };
}

/** Whether two readings of `bars.on` hold the same bars: the same edges, sizes and windows. */
function sameBars(a, b) {
  const key = (on) => EDGES.map((e) => (on[e] ? `${e}:${Math.round(on[e].size)}:${on[e].id ?? ''}` : '')).join();
  return key(a) === key(b);
}

/**
 * Windows: the app bars that hide themselves, by ABM_GETAUTOHIDEBAREX for each edge of the display's monitor. Their
 * places are measured in the monitor's own pixels: a hidden bar lies almost wholly off it, maybe on a neighbour with
 * another scale.
 */
function windowsBars(screen) {
  const koffi = require('koffi');
  const shell32 = koffi.load('shell32.dll'), user32 = koffi.load('user32.dll');
  const RECT = koffi.struct('PetBarRect', { left: 'int32_t', top: 'int32_t', right: 'int32_t', bottom: 'int32_t' });
  const APPBARDATA = koffi.struct('PetAppBarData', { cbSize: 'uint32_t', hWnd: 'void *', uCallbackMessage: 'uint32_t', uEdge: 'uint32_t', rc: RECT, lParam: 'intptr_t' });
  const SHAppBarMessage = shell32.func('uintptr_t __stdcall SHAppBarMessage(uint32_t msg, _Inout_ PetAppBarData *data)');
  const GetWindowRect = user32.func('int __stdcall GetWindowRect(uintptr_t hwnd, _Out_ PetBarRect *rect)');
  const ABM_GETAUTOHIDEBAREX = 11;
  const rectOf = (hwnd) => { const r = {}; return GetWindowRect(hwnd, r) ? r : null; };
  return {
    on(d) {
      const px = screen.dipToScreenRect(null, d.bounds), scale = d.scaleFactor;
      const m = { left: px.x, top: px.y, right: px.x + px.width, bottom: px.y + px.height };
      // pixels the bar covers in from the monitor's edge; out by that edge while hidden, a couple of pixels left in
      const depth = (r, edge) => ({ left: r.right - m.left, top: r.bottom - m.top, right: m.right - r.left, bottom: m.bottom - r.top }[edge]);
      const out = {};
      EDGES.forEach((edge, i) => {
        const data = { cbSize: koffi.sizeof(APPBARDATA), hWnd: null, uCallbackMessage: 0, uEdge: i, rc: m, lParam: 0 };
        const hwnd = SHAppBarMessage(ABM_GETAUTOHIDEBAREX, data);
        const r = hwnd ? rectOf(hwnd) : null;
        if (!r) return;
        const size = (edge === 'left' || edge === 'right' ? r.right - r.left : r.bottom - r.top) / scale;
        const reach = () => {
          const now = rectOf(hwnd);
          return now ? Math.min(size, Math.max(0, depth(now, edge) / scale)) : 0;
        };
        out[edge] = { size, reach, id: String(hwnd) };
      });
      return out;
    },
  };
}

/**
 * The Dock's thickness in points out from its edge, for an icon size: 20 points of margin round icons under 48 points,
 * 26 from 48 up. A Dock with more icons than its edge holds at that size shrinks them, and is thinner than this.
 */
const dockSize = (tile) => tile + (tile < 48 ? 20 : 26);

/**
 * The Dock's windows at the Dock level (20) through CoreGraphics' window list, which needs no permission:
 * `list()` gives their numbers, `state(id)` `{ shown, bounds }` for one of them or null once it is gone.
 * The window covers the display the Dock is on and is on screen only while the Dock is out. Null when koffi does not load.
 */
function dockWindows() {
  try {
    const koffi = require('koffi');
    const cg = koffi.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics');
    const cf = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation');
    const Rect = koffi.struct('PetDockRect', { x: 'double', y: 'double', width: 'double', height: 'double' });
    const CGWindowListCopyWindowInfo = cg.func('void *CGWindowListCopyWindowInfo(uint32_t option, uint32_t relativeToWindow)');
    const CGRectMakeWithDictionaryRepresentation = cg.func('bool CGRectMakeWithDictionaryRepresentation(void *dict, _Out_ PetDockRect *rect)');
    const CFRelease = cf.func('void CFRelease(void *ref)');
    const CFArrayGetCount = cf.func('long CFArrayGetCount(void *array)');
    const CFArrayGetValueAtIndex = cf.func('void *CFArrayGetValueAtIndex(void *array, long index)');
    const CFDictionaryGetValue = cf.func('void *CFDictionaryGetValue(void *dict, void *key)');
    const CFStringCreateWithCString = cf.func('void *CFStringCreateWithCString(void *alloc, const char *s, uint32_t encoding)');
    const CFStringGetCString = cf.func('bool CFStringGetCString(void *s, uint8_t *buf, long size, uint32_t encoding)');
    const CFNumberGetValue = cf.func('bool CFNumberGetValue(void *n, long type, _Out_ int64_t *value)');
    const CFBooleanGetValue = cf.func('bool CFBooleanGetValue(void *b)');
    const UTF8 = 0x08000100, SINT64 = 4, LIST_ALL = 0, LIST_ONE = 8, DOCK_LEVEL = 20;
    const keys = new Map();
    const get = (dict, name) => {
      if (!keys.has(name)) keys.set(name, CFStringCreateWithCString(null, name, UTF8));
      return CFDictionaryGetValue(dict, keys.get(name));
    };
    const number = (dict, name) => {
      const v = get(dict, name), out = [0n];
      return v && CFNumberGetValue(v, SINT64, out) ? Number(out[0]) : null;
    };
    const owner = (dict) => {
      const v = get(dict, 'kCGWindowOwnerName'), buf = Buffer.alloc(64);
      return v && CFStringGetCString(v, buf, buf.length, UTF8) ? buf.subarray(0, buf.indexOf(0)).toString('utf8') : '';
    };
    const each = (option, id, fn) => {
      const list = CGWindowListCopyWindowInfo(option, id);
      if (!list) return;
      try {
        for (let i = 0, n = Number(CFArrayGetCount(list)); i < n; i++) fn(CFArrayGetValueAtIndex(list, i));
      } finally {
        CFRelease(list);
      }
    };
    return {
      list() {
        const ids = [];
        each(LIST_ALL, 0, (w) => { if (number(w, 'kCGWindowLayer') === DOCK_LEVEL && owner(w) === 'Dock') ids.push(number(w, 'kCGWindowNumber')); });
        return ids;
      },
      state(id) {
        let out = null;
        each(LIST_ONE, id, (w) => {
          const on = get(w, 'kCGWindowIsOnscreen'), bounds = get(w, 'kCGWindowBounds'), r = {};
          if (bounds && CGRectMakeWithDictionaryRepresentation(bounds, r)) out = { shown: !!on && CFBooleanGetValue(on), bounds: r };
        });
        return out;
      },
    };
  } catch {
    return null;
  }
}

/**
 * macOS: the Dock while it hides itself, on its edge of every display (it comes out on whichever one the pointer
 * reaches that edge of). Its size is estimated from its icon size (`dockSize`); the Dock reports neither. `reach()`
 * is that size while the Dock's window is on screen over the display, 0 while it is not; null where the window
 * cannot be read. Magnified icons reach higher, over the pet window, which sits below the Dock level.
 */
function macBars() {
  /** Milliseconds a reading of the Dock's settings and windows is used for. */
  const FRESH_MS = 5000;
  /** The Dock's icon size while `tilesize` is unset. */
  const TILE_DEFAULT = 48;
  const read = (key) => {
    try { return execFileSync('defaults', ['read', 'com.apple.dock', key], { encoding: 'utf8', timeout: 1000 }).trim(); } catch { return null; }
  };
  const windows = dockWindows();
  let dock = null, ids = [], at = -Infinity;
  const fresh = () => {
    if (Date.now() - at <= FRESH_MS) return;
    at = Date.now();
    ids = windows?.list() ?? [];
    const edge = read('orientation') ?? 'bottom';
    dock = read('autohide') === '1' && EDGES.includes(edge) ? { edge, size: dockSize(Number(read('tilesize')) || TILE_DEFAULT) } : null;
  };
  const over = (r, b) => r.x === b.x && r.y === b.y && r.width === b.width && r.height === b.height;
  return {
    on(d) {
      fresh();
      if (!dock) return {};
      const { edge, size } = dock;
      const reach = windows && ids.length ? () => (ids.some((id) => { const s = windows.state(id); return s?.shown && over(s.bounds, d.bounds); }) ? size : 0) : null;
      return { [edge]: { size, reach, id: ids.join(' ') } };
    },
  };
}

function createScreenBars({ screen }) {
  if (process.platform === 'darwin') return macBars();
  if (process.platform !== 'win32') return null;
  try {
    return windowsBars(screen);
  } catch {
    return null;
  }
}

module.exports = { coverArea, createScreenBars, dockSize, sameBars, AUTOHIDE_TASKBAR_GAP };
