/**
 * What the app does in the data directory before the Core is assembled: the first-run files and the
 * migrations of an older version's (`seed.ts`), the built-in extension packages in the extensions directory
 * (`builtin-packages.ts`), and the ChatGPT accounts an older version kept elsewhere. After it the deployment is one
 * Cortico's own launcher starts by its `deployment.json`, given that Coo's bot package is in place.
 *
 * `boot.ts` runs it before the launcher, and alone with `--prepare`. It takes everything from the
 * environment `boot.ts` describes and depends on nothing of the running Core.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isLanguage } from 'cortico/core/language.ts';
import { secretReader } from 'cortico/core/secrets.ts';
import { readTextFile } from 'cortico/core/util.ts';
import { extensionsDir } from 'cortico/extensions.ts';
import { deploymentRoot, providersRoot, repoRoot } from 'cortico/paths.ts';
import COO, { CHATGPT, moveChatGPTAccounts, signedIn, vendorOf } from 'cortico-provider-coo';
import { installBuiltinPackages } from './builtin-packages.ts';
import { DEPLOYMENT, seed } from './seed.ts';

const APP_ROOT = fileURLToPath(new URL('../', import.meta.url));

/** Prepares the data directory; returns the built-in packages that are in place in the extensions directory. */
export async function prepare(): Promise<Set<string>> {
  // the system's language, as the Electron main process read it; Chinese when it runs without it
  const system = process.env.COOPANION_SYSTEM_LANGUAGE;
  seed(deploymentRoot(), isLanguage(system) ? system : 'zh');
  moveChatGPTAccounts(providersRoot());
  return installBuiltinPackages({
    dir: extensionsDir(repoRoot()),
    payload: join(APP_ROOT, 'build', 'builtin-packages'),
    pnpm: process.env.CORTICO_PNPM_CJS ?? join(APP_ROOT, 'node_modules', 'pnpm', 'bin', 'pnpm.cjs'),
  });
}

/** The active endpoint's key is set in the process environment or the endpoint's `.env`; a ChatGPT plan's endpoint is signed in. */
export function keySet(): boolean {
  const { activeProvider } = JSON.parse(readTextFile(join(deploymentRoot(), DEPLOYMENT, 'config.json'))) as { activeProvider?: string };
  const dir = activeProvider ? join(providersRoot(), activeProvider) : null;
  if (!dir || !existsSync(join(dir, 'config.json'))) return false;
  const entry = JSON.parse(readTextFile(join(dir, 'config.json'))) as { kind?: string; baseUrl?: string; secret?: string };
  if (entry.kind === COO.id && vendorOf(entry.baseUrl) === CHATGPT) return signedIn(dir);
  return !entry.secret || secretReader(join(dir, '.env'))(entry.secret) !== '';
}
