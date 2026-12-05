/**
 * Bars that hide at an edge of a display and come out over the windows there, which a display's work area leaves
 * no room for: on Windows a taskbar (or another app bar) set to hide itself, on macOS the Dock set to hide itself.
 * `coverArea` is the part of a display the pet window covers around them.
 *
 * `createScreenBars({ screen })` returns null where no such bar can be read (Linux, or koffi not loading on
 * Windows), else `{ on(display) }`: the bars on that display's edges as `{ left, top, right, bottom }`, each null or
 * `{ size, reach }`. `size`: the DIP the bar covers from its edge once out. `reach()`: the DIP it covers now, 0
 * while hidden; null on macOS, which gives no way to read where the Dock is.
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
 * The part of display `d` the window covers, `{ x, y, width, height, below, rise }`: its work area, kept off the
 * bars of `bars.on(d)`. A bar on the left, top or right is kept off for its whole size, and so is a bottom bar whose
 * reach cannot be read; the window ends AUTOHIDE_TASKBAR_GAP short of an edge whose bar it lets come out over it.
 * On Windows with `overTaskbar`, over a taskbar at the bottom it reaches down past the work area by `below` DIP, so
 * what a figure draws under the floor (legs hanging over the edge while it sits) shows over the taskbar; the page
 * keeps the floor at the work area's bottom. `rise()`: how far a bottom bar that comes out over the window reaches
 * above the window's bottom now, in whole DIP, for the page to lift its floor by; null without one.
 */
function coverArea(d, overTaskbar, bars, platform = process.platform) {
  const b = d.bounds, on = bars?.on(d) ?? {};
  let left = d.workArea.x, top = d.workArea.y, right = left + d.workArea.width, bottom = top + d.workArea.height;
  const off = (bar, edge) => (edge === 'bottom' && bar.reach ? AUTOHIDE_TASKBAR_GAP : Math.max(bar.reach ? AUTOHIDE_TASKBAR_GAP : 0, bar.size));
  // only where the work area reaches that edge of the display
  if (on.left && left === b.x) left = b.x + off(on.left, 'left');
  if (on.top && top === b.y) top = b.y + off(on.top, 'top');
  if (on.right && right === b.x + b.width) right = b.x + b.width - off(on.right, 'right');
  if (on.bottom && bottom === b.y + b.height) bottom = b.y + b.height - off(on.bottom, 'bottom');
  const strip = b.y + b.height - bottom;
  const below = overTaskbar && platform === 'win32' ? Math.max(0, strip - OVERHANG_GAP) : 0;
  const bar = on.bottom?.reach ? on.bottom : null;
  const rise = bar && (() => Math.max(0, Math.round(bar.reach() - strip)));
  return { x: left, y: top, width: right - left, height: bottom - top + below, below, rise };
}

/** Windows: the app bars that hide themselves, by ABM_GETAUTOHIDEBAREX for each edge of the display's monitor. */
function windowsBars(screen) {
  const koffi = require('koffi');
  const shell32 = koffi.load('shell32.dll'), user32 = koffi.load('user32.dll');
  const RECT = koffi.struct('PetBarRect', { left: 'int32_t', top: 'int32_t', right: 'int32_t', bottom: 'int32_t' });
  const APPBARDATA = koffi.struct('PetAppBarData', { cbSize: 'uint32_t', hWnd: 'void *', uCallbackMessage: 'uint32_t', uEdge: 'uint32_t', rc: RECT, lParam: 'intptr_t' });
  const SHAppBarMessage = shell32.func('uintptr_t __stdcall SHAppBarMessage(uint32_t msg, _Inout_ PetAppBarData *data)');
  const GetWindowRect = user32.func('int __stdcall GetWindowRect(uintptr_t hwnd, _Out_ PetBarRect *rect)');
  const ABM_GETAUTOHIDEBAREX = 11;
  /** The bar's rect in DIP, or null once its window is gone. */
  const rectOf = (hwnd) => {
    const r = {};
    if (!GetWindowRect(hwnd, r)) return null;
    return screen.screenToDipRect(null, { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top });
  };
  return {
    on(d) {
      const px = screen.dipToScreenRect(null, d.bounds), b = d.bounds;
      const monitor = { left: px.x, top: px.y, right: px.x + px.width, bottom: px.y + px.height };
      const out = {};
      EDGES.forEach((edge, i) => {
        const data = { cbSize: koffi.sizeof(APPBARDATA), hWnd: null, uCallbackMessage: 0, uEdge: i, rc: monitor, lParam: 0 };
        const hwnd = SHAppBarMessage(ABM_GETAUTOHIDEBAREX, data);
        const r = hwnd ? rectOf(hwnd) : null;
        if (!r) return;
        // out of the display by its edge while hidden, a couple of pixels left in
        const reach = () => {
          const n = rectOf(hwnd);
          if (!n) return 0;
          const v = { left: n.x + n.width - b.x, top: n.y + n.height - b.y, right: b.x + b.width - n.x, bottom: b.y + b.height - n.y }[edge];
          return Math.min(out[edge].size, Math.max(0, v));
        };
        out[edge] = { size: edge === 'left' || edge === 'right' ? r.width : r.height, reach };
      });
      return out;
    },
  };
}

/**
 * macOS: the Dock while it hides itself, on its edge of every display (it comes out on whichever one the pointer
 * reaches that edge of). Its size is estimated from the icon size: the Dock reports neither its size nor where it is.
 */
function macBars() {
  /** Points the Dock adds to its icon size, for its margins and the dots under running apps. */
  const DOCK_MARGIN = 16;
  /** The Dock's icon size while `tilesize` is unset. */
  const TILE_DEFAULT = 48;
  const read = (key) => {
    try { return execFileSync('defaults', ['read', 'com.apple.dock', key], { encoding: 'utf8', timeout: 1000 }).trim(); } catch { return null; }
  };
  return {
    on() {
      if (read('autohide') !== '1') return {};
      const edge = read('orientation') ?? 'bottom', tile = Number(read('tilesize')) || TILE_DEFAULT;
      return EDGES.includes(edge) ? { [edge]: { size: tile + DOCK_MARGIN, reach: null } } : {};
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

module.exports = { coverArea, createScreenBars, AUTOHIDE_TASKBAR_GAP };
