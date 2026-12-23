/**
 * Packs what someone who has only Cortico installs to get the desktop pet: `cortico-world-desktop-pet`, with the
 * settings window's page in its `dist/console`, and `cortico-provider-coo`, which it depends on, as the npm tarballs a
 * publish would send (`build/extensions/`). `pnpm pack` writes each other's version in place of `workspace:`.
 *
 * Run: `pnpm run pack:extensions`. It publishes nothing.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packed } from './builtin-payload.ts';
import { buildConsolePage } from './console-page.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const OUT = join(ROOT, 'build', 'extensions');
const PET = join(ROOT, 'packages', 'cortico-world-desktop-pet');
const PROVIDER = join(ROOT, 'packages', 'cortico-provider-coo');
const manifest = (dir: string) => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name: string; version: string };

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
for (const dir of [PET, PROVIDER]) {
  const panel = spawnSync(process.execPath, [join(dir, 'scripts', 'build-webui.mjs')], { cwd: dir, stdio: 'inherit' });
  if (panel.status !== 0) process.exit(panel.status ?? 1);
}
const page = join(PET, 'dist', 'console');
await buildConsolePage({ out: page, version: manifest(PET).version, channel: 'market', sourcemap: false });
// the window's icon, which the app has in app/icons
for (const icon of ['icon.ico', 'icon.png']) cpSync(join(ROOT, 'app', 'icons', icon), join(page, icon));
for (const dir of [PROVIDER, PET]) {
  const { name, version } = manifest(dir);
  const file = join(OUT, `${name}-${version}.tgz`);
  const tarball = packed(dir);
  writeFileSync(file, tarball);
  console.log(`${relative(ROOT, file)}  ${(tarball.length / 1048576).toFixed(1)} MB`);
}
