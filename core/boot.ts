/**
 * Entry of the Core child process (run with `--import tsx`). Registers the `cortico/*` resolver
 * of the staged Cortico copy before anything imports it, prepares the data directory (`prepare.ts`), then
 * starts `companion.ts`. With `--prepare` it stops after the preparation, with exit code 1 when a built-in
 * extension package is not in place.
 *
 * Environment: `CORTICO_HOME` (deployments root) and `CORTICO_EXTENSIONS_DIR` (npm-installed
 * Worlds and providers, kept in the data directory so they survive app reinstalls and never write
 * into the program, which is read-only in a macOS .app) are set by the Electron main process.
 * `COOPANION_SYSTEM_PROXY=1`, also set by it when there are no proxy variables of the person's own,
 * has the Core's requests ask it for the system proxy per host (`system-proxy.ts`).
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const APP = fileURLToPath(new URL('../', import.meta.url));
const CORTICO = process.env.CORTICO_COMPANION_ROOT ?? join(APP, 'build', 'cortico');
if (!existsSync(join(CORTICO, 'src', 'core'))) {
  // a source checkout before staging; the message goes to the Core's log, read by whoever runs it from source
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
const { prepare } = await import('./prepare.ts');
const inPlace = await prepare();
if (process.argv.includes('--prepare')) {
  const { BUILTIN_PACKAGES } = await import('./builtin-list.ts');
  process.exit(BUILTIN_PACKAGES.every(({ name }) => inPlace.has(name)) ? 0 : 1);
}
const { main } = await import('./companion.ts');
await main(inPlace);
