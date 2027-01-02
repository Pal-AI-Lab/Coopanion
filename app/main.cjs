/**
 * Coopanion main process.
 *
 * Two modes share this executable:
 * - the app: tray icon, the settings window (Coopanion's own front end, `build/console`; the window itself is the
 *   pet package's `host/settings-window.cjs`), and two
 *   child processes, each started again when it exits on its own: the Core (`core-host.cjs`) and the desktop
 *   pet (`pet-host.cjs`), which connects to the Core and stays, with its window, while the Core restarts.
 *   A start shows the pet and the tray icon only; the settings window opens from the tray, the pet's menu, or when the
 *   introduction finds no pet to speak through. Closing the settings window ends its renderer, unless a page holds unsaved
 *   edits, which keeps it hidden; it opens again at the route it last showed. Starting the app again while it runs brings the pet back, or starts the
 *   process again that stopped retrying (`failed`);
 * - `--pet-host --pet-url=… --parent-pid=…`: the desktop pet's transparent window, started by
 *   the desktop-pet World through `CORTICO_DESKTOP_PET_HOST` with the app's own switches. It uses its own profile directory.
 *
 * With `--core=<address>` the app uses a Core on another machine instead of its own (`hub-host.cjs`): the first time with
 * `--pair=<code>`, a pairing code from that Core. It keeps what belongs to that under `remote/` in the data directory, so it
 * runs beside an app with its own Core, and neither updates itself nor starts at login.
 *
 * A build is for one channel, `coopanion.channel` in the app's package.json (scripts/pack.ts): `github`
 * (the default) updates itself from the GitHub releases; `steam` is installed and updated by Steam, does
 * not run the updater, and has the pet's process connect to Steam for the Workshop (core/steam/); `portable` is the
 * Windows zip, which runs from wherever it is unpacked, writes nothing outside its folder but its login item,
 * and is updated by hand.
 *
 * Every file the app writes lives under one data directory: on Windows `data\` beside the program when
 * packaged, or for the installed build the data an earlier start used when the program has none beside it
 * (`data-dir.cjs`, whose record in `%LOCALAPPDATA%\Coopanion` is the one file outside it); the uninstaller
 * leaves it. A portable folder copied whole is a second pet with its own data. The Steam build,
 * whose install directory Steam deletes on uninstall, uses `%APPDATA%\Coopanion`; on macOS
 * `~/Library/Application Support/Coopanion`, since the .app is not a place to write; on Linux
 * `~/.config/Coopanion` (an AppImage is mounted read-only, a deb installs under /opt); from
 * source `build/data`; or `CORTICO_COMPANION_DATA`. It holds `home/` (deployment, endpoint,
 * Memory), `extensions/` (Worlds and providers installed from npm), `logs/`, `tmp/` (the process
 * temp directory), `pnpm/` (store and caches for extension installs, in `%LOCALAPPDATA%\Coopanion` when the
 * volume holds no junctions), and the Chromium profiles.
 *
 * On macOS the app lives in the menu bar (the Info.plist sets LSUIElement): no Dock icon, except
 * while the settings window is open, so it can be reached with Command-Tab.
 *
 * Text follows the app language (`config.language`, tables in `i18n/`): the deployment config's at
 * start, the system's before the first start, then each one the pet reports (`companion:language`),
 * which rebuilds the tray menu and reloads the settings window. A new install's language is the
 * system's, handed to both processes as `COOPANION_SYSTEM_LANGUAGE`.
 */
const { app, crashReporter, Menu, Notification, Tray, dialog, nativeImage, session, shell } = require('electron');
const { spawn } = require('node:child_process');
const { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmdirSync, rmSync, symlinkSync, writeFileSync } = require('node:fs');
const { delimiter, dirname, join } = require('node:path');
const { dataDirIn, locateData, readRecord, samePath, writeRecord } = require('./data-dir.cjs');
const { readTextFile } = require('./read-text.cjs');
const { x11RestartCommand } = require('./x11-restart.cjs');

const MAC = process.platform === 'darwin';
const LINUX = process.platform === 'linux';
const WIN = process.platform === 'win32';
const x11Restart = x11RestartCommand({ platform: process.platform, picked: app.commandLine.getSwitchValue('ozone-platform'), argv: process.argv, execPath: process.execPath, env: process.env });
if (x11Restart) {
  spawn(x11Restart.file, x11Restart.args, { detached: true, stdio: 'inherit' }).unref();
  app.exit(0);
  return;
}
// Without a usable GPU (virtual machines, blocklisted drivers) Chromium no longer
// falls back to software WebGL on its own, and the whale figure draws with WebGL: allow SwiftShader. It
// only renders the app's own pages.
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
const APP_ROOT = app.getAppPath();
const ICONS = join(__dirname, 'icons');
/** Window icon: on Windows the .ico, so the taskbar picks the size it draws instead of scaling a 512 px PNG. */
const WINDOW_ICON = join(ICONS, process.platform === 'win32' ? 'icon.ico' : 'icon.png');
/**
 * The AppUserModelID, by which Windows groups taskbar buttons and picks their icon: electron-builder.yml's appId for
 * a packaged build, an id of its own for a run from source, which would otherwise lend the installed app electron.exe's icon.
 */
const APP_ID = app.isPackaged ? 'ai.pal.coopanion' : 'ai.pal.coopanion.dev';
/** The build's channel and, for `steam`, its Steam app id (see the module header). */
const BUILD = JSON.parse(readTextFile(join(APP_ROOT, 'package.json'))).coopanion ?? {};
const STEAM = BUILD.channel === 'steam';
const PORTABLE = BUILD.channel === 'portable';
const PET_HOST = process.argv.includes('--pet-host');
/** The Windows installed build, whose data directory data-dir.cjs finds from the program's directory. */
const WINDOWS_INSTALL = app.isPackaged && WIN && !STEAM && !PORTABLE;
const INSTALLED = WINDOWS_INSTALL && !process.env.CORTICO_COMPANION_DATA;
const PROGRAM_DIR = dirname(process.execPath);
const BESIDE = join(PROGRAM_DIR, 'data');
const DATA_RECORD = process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Coopanion', 'data-location.json') : null;
const located = INSTALLED && DATA_RECORD ? locateData({ programDir: PROGRAM_DIR, record: readRecord(DATA_RECORD) }) : null;
const argument = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3).trim() ?? '';
/** The Core on another machine the app uses, as given; empty for its own. */
const REMOTE = argument('core');
const DATA_ROOT = process.env.CORTICO_COMPANION_DATA
  || (!app.isPackaged ? join(APP_ROOT, 'build', 'data')
    : MAC || LINUX || STEAM ? join(app.getPath('appData'), 'Coopanion') : located?.use ?? BESIDE);

const DATA = REMOTE ? join(DATA_ROOT, 'remote') : DATA_ROOT;
// the settings window's page has that Core's address, and what a browser keeps for local or encrypted pages (the clipboard) works there too
if (REMOTE && !/^https:/i.test(REMOTE)) app.commandLine.appendSwitch('unsafely-treat-insecure-origin-as-secure', `http://${REMOTE.replace(/^http:\/\//i, '').replace(/\/+$/, '')}`);

if (WINDOWS_INSTALL && process.argv.includes('--quit-for-installer')) {
  app.setPath('userData', DATA);
  app.requestSingleInstanceLock({ installerQuit: PROGRAM_DIR });
  app.exit(0);
  return;
}

/**
 * Asks which data to use when none is beside the program (data-dir.cjs) and binds the record to this program
 * directory with the answer. True when the app starts again to use it, false when it quits.
 * @param {{ ask: 'inherit' | 'missing', record: import('./data-dir.cjs').DataRecord }} question
 */
function askDataLocation({ ask, record }) {
  const { configuredLanguage, systemLanguage, textOf } = require('./i18n/index.cjs');
  const language = configuredLanguage(join(record.data, 'home')) ?? systemLanguage(app);
  const t = textOf(language);
  const when = new Date(record.startedAt).toLocaleString(language);
  const box = (options) => dialog.showMessageBoxSync({ title: 'Coopanion', noLink: true, defaultId: 0, ...options });
  const bind = (data) => {
    writeRecord(DATA_RECORD, { data, program: PROGRAM_DIR, startedAt: record.startedAt });
    return true;
  };
  const startNew = () => {
    mkdirSync(BESIDE, { recursive: true });
    return bind(BESIDE);
  };
  if (ask === 'inherit') {
    const answer = box({ type: 'question', message: t.dataFoundMessage, detail: t.dataFoundDetail(record.data, when, PROGRAM_DIR), buttons: [t.dataInherit, t.dataNew], cancelId: 0 });
    return answer === 0 ? bind(record.data) : startNew();
  }
  for (;;) {
    const answer = box({ type: 'warning', message: t.dataMissingMessage, detail: t.dataMissingDetail(record.data, when, BESIDE), buttons: [t.dataRetry, t.dataChoose, t.dataNew, t.dataQuit], cancelId: 3 });
    if (answer === 0 && existsSync(join(record.data, 'home'))) return bind(record.data);
    if (answer === 1) {
      const folder = dialog.showOpenDialogSync({ title: t.dataChooseTitle, defaultPath: dirname(record.data), properties: ['openDirectory'] })?.[0];
      const data = folder && dataDirIn(folder);
      if (data) return bind(data);
      if (folder) box({ type: 'warning', message: t.dataChooseInvalid(folder) });
    }
    if (answer === 2) return startNew();
    if (answer === 3) return false;
  }
}
if (located?.ask && !PET_HOST) {
  // Chromium's own files for these dialogs go to the temp directory
  app.setPath('userData', join(app.getPath('temp'), 'Coopanion'));
  app.whenReady().then(() => {
    if (askDataLocation(located)) app.relaunch();
    app.exit(0);
  }).catch((err) => {
    dialog.showErrorBox('Coopanion', String(err?.message ?? err));
    app.exit(1);
  });
  return;
}

/**
 * data\ beside the program cannot be written when the program sits in a directory that needs administrator
 * rights, such as Program Files. The app then shows why and quits before anything is created under DATA; the
 * probe goes into DATA, or into the install directory while DATA does not exist yet.
 */
function dataWritable() {
  const probe = join(existsSync(DATA) ? DATA : dirname(DATA), `.write-test-${process.pid}`);
  try {
    writeFileSync(probe, '');
    rmSync(probe);
    return true;
  } catch {
    return false;
  }
}
if (INSTALLED && !dataWritable()) {
  // Chromium's own files for this one dialog go to the temp directory
  app.setPath('userData', join(app.getPath('temp'), 'Coopanion'));
  app.whenReady().then(() => {
    const { configuredLanguage, systemLanguage, textOf } = require('./i18n/index.cjs');
    const t = textOf(configuredLanguage(join(DATA, 'home')) ?? systemLanguage(app));
    const suggested = join(process.env.LOCALAPPDATA ?? app.getPath('home'), 'Programs', 'Coopanion');
    dialog.showErrorBox('Coopanion', t.dataNotWritable(DATA, suggested));
    app.exit(1);
  });
  return;
}

/**
 * An install made through the installer's pages sits in %LOCALAPPDATA%\Programs\Coopanion: the per-user
 * install mode (installer/nsis.nsh's customInstallMode) sets that after its customInit ran. Updates of 0.1.14 to
 * 0.1.16, which install silently and so keep customInit's choice, put the program in %USERPROFILE%\Coopanion and
 * left data\ in the old place. The first start in the new place takes that data\ back. When the app has run here since, this data\ may
 * be the one in use, so a dialog asks first (askRestoreStranded); taking the old one back then happens on the
 * next start, before anything here is open, and keeps this one beside it as data-replaced-<time>.
 */
const STRANDED_DIR = process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Programs', 'Coopanion') : null;
const STRANDED_DATA = STRANDED_DIR && join(STRANDED_DIR, 'data');
/** The answer to that dialog: `restore` or `keep`. */
const STRANDED_CHOICE = join(DATA, 'stranded-data-choice');

/** Returns true when the dialog has to ask. */
function restoreStrandedData() {
  if (!STRANDED_DATA || STRANDED_DATA.toLowerCase() === DATA.toLowerCase()) return false;
  // an install still living there is its own install, not a leftover
  if (!existsSync(join(STRANDED_DATA, 'home')) || existsSync(join(STRANDED_DIR, 'Coopanion.exe'))) return false;
  const choice = existsSync(STRANDED_CHOICE) ? readTextFile(STRANDED_CHOICE) : '';
  if (choice === 'keep') return false;
  if (choice !== 'restore' && existsSync(join(DATA, 'home'))) return true;
  rmSync(STRANDED_CHOICE, { force: true });
  const aside = `${DATA}-replaced-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  let line;
  try {
    if (existsSync(DATA)) renameSync(DATA, aside);
    renameSync(STRANDED_DATA, DATA);
    line = `restored ${STRANDED_DATA}${existsSync(aside) ? `, the data here kept as ${aside}` : ''}`;
    try { rmdirSync(STRANDED_DIR); } catch { /* not empty: something else was put there */ }
  } catch (err) {
    if (existsSync(aside) && !existsSync(DATA)) renameSync(aside, DATA);
    line = `could not restore ${STRANDED_DATA}: ${err?.message ?? err}`;
  }
  mkdirSync(join(DATA, 'logs'), { recursive: true });
  appendFileSync(join(DATA, 'logs', 'data-restore.log'), `${new Date().toISOString()} ${line}\n`);
  return false;
}
const askStranded = INSTALLED && !PET_HOST && DATA === BESIDE && restoreStrandedData();

// before anything asks Electron for a path: the single-instance lock and the profile live in userData
app.setPath('userData', DATA);
app.setPath('crashDumps', join(DATA, 'Crashpad'));
// Chromium writes a dump for a process that dies only once the reporter is started; nothing is uploaded
crashReporter.start({ uploadToServer: false });
process.env.TEMP = process.env.TMP = process.env.TMPDIR = join(DATA, 'tmp');
mkdirSync(process.env.TEMP, { recursive: true });

/* ---------- pet window mode ---------- */
if (PET_HOST) {
  app.setPath('userData', join(app.getPath('userData'), 'pet-window'));
  if (MAC) app.dock?.hide();
  const { runPetHost } = require(require.resolve('cortico-world-coopanion/host/electron-main.cjs'));
  runPetHost({ url: argument('pet-url'), parentPid: Number(argument('parent-pid')) || 0, tray: false });
  return;
}

/* ---------- app mode ---------- */
if (!app.requestSingleInstanceLock()) {
  app.quit();
  return;
}
if (located && !REMOTE) {
  try {
    writeRecord(DATA_RECORD, { data: DATA, program: PROGRAM_DIR, startedAt: new Date().toISOString() });
  } catch { /* the app runs without the record; a later move of the program then finds no data to offer */ }
}

const { CoreHost } = require('./core-host.cjs');
const { HubHost } = require('./hub-host.cjs');
const { PetHost } = require('./pet-host.cjs');
const { configuredLanguage, systemLanguage, textOf } = require('./i18n/index.cjs');
const { RELEASES_URL, canUpdate, relinkAutostart, startUpdater } = require('./updater.cjs');
const { takeInstallerFailure } = require('./installer-events.cjs');
const { workshopContentDir } = require('./steam.cjs');
const { createSettingsWindow } = require(require.resolve('cortico-world-coopanion/host/settings-window.cjs'));
/** Steam updates its build, and the portable one is updated by hand: only the others run the updater, and not beside a remote Core. */
const SELF_UPDATE = !STEAM && !PORTABLE && !REMOTE && canUpdate();

const userData = app.getPath('userData');
const shimDir = join(__dirname, 'shims');
/** MinGit's command directory in the Windows build (scripts/pack.ts). */
const MINGIT = join(APP_ROOT, 'mingit', 'cmd');
/** The pet window's command: it gets the switches the app was started with, so a Chromium switch on the shortcut reaches it too. */
const petHost = [process.execPath, ...app.isPackaged ? [] : [APP_ROOT], ...process.argv.slice(app.isPackaged ? 1 : 2).filter((a) => a.startsWith('--') && !a.startsWith('--pair=')), '--pet-host'];

/**
 * Whether the data directory's volume holds junctions; FAT, exFAT and most network shares do not. pnpm registers each
 * project it installs into with a link in its store, so on such a volume the store and caches live in
 * `%LOCALAPPDATA%\Coopanion\pnpm` and node_modules hold the packages themselves.
 */
function dataHoldsLinks() {
  if (process.platform !== 'win32') return true;
  const probe = join(DATA, 'tmp', `link-probe-${process.pid}`);
  try {
    symlinkSync(DATA, probe, 'junction');
  } catch {
    return false;
  }
  rmdirSync(probe);
  return true;
}
const LINKS = dataHoldsLinks();
const PNPM_DIR = LINKS ? join(DATA, 'pnpm') : join(process.env.LOCALAPPDATA ?? app.getPath('temp'), 'Coopanion', 'pnpm');

/** Both processes start with the same environment. */
const childOptions = {
  appRoot: APP_ROOT,
  logDir: join(userData, 'logs'),
  // the default session follows the operating system's proxy settings, PAC scripts included
  resolveProxy: (url) => session.defaultSession.resolveProxy(url),
  env: {
    ...process.env,
    CORTICO_HOME: join(userData, 'home'),
    CORTICO_EXTENSIONS_DIR: REMOTE ? join(userData, 'hub', 'extensions') : join(userData, 'extensions'),
    CORTICO_SUPERVISED: '1',
    CORTICO_DESKTOP_PET_HOST: JSON.stringify(petHost),
    // pnpm keeps its store and caches in LOCALAPPDATA unless told otherwise; pnpm 11 reads the pnpm_config_ prefix
    pnpm_config_store_dir: join(PNPM_DIR, 'store'),
    pnpm_config_cache_dir: join(PNPM_DIR, 'cache'),
    pnpm_config_state_dir: join(PNPM_DIR, 'state'),
    // a portable folder is copied whole, which turns pnpm's links (absolute junctions on Windows) into plain folders an
    // extension no longer finds its dependencies through; hoisted node_modules hold the packages themselves
    ...PORTABLE || !LINKS ? { pnpm_config_node_linker: 'hoisted' } : {},
    // extension installs call `corepack pnpm`, and the build scripts pnpm runs call `node`; the shims (.cmd on Windows) run
    // the bundled pnpm and those scripts on this runtime.
    // The Windows build carries MinGit (scripts/pack.ts), ahead of any other git, for the history of Coo's workspace
    PATH: [shimDir, ...existsSync(MINGIT) ? [MINGIT] : [], process.env.PATH ?? ''].join(delimiter),
    CORTICO_NODE_EXE: process.execPath,
    CORTICO_PNPM_CJS: join(APP_ROOT, 'node_modules', 'pnpm', 'bin', 'pnpm.cjs'),
    // tags the workspace's snapshot (the bot package), and goes with the usage statistics
    COOPANION_VERSION: app.getVersion(),
    COOPANION_SELF_UPDATE: SELF_UPDATE ? '1' : '0',
  },
};
/** The Core this app runs, or the Hub in its place that connects to the one at REMOTE. */
const core = REMOTE
  ? new HubHost(childOptions, { dir: join(userData, 'hub'), core: REMOTE, code: argument('pair'), version: app.getVersion(), language: () => language, text: () => T() })
  : new CoreHost(childOptions);
const pet = new PetHost(childOptions);

/** The settings window (its module in the pet's package), made once the app is ready. */
let settings = null;
let tray = null;
let quitting = false;
let quittingForInstaller = false;
/** The quit was asked for from the pet's update bubble: the updated app starts once installed. */
let restartAfterUpdate = false;
let updater = null;
/** The updater's last step; the pet says it in its bubble. */
let updateStep = null;
/** The app language, set once the app is ready (see the module header). */
let language = 'en';
const T = () => textOf(language);

/** Calls a panel method of a World page through the WebUI API. */
const panel = (...call) => settings.panel(...call);

async function showPet() {
  await panel('world:desktop-pet', 'pet', 'closeWindow');
  await panel('world:desktop-pet', 'pet', 'openWindow');
}

/** Brings the pet back unless its page is on screen already (reopening it would make it blink). */
async function ensurePet() {
  const state = await panel('world:desktop-pet', 'pet', 'state').catch(() => null);
  if (!state?.connected) await showPet();
}

/**
 * Start at login. Electron's login items cover Windows and macOS; on Linux it is an XDG autostart entry
 * (~/.config/autostart/coopanion.desktop) that runs the AppImage, or the installed executable. An update gives the
 * AppImage another file name: the entry is pointed at the new file when the update installs, and at the running AppImage
 * when it starts and the entry names a file that is gone (`relinkAutostart`).
 * Windows reads `openAtLogin` back only for the value named after the app's id and with the same arguments;
 * the portable build names its value after its folder, so each copy has its own, and reads it from `launchItems`.
 */
const AUTOSTART = join(app.getPath('home'), '.config', 'autostart', 'coopanion.desktop');
const LOGIN_ARGS = ['--background'];
const LOGIN_NAME = PORTABLE ? `Coopanion ${PROGRAM_DIR}` : undefined;
const loginItem = {
  get: () => (LINUX ? existsSync(AUTOSTART)
    : LOGIN_NAME ? app.getLoginItemSettings().launchItems.some((item) => item.name === LOGIN_NAME)
      : app.getLoginItemSettings({ args: LOGIN_ARGS }).openAtLogin),
  set(on) {
    if (!LINUX) { app.setLoginItemSettings({ openAtLogin: on, args: LOGIN_ARGS, ...LOGIN_NAME ? { name: LOGIN_NAME } : {} }); return; }
    if (!on) { rmSync(AUTOSTART, { force: true }); return; }
    const exe = process.env.APPIMAGE || process.execPath;
    mkdirSync(dirname(AUTOSTART), { recursive: true });
    writeFileSync(AUTOSTART, `[Desktop Entry]\nType=Application\nName=Coopanion\nExec="${exe}" --background\nX-GNOME-Autostart-enabled=true\n`);
  },
};

/** The usage statistics report whether the app starts at login; the pet's process reads it when it (re)starts. */
function noteAutostart() {
  childOptions.env.COOPANION_AUTOSTART = app.isPackaged && loginItem.get() ? '1' : '0';
}

/**
 * The tray's "click through": every click passes through the pet, which still shows, walks and talks
 * (for a game under it). The pet's own button sets it too, and the pet says so on `click-through`.
 * It lasts for this run of the app, a restarted pet included.
 */
let clickThrough = false;
function setClickThrough(on) {
  clickThrough = on;
  refreshTray();
  pet.tell({ type: 'companion:click-through', on });
}

/** Whether the pet is on the desktop, as last read; the tray's show/hide entry follows it. */
let petOnDesktop = true;
async function readPetOnDesktop() {
  if (core.state !== 'running') return petOnDesktop;
  const state = await panel('world:desktop-pet', 'pet', 'state').catch(() => null);
  if (state) petOnDesktop = state.onDesktop === true;
  return petOnDesktop;
}
/** Shows or hides the pet by what it says now: it may have been hidden from its own menu or the settings window. The entry changes on `pet-shown`. */
async function togglePet() {
  if (await readPetOnDesktop()) await panel('world:desktop-pet', 'pet', 'hideWindow');
  else await showPet();
}

// the pet says when its window comes onto the desktop or leaves it, from wherever (its menu, the settings
// window, the tray): the show/hide entry follows, which matters on Linux, where the menu is set beforehand
pet.on('pet-shown', (shown) => { petOnDesktop = shown; refreshTray(); });
pet.on('click-through', (on) => { if (on !== clickThrough) setClickThrough(on); });

function trayItems() {
  const t = T(), running = core.state === 'running';
  return [
    { label: t.trayOpenSettings, click: () => settings.open() },
    { label: petOnDesktop ? t.trayHidePet : t.trayShowPet, enabled: running, click: () => void togglePet().catch(() => { /* Core went away meanwhile */ }) },
    { label: clickThrough ? t.trayClickThroughOff : t.trayClickThroughOn, enabled: running, click: () => setClickThrough(!clickThrough) },
    { type: 'separator' },
    { label: t.trayRestart, click: () => void restartAll() },
    { label: t.trayQuit, click: () => app.quit() },
  ];
}

/** Both processes stop, the pet first (it hands the Core its position), and start again. */
async function restartAll() {
  await pet.stop();
  await core.restart();
  pet.stopping = false;
  await pet.start();
}

/**
 * Windows and macOS pop the native menu on a click, after reading whether the pet shows; Linux keeps a
 * native menu set beforehand, rebuilt on every change.
 */
async function popupTray() {
  await readPetOnDesktop();
  if (!tray) return;
  tray.popUpContextMenu(Menu.buildFromTemplate(trayItems()));
}

function refreshTray() {
  if (!tray) return;
  tray.setToolTip(clickThrough ? T().trayClickThroughTip : REMOTE ? `Coopanion (${REMOTE})` : 'Coopanion');
  if (LINUX) tray.setContextMenu(Menu.buildFromTemplate(trayItems()));
}

/** A language the pet reports: the tray menu is rebuilt, and the settings window reloads to show the console in it. */
function followLanguage(next) {
  if (typeof next !== 'string' || next === language) return;
  language = next;
  refreshTray();
  settings.languageChanged();
}

function buildTray() {
  // macOS: a black template image the menu bar tints to its own color
  const name = MAC ? 'trayTemplate' : 'tray';
  const icon = nativeImage.createFromPath(join(ICONS, `${name}.png`));
  icon.addRepresentation({ scaleFactor: 2, buffer: nativeImage.createFromPath(join(ICONS, `${name}@2x.png`)).toPNG() });
  if (MAC) icon.setTemplateImage(true);
  tray = new Tray(icon);
  refreshTray();
  core.on('state', () => { if (LINUX) void readPetOnDesktop().then(refreshTray); else refreshTray(); });
  // on macOS a click opens the menu, as every menu-bar icon does
  if (MAC) tray.on('click', () => void popupTray());
  else tray.on('click', () => settings.open());
  if (WIN) tray.on('right-click', () => void popupTray());
}

core.on('ready', () => {
  pet.tell({ type: 'companion:core', core: core.address });
  settings.coreReady();
});
core.on('state', (state) => { if (state !== 'running') pet.tell({ type: 'companion:core', core: null }); });
core.on('exit', (code, signal) => pet.send({ type: 'companion:core-exit', code, signal }));
if (REMOTE) {
  const giveUp = (why) => {
    if (quitting) return;
    dialog.showErrorBox('Coopanion', why);
    app.quit();
  };
  core.on('refused', giveUp);
  // the pairing was removed over there, or the two speak different versions of Cortico Link: starting the pet again changes nothing
  pet.on('refused', (why) => giveUp(T().remoteRefused(REMOTE, why)));
  pet.on('online', () => void core.noteOnline());
  core.on('core-restarted', () => settings.coreReady());
}
pet.on('language', followLanguage);
// The saved preference reaches the main process before the first update check.
pet.on('auto-update', (enabled) => {
  if (!SELF_UPDATE) return;
  if (updater) { updater.setEnabled(enabled); return; }
  updater = startUpdater({
    logDir: join(userData, 'logs'),
    enabled,
    autostart: AUTOSTART,
    tell: (step) => {
      updateStep = step;
      pet.tell({ type: 'companion:update', step });
      settings.sendUpdate();
    },
  });
});
// Stop both processes and remove the tray icon before the installer takes over.
pet.on('update-install', () => {
  if (!updater?.hasUpdate()) return;
  restartAfterUpdate = true;
  app.quit();
});
pet.on('releases', () => void shell.openExternal(RELEASES_URL));
// the ChatGPT sign-in page the introduction sends to the system browser; no other address is opened
pet.on('browse', (url) => { if (url.startsWith('https://auth.openai.com/')) void shell.openExternal(url); });
/** Says why a process exited on its own, in `text`'s words for a restart and for giving up. */
const tellExit = (text) => (state, exit) => {
  if (!exit) return;
  const { failed, restarting } = text(T());
  const detail = exit.kind === 'locked' ? T().coreLocked(exit.pid, exit.file)
    : exit.kind === 'ports-busy' ? T().corePortsBusy(exit.from, exit.to)
      : exit.kind === 'incomplete' ? T().coreIncomplete(RELEASES_URL, exit.logFile)
        : exit.kind === 'failed' ? failed(exit.times, exit.code, exit.logFile) : restarting(exit.code);
  if (Notification.isSupported()) new Notification({ title: 'Coopanion', body: detail, icon: WINDOW_ICON }).show();
  if (state === 'failed') dialog.showErrorBox('Coopanion', detail);
};
core.on('state', tellExit((t) => ({ failed: t.coreFailed, restarting: t.coreRestarting })));
pet.on('state', (state, exit) => {
  // both processes run the same files: when those are missing, the Core has said so
  if (exit?.kind !== 'incomplete') tellExit((t) => ({ failed: t.petFailed, restarting: t.petRestarting }))(state, exit);
});

pet.on('open', (path) => settings.open(path));
// the introduction runs again on the desktop, where Coo is
pet.on('hide', () => settings.close());
pet.on('quit', () => app.quit());
const bringBack = () => {
  if (pet.state === 'failed') void pet.start();
  if (core.state === 'failed') void core.start();
  else if (core.state === 'running') ensurePet().catch(() => { /* Core went away meanwhile */ });
};
app.on('second-instance', (_event, _argv, _cwd, data) => {
  if (WINDOWS_INSTALL && typeof data?.installerQuit === 'string') {
    if (samePath(PROGRAM_DIR, data.installerQuit)) {
      quittingForInstaller = true;
      if (!quitting) app.quit();
    }
    return;
  }
  bringBack();
});
// macOS: opening the app again while it runs
app.on('activate', bringBack);
app.on('window-all-closed', () => { /* stays in the tray */ });
app.on('before-quit', (e) => {
  if (quitting) return;
  quitting = true;
  e.preventDefault();
  tray?.destroy();
  tray = null;
  // the pet first: it hands the Core its position and its last report's figures
  void pet.stop().then(() => core.stop()).finally(() => {
    // a downloaded update installs now; its quit comes back here with quitting set and goes through
    if (!quittingForInstaller && updater?.installOnQuit(restartAfterUpdate)) setTimeout(() => app.exit(0), 10_000);
    else app.exit(0);
  });
});

/** Asks whether to take back the data\ an update left behind; true when the app restarts to do it. */
function askRestoreStranded() {
  const response = dialog.showMessageBoxSync({
    type: 'question',
    title: 'Coopanion',
    message: T().strandedMessage,
    detail: T().strandedDetail(STRANDED_DATA, dirname(DATA)),
    buttons: [T().strandedRestore, T().strandedKeep],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });
  writeFileSync(STRANDED_CHOICE, response === 0 ? 'restore' : 'keep');
  if (response !== 0) return false;
  app.relaunch();
  app.exit(0);
  return true;
}

app.whenReady().then(() => {
  settings = createSettingsWindow({
    pageDir: join(APP_ROOT, 'build', 'console'),
    icon: WINDOW_ICON,
    sizeFile: join(userData, 'settings-size.json'),
    core: () => core.address && { url: core.address.url, headers: core.address.token ? { authorization: `Bearer ${core.address.token}` } : {} },
    // both machines' extensions: a World that supports Cortico Link goes on this one
    ...REMOTE ? { reroute: (path) => (/^\/api\/extensions(\/|$)/.test(path) ? core.control : null) } : {},
    language: () => language,
    starting: () => T().starting,
    log: (line) => core.warn(line),
    steam: STEAM,
    loginItem: app.isPackaged && !REMOTE ? { get: () => loginItem.get(), set: (on) => { loginItem.set(on); noteAutostart(); } } : null,
    updates: SELF_UPDATE ? { step: () => updateStep && { phase: updateStep.phase, version: updateStep.version } } : null,
    // the taskbar button takes its icon and relaunch target from the running program, not from a pinned
    // shortcut to the same app id whose program has moved (a reinstall elsewhere, a new portable folder)
    ...app.isPackaged ? { appDetails: { appId: APP_ID, appIconPath: process.execPath, appIconIndex: 0, relaunchCommand: `"${process.execPath}"`, relaunchDisplayName: 'Coopanion' } } : {},
    // a shutdown the console asked for is not a crash; a request Core refused leaves it running, and a later exit is a crash again
    shutdown: { asked: () => core.expectStop(), refused: () => core.forgetStop() },
  });
  app.setAppUserModelId(APP_ID);
  const system = systemLanguage(app);
  childOptions.env.COOPANION_SYSTEM_LANGUAGE = system;
  language = configuredLanguage(join(userData, 'home')) ?? system;
  if (askStranded && askRestoreStranded()) return;
  if (WINDOWS_INSTALL) {
    const failure = takeInstallerFailure(PROGRAM_DIR);
    if (failure) void dialog.showMessageBox({
      type: 'warning', title: 'Coopanion', message: T().installUpdateFailed(failure.version), detail: failure.logFile,
    });
  }
  // the pet's process holds the connection to Steam (core/steam/workshop.ts)
  if (STEAM) Object.assign(childOptions.env, {
    COOPANION_CHANNEL: 'steam',
    COOPANION_STEAM_APP_ID: String(BUILD.steamAppId),
    COOPANION_WORKSHOP_MODULE: join(APP_ROOT, 'core', 'steam', 'workshop.ts'),
    COOPANION_WORKSHOP_CONTENT: workshopContentDir(BUILD.steamAppId, process.execPath, process.platform),
  });
  buildTray();
  noteAutostart();
  void core.start();
  void pet.start();
  if (app.isPackaged && process.env.APPIMAGE) relinkAutostart(AUTOSTART, process.env.APPIMAGE);
});
