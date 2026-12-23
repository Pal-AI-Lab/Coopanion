// The only surface the pet page gets from the window process.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petHost', {
  /**
   * true: the window takes the mouse; false: clicks pass through to what is underneath.
   * The wish is a lease the window process keeps for itself (`host/mouse-lease.cjs`).
   */
  setInteractive: (on) => ipcRenderer.send('pet:interactive', !!on),
  /** Whether the window takes the mouse only over the rects the page reports with `setInputRects` (a Wayland session); the window process ignores `setInteractive` then. */
  onInputShape: (cb) => ipcRenderer.on('pet:inputShape', (_e, on) => cb(!!on)),
  /** The parts of the page that take the mouse, `{ x, y, width, height }` in page pixels; a lease like `setInteractive`'s. */
  setInputRects: (rects) => ipcRenderer.send('pet:inputRects', rects),
  focus: () => ipcRenderer.send('pet:focus'),
  /** Takes the keyboard from whatever window has it (a question's number keys), and gives it back. */
  grabFocus: () => ipcRenderer.send('pet:grabFocus'),
  releaseFocus: () => ipcRenderer.send('pet:releaseFocus'),
  hide: () => ipcRenderer.send('pet:hide'),
  /** Whether the window is shown, each time it is shown or hidden (by the menu, the tray or a fullscreen window). */
  onShown: (cb) => ipcRenderer.on('pet:shown', (_e, shown) => cb(!!shown)),
  /** Whether the window hides itself while a fullscreen window covers its display. */
  hideWhenFullscreen: (on) => ipcRenderer.send('pet:hideWhenFullscreen', !!on),
  /** Whether every click passes through the window while a fullscreen window covers its display. */
  passWhenFullscreen: (on) => ipcRenderer.send('pet:passWhenFullscreen', !!on),
  /** Whether the window reaches down over a taskbar at the bottom of its display. */
  overTaskbar: (on) => ipcRenderer.send('pet:overTaskbar', !!on),
  /** Whether the window is left out of screenshots and screen recordings. */
  hideFromCapture: (on) => ipcRenderer.send('pet:hideFromCapture', !!on),
  /** Whether clicks pass through right now because of that setting, each time it changes. */
  onFullscreenThrough: (cb) => ipcRenderer.on('pet:fullscreenThrough', (_e, on) => cb(!!on)),
  /** Whether the pet fades while a fullscreen window covers its display. */
  fadeWhenFullscreen: (on) => ipcRenderer.send('pet:fadeWhenFullscreen', !!on),
  /** Whether that setting is on and a fullscreen window covers the display right now, each time it changes. */
  onFullscreenFade: (cb) => ipcRenderer.on('pet:fullscreenFade', (_e, on) => cb(!!on)),
  /** Whether every click passes through the window (the tray's "click through"); the window process enforces it. */
  clickThrough: (on) => ipcRenderer.send('pet:clickThrough', !!on),
  /** Whether clicks reach the page despite click-through right now: the click-through pause key held, or the person dealing with the pet. */
  lendClicks: (on) => ipcRenderer.send('pet:lendClicks', !!on),
  openDress: () => ipcRenderer.send('pet:openDress'),
  /** The app language the page shows, for the window process's own words (the tray menu). */
  setLanguage: (code) => ipcRenderer.send('pet:language', String(code)),
  /**
   * Where the floor is, in page pixels, each time it changes: `below` how far the window reaches below the work area
   * (over a taskbar), `rise` how far a bar that hid at the bottom of the display reaches above the window's bottom now,
   * `clip` whether the figure is kept off that bar.
   */
  onFloor: (cb) => ipcRenderer.on('pet:floor', (_e, f) => cb({ below: Number(f?.below) || 0, rise: Number(f?.rise) || 0, clip: !!f?.clip })),
  /** Whether the window reads the other windows on its display: on only while the body on screen's pack asks for them. */
  watchWindows: (on) => ipcRenderer.send('pet:watchWindows', !!on),
  /** Those windows while they are read, each time they change: `{ ledges, windows }` in page pixels as web/figure-frame.js describes them, or null when they cannot be read. */
  onWindows: (cb) => ipcRenderer.on('pet:windows', (_e, desk) => cb(Array.isArray(desk?.ledges) && Array.isArray(desk?.windows) ? desk : null)),
  /** Whether the window tells where the displays lie: on only while the body on screen's pack asks for them. */
  watchDisplays: (on) => ipcRenderer.send('pet:watchDisplays', !!on),
  /** The displays while they are watched, each time the window is placed, as web/figure-frame.js describes them. */
  onDisplays: (cb) => ipcRenderer.on('pet:displays', (_e, displays) => cb(displays)),
  /** Moves the window to the display `id` of `onDisplays`: { w, h } its new size and { dx, dy } how far a point on screen moved, in page pixels, or null when it stays. */
  moveToDisplay: (id) => ipcRenderer.invoke('pet:moveToDisplay', String(id)),
  /** Where the cursor is, in page pixels, or null off the window: called every 15 ms on Windows, 10 times a second elsewhere. */
  onCursor: (cb) => ipcRenderer.on('pet:cursor', (_e, p) => cb(p)),
  /** Screen pixels behind `rect`, minus `skip` rects (page coordinates), as a flat [r, g, b, …]; null where the screen cannot be read. */
  sampleBackdrop: (rect, skip) => ipcRenderer.invoke('pet:sampleBackdrop', { rect, skip }),
  /** Moves the window to the display under the cursor: { x, y } the cursor and { w, h } the new size in page pixels, or null when it stays. */
  followCursor: () => ipcRenderer.invoke('pet:followCursor'),
  /** Whether the cursor is over another display than the one the window covers, so `followCursor` would move it. */
  cursorElsewhere: () => ipcRenderer.invoke('pet:cursorElsewhere'),
  /** Whether the window streams to the World's OBS overlay; while it does, the page reports each frame with `overlayFrame`. */
  onOverlay: (cb) => ipcRenderer.on('pet:overlay', (_e, on) => cb(!!on)),
  /** A frame drawn: the part of the page the overlay shows (the pet and its bubbles) in page pixels or null, and when it was drawn (ms since the epoch). */
  overlayFrame: (rect, at) => ipcRenderer.send('pet:overlayFrame', rect, at),
  /** A picture of `rect` (page pixels) as the window draws it, over a plain backdrop: `{ png, width, height }` (base64, pixels), or null when none could be taken. */
  portrait: (rect) => ipcRenderer.invoke('pet:portrait', rect),
});
