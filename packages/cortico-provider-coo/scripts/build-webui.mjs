/**
 * The ChatGPT account panel: `src/webui/client.ts` → `dist/webui.js`. The app serves it for page
 * `llm:chatgpt` (Coopanion's core/companion.ts). It is not `cortico.webUiClient` in package.json:
 * Cortico serves that bundle for the package's default module (`coo`), and the panel belongs to the
 * second module, `chatgpt`.
 *
 * `cortico/*` is neither aliased nor external: the browser side only takes types from the framework,
 * and those imports are erased at build time. "Could not resolve cortico/…" means a runtime import
 * slipped in.
 */
import * as esbuild from 'esbuild';
import { mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const outdir = `${root}dist`;

rmSync(outdir, { recursive: true, force: true });
mkdirSync(outdir, { recursive: true });

await esbuild.build({
  entryPoints: [{ in: `${root}src/webui/client.ts`, out: 'webui' }],
  outdir,
  bundle: true,
  format: 'esm',
  target: 'es2022',
  platform: 'browser',
  minify: true,
  sourcemap: true,
  logLevel: 'warning',
});
