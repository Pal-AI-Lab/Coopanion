/**
 * The settings window where no app ships the pet: an Electron process of its own, which src/settings-host.ts starts
 * when the window is asked for and which quits once the window is closed.
 *
 * Run as `electron settings-main.cjs --data=<dir> --page=<dir of the built page>`. Each message on its IPC channel says
 * where Core is, what a request to it carries and the app language, and may ask to show a route (`route`, '' for the one
 * it shows) or to put the window away (`hide`).
 *
 * The window stays when the World's process ends, which it does when Core restarts. The World started then has another
 * process of this file carry its message: the data directory is the profile and holds the single-instance lock, so that
 * one hands the message to the window already open and ends. `open` in that directory is there while a window is.
 */
const { app, BrowserWindow } = require('electron');
const { rmSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { createSettingsWindow } = require('./settings-window.cjs');

/** How often Core is asked whether it is there, and after how many asks in a row without an answer the window closes: three minutes, longer than a restart takes. */
const ASK_MS = 2000;
const ASKS = 90;

/** @typedef {{ core: { url: string, headers: Record<string, string> }, language: string, route?: string, hide?: true }} Message */

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`)).slice(name.length + 3);
const dir = arg('data'), page = arg('page');
app.setPath('userData', dir);
// the whale's preview draws with WebGL, which without a usable GPU needs SwiftShader; it renders this package's own pages only
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
app.setAppUserModelId('ai.pal.coopanion.pet');

const marker = join(dir, 'open');
/** The World's process ended before it said anything. */
const orphaned = () => app.exit(0);
process.once('disconnect', orphaned);
process.once('message', (first) => {
  process.off('disconnect', orphaned);
  if (!app.requestSingleInstanceLock(first)) { app.exit(0); return; }
  run(first);
});

/** To the World, while its process is there: a warning, or the route the window shows as it is closed. */
const say = (message) => { if (process.connected) process.send(message); };

/** @param {Message} first */
function run(first) {
  /** @type {Message} */
  let now = first;
  let settings = null;
  const shown = app.whenReady().then(() => {
    writeFileSync(marker, '');
    settings = createSettingsWindow({
      pageDir: page,
      icon: join(page, process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
      sizeFile: join(dir, 'settings-size.json'),
      core: () => now.core,
      language: () => now.language,
      starting: () => '',
      log: (warning) => say({ warning }),
      onClose: (route) => say({ route }),
    });
  });
  app.on('will-quit', () => rmSync(marker, { force: true }));
  app.on('window-all-closed', () => app.quit());

  /** @param {Message} next */
  const take = (next) => shown.then(() => {
    const before = now;
    now = next;
    if (next.core.url !== before.core.url) settings.coreReady();
    else if (next.language !== before.language) settings.languageChanged();
    if (next.hide) settings.close();
    if (next.route !== undefined) settings.open(next.route);
    // nothing to show: the marker was left by a window that ended without quitting
    if (!BrowserWindow.getAllWindows().length) app.quit();
  });
  void take(first);
  process.on('message', take);
  app.on('second-instance', (_e, _argv, _cwd, next) => void take(next));

  let unanswered = 0, uptime = 0;
  setInterval(async () => {
    const status = await fetch(`${now.core.url}/api/status`, { headers: now.core.headers, signal: AbortSignal.timeout(ASK_MS) })
      .then((res) => (res.ok ? res.json() : null)).catch(() => null);
    if (!status) {
      if (++unanswered >= ASKS) app.quit();
      return;
    }
    // Core started again: the page loads again at the route it shows
    if (status.uptimeSec < uptime) settings?.coreReady();
    uptime = status.uptimeSec;
    unanswered = 0;
  }, ASK_MS);
}
