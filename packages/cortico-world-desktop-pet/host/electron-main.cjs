/**
 * Electron main process for the pet window.
 *
 * Run as `electron electron-main.cjs --pet-url=http://127.0.0.1:<port>/pet`, or call
 * `runPetHost({ url, parentPid })` from an app's own main process. With `--parent-pid=<pid>`
 * the window closes once that process exits. The window covers the work area of one display
 * (the primary one at start), kept off the bars that hide at its edges (screen-bars.cjs), is transparent
 * and always on top, and ignores the mouse until the page reports the pointer is over the figure,
 * a bubble or the menu; in a Wayland session it takes the mouse only over the parts of the page
 * the page reports (input-shape.cjs). On GNOME it is a dock window instead, which goes below every
 * window while one is full screen on its display. When the pet is carried onto
 * another display, the window moves to that display mid-drag; a figure pack that `needs` `displays`
 * may have it moved to one (`pet:moveToDisplay`); when its display is unplugged, it
 * moves to the primary one. A tray icon shows, hides and closes it; an embedding app that has its
 * own tray passes `tray: false`.
 *
 * On macOS the window shows on every Space and over full-screen apps, the process keeps out of
 * the Dock, and the microphone is asked for before the page opens it (the app's Info.plist
 * carries the reason macOS shows). The keyboard is not taken for a question's number keys there:
 * macOS gives no way to hand it back to the app that had it.
 *
 * The tray's words follow the app language the page reports (`petHost.setLanguage`), from the pages'
 * tables (web/i18n); the windows' titles are the pages' own.
 */
const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, screen, session, shell, systemPreferences } = require('electron');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { createCursorSource } = require('./cursor.cjs');
const { displaysFrom } = require('./displays.cjs');
const { createInputShape } = require('./input-shape.cjs');
const { createMouseLease, FORWARD_MOVES } = require('./mouse-lease.cjs');
const { createOverlaySource } = require('./overlay.cjs');
const { capturePortrait } = require('./portrait.cjs');
const { createWindowSource, ledgesFrom, windowsFrom } = require('./windows.cjs');
const { createAppStoreRule } = require('./app-store.cjs');
const { coverArea, createScreenBars } = require('./screen-bars.cjs');
const { watchRenderer } = require('./renderer-gone.cjs');

/** A line the World logs as a warning (src/window-host.ts); other lines of this process are logged at debug. */
const warn = (line) => console.log(`[warn] ${line}`);

/** The pages' text table of `code`, falling back as web/i18n.js does. */
async function pageText(code) {
  const load = async (c) => {
    if (!/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(c)) return null;
    try { return (await import(pathToFileURL(join(__dirname, '..', 'web', 'i18n', `${c}.js`)).href)).default; } catch { return null; }
  };
  return { ...await load('en'), ...await load(code === 'zh' || code === 'zh-Hant' ? 'zh' : 'en'), ...await load(code) };
}

/**
 * Milliseconds between the cursor reports the page gets. On Windows the reports are all the page
 * learns of a cursor moving over the click-through window (see FORWARD_MOVES), so they come at
 * the system timer's default resolution.
 */
const CURSOR_EVERY_MS = process.platform === 'win32' ? 15 : 100;
/** Milliseconds between the reads of the other windows, while the page asks for them. */
const WINDOWS_EVERY_MS = 700;
/** Milliseconds between the reads of a bar that comes out over the bottom of the window (screen-bars.cjs `rise`). */
const BAR_EVERY_MS = 15;
/** Where the cursor reports come as often (Windows), the bar is read on their tick: one timer wakes the process for both. */
const BAR_ON_CURSOR = CURSOR_EVERY_MS <= BAR_EVERY_MS;
/**
 * Milliseconds between the reads of the foreground window on Windows, for the topmost assertion and the
 * check for a fullscreen window covering the pet's display.
 */
const FOREGROUND_EVERY_MS = 200;
/** Most pixels one backdrop sample returns. */
const BACKDROP_SAMPLES = 1500;
/** The Windows message a window gets when the scale of its display changes. */
const WM_DPICHANGED = 0x02e0;
/**
 * Whether the desktop is GNOME, by XDG_CURRENT_DESKTOP, XDG_SESSION_DESKTOP or DESKTOP_SESSION. There the pet
 * window is a dock window: mutter's window_would_be_covered() refuses focus to every new window that an
 * always-on-top window overlaps, and the pet window covers the work area.
 */
const GNOME = process.platform === 'linux'
  && ['XDG_CURRENT_DESKTOP', 'XDG_SESSION_DESKTOP', 'DESKTOP_SESSION'].some((name) => /gnome/i.test(process.env[name] ?? ''));

/**
 * GDI calls for copying a small patch of the screen, or null off Windows or when koffi does not
 * load. A patch through BitBlt costs about a millisecond; a desktopCapturer frame of the whole
 * screen stalls the cursor.
 */
const gdi = (() => {
  if (process.platform !== 'win32') return null;
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll'), gdi32 = koffi.load('gdi32.dll');
    return {
      GetDC: user32.func('void * __stdcall GetDC(void *hwnd)'),
      ReleaseDC: user32.func('int __stdcall ReleaseDC(void *hwnd, void *hdc)'),
      CreateCompatibleDC: gdi32.func('void * __stdcall CreateCompatibleDC(void *hdc)'),
      CreateCompatibleBitmap: gdi32.func('void * __stdcall CreateCompatibleBitmap(void *hdc, int w, int h)'),
      SelectObject: gdi32.func('void * __stdcall SelectObject(void *hdc, void *obj)'),
      StretchBlt: gdi32.func('int __stdcall StretchBlt(void *dst, int dx, int dy, int dw, int dh, void *src, int sx, int sy, int sw, int sh, uint32_t rop)'),
      GetDIBits: gdi32.func('int __stdcall GetDIBits(void *hdc, void *hbm, uint32_t start, uint32_t lines, void *bits, void *bmi, uint32_t usage)'),
      DeleteObject: gdi32.func('int __stdcall DeleteObject(void *obj)'),
      DeleteDC: gdi32.func('int __stdcall DeleteDC(void *hdc)'),
    };
  } catch {
    return null;
  }
})();

/**
 * The window with the keyboard, and moving the keyboard between windows while the pet asks
 * something. Windows keeps a background process from bringing its window forward (`win.focus()`
 * alone does nothing), unless its thread shares input with the foreground one for the call. Null off Windows or when koffi does not load.
 */
const foreground = (() => {
  if (process.platform !== 'win32') return null;
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll'), kernel32 = koffi.load('kernel32.dll');
    const GetForegroundWindow = user32.func('intptr_t __stdcall GetForegroundWindow()');
    const SetForegroundWindow = user32.func('int __stdcall SetForegroundWindow(intptr_t hwnd)');
    const BringWindowToTop = user32.func('int __stdcall BringWindowToTop(intptr_t hwnd)');
    const GetWindowThreadProcessId = user32.func('uint32_t __stdcall GetWindowThreadProcessId(intptr_t hwnd, void *pid)');
    const AttachThreadInput = user32.func('int __stdcall AttachThreadInput(uint32_t from, uint32_t to, int attach)');
    const GetCurrentThreadId = kernel32.func('uint32_t __stdcall GetCurrentThreadId()');
    return {
      /** The window with the keyboard now, 0n for none. */
      current: () => BigInt(GetForegroundWindow()),
      /** Gives `hwnd` the keyboard; true when Windows let it. */
      give(hwnd) {
        const cur = GetForegroundWindow();
        const them = cur ? GetWindowThreadProcessId(cur, null) : 0, me = GetCurrentThreadId();
        const attached = them && them !== me && AttachThreadInput(me, them, 1);
        try {
          BringWindowToTop(hwnd);
          return !!SetForegroundWindow(hwnd);
        } finally {
          if (attached) AttachThreadInput(me, them, 0);
        }
      },
    };
  } catch {
    return null;
  }
})();

/** A window's HWND as a BigInt. */
function hwndOf(win) {
  const b = win.getNativeWindowHandle();
  return b.length === 8 ? b.readBigInt64LE(0) : BigInt(b.readInt32LE(0));
}

/**
 * Whether the foreground window `hwnd` fills the whole monitor the window `own` is on, as a game, a video
 * or a browser in full screen does. A window still carrying a title bar never counts: a maximized
 * window reaches past the monitor's edges where no taskbar reserves a strip (an auto-hidden one, or
 * none on that monitor), and what tells it apart from a full screen window is that going full screen
 * clears that bar
 * (Chromium keeps the maximized state behind, so the state alone cannot separate the two). Nor do
 * the pet window and the desktop. Null off Windows or when koffi does not load.
 */
const fullscreen = (() => {
  if (process.platform !== 'win32') return null;
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    const GetWindowLongW = user32.func('int32_t __stdcall GetWindowLongW(intptr_t hwnd, int index)');
    const GetClassNameW = user32.func('int __stdcall GetClassNameW(intptr_t hwnd, void *buf, int max)');
    const GetWindowRect = user32.func('int __stdcall GetWindowRect(intptr_t hwnd, void *rect)');
    const MonitorFromWindow = user32.func('intptr_t __stdcall MonitorFromWindow(intptr_t hwnd, uint32_t flags)');
    const GetMonitorInfoW = user32.func('int __stdcall GetMonitorInfoW(intptr_t monitor, void *info)');
    // MONITORINFO is its own size, the monitor RECT, the work RECT and flags
    const MONITORINFO_BYTES = 40, MONITOR_DEFAULTTONEAREST = 2;
    // going full screen clears the title bar a maximized window keeps
    const GWL_STYLE = -16, WS_CAPTION = 0x00c00000;
    // the desktop's own windows: they cover the monitor but are not an application
    const DESKTOP_CLASSES = new Set(['Progman', 'WorkerW']);
    return (hwnd, own) => {
      if (hwnd === 0n || hwnd === own) return false;
      // a title bar means an ordinary window that happens to reach the monitor's edges, always on top or not
      if ((GetWindowLongW(hwnd, GWL_STYLE) & WS_CAPTION) !== 0) return false;
      const monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
      if (monitor !== MonitorFromWindow(own, MONITOR_DEFAULTTONEAREST)) return false;
      const name = Buffer.alloc(128);
      if (GetClassNameW(hwnd, name, 64) > 0 && DESKTOP_CLASSES.has(name.toString('utf16le').split('\0')[0])) return false;
      const rect = Buffer.alloc(16), info = Buffer.alloc(MONITORINFO_BYTES);
      info.writeUInt32LE(MONITORINFO_BYTES, 0);
      if (!GetWindowRect(hwnd, rect) || !GetMonitorInfoW(monitor, info)) return false;
      return rect.readInt32LE(0) <= info.readInt32LE(4) && rect.readInt32LE(4) <= info.readInt32LE(8)
        && rect.readInt32LE(8) >= info.readInt32LE(12) && rect.readInt32LE(12) >= info.readInt32LE(16);
    };
  } catch {
    return null;
  }
})();

/** `w`×`h` screen pixels from (x, y) in physical pixels, shrunk to `ow`×`oh`, as top-down BGRA. */
function grabScreen(x, y, w, h, ow, oh) {
  const screenDc = gdi.GetDC(null), memDc = gdi.CreateCompatibleDC(screenDc), bmp = gdi.CreateCompatibleBitmap(screenDc, ow, oh);
  try {
    const old = gdi.SelectObject(memDc, bmp);
    const SRCCOPY = 0x00CC0020;
    const ok = gdi.StretchBlt(memDc, 0, 0, ow, oh, screenDc, x, y, w, h, SRCCOPY);
    gdi.SelectObject(memDc, old);
    if (!ok) return null;
    // BITMAPINFOHEADER: 32-bit, uncompressed, negative height for top-down rows
    const bmi = Buffer.alloc(44);
    bmi.writeUInt32LE(40, 0); bmi.writeInt32LE(ow, 4); bmi.writeInt32LE(-oh, 8); bmi.writeUInt16LE(1, 12); bmi.writeUInt16LE(32, 14);
    const bits = Buffer.alloc(ow * oh * 4);
    return gdi.GetDIBits(memDc, bmp, 0, oh, bits, bmi, 0) === oh ? bits : null;
  } finally {
    gdi.DeleteObject(bmp); gdi.DeleteDC(memDc); gdi.ReleaseDC(null, screenDc);
  }
}

/**
 * Screen pixels under `rect`, leaving out those inside any of `skip`; both in page coordinates
 * (DIP, relative to `win`). The pet window may show in the copy, so the page skips its own figure
 * and bubbles. Returns a flat [r, g, b, r, g, b, …] of at most BACKDROP_SAMPLES pixels, [] when
 * this copy failed, or null where the screen cannot be read cheaply at all.
 */
function sampleBackdrop(win, { rect, skip = [] }) {
  if (!gdi) return null;
  if (!rect || !(rect.width > 0) || !(rect.height > 0)) return [];
  const b = win.getBounds();
  // physical pixels at the scale of the display the window is on
  const { x, y, width, height } = screen.dipToScreenRect(win, { x: b.x + rect.x, y: b.y + rect.y, width: rect.width, height: rect.height });
  const w = Math.max(1, width), h = Math.max(1, height);
  const step = Math.max(1, Math.sqrt(w * h / BACKDROP_SAMPLES));
  const ow = Math.max(1, Math.round(w / step)), oh = Math.max(1, Math.round(h / step));
  const bits = grabScreen(x, y, w, h, ow, oh);
  if (!bits) return [];
  const out = [];
  for (let j = 0; j < oh; j++) for (let i = 0; i < ow; i++) {
    const px = rect.x + (i + .5) * rect.width / ow, py = rect.y + (j + .5) * rect.height / oh;
    if (skip.some((r) => px >= r.x && px < r.x + r.width && py >= r.y && py < r.y + r.height)) continue;
    const k = (j * ow + i) * 4;
    // BGRA
    out.push(bits[k + 2], bits[k + 1], bits[k]);
  }
  return out;
}

/**
 * 32×32 tray icon drawn in code: the C outline and two ring eyes, white on the brand green; on
 * macOS a black template image the menu bar tints to its own color.
 */
function trayIcon() {
  const mac = process.platform === 'darwin';
  const n = 32, buf = Buffer.alloc(n * n * 4);
  const ring = (px, py, cx, cy, r, w) => Math.abs(Math.hypot(px - cx, py - cy) - r) <= w / 2;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 4, px = x + .5, py = y + .5;
    const inside = Math.hypot(px - 16, py - 16) <= 15.5;
    const a = Math.atan2(16 - py, px - 16) * 180 / Math.PI;
    const c = ring(px, py, 16, 16, 10.5, 3.6) && Math.abs(a) > 48;
    const eye = ring(px, py, 14.1, 14.6, 2.2, 1.5) || ring(px, py, 20.4, 14.6, 2.2, 1.5);
    const white = c || eye;
    // BGRA
    if (mac) { buf[i] = buf[i + 1] = buf[i + 2] = 0; buf[i + 3] = white ? 255 : 0; continue; }
    buf[i] = white ? 255 : 0x70; buf[i + 1] = white ? 255 : 0xA8; buf[i + 2] = white ? 255 : 0x00; buf[i + 3] = inside ? 255 : 0;
  }
  const img = nativeImage.createFromBitmap(buf, { width: n, height: n, scaleFactor: mac ? 2 : 1 });
  if (mac) img.setTemplateImage(true);
  return img;
}

function runPetHost({ url, parentPid = 0, tray: withTray = true }) {
  if (!url) throw new Error('pet host needs --pet-url');
  const origin = new URL(url).origin;
  /** Whether `target` is a page of the World's own server, by its parsed origin. */
  const ours = (target) => { try { return new URL(target).origin === origin; } catch { return false; } };
  /**
   * A window the host opens shows only the World's pages: a link to one opens the dressing window,
   * an http(s) link goes to the browser, anything else is dropped, and the window never navigates
   * away (a link dropped on it included).
   */
  const guard = (wc) => {
    wc.setWindowOpenHandler(({ url: target }) => {
      if (ours(target)) openDress(target);
      else if (/^https?:\/\//i.test(target)) void shell.openExternal(target);
      return { action: 'deny' };
    });
    wc.on('will-navigate', (e, target) => { if (!ours(target)) e.preventDefault(); });
  };
  /** IPC from the pet window's own page only; the preload is loaded nowhere else. */
  const fromPet = (e) => !!win && e.sender === win.webContents && ours(e.senderFrame?.url ?? '');
  const onPet = (channel, fn) => ipcMain.on(channel, (e, ...args) => { if (fromPet(e)) fn(e, ...args); });
  const handlePet = (channel, fn) => ipcMain.handle(channel, (e, ...args) => (fromPet(e) ? fn(e, ...args) : null));
  let win = null, tray = null, dress = null, cursor;
  /** Whether the pet window's renderer has ended and its page has not loaded again (watchRenderer). */
  let pageGone = () => false;
  // in a Wayland session the window takes the mouse over the rects the page reports, elsewhere as a whole
  const shape = createInputShape({ screen });
  app.once('will-quit', () => shape?.close());
  // who holds the mouse, and when it is given back
  const mouse = createMouseLease({ getWindow: () => win, shape });
  // the window as an OBS layer, while the World asks for it
  const key = new URLSearchParams(new URL(url).hash.slice(1)).get('key');
  const overlay = createOverlaySource({ origin, key, getWindow: () => win });
  app.once('will-quit', () => overlay.stop());
  /** Id of the display whose work area the window covers. */
  let displayId = null;
  /** The settings, and whether the first is what hid the window. */
  let hideWhenFullscreen = false, autoHidden = false, passWhenFullscreen = false;
  /** The setting that fades the pet during full screen, and whether it holds now, as last told to the page. */
  let fadeWhenFullscreen = false, fullscreenFaded = false;
  /** The setting: the window reaches down over a taskbar at the bottom (see coverArea). */
  let overTaskbar = true;
  /** The bars that hide at the display's edges; null on Linux. Read when app is ready (`screen` needs it). */
  let bars = null;
  /**
   * The area the window was last given (coverArea), and how far a bar at its bottom reaches above that bottom
   * now: read on each cursor tick while the window is shown and sent to the page whenever it changes. Where those
   * ticks come less often than BAR_EVERY_MS (macOS), it is also read every BAR_EVERY_MS while the pointer is where the
   * bar comes out or the bar is out (`barNear`): the Dock comes out when the pointer reaches its edge, and rarely otherwise (⌃F3).
   */
  let area = null, rise = 0, riseTimer = null;
  /** Where the page's floor is: `below` and `rise` DIP above the window's bottom (and 2 more, web/pet-app.js floorGap); `clip`: the page draws nothing over the bar. */
  const sendFloor = () => win?.webContents.send('pet:floor', { below: area?.below ?? 0, rise, clip: !overTaskbar });
  const readBar = () => {
    if (!win?.isVisible() || !area?.rise) return;
    const now = area.rise();
    if (now !== rise) { rise = now; sendFloor(); }
  };
  const fastRise = (on) => {
    if (on === !!riseTimer) return;
    clearInterval(riseTimer);
    riseTimer = on ? setInterval(readBar, BAR_EVERY_MS) : null;
  };
  /** The pointer `pt` over the band the bottom bar covers once out, or that bar out. */
  const barNear = (pt) => rise > 0 || (pt.y >= area.barTop && pt.x >= area.x && pt.x < area.x + area.width);
  /**
   * Every click passes through while the tray says so or the second setting meets a fullscreen window,
   * except while the page lends them to the pet (the click-through pause key held, the typing box open).
   */
  let trayThrough = false, fullscreenThrough = false, clicksLent = false;
  const lockMouse = () => mouse.lock((trayThrough || fullscreenThrough) && !clicksLent);
  // the other windows, read only while the page asks (its body's pack needs them) and sent when they change:
  // their tops, and the whole windows with their ids, order and foreground flag
  const windows = createWindowSource({ screen });
  let windowTimer = null, sentWindows = '';
  const readWindows = () => {
    if (!win || !win.isVisible() || pageGone()) return;
    const rects = windows.list(hwndOf(win));
    const b = win.getBounds();
    // the page's floor (web/pet-app.js floorGap)
    const origin = { x: b.x, y: b.y }, view = { width: b.width, floor: b.height - 2 - (area?.below ?? 0) - rise };
    const desk = rects && { ledges: ledgesFrom(rects, origin, view), windows: windowsFrom(rects, origin, view) };
    const json = JSON.stringify(desk);
    if (json === sentWindows) return;
    sentWindows = json;
    win.webContents.send('pet:windows', desk);
  };
  const watchWindows = (on) => {
    clearInterval(windowTimer);
    windowTimer = null;
    sentWindows = '';
    if (on && windows.available) { windowTimer = setInterval(readWindows, WINDOWS_EVERY_MS); readWindows(); }
  };

  /** The display the window belongs on: the one it was moved to, or the primary display once that one is gone. */
  const display = () => screen.getAllDisplays().find((d) => d.id === displayId) ?? screen.getPrimaryDisplay();

  // where the displays lie, sent only while the page asks (its body's pack needs them): each time the window is placed
  let displaysWatched = false;
  const sendDisplays = () => {
    if (!win || !displaysWatched) return;
    const rows = screen.getAllDisplays().map((d) => ({ id: d.id, area: coverArea(d, overTaskbar, bars) }));
    win.webContents.send('pet:displays', displaysFrom(rows, display().id));
  };
  const watchDisplays = (on) => { displaysWatched = on; sendDisplays(); };

  /** Moves the window over display `d`; returns the area it now covers. `reset`: see rescaled below. */
  const cover = (d, reset = false) => {
    const from = screen.getDisplayMatching(win.getBounds());
    displayId = d.id;
    area = coverArea(d, overTaskbar, bars);
    const rect = { x: area.x, y: area.y, width: area.width, height: area.height };
    // Windows: setBounds converts the rect with the scale of the display the window is on. Onto a
    // display with another scale the window comes out sized for the old one, can reach back over it
    // and stay counted on it, so setting the rect again changes nothing. A 1x1 window at the new
    // origin lies wholly on the new display, and the rect set after it holds. The same goes for a new
    // scale on the window's own display.
    if (process.platform === 'win32' && (reset || (from.id !== d.id && from.scaleFactor !== d.scaleFactor))) {
      win.setBounds({ x: rect.x, y: rect.y, width: 1, height: 1 });
    }
    win.setBounds(rect);
    fastRise(false);
    rise = area.rise?.() ?? 0;
    sendFloor();
    sendDisplays();
    return area;
  };

  const place = () => { if (win) cover(display()); };

  /**
   * Shows the window without focus. macOS with Stage Manager on moves a window that reaches over the Dock or Stage
   * Manager's strip of app thumbnails off them as it comes on screen, keeping its size, so a window as wide as the
   * display then reaches past its far edge; the rect set once the window is on screen holds.
   */
  const show = () => {
    win.showInactive();
    if (process.platform === 'darwin') win.setBounds({ x: area.x, y: area.y, width: area.width, height: area.height });
  };

  /**
   * Windows: when the scale of the window's display changes, the window resizes itself to the rect
   * WM_DPICHANGED suggests (its size times the ratio of the two scales), and setBounds changes nothing
   * until display-metrics-changed has also come for the new scale. Whichever of the two comes last
   * places the window again. `metricsScale`: the scale display-metrics-changed last saw.
   */
  let metricsScale = null, dpiChanged = false;
  const rescaled = (from) => {
    if (from === 'dpi') dpiChanged = true;
    else metricsScale = display().scaleFactor;
    if (!dpiChanged || metricsScale !== display().scaleFactor) { if (from === 'metrics') place(); return; }
    dpiChanged = false;
    setTimeout(() => { if (win) cover(display(), true); }, 0);
  };

  /**
   * A hand showed or hid the window, so the fullscreen rule no longer owns it: a manual show while
   * the rule still believed it had hidden the window would keep the rule from hiding it again.
   */
  const releaseAutoHidden = () => { autoHidden = false; };

  const create = () => {
    const d = display(), wa = coverArea(d, overTaskbar, bars);
    win = new BrowserWindow({
      x: wa.x, y: wa.y, width: wa.width, height: wa.height,
      transparent: true, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false,
      fullscreenable: false, skipTaskbar: true, hasShadow: false, show: false,
      ...(GNOME ? { type: 'dock' } : { alwaysOnTop: true }),
      backgroundColor: '#00000000', title: 'Cortico',
      // Windows: Chromium-based apps treat a topmost window without WS_EX_TOOLWINDOW as covering them and stop painting while the pet takes the mouse
      ...(process.platform === 'win32' ? { type: 'toolbar' } : {}),
      webPreferences: {
        preload: join(__dirname, 'preload.cjs'),
        contextIsolation: true, sandbox: true, backgroundThrottling: false,
        autoplayPolicy: 'no-user-gesture-required',
      },
    });
    cover(d);
    // Native candidate windows and Chromium popups must remain above the pet.
    const level = process.platform === 'darwin' ? 'floating' : 'screen-saver';
    if (!GNOME) win.setAlwaysOnTop(true, level);
    // macOS: behind the other windows while App Store is the active application
    const appStore = createAppStoreRule({ window: win, level });
    // on every Space, and over an app in full screen
    if (process.platform === 'darwin') win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    win.setIgnoreMouseEvents(true, { forward: FORWARD_MOVES });
    guard(win.webContents);
    win.once('ready-to-show', show);
    if (process.platform === 'win32') {
      metricsScale = display().scaleFactor;
      win.hookWindowMessage(WM_DPICHANGED, () => rescaled('dpi'));
    }
    // The page cannot tell for itself that it is hidden (background throttling is off, so it always reads as
    // visible and keeps getting frames): the window tells it, so it stops drawing, and for the settings window's
    // 「在桌面上 / 已隐藏」.
    win.on('show', () => win?.webContents.send('pet:shown', true));
    win.on('hide', () => { win?.webContents.send('pet:shown', false); mouse.release(); });
    // Zoom stays at 1: the cursor below is sent in DIPs and the page hit-tests with them as CSS pixels,
    // so any zoom flips the window between click-through and interactive. A drawing tablet's shortcut
    // keys are a keyboard and can send Ctrl+- to the focused pet, and the zoom is saved per host.
    win.webContents.on('before-input-event', (event, input) => {
      if ((input.control || input.meta) && (['-', '_', '=', '+', '0'].includes(input.key) || ['NumpadAdd', 'NumpadSubtract', 'Numpad0'].includes(input.code))) event.preventDefault();
    });
    // a page loaded afresh asks for the windows and the displays again once its body is on
    win.webContents.on('did-finish-load', () => {
      win.webContents.setZoomLevel(0); overlay.pageLoaded(); watchWindows(false); watchDisplays(false); sendFloor();
      // a page loaded afresh lends no clicks until it says so
      if (clicksLent) { clicksLent = false; lockMouse(); }
      win.webContents.send('pet:fullscreenThrough', fullscreenThrough);
      win.webContents.send('pet:fullscreenFade', fullscreenFaded);
      if (shape) win.webContents.send('pet:inputShape', true);
    });
    // The page learns where the cursor is even when the click-through window misses its moves, and
    // it renews the mouse lease in its answer to every report: the report goes out on every tick,
    // not only when the pointer moved, so a cursor that rests still still gets a verdict.
    let lastVisible = null;
    const cursorTimer = setInterval(() => {
      if (!win) return;
      const visible = win.isVisible();
      // the input shape does not survive the window being mapped: apply the verdict again
      if (visible !== lastVisible) { lastVisible = visible; mouse.forget(); }
      // a page whose renderer ended has no frame to send to until it loads again
      if (!visible || pageGone()) { mouse.tick(); fastRise(false); return; }
      const pt = cursor.read(), b = win.getBounds();
      const inside = pt.x >= b.x && pt.x < b.x + b.width && pt.y >= b.y && pt.y < b.y + b.height;
      const at = inside ? { x: pt.x - b.x, y: pt.y - b.y } : null;
      win.webContents.send('pet:cursor', at);
      mouse.tick();
      if (area?.rise) { readBar(); if (!BAR_ON_CURSOR) fastRise(barNear(pt)); }
    }, CURSOR_EVERY_MS);
    // Windows: every topmost window shares one band ordered by activation, so a topmost window that takes
    // the foreground (a borderless full screen game) goes over the pet. The pet asserts topmost again each
    // time another window takes the foreground, and on the first tick it is shown. While the foreground
    // window fills the pet's monitor: hidden with the first setting on, shown again once that ends; with the
    // second, every click passes through and the page is told so; with the third, the page is told it is covered.
    let lastForeground = null;
    const foregroundTimer = foreground && setInterval(() => {
      if (!win) return;
      const own = hwndOf(win), cur = foreground.current();
      const covered = (hideWhenFullscreen || passWhenFullscreen || fadeWhenFullscreen) && !!fullscreen?.(cur, own);
      if (covered && hideWhenFullscreen && !autoHidden && win.isVisible()) { autoHidden = true; win.hide(); }
      else if (!(covered && hideWhenFullscreen) && autoHidden) { autoHidden = false; show(); }
      const through = covered && passWhenFullscreen;
      if (through !== fullscreenThrough) { fullscreenThrough = through; lockMouse(); win.webContents.send('pet:fullscreenThrough', through); }
      const faded = covered && fadeWhenFullscreen;
      if (faded !== fullscreenFaded) { fullscreenFaded = faded; win.webContents.send('pet:fullscreenFade', faded); }
      if (!win.isVisible()) { lastForeground = null; return; }
      if (cur === lastForeground) return;
      lastForeground = cur;
      if (cur !== own) win.setAlwaysOnTop(true, level);
    }, FOREGROUND_EVERY_MS);
    win.on('closed', () => { appStore?.stop(); clearInterval(cursorTimer); clearInterval(foregroundTimer); fastRise(false); watchWindows(false); win = null; });
    // page console lines reach the World's log through stdout
    win.webContents.on('console-message', (e) => { if (e.level !== 'debug') console.log(`[page:${e.level}] ${e.message}`); });
    win.webContents.on('did-fail-load', (_e, code, desc, failedUrl) => console.log(`[page:error] 加载失败 ${code} ${desc} ${failedUrl}`));
    pageGone = watchRenderer(win.webContents, { name: '桌宠窗口', log: warn });
    win.loadURL(url);
  };

  const openDress = (target = `${origin}/dress`) => {
    if (dress) { dress.show(); dress.focus(); return; }
    dress = new BrowserWindow({ width: 980, height: 720, title: 'Cortico', autoHideMenuBar: true, webPreferences: { contextIsolation: true, sandbox: true } });
    guard(dress.webContents);
    watchRenderer(dress.webContents, { name: '装扮窗口', log: warn });
    dress.on('closed', () => { dress = null; });
    dress.loadURL(target);
  };

  onPet('pet:interactive', (_e, on) => { if (!shape) mouse.ask(on); });
  onPet('pet:inputRects', (_e, rects) => { if (shape && Array.isArray(rects)) mouse.ask(rects); });
  onPet('pet:focus', () => {
    if (!win) return;
    // Explicit text input activates this menu-bar process as well as its window.
    if (process.platform === 'darwin') app.focus({ steal: true });
    win.focus();
  });
  /** The window that had the keyboard before a question took it; it gets it back afterwards. */
  let lent = 0n;
  onPet('pet:grabFocus', () => {
    if (!win || !win.isVisible() || process.platform === 'darwin') return;
    if (foreground) {
      const own = hwndOf(win), cur = foreground.current();
      if (cur !== own && foreground.give(own)) lent = cur;
    }
    win.focus();
  });
  onPet('pet:releaseFocus', () => {
    const back = lent;
    lent = 0n;
    if (!win) return;
    // someone clicked elsewhere meanwhile: the keyboard is already where they want it
    if (foreground) { if (back && foreground.current() === hwndOf(win)) foreground.give(back); }
    else if (win.isFocused()) win.blur();
  });
  onPet('pet:hide', () => { releaseAutoHidden(); if (win) win.hide(); });
  onPet('pet:overlayFrame', (_e, rect, at) => overlay.frame(rect, at));
  onPet('pet:hideWhenFullscreen', (_e, on) => { hideWhenFullscreen = !!on; });
  onPet('pet:passWhenFullscreen', (_e, on) => { passWhenFullscreen = !!on; });
  onPet('pet:fadeWhenFullscreen', (_e, on) => { fadeWhenFullscreen = !!on; });
  onPet('pet:overTaskbar', (_e, on) => { if (overTaskbar !== !!on) { overTaskbar = !!on; place(); } });
  // Windows: WDA_EXCLUDEFROMCAPTURE, which leaves the window out of what other programs capture of the screen
  onPet('pet:hideFromCapture', (_e, on) => win.setContentProtection(!!on));
  onPet('pet:clickThrough', (_e, on) => { trayThrough = !!on; lockMouse(); });
  onPet('pet:lendClicks', (_e, on) => { clicksLent = !!on; lockMouse(); });
  onPet('pet:watchWindows', (_e, on) => watchWindows(!!on));
  onPet('pet:watchDisplays', (_e, on) => watchDisplays(!!on));
  onPet('pet:openDress', () => openDress());
  let language = 'zh';
  onPet('pet:language', (_e, code) => {
    if (typeof code !== 'string' || code === language) return;
    language = code;
    void buildTrayMenu();
  });
  handlePet('pet:sampleBackdrop', (_e, query) => {
    try { return win ? sampleBackdrop(win, query || {}) : []; } catch { return []; }
  });
  // a hidden window is not drawn: there is nothing to take a picture of
  handlePet('pet:portrait', async (_e, rect) => {
    try { return win && win.isVisible() ? await capturePortrait(win, rect, nativeImage) : null; } catch { return null; }
  });
  /** The display under the cursor, when it is not the one the window covers. */
  const otherDisplay = () => {
    const pt = cursor.read(), d = screen.getDisplayNearestPoint(pt);
    return d.id === display().id ? null : { pt, d };
  };
  handlePet('pet:cursorElsewhere', () => !!win && !!otherDisplay());
  /**
   * A drag carried or let go of outside the window: when the cursor is over another display, the
   * window moves there and the page gets the cursor's spot in its new coordinates, its new size, and
   * how far a point on screen moved in page coordinates (`dx`, `dy`); null leaves it where it is.
   */
  handlePet('pet:followCursor', () => {
    const other = win && otherDisplay();
    if (!other) return null;
    const { pt, d } = other, from = area, wa = cover(d);
    return { x: pt.x - wa.x, y: pt.y - wa.y, w: wa.width, h: wa.height, dx: from.x - wa.x, dy: from.y - wa.y };
  });
  /**
   * The body's pack asked for the display `id` of `pet:displays`: the window moves there and the page gets its new
   * size and `dx`, `dy` as above; null while the window is hidden, on that display already, or no display has that id.
   */
  handlePet('pet:moveToDisplay', (_e, id) => {
    const d = win?.isVisible() ? screen.getAllDisplays().find((one) => String(one.id) === id) : null;
    if (!d || d.id === display().id) return null;
    const from = area, wa = cover(d);
    return { w: wa.width, h: wa.height, dx: from.x - wa.x, dy: from.y - wa.y };
  });

  // a pet is not an app to switch to
  if (process.platform === 'darwin') app.dock?.hide();
  app.whenReady().then(async () => {
    cursor = createCursorSource({ screen });
    app.once('will-quit', () => cursor.close());
    // macOS asks once, before the page first opens the microphone
    if (process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('microphone') === 'not-determined') {
      await systemPreferences.askForMediaAccess('microphone').catch(() => false);
    }
    session.defaultSession.setPermissionRequestHandler((wc, permission, done) => {
      done(permission === 'media' && ours(wc.getURL()));
    });
    // requestingOrigin ends with '/'; a check that fails leaves the page one input with no id or label
    session.defaultSession.setPermissionCheckHandler((wc, permission, requestingOrigin) => permission === 'media' && ours(requestingOrigin));
    bars = createScreenBars({ screen, systemPreferences });
    create();
    bars?.watch(place);
    screen.on('display-metrics-changed', () => (process.platform === 'win32' ? rescaled('metrics') : place()));
    screen.on('display-added', place);
    screen.on('display-removed', place);
    if (!withTray) return;
    tray = new Tray(trayIcon());
    await buildTrayMenu();
    tray.on('click', () => { if (win) { releaseAutoHidden(); (win.isVisible() ? win.hide() : show()); } });
  });
  /** The tray's tooltip and menu in the language the page last reported. */
  async function buildTrayMenu() {
    if (!tray) return;
    const want = language, t = await pageText(want);
    if (want !== language || !tray) return;
    tray.setToolTip(t['pet.title']);
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: t['host.show'], click: () => { releaseAutoHidden(); if (!win) create(); else show(); } },
      { label: t['host.hide'], click: () => { releaseAutoHidden(); if (win) win.hide(); } },
      { label: t['host.dress'], click: () => openDress() },
      { type: 'separator' },
      { label: t['host.close'], click: () => app.quit() },
    ]));
  }

  app.on('window-all-closed', () => { if (!tray) app.quit(); });
  // with --parent-pid the window closes once that process is gone
  if (parentPid) {
    setInterval(() => {
      try { process.kill(parentPid, 0); } catch { app.quit(); }
    }, 2000).unref();
  }
}

module.exports = { runPetHost };

// Electron's default app loads the script without making it require.main
if (process.argv[1] && require('node:path').resolve(process.argv[1]) === __filename) {
  const arg = process.argv.find((a) => a.startsWith('--pet-url='));
  const parent = process.argv.find((a) => a.startsWith('--parent-pid='));
  runPetHost({ url: arg ? arg.slice('--pet-url='.length) : '', parentPid: parent ? Number(parent.slice('--parent-pid='.length)) : 0 });
}
