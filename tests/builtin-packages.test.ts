/**
 * The built-in extension packages' install (core/builtin-packages.ts) with the real pnpm, into
 * extension directories of its own with their own pnpm store. The proxy variables point at a closed
 * port, so a request to any host but 127.0.0.1 fails: what installs here installs without a network.
 * Registries are the module's own `serveRegistry` over payloads built by scripts/builtin-payload.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { BUILTIN_PACKAGES } from '../core/builtin-list.ts';
import { installBuiltinPackages, serveRegistry, type Payload } from '../core/builtin-packages.ts';
import { DEPLOYMENT, seed } from '../core/seed.ts';
import { buildBuiltinPayload } from '../scripts/builtin-payload.ts';
import { publishedProblems } from '../scripts/check-builtin-published.ts';

const ROOT = resolve(import.meta.dirname, '..');
const PNPM = join(ROOT, 'node_modules', 'pnpm', 'bin', 'pnpm.cjs');
const CORTICO = join(ROOT, 'vendor', 'cortico');
const FIXTURE = 'fixture-provider';
const OTHER = 'other-extension';

let tmp: string;
let count = 0;

beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'coo-builtin-')); });
// a busy Windows runner takes longer than the 10 s default to delete the pnpm stores
afterAll(() => { rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); }, 60_000);

/** An extensions directory and the environment pnpm runs in for it. */
function sandbox(): { dir: string; env: NodeJS.ProcessEnv; logs: string[]; log: (line: string) => void } {
  const base = join(tmp, `run-${++count}`);
  const logs: string[] = [];
  return {
    dir: join(base, 'extensions'),
    logs,
    log: (line) => logs.push(line),
    env: {
      ...process.env,
      pnpm_config_store_dir: join(base, 'pnpm', 'store'),
      pnpm_config_cache_dir: join(base, 'pnpm', 'cache'),
      pnpm_config_state_dir: join(base, 'pnpm', 'state'),
      HTTP_PROXY: 'http://127.0.0.1:9', HTTPS_PROXY: 'http://127.0.0.1:9', http_proxy: 'http://127.0.0.1:9', https_proxy: 'http://127.0.0.1:9',
      NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1',
    },
  };
}

/** A source tree with `packages/<name>` for each package given, and the payload built from it. */
async function payloadOf(packages: Record<string, { version: string; body: string }>): Promise<{ dir: string; payload: Payload }> {
  const root = join(tmp, `source-${++count}`);
  for (const [name, { version, body }] of Object.entries(packages)) {
    const dir = join(root, 'packages', name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version, type: 'module', main: 'index.js', files: ['index.js'] }));
    writeFileSync(join(dir, 'index.js'), body);
  }
  const dir = join(root, 'payload');
  return { dir, payload: await buildBuiltinPayload(root, dir, Object.keys(packages)) };
}

const listed = (dir: string) => (JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { dependencies: Record<string, string> }).dependencies;
const installedVersion = (dir: string, name: string) => (JSON.parse(readFileSync(join(dir, 'node_modules', name, 'package.json'), 'utf8')) as { version: string }).version;

/**
 * An extensions directory set to `registry`, with OTHER installed from it. pnpm runs beside this
 * process, which serves that registry.
 */
async function withOther(box: ReturnType<typeof sandbox>, registry: string): Promise<void> {
  mkdirSync(box.dir, { recursive: true });
  writeFileSync(join(box.dir, 'package.json'), JSON.stringify({ name: 'cortico-extensions', private: true, dependencies: {} }));
  writeFileSync(join(box.dir, 'pnpm-workspace.yaml'), '');
  writeFileSync(join(box.dir, '.npmrc'), `registry=${registry}/\n`);
  const child = spawn(process.execPath, [PNPM, 'add', OTHER], { cwd: box.dir, env: box.env });
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => { output += chunk.toString(); });
  child.stderr.on('data', (chunk: Buffer) => { output += chunk.toString(); });
  expect(await new Promise((done) => child.on('close', done)), output).toBe(0);
}

describe('the app\'s built-in extension packages', () => {
  it('installs the app\'s packages and their dependencies from the payload without a network, and an existing deployment starts from them by Cortico\'s launcher\'s steps', async () => {
    const names = BUILTIN_PACKAGES.map(({ name }) => name);
    const payload = join(tmp, 'app-payload');
    await buildBuiltinPayload(ROOT, payload);
    const box = sandbox();
    const ready = await installBuiltinPackages({ dir: box.dir, payload, pnpm: PNPM, env: box.env, log: box.log });
    expect([...ready], box.logs.join('\n')).toEqual(names);
    // a plain version: Cortico's update check skips `file:` and `link:` specs
    const versions = names.map((name) => (JSON.parse(readFileSync(join(ROOT, 'packages', name, 'package.json'), 'utf8')) as { version: string }).version);
    expect(listed(box.dir)).toEqual(Object.fromEntries(names.map((name, i) => [name, versions[i]])));

    // a deployment as 0.2.30 left it: Cormini by name, the person's caps and self-description, a conversation
    const home = join(tmp, 'home'), deploy = join(home, DEPLOYMENT);
    mkdirSync(join(deploy, 'workspace'), { recursive: true });
    mkdirSync(join(deploy, 'data'));
    writeFileSync(join(deploy, 'deployment.json'), '{ "bot": "cormini" }\n');
    writeFileSync(join(deploy, 'config.json'), JSON.stringify({ displayName: 'Mine', language: 'en', rounds: { soft: 7, hard: 9 }, companion: { telemetry: false } }));
    writeFileSync(join(deploy, 'workspace', 'CONSTITUTION.md'), '# mine\n');
    writeFileSync(join(deploy, 'data', 'kept.json'), '{}');
    seed(home, 'zh');

    // vendor/cortico/src/launcher.ts, up to the start: the bot deployment.json names, the extensions beside it, the bot built
    const script = join(tmp, 'launch.mjs');
    writeFileSync(script, [
      'import { existsSync } from "node:fs";',
      'import { join } from "node:path";',
      'import { pathToFileURL } from "node:url";',
      'const [src, root, deployment] = process.argv.slice(2);',
      'const load = (file) => import(pathToFileURL(join(src, file)).href);',
      'await load("extensions/runtime.ts");',
      'const { importBotDefinition, loadExtensions, locateBotPackage } = await load("extensions.ts");',
      'const { deploymentDir, packageDir, providersRoot, readDeploymentManifest } = await load("paths.ts");',
      'const { loadDeployment } = await load("deploy.ts");',
      'const { createBot } = await load("bot.ts");',
      'const { bot: named } = readDeploymentManifest(deployment);',
      'const location = locateBotPackage(root, named, packageDir(named));',
      'const definition = await importBotDefinition(location, { treeHas: (id) => existsSync(join(packageDir(id), "index.ts")) });',
      'const extensions = await loadExtensions(root, { activeBot: { name: location.name, id: definition.id } });',
      'const loaded = loadDeployment(definition, deploymentDir(deployment), root, location.pkgDir, providersRoot());',
      'const { persona } = createBot(loaded, definition, { extensions }).parts;',
      'const { displayName, rounds } = loaded.config;',
      'process.stdout.write(JSON.stringify({ records: extensions.records.map((r) => ({ name: r.name, loaded: r.loaded, id: r.worldId, reason: r.reason?.("en") })), persona: persona.constructor.name, displayName, rounds }));',
      'process.exit(0);',
    ].join('\n'));
    const run = spawnSync(process.execPath, ['--import', 'tsx', script, join(CORTICO, 'src'), CORTICO, DEPLOYMENT], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env, CORTICO_EXTENSIONS_DIR: box.dir, CORTICO_HOME: home },
    });
    expect(run.status, run.stderr).toBe(0);
    const { records, ...bot } = JSON.parse(run.stdout) as { records: Array<{ name: string }> };
    expect(records.sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name))).toEqual(BUILTIN_PACKAGES.map(({ name, id }) => ({ name, loaded: true, id })));
    expect(bot).toEqual({ persona: 'CoopanionPersona', displayName: 'Mine', rounds: { soft: 7, hard: 9 } });
    expect(readFileSync(join(deploy, 'workspace', 'CONSTITUTION.md'), 'utf8')).toBe('# mine\n');
    expect(existsSync(join(deploy, 'data', 'kept.json'))).toBe(true);
  }, 180_000);

  it('runs no pnpm at a start that finds the package in place', async () => {
    const app = await payloadOf({ [FIXTURE]: { version: '1.0.0', body: 'export default 1;\n' } });
    const box = sandbox();
    const options = { dir: box.dir, payload: app.dir, env: box.env, log: box.log, packages: [{ name: FIXTURE }] };
    expect([...await installBuiltinPackages({ ...options, pnpm: PNPM })]).toEqual([FIXTURE]);
    box.logs.length = 0;
    // a pnpm that cannot be run: any use of it would be logged as a failed install
    expect([...await installBuiltinPackages({ ...options, pnpm: join(tmp, 'no-pnpm.cjs') })]).toEqual([FIXTURE]);
    expect(box.logs).toEqual([]);
  }, 60_000);

  it('replaces the installed version with the one a newer app carries, and puts back a package that was removed', async () => {
    const box = sandbox();
    const options = { dir: box.dir, pnpm: PNPM, env: box.env, log: box.log, packages: [{ name: FIXTURE }] };
    const first = await payloadOf({ [FIXTURE]: { version: '1.0.0', body: 'export default 1;\n' } });
    await installBuiltinPackages({ ...options, payload: first.dir });
    const second = await payloadOf({ [FIXTURE]: { version: '2.0.0', body: 'export default 2;\n' } });
    expect([...await installBuiltinPackages({ ...options, payload: second.dir })], box.logs.join('\n')).toEqual([FIXTURE]);
    expect(listed(box.dir)).toEqual({ [FIXTURE]: '2.0.0' });
    expect(installedVersion(box.dir, FIXTURE)).toBe('2.0.0');

    rmSync(join(box.dir, 'node_modules'), { recursive: true, force: true, maxRetries: 3 });
    expect([...await installBuiltinPackages({ ...options, payload: second.dir })], box.logs.join('\n')).toEqual([FIXTURE]);
    expect(installedVersion(box.dir, FIXTURE)).toBe('2.0.0');
  }, 90_000);

  it('installs beside an extension from the configured registry, which stays installed', async () => {
    const body = 'export default 1;\n';
    const app = await payloadOf({ [FIXTURE]: { version: '1.0.0', body } });
    const market = await payloadOf({ [FIXTURE]: { version: '1.0.0', body }, [OTHER]: { version: '1.0.0', body: 'export default "other";\n' } });
    const registry = await serveRegistry(market.dir, market.payload);
    try {
      const box = sandbox();
      await withOther(box, registry.origin);
      const ready = await installBuiltinPackages({ dir: box.dir, payload: app.dir, pnpm: PNPM, env: box.env, log: box.log, packages: [{ name: FIXTURE }] });
      expect([...ready], box.logs.join('\n')).toEqual([FIXTURE]);
      expect(listed(box.dir)).toEqual({ [FIXTURE]: '1.0.0', [OTHER]: '^1.0.0' });
      expect(installedVersion(box.dir, OTHER)).toBe('1.0.0');
    } finally {
      await registry.close();
    }
  }, 90_000);

  it('leaves out a package whose files from the configured registry are not the app\'s, and does not install it again at the next start', async () => {
    const app = await payloadOf({ [FIXTURE]: { version: '1.0.0', body: 'export default "the app\'s";\n' } });
    const market = await payloadOf({ [FIXTURE]: { version: '1.0.0', body: 'export default "published";\n' }, [OTHER]: { version: '1.0.0', body: 'export default "other";\n' } });
    const registry = await serveRegistry(market.dir, market.payload);
    try {
      const box = sandbox();
      await withOther(box, registry.origin);
      const options = { dir: box.dir, payload: app.dir, env: box.env, log: box.log, packages: [{ name: FIXTURE }] };
      expect([...await installBuiltinPackages({ ...options, pnpm: PNPM })], box.logs.join('\n')).toEqual([]);
      expect(existsSync(join(box.dir, 'node_modules', FIXTURE, 'index.js'))).toBe(true);
      box.logs.length = 0;
      expect([...await installBuiltinPackages({ ...options, pnpm: join(tmp, 'no-pnpm.cjs') })]).toEqual([]);
      expect(box.logs.filter((line) => line.includes('not installed'))).toEqual([]);
    } finally {
      await registry.close();
    }
  }, 90_000);

  it('the release check passes only when the registry has the version with the same files', async () => {
    const app = await payloadOf({ [FIXTURE]: { version: '1.0.0', body: 'export default 1;\n' } });
    const against = async (packages: Parameters<typeof payloadOf>[0]) => {
      const market = await payloadOf(packages);
      const registry = await serveRegistry(market.dir, market.payload);
      try {
        return await publishedProblems(app.dir, registry.origin, [FIXTURE]);
      } finally {
        await registry.close();
      }
    };
    expect(await against({ [FIXTURE]: { version: '1.0.0', body: 'export default 1;\n' } })).toEqual([]);
    expect(await against({ [FIXTURE]: { version: '1.0.0', body: 'export default 2;\n' } })).toEqual([expect.stringContaining('other files')]);
    expect(await against({ [FIXTURE]: { version: '0.9.0', body: 'export default 1;\n' } })).toEqual([expect.stringContaining('is not on')]);
    expect(await against({ [OTHER]: { version: '1.0.0', body: 'export default 1;\n' } })).toEqual([expect.stringContaining('is not on')]);
  }, 60_000);

  it('reports nothing in place, without throwing, when the install fails', async () => {
    const app = await payloadOf({ [FIXTURE]: { version: '1.0.0', body: 'export default 1;\n' } });
    const box = sandbox();
    const ready = await installBuiltinPackages({ dir: box.dir, payload: app.dir, pnpm: join(tmp, 'no-pnpm.cjs'), env: box.env, log: box.log, packages: [{ name: FIXTURE }] });
    expect([...ready]).toEqual([]);
    expect(box.logs.some((line) => line.includes('not installed'))).toBe(true);
  }, 60_000);
});
