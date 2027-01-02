/**
 * The settings window: Coopanion's own front end (its files come from `pageDir`) served under `/coopanion/` on the
 * Core's origin, in an Electron session of its own. The app's main process opens it (app/main.cjs), and so does the
 * World by itself where no app ships it (settings-main.cjs).
 *
 * The page and Core's WebUI API share one origin, so Core's same-origin check applies to both: serveWindow answers
 * every http request of the session and WebSockets go to Core directly. Core may be on another machine
 * (`core().url`); the page then has that address, and each request to it carries `core().headers`.
 *
 * Who runs what in that session: the settings page, and the extension panels it loads into its own
 * document, run with the Core's full rights, as in Cortico's own WebUI. The pet's pages (its preview on
 * 开始, the 装扮 page) are frames from the desktop-pet World's own server, and a figure pack's code runs
 * inside them sandboxed: it is not trusted, and must neither read nor write the Core's API.
 *
 * Responses made here skip Chromium's CORS check, so the handler checks instead. A request goes out, through
 * Node's http with its method, headers and body, only to the Core when it comes from the Core's own origin,
 * and only to the pet's server when it comes from the Core's origin or the pet's own, or is a read of the figure
 * frame's files (`/figure-frame`, `/web/…`, `/packs/…`) with no referrer, sent on with Origin `null`; everything
 * else is refused (403). The origin is the request's referrer: Chromium hands this handler neither the Origin
 * header nor cookies, so the Origin sent on is the referrer's and no cookie goes along. The answer streams back as it
 * arrives; a redirect comes back as it is, unfollowed. keepRemoteOut keeps the session's other traffic on this
 * machine, apart from the release check and the images of the extension market and the Workshop, and its frames too.
 */
const { BrowserWindow, app, ipcMain, net, screen, session, shell } = require('electron');
const http = require('node:http');
const https = require('node:https');
const { readFileSync } = require('node:fs');
const { extname, join, resolve, sep } = require('node:path');
const { Readable } = require('node:stream');
const { watchRenderer } = require('./renderer-gone.cjs');
const { applySettingsTheme, settingsChromeOptions } = require('./settings-chrome.cjs');
const { readSettingsSize, saveSettingsSize } = require('./settings-size.cjs');

const MAC = process.platform === 'darwin';
const SETTINGS_PARTITION = 'persist:coopanion-settings';
const WINDOW_PREFIX = '/coopanion/';
const WINDOW_TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.map': 'application/json', '.webp': 'image/webp' };
/**
 * The window's own files run only scripts from the Core's origin, which serves the extensions' page bundles too; where its
 * other requests may go is kept by keepRemoteOut.
 */
const WINDOW_CSP = "script-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
/** The latest Coopanion release, for the update status in the settings window's title bar. */
const RELEASE_CHECK = 'https://api.github.com/repos/Pal-AI-Lab/Coopanion/releases/latest';
/** Images of the extension market: package icons and screenshots of the official index, and GitHub avatars. */
const MARKET_IMAGES = ['https://raw.githubusercontent.com/Pal-AI-Lab/cortico-extensions/', 'https://avatars.githubusercontent.com/'];
/** Images of Workshop items. */
const WORKSHOP_IMAGES = ['https://images.steamusercontent.com/'];

const refused = () => new Response(null, { status: 403 });
const isLocal = (url) => /^(https?|wss?):\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\//.test(url);

function forward(request, url, extra) {
  const headers = {};
  for (const [key, value] of request.headers) headers[key] = value;
  Object.assign(headers, extra, { host: url.host });
  const secure = url.protocol === 'https:';
  return new Promise((done) => {
    const out = (secure ? https : http).request({ host: url.hostname, port: url.port || (secure ? 443 : 80), method: request.method, path: url.pathname + url.search, headers }, (res) => {
      const back = new Headers();
      for (const [key, value] of Object.entries(res.headers)) {
        if (Array.isArray(value)) for (const v of value) back.append(key, v);
        else if (value !== undefined) back.set(key, value);
      }
      const empty = request.method === 'HEAD' || res.statusCode === 204 || res.statusCode === 304;
      done(new Response(empty ? null : Readable.toWeb(res), { status: res.statusCode, statusText: res.statusMessage, headers: back }));
    });
    out.on('error', () => done(new Response(null, { status: 502 })));
    if (!request.body) { out.end(); return; }
    // a body that breaks off is not sent as if complete
    const body = Readable.fromWeb(request.body);
    body.on('error', (err) => out.destroy(err));
    body.pipe(out);
  });
}

/**
 * Shows the window in front. Windows lets only the process that took the last input come to the
 * front, and a click in the pet's bubble lands in the pet's own process: topmost for a moment brings it forward there.
 */
function bringForward(win) {
  if (!MAC) win.setAlwaysOnTop(true);
  win.show();
  win.focus();
  if (!MAC) win.setAlwaysOnTop(false);
}

/**
 * @typedef {object} SettingsWindowOptions
 * @property {string} pageDir the built front end
 * @property {string} icon the window's icon
 * @property {string} sizeFile where the window's size is kept
 * @property {() => ({ url: string, headers?: Record<string, string> } | null)} core Core's address and what a request to it carries; null while it is not up
 * @property {() => string} language the app language
 * @property {() => string} starting the words of the page shown until Core is up
 * @property {(line: string) => void} log
 * @property {{ get(): boolean, set(on: boolean): void } | null} [loginItem] start at login, where the window can set it
 * @property {{ step(): { phase: string, version: string } | null } | null} [updates] the updater, in an app that updates itself
 * @property {boolean} [steam] the window shows the Steam Workshop: its items' images load, and links to the Steam client open
 * @property {Electron.AppDetailsOptions} [appDetails] Windows: the taskbar button's relaunch target
 * @property {(path: string) => { url: string, headers?: Record<string, string> } | null} [reroute] another server on this machine that answers a request the page makes of Core
 * @property {{ asked(): void, refused(): void }} [shutdown] told when the page asks Core to shut down, and when Core refused
 * @property {(route: string) => void} [onClose] told the route shown when the window is closed, for a process that ends with it
 */

/** Makes the window's session; call once, after the app is ready. @param {SettingsWindowOptions} options */
function createSettingsWindow({ pageDir, icon, sizeFile, core, language, starting, log, loginItem = null, updates = null, steam = false, appDetails, reroute, shutdown, onClose }) {
  let win = null;
  /** True while a reload after Core restarted on the same address should leave unsaved edits intact. */
  let preserveUnsavedReload = false;
  /** The route the window showed when it was last closed, where it opens next unless asked for another. */
  let lastRoute = '';
  let quitting = false;

  const coreOrigin = () => { const at = core(); return at ? new URL(at.url).origin : null; };
  const pageUrl = (route = '') => (coreOrigin() ? `${coreOrigin()}${WINDOW_PREFIX}${route}` : null);
  /** The hash route a window shows; the loading page, shown until the Core is up, has none. */
  const shownRoute = () => { const page = win.webContents.getURL(); return /^https?:/.test(page) ? new URL(page).hash : ''; };

  /** Calls a panel method of a World page through the WebUI API; null when Core is not up or refuses. */
  async function panel(pageId, panelId, method, args = []) {
    const at = core();
    if (!at) return null;
    const url = `${new URL(at.url).origin}/api/webui/providers/${encodeURIComponent(pageId)}/panels/${panelId}/${method}`;
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...at.headers }, body: JSON.stringify({ args }), signal: AbortSignal.timeout(5000) });
    return res.ok ? res.json() : null;
  }

  /** The desktop-pet World's server, as its panel reports it; asked again when a request names another origin. */
  let petOrigin = null;
  async function learnPetOrigin() {
    const state = await panel('world:desktop-pet', 'pet', 'state').catch(() => null);
    petOrigin = state?.url ? new URL(state.url).origin : null;
    return petOrigin;
  }

  function windowFile(url) {
    try {
      const file = resolve(pageDir, decodeURIComponent(url.pathname.slice(WINDOW_PREFIX.length)) || 'index.html');
      if (!file.startsWith(pageDir + sep)) return new Response(null, { status: 404 });
      return new Response(readFileSync(file), { headers: { 'content-type': WINDOW_TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store', 'content-security-policy': WINDOW_CSP } });
    } catch {
      // a malformed escape, a directory, a file that is not there
      return new Response(null, { status: 404 });
    }
  }

  function toCore(request, url, from) {
    const other = reroute?.(url.pathname);
    if (other) return forward(request, new URL(url.pathname + url.search, other.url), { ...other.headers, origin: other.url });
    return forward(request, url, { ...core()?.headers, origin: from });
  }

  async function serveWindow(request) {
    const url = new URL(request.url);
    const from = request.referrer ? new URL(request.referrer).origin : null;
    if (url.origin === coreOrigin()) {
      if (url.pathname.startsWith(WINDOW_PREFIX)) return windowFile(url);
      if (from !== coreOrigin()) return refused();
      if (request.method === 'POST' && url.pathname === '/api/run/shutdown' && shutdown) {
        shutdown.asked();
        const response = await toCore(request, url, from);
        if (!response.ok) shutdown.refused();
        return response;
      }
      return toCore(request, url, from);
    }
    // only a Core reached over https has this session answer https requests: the rest are keepRemoteOut's to judge
    if (url.protocol === 'https:') return net.fetch(request, { bypassCustomProtocolHandlers: true });
    if (url.origin !== petOrigin && url.origin !== await learnPetOrigin()) return refused();
    if (from === coreOrigin() || from === petOrigin) return forward(request, url, { origin: from });
    // the figure pack's sandboxed frame loads its files with no referrer: it gets those files and nothing else, sent as
    // the opaque origin it is so the pet server's own rule for it applies
    const frameFile = url.pathname === '/figure-frame' || /^\/(web|packs)\//.test(url.pathname);
    return !from && frameFile && (request.method === 'GET' || request.method === 'HEAD') ? forward(request, url, { origin: 'null' }) : refused();
  }

  /** Whether `url`, http or WebSocket, is on Core's own origin. */
  const onCore = (url) => { const origin = coreOrigin(); return !!origin && url.replace(/^ws/, 'http').startsWith(`${origin}/`); };

  const ses = session.fromPartition(SETTINGS_PARTITION);
  ses.protocol.handle('http', serveWindow);
  /** A Core behind https has its page on that scheme too. */
  const answerHttps = () => { if (coreOrigin()?.startsWith('https:') && !ses.protocol.isProtocolHandled('https')) ses.protocol.handle('https', serveWindow); };
  const images = steam ? [...MARKET_IMAGES, ...WORKSHOP_IMAGES] : MARKET_IMAGES;
  /** Requests of the session leave the machine only for Core, the release check and the images of the market and the Workshop. */
  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, answer) => {
    const shopImage = details.resourceType === 'image' && images.some((prefix) => details.url.startsWith(prefix));
    answer({ cancel: !(isLocal(details.url) || onCore(details.url) || details.url === RELEASE_CHECK || shopImage) });
  });
  /** The Core's WebSockets do not pass through serveWindow. */
  ses.webRequest.onBeforeSendHeaders({ urls: ['ws://*/*', 'wss://*/*'] }, (details, answer) => {
    answer({ requestHeaders: { ...details.requestHeaders, ...onCore(details.url) ? core()?.headers : {} } });
  });

  /**
   * Pages of the session stay on Core's console, and their frames on this machine; a link anywhere
   * else opens in the system browser.
   */
  function keepOnConsole(contents) {
    contents.setWindowOpenHandler(({ url }) => {
      if (onCore(url)) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon } };
      // Steam's own window and its page of the app, which the Workshop sends the person to (core/steam/workshop.ts)
      if (/^https?:/.test(url) || (steam && /^steam:\/\/(open\/main|store\/\d+)$/.test(url))) void shell.openExternal(url);
      return { action: 'deny' };
    });
    contents.on('will-navigate', (e, url) => {
      if (onCore(url)) return;
      e.preventDefault();
      if (/^https?:/.test(url)) void shell.openExternal(url);
    });
    // a frame (the pet's pages and what a figure pack loads in them) stays on this machine and off the Core's
    // own origin, whose pages would run with its rights
    contents.on('will-frame-navigate', (e) => {
      if (e.isMainFrame || /^about:(blank|srcdoc)$/.test(e.url)) return;
      if (isLocal(e.url) && !onCore(e.url)) return;
      e.preventDefault();
    });
    contents.on('did-create-window', (child) => keepOnConsole(child.webContents));
  }

  function loadingPage() {
    // with lang set, Chromium takes the system's Chinese, Japanese or Korean font for the language
    const html = `<!doctype html><html lang="${language()}"><meta charset="utf-8"><style>html,body{height:100%;margin:0;display:grid;place-items:center;background:#f4f5f4;color:#5c5c60;font:15px system-ui,-apple-system,"Segoe UI",sans-serif}@media(prefers-color-scheme:dark){html,body{background:#0e1113;color:#9aa0a6}}</style><body>${starting()}</body></html>`;
    return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
  }

  function open(route = '') {
    answerHttps();
    // a menu-bar app shows in the Dock only while it has a window to switch to
    if (MAC) void app.dock?.show();
    if (win) {
      if (win.isMinimized()) win.restore();
      bringForward(win);
      const url = pageUrl(route);
      if (url && route) win.loadURL(url);
      return;
    }
    const opened = win = new BrowserWindow({
      ...readSettingsSize(sizeFile, screen.getPrimaryDisplay().workAreaSize),
      title: 'Coopanion', icon, autoHideMenuBar: true, show: false,
      ...settingsChromeOptions(process.platform),
      backgroundColor: '#f4f5f4',
      webPreferences: { partition: SETTINGS_PARTITION, preload: join(__dirname, 'settings-preload.cjs'), contextIsolation: true, sandbox: true, spellcheck: false },
    });
    if (process.platform === 'win32' && appDetails) opened.setAppDetails(appDetails);
    opened.once('ready-to-show', () => bringForward(opened));
    opened.on('page-title-updated', (e) => e.preventDefault());
    keepOnConsole(opened.webContents);
    watchRenderer(opened.webContents, { name: '设置窗口', log });
    let closing = false;
    opened.on('close', () => {
      try { saveSettingsSize(sizeFile, opened.getNormalBounds()); }
      catch (err) { console.warn('[settings] could not save window size', err); }
      closing = true;
      const shown = shownRoute();
      if (shown) { lastRoute = shown; onClose?.(shown); }
    });
    opened.webContents.on('did-start-navigation', (_e, _url, _inPlace, isMainFrame) => {
      if (isMainFrame) preserveUnsavedReload = false;
    });
    // A page with unsaved edits (a leave guard, console/base/router.ts) refuses to unload: closing the window
    // then hides it with the edits kept, and the reload after a Core restart leaves the page as it is. Other
    // loads the app starts itself, and a quit, go ahead.
    opened.webContents.on('will-prevent-unload', (e) => {
      if (quitting) { e.preventDefault(); return; }
      if (preserveUnsavedReload && !closing) { preserveUnsavedReload = false; return; }
      if (!closing) { e.preventDefault(); return; }
      closing = false;
      opened.hide();
      if (MAC) app.dock?.hide();
    });
    opened.on('closed', () => {
      win = null;
      if (MAC && !quitting) app.dock?.hide();
    });
    opened.loadURL(pageUrl(route || lastRoute) ?? loadingPage());
  }

  // only the window's preload sends these, from its main frame
  ipcMain.on('settings:theme', (_e, theme) => { if (win) applySettingsTheme(win, theme); });
  ipcMain.on('settings:language', (e) => { e.returnValue = language(); });
  // start at login, shown in the window's 通用 section; null where it cannot be set
  ipcMain.on('settings:login-item', (e, on) => {
    if (!loginItem) { e.returnValue = null; return; }
    if (typeof on === 'boolean') { loginItem.set(on); return; }
    e.returnValue = loginItem.get();
  });
  ipcMain.on('settings:update', (e) => { e.returnValue = { auto: !!updates, step: updates?.step() ?? null }; });
  app.on('before-quit', () => { quitting = true; });

  return {
    open,
    panel,
    close() { win?.close(); },
    /** The updater's step changed. */
    sendUpdate() { win?.webContents.send('settings:update', updates?.step() ?? null); },
    /** The app language changed: the page loads again to show it. */
    languageChanged() { if (win && core()) win.webContents.reload(); },
    /**
     * Core is up (again): the window goes back to the page it showed (the World page it was restarted from).
     * At the same address that URL differs from the page's only in its hash, which loadURL would not reload.
     */
    coreReady() {
      answerHttps();
      if (!win) return;
      const next = pageUrl(shownRoute());
      if (win.webContents.getURL().split('#')[0] === next.split('#')[0]) {
        preserveUnsavedReload = true;
        win.webContents.reload();
      } else win.loadURL(next);
    },
  };
}

module.exports = { createSettingsWindow };
