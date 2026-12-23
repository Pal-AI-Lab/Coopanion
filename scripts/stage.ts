/**
 * Builds what the app runs from source:
 *
 * 1. `build/cortico/`: `vendor/cortico` without the built-in platform Worlds (minecraft, qq, bilibili,
 *    websearch, the WebUI fixture), the llamacpp provider, the other bots, and repository tooling
 *    except `bin/web-assets.mjs`, which the launcher imports. Its `src/web/client` is vendor's as it is.
 *    Cortico's own `buildWeb` builds its WebUI and the panel bundles of the Persona and the
 *    built-in Worlds, which the settings window loads through the manifest; its stylesheet is built
 *    with Tailwind. `dist/market-snapshot.json` is the extension market's data as it is now (Cortico's
 *    `scripts/market-snapshot.ts`), which the market shows on a machine that cannot read it. With
 *    `COOPANION_MARKET_SNAPSHOT=required`, as the release workflow sets, a build that cannot read it either
 *    fails; otherwise it goes on without the file;
 * 2. the desktop pet World's panel bundle and Coo Pet Provider's ChatGPT account panel, each built by
 *    its package into its `dist/`, which the settings window loads the same way;
 * 3. `build/console/`: the settings window (`console/index.ts`, `console/index.html`), which the
 *    Electron main process serves under `/coopanion/` on Core's origin;
 * 4. `build/builtin-packages/`: the tarballs the Core installs the built-in extension packages from
 *    (`builtin-payload.ts`), packed after the panels are built. With `COOPANION_BUILTIN_PACKAGES=embedded` it is left
 *    out and the app runs its own copies: a build to try out before those packages are on npm needs it, since pnpm
 *    asks the registry for every package the extensions directory lists each time it installs one.
 *
 * Run: `pnpm run build:cortico`. Idempotent; the previous output is replaced.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildBuiltinPayload } from './builtin-payload.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const VENDOR = join(ROOT, 'vendor', 'cortico');
const OUT = join(ROOT, 'build', 'cortico');
const WINDOW = join(ROOT, 'console');
const WINDOW_OUT = join(ROOT, 'build', 'console');

if (!existsSync(join(VENDOR, 'src', 'core'))) {
  console.error('vendor/cortico 是空的:先运行 git submodule update --init --recursive');
  process.exit(1);
}

/** Paths under vendor/cortico that the app does not ship, relative, forward slashes. */
const DROP = new Set([
  '.git', '.github', 'node_modules', 'dist', 'tests', 'docs', 'scratch', 'deprecated', 'deployments', 'extensions',
  'runtime', 'templates', 'patches', 'scripts', 'CortiV-DataAnalysis', 'assets',
  'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'tsconfig.json', 'tsconfig.web.json', 'vitest.config.ts', 'start.bat', 'start.sh',
  'AGENTS.md', 'CLAUDE.md', 'CODE_OF_CONDUCT.md', 'CONTRIBUTING.md', 'SECURITY.md', '.env', '.gitignore', '.gitattributes',
  'src/worlds/minecraft', 'src/worlds/qq', 'src/worlds/bilibili', 'src/worlds/websearch', 'src/worlds/webui-fixture',
  'src/providers/llamacpp',
  'bots/corti-soulmate', 'bots/cortiv',
]);

const t0 = Date.now();
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync(VENDOR, OUT, {
  recursive: true,
  filter: (src) => {
    const rel = relative(VENDOR, src).split(sep).join('/');
    return rel === '' || (!DROP.has(rel) && (!rel.startsWith('bin/') || rel === 'bin/web-assets.mjs'));
  },
});
// the staged tree is its own package: ESM, and the runtime dependencies resolve from the app root. Cortico compares its
// version with the one an extension asks for (`engines.cortico`)
const { version: framework } = JSON.parse(readFileSync(join(VENDOR, 'package.json'), 'utf8')) as { version: string };
writeFileSync(join(OUT, 'package.json'), JSON.stringify({ name: 'cortico', version: framework, private: true, type: 'module' }, null, 2));
console.log(`staged Cortico ${Date.now() - t0} ms`);

const { buildWeb } = await import(pathToFileURL(join(VENDOR, 'scripts', 'build-web.ts')).href) as { buildWeb(root: string): Promise<unknown> };
await buildWeb(OUT);

// Tailwind skips git-ignored directories when it looks for class names, and build/ is ignored:
// name the sources explicitly.
const entry = join(OUT, 'tailwind.entry.css');
writeFileSync(entry, [
  '@import "./src/web/public/styles.css";',
  '@source "./src";',
  '@source "./bots";',
  '',
].join('\n'));
const cli = join(ROOT, 'node_modules', '@tailwindcss', 'cli', 'dist', 'index.mjs');
const css = spawnSync(process.execPath, [cli, '-i', entry, '-o', join(OUT, 'dist', 'web', 'styles.css'), '--minify'], { cwd: OUT, stdio: 'inherit' });
if (css.status !== 0) process.exit(css.status ?? 1);
rmSync(entry);

const { writeMarketSnapshot } = await import(pathToFileURL(join(VENDOR, 'scripts', 'market-snapshot.ts')).href) as { writeMarketSnapshot(root: string): Promise<{ generated: string }> };
try {
  console.log(`market snapshot of ${(await writeMarketSnapshot(OUT)).generated}`);
} catch (err) {
  if (process.env.COOPANION_MARKET_SNAPSHOT === 'required') throw err;
  console.warn(`没有带上扩展市场的数据:${(err as Error).message}`);
}

const pet = join(ROOT, 'packages', 'cortico-world-desktop-pet');
for (const dir of [pet, join(ROOT, 'packages', 'cortico-provider-coo')]) {
  const panel = spawnSync(process.execPath, [join(dir, 'scripts', 'build-webui.mjs')], { cwd: dir, stdio: 'inherit' });
  if (panel.status !== 0) process.exit(panel.status ?? 1);
}

const esbuild = await import('esbuild');

// the settings window: one ES module bundle (the CSS it imports becomes index.css), its stylesheet, the page.
// The version and the build's channel (COOPANION_CHANNEL as scripts/pack.ts writes it into the app, github
// by default) go in for the release check in the title bar.
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string };
rmSync(WINDOW_OUT, { recursive: true, force: true });
mkdirSync(WINDOW_OUT, { recursive: true });
await esbuild.build({
  entryPoints: [join(WINDOW, 'index.ts')],
  outdir: WINDOW_OUT,
  entryNames: 'index',
  bundle: true,
  format: 'esm',
  target: 'es2022',
  platform: 'browser',
  minify: true,
  sourcemap: true,
  jsx: 'automatic',
  // the storefront's built-in fallback hero images: copied as files, imported as their address
  loader: { '.webp': 'file' },
  assetNames: 'assets/[name]-[hash]',
  define: {
    COOPANION_VERSION: JSON.stringify(version),
    COOPANION_CHANNEL: JSON.stringify(process.env.COOPANION_CHANNEL === 'steam' ? 'steam' : 'github'),
    'process.env.NODE_ENV': '"production"',
  },
  logLevel: 'warning',
});
cpSync(join(WINDOW, 'index.html'), join(WINDOW_OUT, 'index.html'));
const slash = (path: string) => relative(WINDOW_OUT, path).split(sep).join('/');
const windowEntry = join(WINDOW_OUT, 'tailwind.entry.css');
writeFileSync(windowEntry, [
  ...['styles.css', 'features/home/home.css', 'features/chat/chat.css', 'companion.css'].map((f) => `@import "${slash(join(WINDOW, f))}";`),
  `@source "${slash(WINDOW)}";`,
  `@source "${slash(join(pet, 'src', 'webui'))}";`,
  '',
].join('\n'));
const windowCss = spawnSync(process.execPath, [cli, '-i', windowEntry, '-o', join(WINDOW_OUT, 'styles.css'), '--minify'], { cwd: WINDOW_OUT, stdio: 'inherit' });
if (windowCss.status !== 0) process.exit(windowCss.status ?? 1);
rmSync(windowEntry);

const payload = join(ROOT, 'build', 'builtin-packages');
if (process.env.COOPANION_BUILTIN_PACKAGES === 'embedded') rmSync(payload, { recursive: true, force: true });
else await buildBuiltinPayload(ROOT, payload);

console.log(`stage done in ${((Date.now() - t0) / 1000).toFixed(1)} s → ${relative(ROOT, OUT)}, ${relative(ROOT, WINDOW_OUT)}`);
