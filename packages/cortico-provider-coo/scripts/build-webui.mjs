/**
 * The ChatGPT account panel: `src/webui/client.ts` → `dist/webui.js` and `dist/webui.css`, which
 * package.json names as `cortico.webUiClient` and `webUiStyle`.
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
