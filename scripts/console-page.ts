/**
 * Builds the settings window's page (`console/`) into a directory: one ES module bundle (the CSS it imports becomes
 * index.css), the storefront's images, its Tailwind stylesheet and index.html. The app has it in `build/console`
 * (stage.ts), the desktop pet's npm package in its own `dist/console` (pack-extensions.ts).
 */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const WINDOW = join(ROOT, 'console');
const TAILWIND = join(ROOT, 'node_modules', '@tailwindcss', 'cli', 'dist', 'index.mjs');

export interface ConsolePageBuild {
  /** Replaced whole. */
  out: string;
  /** The version the title bar shows. */
  version: string;
  /** Who updates this build: only a `github` one looks for a newer release. */
  channel: 'github' | 'steam' | 'market';
  sourcemap: boolean;
}

/** Runs Tailwind over `entry`, a stylesheet; the class names it looks for come from the sources the entry names. */
export function tailwind(entry: string, out: string, cwd: string): void {
  const run = spawnSync(process.execPath, [TAILWIND, '-i', entry, '-o', out, '--minify'], { cwd, stdio: 'inherit' });
  if (run.status !== 0) throw new Error(`tailwind failed for ${entry} (${run.status})`);
}

export async function buildConsolePage({ out, version, channel, sourcemap }: ConsolePageBuild): Promise<void> {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  await build({
    entryPoints: [join(WINDOW, 'index.ts')],
    outdir: out,
    entryNames: 'index',
    bundle: true,
    format: 'esm',
    target: 'es2022',
    platform: 'browser',
    minify: true,
    sourcemap,
    jsx: 'automatic',
    // the storefront's built-in fallback hero images: copied as files, imported as their address
    loader: { '.webp': 'file' },
    assetNames: 'assets/[name]-[hash]',
    define: {
      COOPANION_VERSION: JSON.stringify(version),
      COOPANION_CHANNEL: JSON.stringify(channel),
      COOPANION_STEAM_APP_ID: JSON.stringify(channel === 'steam' ? process.env.STEAM_APP_ID ?? '' : ''),
      'process.env.NODE_ENV': '"production"',
    },
    logLevel: 'warning',
  });
  cpSync(join(WINDOW, 'index.html'), join(out, 'index.html'));
  // loaded by its address (console/features/chat/dictate.ts): the page's CSP takes no script from a blob
  cpSync(join(ROOT, 'packages', 'cortico-world-coopanion', 'web', 'mic-worklet.js'), join(out, 'mic-worklet.js'));
  // Tailwind skips git-ignored directories when it looks for class names, and `out` is in one: the sources are named
  const slash = (path: string) => relative(out, path).split(sep).join('/');
  const entry = join(out, 'tailwind.entry.css');
  writeFileSync(entry, [
    ...['styles.css', 'features/home/home.css', 'features/chat/chat.css', 'features/dress/dress.css', 'companion.css'].map((f) => `@import "${slash(join(WINDOW, f))}";`),
    `@source "${slash(WINDOW)}";`,
    `@source "${slash(join(ROOT, 'packages', 'cortico-world-coopanion', 'src', 'webui'))}";`,
    '',
  ].join('\n'));
  tailwind(entry, join(out, 'styles.css'), out);
  rmSync(entry);
}
