import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { writeCoreModules } from '../scripts/core-modules.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

/** An app directory with the Core's entries, small, one importing a package and one failing on a known line. */
async function app(): Promise<string> {
  // Node resolves a file's links; the test removes the entry from disk, so the path it starts has to be the real one (macOS links /var)
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'coo-modules-')));
  const files: Record<string, string> = {
    'package.json': '{"type":"module"}',
    'core/boot.ts': `const { main } = await import('./companion.ts');\nawait main();\n`,
    'core/system-proxy.ts': 'export {};\n',
    'core/prepare.ts': 'export {};\n',
    'core/companion.ts': [
      `import { shared } from 'cortico/shared.ts';`,
      `import { named } from 'pack';`,
      `import { bot } from 'cortico/bots/cormini/index.ts';`,
      `interface Unused { a: string }`,
      `export async function main(): Promise<void> {`,
      `  const extension = await import(process.env.EXTENSION!) as { shared: object };`,
      `  let stack = '';`,
      `  try { fail(); } catch (err) { stack = (err as Error).stack!; }`,
      `  console.log(JSON.stringify({ url: import.meta.url, named, bot, same: extension.shared === shared, stack }));`,
      `}`,
      `function fail(): never { throw new Error('known line'); }`,
    ].join('\n'),
    'build/cortico/src/shared.ts': 'export const shared: object = {};\n',
    'build/cortico/src/extensions/runtime.ts': 'export {};\n',
    'build/cortico/bots/cormini/index.ts': `export const bot = 'cormini';\n`,
    'node_modules/pack/package.json': '{"name":"pack","type":"module","main":"index.js"}',
    'node_modules/pack/index.js': `export const named = 'from the package';\n`,
    'extension.ts': `export { shared } from './build/cortico/src/shared.ts';\n`,
  };
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  // the `cortico/` paths as Cortico's resolver maps them
  writeFileSync(join(dir, 'resolver.mjs'), `import { registerHooks } from 'node:module';
registerHooks({ resolve: (s, c, next) => next(s.startsWith('cortico/') ? new URL('build/cortico/' + (s.startsWith('cortico/bots/') ? '' : 'src/') + s.slice(8), import.meta.url).href : s, c) });\n`);
  cpSync(join(ROOT, 'core', 'modules.mjs'), join(dir, 'core', 'modules.mjs'));
  await writeCoreModules(dir);
  return dir;
}

it('runs the Core from the one file, with its modules’ own URLs, source lines and instances', async () => {
  const dir = await app();
  // only the compiled file can serve these now
  for (const gone of ['core/boot.ts', 'core/companion.ts', 'build/cortico/src/shared.ts', 'build/cortico/bots/cormini/index.ts', 'node_modules/pack']) rmSync(join(dir, gone), { recursive: true });
  const url = (name: string) => pathToFileURL(join(dir, name)).href;
  const tsx = pathToFileURL(join(ROOT, 'node_modules', 'tsx', 'dist', 'loader.mjs')).href;
  const run = spawnSync(process.execPath, ['--import', tsx, '--import', url('core/modules.mjs'), '--import', url('resolver.mjs'), join(dir, 'core', 'boot.ts')], {
    encoding: 'utf8', env: { ...process.env, EXTENSION: url('extension.ts') },
  });
  expect(run.stderr).toBe('');
  const said = JSON.parse(run.stdout) as { url: string; named: string; bot: string; same: boolean; stack: string };
  expect(said).toMatchObject({ url: url('core/companion.ts'), named: 'from the package', bot: 'cormini', same: true });
  expect(said.stack).toMatch(/companion\.ts:11:/);
});
