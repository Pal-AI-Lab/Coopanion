/**
 * Entry of the app's Node processes (run with `--import tsx`). It registers the `cortico/*` resolver of the
 * staged Cortico copy before anything imports it, then:
 *
 * - without arguments it is the Core: it prepares the data directory (`prepare.ts`) and becomes Cortico's own launcher
 *   (`src/launcher.ts`) on the app's deployment, which runs the bot its `deployment.json` names. A built-in package
 *   that is not in place in the extensions directory is loaded from the app's own copy instead. While the active
 *   endpoint has no key, event delivery starts paused;
 * - with `--pet` it is the desktop pet (`pet.ts`), which connects to the Core;
 * - with `--hub` it is Cortico's Hub (`src/link/hub-cli.ts`, which gets the arguments after it), where the app uses a Core
 *   on another machine;
 * - with `--prepare` it only prepares the data directory, and exits with code 1 when a built-in extension
 *   package is not in place.
 *
 * Environment: `CORTICO_HOME` (deployments root) and `CORTICO_EXTENSIONS_DIR` (npm-installed
 * Worlds and providers, kept in the data directory so they survive app reinstalls and never write
 * into the program, which is read-only in a macOS .app) are set by the Electron main process.
 * `COOPANION_SYSTEM_PROXY=1`, also set by it when there are no proxy variables of the person's own,
 * has the process's requests ask it for the system proxy per host (`system-proxy.ts`).
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const APP = fileURLToPath(new URL('../', import.meta.url));
const CORTICO = process.env.CORTICO_COMPANION_ROOT ?? join(APP, 'build', 'cortico');
if (!existsSync(join(CORTICO, 'src', 'core'))) {
  // a source checkout before staging; the message goes to the process's log, read by whoever runs it from source
  console.error(`Cortico not found: ${CORTICO} (from source, run pnpm run build:cortico first)`);
  process.exit(2);
}
if (process.env.COOPANION_SYSTEM_PROXY === '1') {
  const { SystemProxy, askAppProcess, installSystemProxy } = await import('./system-proxy.ts');
  await installSystemProxy(new SystemProxy(askAppProcess()));
}
process.env.CORTICO_HOME ??= join(APP, 'build', 'home');
process.env.CORTICO_EXTENSIONS_DIR ??= join(APP, 'build', 'data', 'extensions');

await import(pathToFileURL(join(CORTICO, 'src', 'extensions', 'runtime.ts')).href);
/** Cortico's programs shut down on SIGTERM; before one listens for it there is nothing to shut down. */
function stopWithApp(): void {
  const stop = () => { if (!process.emit('SIGTERM')) process.exit(0); };
  process.on('message', (msg: { type?: string } | null) => { if (msg?.type === 'companion:shutdown') stop(); });
  process.on('disconnect', stop);
}
const hub = process.argv.indexOf('--hub');
if (process.argv.includes('--pet')) {
  const { main } = await import('./pet.ts');
  await main();
} else if (hub >= 0) {
  stopWithApp();
  const cli = join(CORTICO, 'src', 'link', 'hub-cli.ts');
  process.argv = [process.argv[0]!, cli, ...process.argv.slice(hub + 1)];
  await import(pathToFileURL(cli).href);
} else {
  const { keySet, prepare } = await import('./prepare.ts');
  const { BUILTIN_PACKAGES, MERGED_WORLD, PET_WORLD } = await import('./builtin-list.ts');
  const { DEPLOYMENT } = await import('./seed.ts');
  const inPlace = await prepare();
  const missing = BUILTIN_PACKAGES.filter(({ name }) => !inPlace.has(name));
  if (process.argv.includes('--prepare')) process.exit(missing.length ? 1 : 0);

  // the app's own updates are the ones that matter to the person; a Core whose main loop is gone is started again by the app
  process.env.CORTICO_RELEASE_CHECK ??= '0';
  process.env.CORTICO_EXIT_ON_LOOP_EXIT ??= '1';
  // without a key every model call fails: events are held until one is saved, which resumes the run
  process.env.CORTICO_START_PAUSED = keySet() ? '0' : '1';
  stopWithApp();

  const launcher = join(CORTICO, 'src', 'launcher.ts');
  process.argv = [
    process.argv[0]!, launcher, DEPLOYMENT,
    // the pet's own World connects under its id; no extension takes it, nor the id of a World whose section `seed` removes
    `--reserve-world=${PET_WORLD}`, `--reserve-world=${MERGED_WORLD}`,
    ...missing.map(({ name }) => `--extension=${join(APP, 'node_modules', name)}`),
  ];
  await import(pathToFileURL(launcher).href);
}
