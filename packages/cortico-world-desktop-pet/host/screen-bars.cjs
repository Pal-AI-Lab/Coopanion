/**
 * Bars that hide at an edge of a display and come out over the windows there, which a display's work area leaves
 * no room for: on Windows a taskbar (or another app bar) set to hide itself, on macOS the Dock set to hide itself.
 * `coverArea` is the part of a display the pet window covers around them.
 *
 * `createScreenBars({ screen, systemPreferences, log })` returns null where no such bar can be read (Linux, or koffi not
 * loading), else `{ on(display), watch(cb) }`: the bars on that display's edges as `{ left, top, right, bottom }`,
 * each absent or `{ size, reach }`. `size`: the DIP the bar covers from its edge once out. `reach()`: the DIP it covers now,
 * 0 while hidden. `watch(cb)`: `cb` is called when the bars may have changed without the
 * work area changing (Explorer or the Dock restarted, the Dock's settings changed), for the window to be placed again.
 * `log(line)`: Windows, a bar that is kept off by the gap alone (`windowsBar`), once for each.
 */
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
 * The part of display `d` the window covers, `{ x, y, width, height, below, rise, barTop }`: its work area, kept off the
 * bars of `bars.on(d)`. A bar on the left, top or right is kept off for its whole size; a bottom bar comes out over
 * the window, which ends AUTOHIDE_TASKBAR_GAP short of the display's bottom.
 * On Windows with `overTaskbar`, over a taskbar at the bottom it reaches down past the work area by `below` DIP, so
 * what a figure draws under the floor (legs hanging over the edge while it sits) shows over the taskbar; the page
 * keeps the floor at the work area's bottom. `rise()`: how far a bottom bar that comes out over the window reaches
 * above the window's bottom now, in whole DIP, for the page to lift its floor by; null without one. `barTop`: the DIP
 * y of that bar's top edge once out, null without one.
 */
function coverArea(d, overTaskbar, bars, platform = process.platform) {
  const b = d.bounds, on = bars?.on(d) ?? {};
  let left = d.workArea.x, top = d.workArea.y, right = left + d.workArea.width, bottom = top + d.workArea.height;
  // the work area may already stop short of the edge (the strip macOS keeps for the Dock, a bar that stays)
  if (on.left) left = Math.max(left, b.x + on.left.size);
  if (on.top) top = Math.max(top, b.y + on.top.size);
  if (on.right) right = Math.min(right, b.x + b.width - on.right.size);
  if (on.bottom) bottom = Math.min(bottom, b.y + b.height - AUTOHIDE_TASKBAR_GAP);
  const strip = b.y + b.height - bottom;
  const below = overTaskbar && platform === 'win32' ? Math.max(0, strip - OVERHANG_GAP) : 0;
  const bar = on.bottom ?? null;
  const rise = bar && (() => Math.max(0, Math.round(bar.reach() - strip)));
  return { x: left, y: top, width: right - left, height: bottom - top + below, below, rise, barTop: bar ? b.y + b.height - bar.size : null };
}

/** The window classes of Explorer's taskbars: the primary display's, and the others'. */
const TASKBARS = ['Shell_TrayWnd', 'Shell_SecondaryTrayWnd'];

/**
 * What `on` gives for a hiding bar whose window is of class `name` and `size` DIP deep, on a display `across` DIP deep
 * that way. The window of another program's bar may be far larger than what it draws, and Windows lets a taskbar take
 * half the display at most: such a bar is kept off by AUTOHIDE_TASKBAR_GAP and not followed.
 */
const windowsBar = (name, size, across, reach) =>
  (TASKBARS.includes(name) && size <= across / 2 ? { size, reach } : { size: AUTOHIDE_TASKBAR_GAP, reach: () => 0 });

/**
 * Windows: the app bars that hide themselves, by ABM_GETAUTOHIDEBAREX for each edge of the display's monitor. Their
 * places are measured in the monitor's own pixels: a hidden bar lies almost wholly off it, maybe on a neighbour with
 * another scale.
 * A bar's window goes away when Explorer restarts, and the new one comes later without the work area changing:
 * while `reach()` finds its window gone it is 0, and the edge is asked again every RELOOK_MS until a bar with a
 * window is there; then the watcher is called.
 */
function windowsBars(screen, log) {
  /** Milliseconds between the searches for a bar's new window while the last one is gone. Each is a message to Explorer, and `reach()` is read every 15 ms. */
  const RELOOK_MS = 500;
  const koffi = require('koffi');
  const shell32 = koffi.load('shell32.dll'), user32 = koffi.load('user32.dll');
  const RECT = koffi.struct('PetBarRect', { left: 'int32_t', top: 'int32_t', right: 'int32_t', bottom: 'int32_t' });
  const APPBARDATA = koffi.struct('PetAppBarData', { cbSize: 'uint32_t', hWnd: 'void *', uCallbackMessage: 'uint32_t', uEdge: 'uint32_t', rc: RECT, lParam: 'intptr_t' });
  const SHAppBarMessage = shell32.func('uintptr_t __stdcall SHAppBarMessage(uint32_t msg, _Inout_ PetAppBarData *data)');
  const GetWindowRect = user32.func('int __stdcall GetWindowRect(uintptr_t hwnd, _Out_ PetBarRect *rect)');
  const GetClassNameW = user32.func('int __stdcall GetClassNameW(uintptr_t hwnd, _Out_ uint16_t *name, int max)');
  const ABM_GETAUTOHIDEBAREX = 11;
  /** The most characters a window class name has, with its end. */
  const CLASS_MAX = 257;
  const classOf = (hwnd) => {
    const name = Buffer.alloc(CLASS_MAX * 2), length = GetClassNameW(hwnd, name, CLASS_MAX);
    return name.toString('utf16le', 0, length * 2);
  };
  const rectOf = (hwnd) => { const r = {}; return GetWindowRect(hwnd, r) ? r : null; };
  /** The window of the bar that hides on edge `i` of the monitor whose pixel rect is `m`, 0 for none. */
  const barOn = (m, i) => SHAppBarMessage(ABM_GETAUTOHIDEBAREX, { cbSize: koffi.sizeof(APPBARDATA), hWnd: null, uCallbackMessage: 0, uEdge: i, rc: m, lParam: 0 });
  let changed = () => {}, lookedAt = 0;
  const logged = new Set();
  return {
    on(d) {
      const px = screen.dipToScreenRect(null, d.bounds), scale = d.scaleFactor;
      const m = { left: px.x, top: px.y, right: px.x + px.width, bottom: px.y + px.height };
      // pixels the bar covers in from the monitor's edge; out by that edge while hidden, a couple of pixels left in
      const depth = (r, edge) => ({ left: r.right - m.left, top: r.bottom - m.top, right: m.right - r.left, bottom: m.bottom - r.top }[edge]);
      const out = {};
      EDGES.forEach((edge, i) => {
        const hwnd = barOn(m, i), r = hwnd ? rectOf(hwnd) : null;
        if (!r) return;
        const sideways = edge === 'left' || edge === 'right';
        const size = (sideways ? r.right - r.left : r.bottom - r.top) / scale, across = sideways ? d.bounds.width : d.bounds.height;
        const reach = () => {
          const now = rectOf(hwnd);
          if (now) return Math.min(size, Math.max(0, depth(now, edge) / scale));
          if (Date.now() - lookedAt >= RELOOK_MS) {
            lookedAt = Date.now();
            const next = barOn(m, i);
            // after this read returns: the watcher places the window, which reads `reach()` itself
            if (next && rectOf(next)) setImmediate(changed);
          }
          return 0;
        };
        const name = classOf(hwnd), bar = out[edge] = windowsBar(name, size, across, reach);
        const line = `自动隐藏的栏只留 ${AUTOHIDE_TASKBAR_GAP} DIP：窗口类 ${name}，${edge}，深 ${Math.round(size)}/${across} DIP，缩放 ${scale}`;
        if (bar.size !== size && !logged.has(line)) { logged.add(line); log(line); }
      });
      return out;
    },
    watch(cb) { changed = cb; },
  };
}

/**
 * The Dock's thickness in points out from its edge, for an icon size: 20 points of margin round icons under 48 points,
 * 26 from 48 up. A Dock with more icons than its edge holds at that size shrinks them, and is thinner than this.
 */
const dockSize = (tile) => tile + (tile < 48 ? 20 : 26);

/**
 * The Dock read in this process, which needs no permission. `list()`: the numbers of the windows at the Dock level (20)
 * in CoreGraphics' window list that the Dock's process owns; `state(id)` `{ shown, bounds }` for one of them, or null
 * once it is gone. That window covers the display the Dock is on and is on screen only while the Dock is out.
 * `settings()`: `{ autohide, edge, tile }` from the preferences of `domain` through CFPreferences (`tile` null while
 * unset). Null when koffi does not load.
 */
function dockNative(domain = 'com.apple.dock') {
  try {
    const koffi = require('koffi');
    const cg = koffi.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics');
    const cf = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation');
    const proc = koffi.load('/usr/lib/libproc.dylib');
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
    const CFNumberGetDouble = cf.func('bool CFNumberGetValue(void *n, long type, _Out_ double *value)');
    const CFPreferencesAppSynchronize = cf.func('bool CFPreferencesAppSynchronize(void *app)');
    const CFPreferencesCopyAppValue = cf.func('void *CFPreferencesCopyAppValue(void *key, void *app)');
    const CFGetTypeID = cf.func('unsigned long CFGetTypeID(void *ref)');
    const BOOLEAN = cf.func('unsigned long CFBooleanGetTypeID()')(), NUMBER = cf.func('unsigned long CFNumberGetTypeID()')();
    const STRING = cf.func('unsigned long CFStringGetTypeID()')();
    const proc_pidpath = proc.func('int proc_pidpath(int pid, uint8_t *buf, uint32_t size)');
    const UTF8 = 0x08000100, SINT64 = 4, DOUBLE = 13, LIST_ALL = 0, LIST_ONE = 8, DOCK_LEVEL = 20;
    /** The most proc_pidpath takes for its buffer (PROC_PIDPATHINFO_MAXSIZE). */
    const PATH_SIZE = 4096;
    const DOCK_EXE = '/System/Library/CoreServices/Dock.app/Contents/MacOS/Dock';
    const DOCK = CFStringCreateWithCString(null, domain, UTF8);
    const keys = new Map();
    const get = (dict, name) => {
      if (!keys.has(name)) keys.set(name, CFStringCreateWithCString(null, name, UTF8));
      return CFDictionaryGetValue(dict, keys.get(name));
    };
    const number = (dict, name) => {
      const v = get(dict, name), out = [0n];
      return v && CFNumberGetValue(v, SINT64, out) ? Number(out[0]) : null;
    };
    /** The executable of the process that owns window `dict`. The owner's name in the list is the app's name in the system's language. */
    const owner = (dict) => {
      const buf = Buffer.alloc(PATH_SIZE);
      return buf.subarray(0, proc_pidpath(number(dict, 'kCGWindowOwnerPID'), buf, buf.length)).toString('utf8');
    };
    /** One of the Dock's preferences as `read` takes it from its CF value, or null while unset. */
    const pref = (name, read) => {
      if (!keys.has(name)) keys.set(name, CFStringCreateWithCString(null, name, UTF8));
      const v = CFPreferencesCopyAppValue(keys.get(name), DOCK);
      if (!v) return null;
      try { return read(v); } finally { CFRelease(v); }
    };
    // a number or a boolean, as `defaults write` with -int, -float or -bool leaves it; null for a value of another type
    const num = (v) => {
      const type = CFGetTypeID(v), out = [0];
      if (type === BOOLEAN) return CFBooleanGetValue(v) ? 1 : 0;
      return type === NUMBER && CFNumberGetDouble(v, DOUBLE, out) ? out[0] : null;
    };
    const text = (v) => {
      const buf = Buffer.alloc(64);
      return CFGetTypeID(v) === STRING && CFStringGetCString(v, buf, buf.length, UTF8) ? buf.subarray(0, buf.indexOf(0)).toString('utf8') : '';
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
        each(LIST_ALL, 0, (w) => { if (number(w, 'kCGWindowLayer') === DOCK_LEVEL && owner(w) === DOCK_EXE) ids.push(number(w, 'kCGWindowNumber')); });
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
      settings() {
        CFPreferencesAppSynchronize(DOCK);
        const tile = pref('tilesize', num);
        return { autohide: !!pref('autohide', num), edge: pref('orientation', text) || 'bottom', tile: tile ? Math.round(tile) : null };
      },
    };
  } catch {
    return null;
  }
}

/**
 * macOS: the Dock while it hides itself, on its edge of every display (it comes out on whichever one the pointer
 * reaches that edge of). Its size is estimated from its icon size (`dockSize`); the Dock reports neither. `reach()`
 * is that size while the Dock's window is on screen over the display, 0 while it is not. Null when koffi does not load.
 * Magnified icons reach higher, over the pet window, which sits below the Dock level.
 * The settings are read again when System Settings posts `com.apple.dock.prefchanged`, when the work area changes
 * (the Dock set to hide or to stay), and when `reach()` finds the Dock's windows replaced (the Dock restarted). A
 * `display-metrics-changed` listener added after createScreenBars sees the new reading.
 */
function macBars(screen, systemPreferences) {
  /** The Dock's icon size while `tilesize` is unset. */
  const TILE_DEFAULT = 48;
  /** Milliseconds between the searches for the Dock's windows while those last found are gone. */
  const RELIST_MS = 500;
  const native = dockNative();
  if (!native) return null;
  let dock = null, ids = [], listedAt = 0, changed = () => {};
  const load = () => {
    ids = native.list();
    listedAt = Date.now();
    const { autohide, edge, tile } = native.settings();
    dock = autohide && EDGES.includes(edge) ? { edge, size: dockSize(tile ?? TILE_DEFAULT) } : null;
  };
  const reload = () => { load(); changed(); };
  load();
  systemPreferences.subscribeNotification('com.apple.dock.prefchanged', reload);
  screen.on('display-metrics-changed', load);
  const over = (r, b) => r.x === b.x && r.y === b.y && r.width === b.width && r.height === b.height;
  // the windows of a Dock that restarted are new ones, and come a moment after it does
  const replaced = () => {
    if (Date.now() - listedAt < RELIST_MS) return false;
    const now = native.list();
    listedAt = Date.now();
    return now.length > 0 && now.join() !== ids.join();
  };
  return {
    on(d) {
      if (!dock) return {};
      const { edge, size } = dock;
      const reach = () => {
        const states = ids.map((id) => native.state(id));
        if ((!states.length || states.includes(null)) && replaced()) { setImmediate(reload); return 0; }
        return states.some((s) => s?.shown && over(s.bounds, d.bounds)) ? size : 0;
      };
      return { [edge]: { size, reach } };
    },
    watch(cb) { changed = cb; },
  };
}

function createScreenBars({ screen, systemPreferences, log }) {
  if (process.platform === 'darwin') return macBars(screen, systemPreferences);
  if (process.platform !== 'win32') return null;
  try {
    return windowsBars(screen, log);
  } catch {
    return null;
  }
}

module.exports = { coverArea, createScreenBars, windowsBar, dockNative, AUTOHIDE_TASKBAR_GAP };
