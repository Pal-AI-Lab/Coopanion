/**
 * The desktop pet's process (`boot.ts --pet`): the desktop-pet World with what the app lends it, connected to the
 * Core over Cortico Link on this machine. The World runs once the Core has said to start it, and goes on, its window
 * with it, while the Core restarts: it connects again when the app says where the Core is.
 *
 * The parent (Electron main) sends `{ type: 'companion:core', core: { url, token } | null }` when the Core listens and when
 * it is gone, `companion:update` with the updater's step, `companion:click-through`, `companion:core-exit` with
 * the code or signal of a Core that exited unasked, and `companion:shutdown`. It gets `companion:pet-up` once this
 * process listens, and what the pet asks of the app (app/pet-host.cjs lists it).
 */
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isLanguage, type Language } from 'cortico/core/language.ts';
import { readTextFile } from 'cortico/core/util.ts';
import { extensionsDir, readInstalled } from 'cortico/extensions.ts';
import { runLinkBody, type LinkBody } from 'cortico/link/body.ts';
import { readLinkPackage } from 'cortico/link/package.ts';
import { LINK_PATH, type LinkLog } from 'cortico/link/protocol.ts';
import { webSocketLink } from 'cortico/link/transport-ws.ts';
import { deploymentRoot, repoRoot } from 'cortico/paths.ts';
import { nativePathPicker } from 'cortico/web/path-picker.ts';
import type { PathPickerOptions } from 'cortico/web/shared/path-picker.ts';
import { crashFields, desktopPetDefinition, publicExtensionName, startWindowEarly, type DesktopPetWorld, type FigureWorkshop, type PetApp, type ReportedCrash, type ReportedExtension, type UpdateStep } from 'cortico-world-coopanion';
import { isBuiltinPackage, PET_WORLD } from './builtin-list.ts';
import { DEPLOYMENT } from './seed.ts';

/** The program directory; crash reports name files relative to it. */
const APP_ROOT = fileURLToPath(new URL('../', import.meta.url));
const PACKAGE_DIR = join(APP_ROOT, 'node_modules', 'cortico-world-coopanion');
/** After an uncaught error, how long the World gets to stop. */
const FATAL_STOP_MS = 15_000;

type CoreAddress = { url: string; token: string | null };

/** Installed extensions as reported: a package from a registry by name, anything else as `private`. The app's built-in packages are not among them. */
function reportedExtensions(): ReportedExtension[] {
  const dir = extensionsDir(repoRoot());
  return readInstalled(dir).filter(({ name }) => !isBuiltinPackage(name)).map(({ name, spec }) => {
    const shown = publicExtensionName(name, spec);
    const file = join(dir, 'node_modules', ...name.split('/'), 'package.json');
    const pkg = existsSync(file) ? JSON.parse(readTextFile(file)) as { version?: string; cortico?: { kind?: string } } : {};
    return { name: shown, version: shown === 'private' ? null : pkg.version ?? null, kind: pkg.cortico?.kind ?? null };
  });
}

const exitOf = (code: unknown) => (Number.isInteger(code) ? { exitCode: code as number, signal: null } : { exitCode: null, signal: String(code).slice(0, 20) });

export async function main(): Promise<void> {
  const send = (msg: object): void => { process.send?.(msg); };
  const open = (path: string) => send({ type: 'companion:open', path });
  const deployDir = join(deploymentRoot(), DEPLOYMENT);
  // the pet's own files are kept there also when the Core is on another machine
  mkdirSync(deployDir, { recursive: true });
  const configFile = join(deployDir, 'config.json');
  // before the first start there is no config yet: the Core's process writes it with the system's language
  const config = existsSync(configFile) ? JSON.parse(readTextFile(configFile)) as {
    language?: unknown; paths?: { data?: string }; worlds?: Record<string, { enabled?: boolean; window?: { enabled?: boolean } } | undefined>;
  } : null;
  // the Core takes longer to start than this process does: meanwhile the window's own process gets ready
  const petConfig = config?.worlds?.[PET_WORLD];
  if (petConfig?.enabled !== false && petConfig?.window?.enabled !== false) startWindowEarly();
  const system = process.env.COOPANION_SYSTEM_LANGUAGE;
  const language: Language = config ? (isLanguage(config.language) ? config.language : 'zh') : isLanguage(system) ? system : 'zh';

  /** The World as last made; the one that runs is the last. */
  let pet: DesktopPetWorld | null = null;
  let updateStep: UpdateStep | null = null;
  let clickThrough = false;
  const crashes: ReportedCrash[] = [];
  // set by app/pet-host.cjs when this process replaces one that exited unasked
  const exited = process.env.COOPANION_PET_EXIT;
  delete process.env.COOPANION_PET_EXIT;
  if (exited) crashes.push({ where: 'pet-exit', ...exitOf(/^\d+$/.test(exited) ? Number(exited) : exited) });

  const app: PetApp = {
    version: process.env.COOPANION_VERSION ?? 'dev',
    notesDir: join(APP_ROOT, 'docs', 'releases'),
    stateDir: deployDir,
    language: () => language,
    open,
    hideSettings: () => send({ type: 'companion:hide' }),
    browse: (url) => send({ type: 'companion:browse', url }),
    quit: () => send({ type: 'companion:quit' }),
    onLanguage: (next) => send({ type: 'companion:language', language: next }),
    selfUpdate: process.env.COOPANION_SELF_UPDATE === '1',
    onAutoUpdate: (enabled) => send({ type: 'companion:auto-update', enabled }),
    installUpdate: () => send({ type: 'companion:update-install' }),
    showReleases: () => send({ type: 'companion:releases' }),
    autostart: () => process.env.COOPANION_AUTOSTART === '1',
    extensions: reportedExtensions,
    crashes: () => crashes.splice(0),
    // development runs point it at a local telemetry-server
    ...(process.env.COOPANION_TELEMETRY_URL ? { telemetryUrl: process.env.COOPANION_TELEMETRY_URL } : {}),
  };
  /** The module whose `createWorkshop()` gives the 创意工坊 page its Workshop (docs/STEAM.md); without one there is no such page. */
  const workshopModule = process.env.COOPANION_WORKSHOP_MODULE;
  const workshop = workshopModule
    ? ((await import(pathToFileURL(workshopModule).href)) as { createWorkshop(opts: { language(): Language; home: string }): FigureWorkshop | undefined })
      .createWorkshop({ language: () => pet?.coreLanguage() ?? language, home: deploymentRoot() })
    : undefined;
  const definition = desktopPetDefinition({
    app,
    workshop,
    onCreate: (world) => {
      pet = world;
      world.companion?.updateStep(updateStep);
      world.setClickThrough(clickThrough);
    },
    onDesktopChange: (shown) => send({ type: 'companion:pet-shown', shown }),
    onClickThroughChange: (on) => { clickThrough = on; send({ type: 'companion:click-through', on }); },
  });

  let core: CoreAddress | null = null;
  /** Ends the wait of a connection attempt made while there is no Core. */
  let coreFound: () => void = () => {};
  const files = readLinkPackage(PACKAGE_DIR);
  const link = webSocketLink({ url: () => core!.url.replace(/^http/, 'ws') + LINK_PATH });
  /** What the pet logs while the Core is away; else its lines are among the Core's. */
  const print = ({ level, area, msg, err }: LinkLog): void => {
    if (level !== 'trace' && level !== 'debug') console.log(`[${new Date().toISOString()}] ${level.toUpperCase()} ${area}: ${msg}${err ? ` ${err.stack ?? err.message}` : ''}`);
  };
  let stopping = false;
  const shutdown = (code: number, limitMs?: number): void => {
    if (stopping) return;
    stopping = true;
    if (limitMs) setTimeout(() => process.exit(code), limitMs).unref();
    body.stop().then(() => process.exit(code), (err: unknown) => { console.error(err); process.exit(1); });
  };
  const body: LinkBody = runLinkBody({
    definition,
    package: files.package, secrets: files.secrets, assets: files.assets, readFile: readTextFile,
    appWorld: true,
    connect: async () => {
      while (!core) await new Promise<void>((found) => { coreFound = found; });
      return link();
    },
    get token() { return core?.token ?? undefined; },
    coreUrl: () => core?.url ?? '',
    dirs: { botDir: deployDir, packageDir: PACKAGE_DIR, dataDir: resolve(deployDir, config?.paths?.data ?? 'data'), repoRoot: repoRoot() },
    pickPath: (options, shown) => nativePathPicker.pick(options as PathPickerOptions, shown),
    onOfflineLog: print,
    onState: (state, detail) => {
      if (state === 'online') { send({ type: 'companion:online' }); pet?.coreConnection(true); }
      else if (state === 'offline') pet?.coreConnection(false);
      else if (state === 'rejected') {
        // it does not try again by itself; the app starts this process again, and says so when that does not help
        console.error(`the Core refused the pet: ${detail?.message}`);
        send({ type: 'companion:refused', why: detail?.message });
        shutdown(1);
      }
    },
  });

  process.on('message', (msg: { type?: string; core?: CoreAddress | null; step?: UpdateStep | null; on?: boolean; code?: number | null; signal?: string | null } | null) => {
    switch (msg?.type) {
      case 'companion:core':
        core = msg.core ?? null;
        if (core) { coreFound(); body.retry(); }
        return;
      case 'companion:update': updateStep = msg.step ?? null; pet?.companion?.updateStep(updateStep); return;
      case 'companion:click-through': clickThrough = msg.on === true; pet?.setClickThrough(clickThrough); return;
      case 'companion:core-exit': crashes.push({ where: 'core-exit', ...exitOf(msg.code ?? msg.signal) }); return;
      case 'companion:shutdown': shutdown(0); return;
    }
  });
  process.on('disconnect', () => shutdown(0));
  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
  // a rejection that repeats on a timer would fill the event queue and push the other events out: each distinct one is reported once a run
  const reported = new Set<string>();
  const crash = (where: string, err: unknown) => {
    const found: ReportedCrash = { where, ...crashFields(err, APP_ROOT, [extensionsDir(repoRoot())]) };
    const key = JSON.stringify(found);
    if (reported.has(key)) return;
    reported.add(key);
    crashes.push(found);
  };
  process.on('uncaughtException', (err) => {
    console.error('uncaught exception, stopping', err);
    crash('pet', err);
    shutdown(1, FATAL_STOP_MS);
  });
  process.on('unhandledRejection', (reason) => {
    console.error('unhandled rejection', reason);
    crash('pet-rejection', reason);
  });
  send({ type: 'companion:pet-up' });
}
