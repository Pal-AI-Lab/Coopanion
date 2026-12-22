/**
 * What the app does in the data directory before the Core is assembled: the first-run files and the
 * migrations of an older version's (`seed.ts`), the built-in extension packages in the extensions directory
 * (`builtin-packages.ts`), and the ChatGPT accounts an older version kept elsewhere. After it the deployment is one
 * Cortico's own launcher starts by its `deployment.json`, given that Coo's bot package is in place.
 *
 * `boot.ts` runs it before `companion.ts`, and alone with `--prepare`. It takes everything from the
 * environment `boot.ts` describes and depends on nothing of the running Core.
 */
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isLanguage } from 'cortico/core/language.ts';
import { extensionsDir } from 'cortico/extensions.ts';
import { deploymentRoot, providersRoot, repoRoot } from 'cortico/paths.ts';
import { moveChatGPTAccounts } from 'cortico-provider-coo';
import { installBuiltinPackages } from './builtin-packages.ts';
import { seed } from './seed.ts';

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
