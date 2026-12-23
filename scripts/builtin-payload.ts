/**
 * Builds the payload the app installs its built-in extension packages from (core/builtin-packages.ts):
 * for each package named and each package it depends on, directly or not, one npm tarball, and
 * `index.json` naming them with the fields a registry's install metadata carries.
 *
 * A named package is `packages/<name>` under `root`, packed by `pnpm pack`: the files a publish of it
 * would send. The packages it depends on are found the way Node resolves them from it and packed from
 * their installed directories as they are. Optional peer dependencies are left out, as are optional
 * dependencies that are not installed.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { extract, pack } from 'tar-stream';
import { BUILTIN_PACKAGES } from '../core/builtin-list.ts';
import { MANIFEST_FIELDS, PAYLOAD_INDEX, packageDigest, type Payload, type PayloadPackage } from '../core/builtin-packages.ts';

const PNPM = fileURLToPath(new URL('../node_modules/pnpm/bin/pnpm.cjs', import.meta.url));

interface Manifest {
  name: string;
  version: string;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
}

const readManifest = (dir: string) => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest;

/** The directory `name` resolves to from the package at `from`, as Node finds it; null when it is not installed. */
function resolveFrom(from: string, name: string): string | null {
  for (let dir = from; ; dir = dirname(dir)) {
    const at = join(dir, 'node_modules', ...name.split('/'));
    if (existsSync(join(at, 'package.json'))) return realpathSync(at);
    if (dirname(dir) === dir) return null;
  }
}

/** The installed packages `dir` needs at run time, itself not among them, each once by name and version. */
function dependenciesOf(dir: string, found = new Map<string, string>()): Map<string, string> {
  const manifest = readManifest(dir);
  const peers = Object.keys(manifest.peerDependencies ?? {}).filter((name) => !manifest.peerDependenciesMeta?.[name]?.optional);
  for (const name of [...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.optionalDependencies ?? {}), ...peers]) {
    const at = resolveFrom(dir, name);
    if (!at) {
      if (manifest.optionalDependencies?.[name]) continue;
      throw new Error(`${manifest.name} depends on ${name}, which is not installed`);
    }
    const key = `${name}@${readManifest(at).version}`;
    if (found.has(key)) continue;
    found.set(key, at);
    dependenciesOf(at, found);
  }
  return found;
}

function* filesUnder(dir: string, prefix = ''): Generator<readonly [string, Buffer]> {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (prefix === '' && entry.name === 'node_modules') continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* filesUnder(path, `${prefix}${entry.name}/`);
    else yield [`${prefix}${entry.name}`, readFileSync(path)];
  }
}

/** An installed package's directory as an npm tarball: its files under `package/`, with one fixed time so the same files give the same bytes. */
async function tarballOf(dir: string): Promise<Buffer> {
  const tar = pack();
  const chunks: Buffer[] = [];
  tar.on('data', (chunk) => chunks.push(chunk as Buffer));
  const ended = new Promise<void>((done, fail) => { tar.on('end', done); tar.on('error', fail); });
  for (const [path, bytes] of filesUnder(dir)) tar.entry({ name: `package/${path}`, mode: 0o644, mtime: new Date(0) }, bytes);
  tar.finalize();
  await ended;
  return gzipSync(Buffer.concat(chunks));
}

/** The files in an npm tarball, by their path under its top directory. */
async function filesIn(tarball: Buffer): Promise<Map<string, Buffer>> {
  const files = new Map<string, Buffer>();
  const tar = extract();
  const ended = new Promise<void>((done, fail) => { tar.on('finish', done); tar.on('error', fail); });
  tar.on('entry', (header, stream, next) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk) => chunks.push(chunk as Buffer));
    stream.on('end', () => {
      if (header.type === 'file') files.set(header.name.slice(header.name.indexOf('/') + 1), Buffer.concat(chunks));
      next();
    });
  });
  tar.end(gunzipSync(tarball));
  await ended;
  return files;
}

/** What the payload's index states of an npm tarball. */
export async function describeTarball(tarball: Buffer): Promise<Omit<PayloadPackage, 'file'>> {
  const files = await filesIn(tarball);
  const manifest = JSON.parse(files.get('package.json')!.toString('utf8')) as Manifest & Record<string, unknown>;
  // a nested node_modules at the top would not be among the installed package's own files either
  const own = [...files].filter(([path]) => !path.startsWith('node_modules/'));
  return {
    name: manifest.name,
    version: manifest.version,
    integrity: `sha512-${createHash('sha512').update(tarball).digest('base64')}`,
    digest: packageDigest(own),
    manifest: Object.fromEntries(MANIFEST_FIELDS.flatMap((field) => (manifest[field] === undefined ? [] : [[field, manifest[field]]]))),
  };
}

/** `pnpm pack` of the package at `dir`. */
export function packed(dir: string): Buffer {
  const out = mkdtempSync(join(tmpdir(), 'coopanion-pack-'));
  try {
    const run = spawnSync(process.execPath, [PNPM, 'pack', '--pack-destination', out], { cwd: dir, encoding: 'utf8' });
    if (run.status !== 0) throw new Error(`pnpm pack failed in ${dir}:\n${run.stdout}${run.stderr}`);
    return readFileSync(join(out, readdirSync(out).find((name) => name.endsWith('.tgz'))!));
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

/** Writes the payload for `names` into `out`, replacing what was there. */
export async function buildBuiltinPayload(root: string, out: string, names: readonly string[] = BUILTIN_PACKAGES.map((pkg) => pkg.name)): Promise<Payload> {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const packages: PayloadPackage[] = [];
  const add = async (tarball: Buffer) => {
    const described = await describeTarball(tarball);
    if (packages.some((pkg) => pkg.name === described.name && pkg.version === described.version)) return;
    // a scoped name's slash cannot be in a file name
    const file = `${described.name.replace('/', '+')}-${described.version}.tgz`;
    writeFileSync(join(out, file), tarball);
    packages.push({ ...described, file });
  };
  for (const name of names) {
    const dir = realpathSync(join(root, 'packages', name));
    await add(packed(dir));
    for (const at of dependenciesOf(dir).values()) await add(await tarballOf(at));
  }
  const payload: Payload = { packages };
  writeFileSync(join(out, PAYLOAD_INDEX), JSON.stringify(payload, null, 2) + '\n');
  return payload;
}
