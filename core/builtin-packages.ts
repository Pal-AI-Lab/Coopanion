/**
 * Installs the app's built-in extension packages (builtin-list.ts) into the extensions directory, from
 * the payload the app carries (`build/builtin-packages/`, written by scripts/builtin-payload.ts): one npm
 * tarball for each package and for everything it depends on, and `index.json` naming them.
 *
 * A package is in place when extensions/package.json lists it at the payload's version, as a plain
 * version, and its installed files are the payload's (`packageDigest`). Each start checks that, which
 * reads the package's own files and runs nothing else. A package that is not in place (a first start,
 * an app update that carries another version, a package removed or replaced by other means) is installed
 * with the app's pnpm:
 *
 * - While extensions/package.json lists nothing the payload lacks, pnpm installs from a registry this
 *   process serves from the payload on 127.0.0.1 for the length of the install. No other host is asked.
 * - Otherwise pnpm installs the same name and version from the registry the extensions directory is
 *   set to. pnpm resolves every listed dependency again on `add`, with metadata it caches per registry,
 *   so the payload's registry would be asked for packages it does not have.
 *
 * An install that fails, or one whose result is not the payload's files (the configured registry
 * holds other files under that version), leaves the package out of the returned set; the caller then
 * uses the app's own copy. A failed install is tried again at the next start. A finished one that left
 * other files is not, until the payload or the installed files change: `builtin-packages.json` in the
 * extensions directory records the attempt.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { BUILTIN_PACKAGES } from './builtin-list.ts';

export const PAYLOAD_INDEX = 'index.json';
const ATTEMPTS_FILE = 'builtin-packages.json';

/** One tarball of the payload. */
export interface PayloadPackage {
  name: string;
  version: string;
  /** The tarball's file name in the payload directory. */
  file: string;
  /** The tarball's integrity as a registry states it, `sha512-<base64>`. */
  integrity: string;
  /** `packageDigest` of the files in the tarball. */
  digest: string;
  /** The package.json fields a registry's install metadata carries. */
  manifest: Record<string, unknown>;
}

export interface Payload { packages: PayloadPackage[] }

/** The package.json fields `PayloadPackage.manifest` keeps. */
export const MANIFEST_FIELDS = ['dependencies', 'optionalDependencies', 'peerDependencies', 'peerDependenciesMeta', 'bin', 'engines', 'os', 'cpu', 'libc'] as const;

/**
 * Identifies a package's files: their paths relative to the package, forward slashes, each with its
 * content's SHA-256. A `node_modules` directory at the package's top is not part of the package.
 */
export function packageDigest(files: Iterable<readonly [path: string, bytes: Uint8Array]>): string {
  const lines = [...files].map(([path, bytes]) => `${path}\0${createHash('sha256').update(bytes).digest('hex')}`).sort();
  return createHash('sha256').update(lines.join('\n')).digest('hex');
}

function* filesUnder(dir: string, prefix = ''): Generator<readonly [string, Uint8Array]> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (prefix === '' && entry.name === 'node_modules') continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* filesUnder(path, `${prefix}${entry.name}/`);
    else yield [`${prefix}${entry.name}`, readFileSync(path)];
  }
}

/** A JSON file as an object; Windows tools may have written it with a BOM. */
const readJson = (file: string) => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as Record<string, unknown>;

const packageDir = (dir: string, name: string) => join(dir, 'node_modules', ...name.split('/'));

/** What the extensions directory holds of `name`: the spec extensions/package.json lists it with, and the digest of its installed files. */
function installedState(dir: string, name: string): { spec: string | null; digest: string | null } {
  const manifest = join(dir, 'package.json');
  const dependencies = existsSync(manifest) ? readJson(manifest).dependencies as Record<string, string> | undefined : undefined;
  const at = packageDir(dir, name);
  return {
    spec: dependencies?.[name] ?? null,
    digest: existsSync(join(at, 'package.json')) ? packageDigest(filesUnder(at)) : null,
  };
}

/** The payload's index, or null when the app carries none (a source checkout before `pnpm run build:cortico`). */
export function readPayload(dir: string): Payload | null {
  const file = join(dir, PAYLOAD_INDEX);
  return existsSync(file) ? readJson(file) as unknown as Payload : null;
}

/** The tarball's file name in a registry's URL: the name without its scope, then the version. */
const tarballName = (pkg: PayloadPackage) => `${pkg.name.split('/').pop()}-${pkg.version}.tgz`;

/**
 * pnpm's minimum release age (a day by default) reads a version's publication time; the payload's
 * versions are given this one, so the rule does not hold the app's own copy back.
 */
const PUBLISHED = '2020-01-01T00:00:00.000Z';

/** An npm registry over the payload, on a loopback port of its own: install metadata by package name, and the tarballs. */
export async function serveRegistry(payloadDir: string, payload: Payload): Promise<{ origin: string; close(): Promise<void> }> {
  const server = createServer((req, res) => {
    // a scoped name arrives as `@scope%2Fname`
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://registry').pathname.slice(1));
    const tarball = /^(.+)\/-\/([^/]+\.tgz)$/.exec(path);
    if (tarball) {
      const pkg = payload.packages.find((p) => p.name === tarball[1] && tarballName(p) === tarball[2]);
      if (pkg) {
        res.writeHead(200, { 'content-type': 'application/octet-stream' });
        createReadStream(join(payloadDir, pkg.file)).pipe(res);
        return;
      }
    }
    const versions = payload.packages.filter((p) => p.name === path);
    if (tarball || versions.length === 0) {
      res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'Not found' }));
      return;
    }
    const origin = `http://${req.headers.host}`;
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
      name: path,
      'dist-tags': { latest: versions.at(-1)!.version },
      modified: PUBLISHED,
      time: { created: PUBLISHED, modified: PUBLISHED, ...Object.fromEntries(versions.map((p) => [p.version, PUBLISHED])) },
      versions: Object.fromEntries(versions.map((p) => [p.version, {
        ...p.manifest,
        name: p.name,
        version: p.version,
        dist: { tarball: `${origin}/${p.name}/-/${tarballName(p)}`, integrity: p.integrity },
      }])),
    }));
  });
  await new Promise<void>((done, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', done); });
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise((done) => { server.closeAllConnections(); server.close(() => done()); }),
  };
}

/**
 * How long one install may take before pnpm is stopped. From the payload's registry, Coo Pet Provider
 * and its dependencies (8 packages, 2,400 files) took 2 to 3 s on an SSD; 90 s leaves 30 times that
 * for a slow disk under a virus scanner. From a remote registry the same packages are a 1.7 MB download.
 */
const INSTALL_TIMEOUT_MS = 90_000;
/** A remote registry's request that gets no answer is given up after this long, and not sent again. */
const FETCH_TIMEOUT_MS = 15_000;

export interface BuiltinInstallOptions {
  /** The extensions directory. */
  dir: string;
  /** The payload directory. */
  payload: string;
  /** pnpm's entry script (`bin/pnpm.cjs`), run on this process's runtime. */
  pnpm: string;
  /** The packages to keep installed; the app's list unless a test names its own. */
  packages?: readonly { name: string }[];
  env?: NodeJS.ProcessEnv;
  log?: (line: string) => void;
}

/** Runs pnpm in the extensions directory; rejects with the end of its output on a non-zero exit or after INSTALL_TIMEOUT_MS. */
function runPnpm(opts: BuiltinInstallOptions, args: string[], env: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [opts.pnpm, ...args], { cwd: opts.dir, windowsHide: true, env: { ...env, ELECTRON_RUN_AS_NODE: '1' } });
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => { output += chunk.toString(); });
    child.stderr.on('data', (chunk: Buffer) => { output += chunk.toString(); });
    const timer = setTimeout(() => child.kill(), INSTALL_TIMEOUT_MS);
    child.on('error', (err) => { clearTimeout(timer); fail(err); });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (code === 0) done();
      else fail(new Error(`pnpm ${args[0]} ${signal ? `stopped after ${INSTALL_TIMEOUT_MS / 1000} s` : `exited with ${code}`}: ${output.trim().split('\n').slice(-12).join('\n')}`));
    });
  });
}

/** The directory as Cortico's extension manager prepares it: a package.json, and the workspace file that makes it pnpm's root. */
function prepare(dir: string): void {
  mkdirSync(dir, { recursive: true });
  const manifest = join(dir, 'package.json');
  if (!existsSync(manifest)) writeFileSync(manifest, JSON.stringify({ name: 'cortico-extensions', private: true, dependencies: {} }, null, 2) + '\n');
  const workspace = join(dir, 'pnpm-workspace.yaml');
  if (!existsSync(workspace)) writeFileSync(workspace, '');
}

async function install(opts: BuiltinInstallOptions, payload: Payload, wanted: readonly PayloadPackage[]): Promise<void> {
  prepare(opts.dir);
  const env = opts.env ?? process.env;
  const listed = Object.keys(readJson(join(opts.dir, 'package.json')).dependencies as Record<string, string> | undefined ?? {});
  const args = [
    'add', ...wanted.map((pkg) => `${pkg.name}@${pkg.version}`), '--save-exact',
    // as Cortico's installs: a skipped build script does not fail the install
    '--config.strict-dep-builds=false',
    // typed options: pnpm takes a `--config.` value as text, and a text timeout fails every request
    '--fetch-retries=0', `--fetch-timeout=${FETCH_TIMEOUT_MS}`,
  ];
  if (listed.some((name) => !payload.packages.some((pkg) => pkg.name === name))) {
    await runPnpm(opts, args, env);
    return;
  }
  const registry = await serveRegistry(opts.payload, payload);
  try {
    // a registry configured for a scope would be asked for that scope's packages
    const scopes = [...new Set(payload.packages.flatMap((pkg) => (pkg.name.startsWith('@') ? [pkg.name.split('/')[0]!] : [])))];
    const direct = [env.NO_PROXY, env.no_proxy, '127.0.0.1'].filter(Boolean).join(',');
    await runPnpm(opts, [...args, `--registry=${registry.origin}/`, ...scopes.map((scope) => `--config.${scope}:registry=${registry.origin}/`)],
      { ...env, NO_PROXY: direct, no_proxy: direct });
  } finally {
    await registry.close();
  }
}

type Attempts = Record<string, { payload: string; spec: string | null; digest: string | null }>;

/**
 * Brings the built-in packages in place and returns the names of those that are. Never rejects: what
 * goes wrong is logged and leaves the package out of the set.
 */
export async function installBuiltinPackages(opts: BuiltinInstallOptions): Promise<Set<string>> {
  const log = opts.log ?? ((line: string) => console.log(line));
  try {
    const payload = readPayload(opts.payload);
    if (!payload) return new Set();
    const wanted = (opts.packages ?? BUILTIN_PACKAGES).flatMap(({ name }) => payload.packages.filter((pkg) => pkg.name === name));
    // read once a start, and again only for the packages an install was run for
    const found = new Map(wanted.map((pkg) => [pkg.name, installedState(opts.dir, pkg.name)]));
    const inPlace = (pkg: PayloadPackage) => found.get(pkg.name)!.spec === pkg.version && found.get(pkg.name)!.digest === pkg.digest;
    const attemptsFile = join(opts.dir, ATTEMPTS_FILE);
    const attempts = existsSync(attemptsFile) ? readJson(attemptsFile) as Attempts : {};
    const pending = wanted.filter((pkg) => {
      const now = found.get(pkg.name)!;
      const last = attempts[pkg.name];
      return !inPlace(pkg) && !(last?.payload === pkg.digest && last.spec === now.spec && last.digest === now.digest);
    });
    let failed = false;
    if (pending.length > 0) {
      const names = pending.map((pkg) => `${pkg.name}@${pkg.version}`).join(', ');
      const started = Date.now();
      try {
        await install(opts, payload, pending);
        log(`builtin packages: pnpm add ${names} took ${Date.now() - started} ms`);
      } catch (err) {
        failed = true;
        log(`builtin packages: ${names} not installed, the app's own copy is used: ${err instanceof Error ? err.message : String(err)}`);
      }
      for (const pkg of pending) found.set(pkg.name, installedState(opts.dir, pkg.name));
      if (!failed) {
        for (const pkg of pending) attempts[pkg.name] = { payload: pkg.digest, ...found.get(pkg.name)! };
        writeFileSync(attemptsFile, JSON.stringify(attempts, null, 2) + '\n');
      }
    }
    const ready = wanted.filter(inPlace);
    if (!failed) for (const pkg of wanted) {
      if (!ready.includes(pkg)) log(`builtin packages: ${pkg.name} in the extensions directory is not the app's ${pkg.version}, the app's own copy is used`);
    }
    return new Set(ready.map((pkg) => pkg.name));
  } catch (err) {
    log(`builtin packages: not checked, the app's own copies are used: ${err instanceof Error ? err.message : String(err)}`);
    return new Set();
  }
}
