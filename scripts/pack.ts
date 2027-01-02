/**
 * Assembles `build/app/`, the directory electron-builder packages, then runs electron-builder.
 *
 * The workspace's pnpm layout (symlinked packages) is not what an installed app should carry, so
 * the app directory is built flat: the app code, the release notes, the staged Cortico copy, the built-in
 * extension packages' tarballs (`build/builtin-packages`, from scripts/stage.ts), a `package.json` with
 * only the runtime dependencies installed by npm, and the workspace packages (`WORKSPACE`) copied into
 * `node_modules/` as real directories. electron-builder runs with `build/app` as its project directory: its
 * `package-lock.json` makes electron-builder list the shipped node_modules with npm there, instead of taking the
 * pnpm workspace's, which hold the native packages of the build machine's architecture only. After packing, the
 * packed app must hold the target architecture's native packages (`NATIVE`), or the build fails.
 *
 * Run: `pnpm run build:installer` (builds build/cortico first). Output: `dist/Coopanion-Setup-<version>.exe` on
 * Windows (`Coopanion-Setup-<version>-arm64.exe` for Windows on Arm), `dist/Coopanion-<version>-mac-<arch>.dmg` and
 * `.zip` on a Mac, `dist/Coopanion-<version>-linux-x64.AppImage` and `.deb` on Linux. `PACK_ARCH` (x64 or arm64)
 * builds for another architecture than the machine's: npm installs that architecture's native packages (esbuild,
 * koffi, sherpa-onnx), electron-builder packs that Electron and the Windows build takes that MinGit, so one Apple
 * silicon Mac builds both Mac downloads and one x64 Windows machine both Windows ones. In such a build koffi's
 * install script, which loads koffi on the build machine, finds the workspace's own through the NODE_PATH that
 * pnpm's `tsx` shim sets.
 *
 * `COOPANION_CHANNEL=steam` with `STEAM_APP_ID` builds for Steam instead: the app directory without an
 * installer (`dist/win-unpacked`, `dist/linux-unpacked`, `dist/mac-universal/Coopanion.app`), which Steam installs
 * and updates, carrying Valve's Steam library for the Workshop (core/steam/) and without the whale and kitten packs.
 * That library comes in the npm package steamworks.js, of which nothing else is used: x64 for Windows and Linux, both
 * architectures in one file for macOS. Steam starts the Mac
 * build by its app bundle and macOS picks the architecture to run, so that build is one universal app: Electron's
 * binaries hold both architectures, and the one app directory holds the native packages of both, each a package
 * of its own that is picked by `process.arch` where it is loaded.
 *
 * `COOPANION_CHANNEL=portable` (Windows) builds the portable zip,
 * `dist/Coopanion-<version>-win-<arch>-portable.zip`: the app directory to unpack anywhere, without the updater.
 * The channel and app id go into the app's package.json as `coopanion` (app/main.cjs).
 *
 * On a Mac the app is signed ad hoc (electron-builder.yml) unless `MAC_CSC_LINK` holds a Developer ID Application
 * certificate (a .p12 in base64) and `MAC_CSC_KEY_PASSWORD` its password. With them the app is signed with that
 * certificate under the hardened runtime and installer/mac-entitlements.plist, and electron-builder has Apple
 * notarize it as `APPLE_ID` with `APPLE_APP_SPECIFIC_PASSWORD` in the team `APPLE_TEAM_ID`.
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { writeCoreModules } from './core-modules.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const OUT = join(ROOT, 'build', 'app');
const run = (cmd: string, args: string[], cwd: string) => {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

const ARCH = process.env.PACK_ARCH || process.arch;
const MAC = process.platform === 'darwin';
const STEAM = process.env.COOPANION_CHANNEL === 'steam';
const STEAM_APP_ID = Number(process.env.STEAM_APP_ID);
if (STEAM && !(Number.isInteger(STEAM_APP_ID) && STEAM_APP_ID > 0)) {
  console.error('COOPANION_CHANNEL=steam 需要 STEAM_APP_ID(Steamworks 后台的 App ID)');
  process.exit(1);
}
if (STEAM && !MAC && ARCH !== 'x64') {
  console.error('Windows 和 Linux 的 Steam 版只有 x64:带的 Steam 库没有这两个系统的其他架构');
  process.exit(1);
}
/** The Mac Steam build: both architectures in one app. `ARCH` is then the architecture npm installs first. */
const UNIVERSAL = STEAM && MAC;
const OTHER_ARCH = ARCH === 'arm64' ? 'x64' : 'arm64';
const MAC_SIGN = MAC && !!process.env.MAC_CSC_LINK;
if (MAC_SIGN) {
  const unset = ['MAC_CSC_KEY_PASSWORD', 'APPLE_ID', 'APPLE_APP_SPECIFIC_PASSWORD', 'APPLE_TEAM_ID'].filter((name) => !process.env[name]);
  if (unset.length > 0) {
    console.error(`有 MAC_CSC_LINK 时签名和公证还需要 ${unset.join('、')}`);
    process.exit(1);
  }
  // electron-builder reads them under these names, on Windows too: set for every build, a Windows one would sign with them
  process.env.CSC_LINK = process.env.MAC_CSC_LINK;
  process.env.CSC_KEY_PASSWORD = process.env.MAC_CSC_KEY_PASSWORD;
}
const PORTABLE = process.env.COOPANION_CHANNEL === 'portable';
if (PORTABLE && process.platform !== 'win32') {
  console.error('便携版只在 Windows 上构建');
  process.exit(1);
}
const rootPkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as Record<string, unknown> & { version: string };
const WORKSPACE = ['cortico-world-coopanion', 'cortico-provider-coo', 'cortico-bot-coo'];
/**
 * Runtime dependencies: Core (express, ws, bonjour-service for finding it from other devices, undici for the per-host system proxy), the TypeScript loader, pnpm for extension installs, the updater
 * (app/updater.cjs, not in the portable build) or for Steam the package with its library (core/steam/), and the workspace packages' own.
 */
const DEPS: Record<string, string> = {
  express: '^4.22.3', ws: '^8.21.3', 'bonjour-service': '^1.4.4', undici: '7.29.1', tsx: '^4.23.15', pnpm: '11.28.6',
  ...STEAM ? { 'steamworks.js': '0.4.0' } : PORTABLE ? {} : { 'electron-updater': '^6.8.9' },
};
for (const name of WORKSPACE) {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'packages', name, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> };
  // a workspace package one of them depends on is copied in below; npm cannot fetch a `workspace:` version
  for (const [dep, version] of Object.entries(pkg.dependencies ?? {})) if (!WORKSPACE.includes(dep)) DEPS[dep] = version;
}
/**
 * sherpa-onnx-node loads its Windows on Arm binary from the package beside it and, at this version, does not
 * depend on that package. As an optional dependency npm installs it for that target alone.
 */
const OPTIONAL_DEPS = { 'sherpa-onnx-win-arm64': DEPS['sherpa-onnx-node'] };

/**
 * Git for Windows' MinGit, which the Windows build carries for the history of Coo's workspace (packages/cortico-bot-coo/src/persona.ts;
 * app/main.cjs puts its cmd\ first on the Core's PATH). Pinned by version and SHA-256 for each architecture; the
 * download is kept in build/cache/.
 */
const MINGIT: Record<string, { url: string; sha256: string }> = {
  x64: {
    url: 'https://github.com/git-for-windows/git/releases/download/v2.56.0.windows.1/MinGit-2.56.0-64-bit.zip',
    sha256: '064b440ff870ed5198527e8f3a92cdf5bd2fd0fedf5e718af95e3fdaddeff718',
  },
  arm64: {
    url: 'https://github.com/git-for-windows/git/releases/download/v2.56.0.windows.1/MinGit-2.56.0-arm64.zip',
    sha256: 'cb3b0f2d486ea52673227151a5baf5bc13861ff80e74e94e46d614d1bfcd5c06',
  },
};

async function addMinGit(dir: string): Promise<void> {
  const mingit = MINGIT[ARCH];
  if (!mingit) throw new Error(`没有 ${ARCH} 的 MinGit`);
  const cached = join(ROOT, 'build', 'cache', mingit.url.split('/').pop()!);
  if (!existsSync(cached)) {
    const res = await fetch(mingit.url);
    if (!res.ok) throw new Error(`MinGit 下载失败:HTTP ${res.status} ${mingit.url}`);
    mkdirSync(dirname(cached), { recursive: true });
    writeFileSync(cached, Buffer.from(await res.arrayBuffer()));
  }
  const zip = readFileSync(cached);
  const sum = createHash('sha256').update(zip).digest('hex');
  if (sum !== mingit.sha256) {
    rmSync(cached);
    throw new Error(`MinGit 校验不符:得到 ${sum},应为 ${mingit.sha256}`);
  }
  for (const [name, data] of Object.entries(unzipSync(zip))) {
    if (name.endsWith('/')) continue;
    const file = join(dir, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
  }
  console.log(`MinGit ${relative(ROOT, dir)}`);
}

const skip = (base: string) => (src: string) => {
  const rel = relative(base, src).split(sep);
  // the top-level extensions/ of the staged Cortico is a junction to the developer's own data
  if (rel[0] === 'extensions') return false;
  // the Steam build's whale comes from the Workshop, and Gemini Chan is left out of it as the whale is
  if (STEAM && (rel[1] === 'whale' || rel[1] === 'kitten') && (rel[0] === 'web' || rel[0] === 'examples')) return false;
  return !rel.some((p) => ['node_modules', '.git', 'tests', 'scratch'].includes(p));
};

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync(join(ROOT, 'app'), join(OUT, 'app'), { recursive: true });
cpSync(join(ROOT, 'core'), join(OUT, 'core'), { recursive: true });
// the desktop-pet World (its notice.ts) tells Coo these after an update
cpSync(join(ROOT, 'docs', 'releases'), join(OUT, 'docs', 'releases'), { recursive: true });
cpSync(join(ROOT, 'build', 'cortico'), join(OUT, 'build', 'cortico'), { recursive: true, filter: (src) => !src.endsWith('.map') && skip(join(ROOT, 'build', 'cortico'))(src) });
// the settings window (app/main.cjs serves it)
cpSync(join(ROOT, 'build', 'console'), join(OUT, 'build', 'console'), { recursive: true, filter: (src) => !src.endsWith('.map') });
// the built-in extension packages' tarballs (core/prepare.ts installs them into the extensions directory)
cpSync(join(ROOT, 'build', 'builtin-packages'), join(OUT, 'build', 'builtin-packages'), { recursive: true });
writeFileSync(join(OUT, 'package.json'), JSON.stringify({
  name: rootPkg.name, productName: rootPkg.productName, version: rootPkg.version, description: rootPkg.description,
  license: rootPkg.license, author: rootPkg.author, homepage: rootPkg.homepage, type: 'module', main: 'app/main.cjs',
  dependencies: DEPS,
  optionalDependencies: OPTIONAL_DEPS,
  coopanion: STEAM ? { channel: 'steam', steamAppId: STEAM_APP_ID } : { channel: PORTABLE ? 'portable' : 'github' },
}, null, 2));
const NPM_INSTALL = ['install', '--omit=dev', '--no-audit', '--no-fund', '--loglevel=error', `--os=${process.platform}`];
run('npm', [...NPM_INSTALL, `--cpu=${ARCH}`], OUT);
if (STEAM) {
  // the package has every platform's Steam library beside an addon of its own; this build loads its own platform's library
  const own = process.platform === 'win32' ? 'win64' : MAC ? 'osx' : 'linux64';
  const dist = join(OUT, 'node_modules', 'steamworks.js', 'dist');
  for (const dir of ['win64', 'linux64', 'osx']) if (dir !== own) rmSync(join(dist, dir), { recursive: true, force: true });
  for (const file of readdirSync(join(dist, own))) if (!/^(lib)?steam_api(64)?\.(dll|so|dylib)$/.test(file)) rmSync(join(dist, own, file));
}
/** The native packages the Core and the pet load, for the target platform and one architecture: esbuild (tsx), koffi (computer use, Steam), sherpa-onnx (speech). */
const native = (arch: string) => [`@esbuild/${process.platform}-${arch}`, `@koromix/koffi-${process.platform}-${arch}`, `sherpa-onnx-${process.platform === 'win32' ? 'win' : process.platform}-${arch}`];
if (UNIVERSAL) {
  // npm installs one architecture's native packages; the other's come from the same lock file, installed beside
  const beside = join(ROOT, 'build', `app-${OTHER_ARCH}`);
  rmSync(beside, { recursive: true, force: true });
  mkdirSync(beside, { recursive: true });
  for (const file of ['package.json', 'package-lock.json']) cpSync(join(OUT, file), join(beside, file));
  run('npm', [...NPM_INSTALL, '--ignore-scripts', `--cpu=${OTHER_ARCH}`], beside);
  for (const name of native(OTHER_ARCH)) cpSync(join(beside, 'node_modules', name), join(OUT, 'node_modules', name), { recursive: true });
  rmSync(beside, { recursive: true, force: true });
}
const manifest = JSON.parse(readFileSync(join(OUT, 'package.json'), 'utf8')) as { dependencies: Record<string, string> };
const list = (name: string) => {
  // listed only now: npm must not fetch them, but electron-builder ships only listed dependencies
  manifest.dependencies[name] = (JSON.parse(readFileSync(join(OUT, 'node_modules', name, 'package.json'), 'utf8')) as { version: string }).version;
};
if (UNIVERSAL) native(OTHER_ARCH).forEach(list);
for (const name of WORKSPACE) {
  const from = join(ROOT, 'packages', name), page = join(from, 'dist', 'console');
  // the page the pet's npm package carries (pack-extensions.ts); the app has its own in build/console
  cpSync(from, join(OUT, 'node_modules', name), { recursive: true, filter: (src) => src !== page && skip(from)(src) });
  list(name);
}
writeFileSync(join(OUT, 'package.json'), JSON.stringify(manifest, null, 2));
if (process.platform === 'win32') await addMinGit(join(OUT, 'mingit'));
const { modules, bytes } = await writeCoreModules(OUT);
console.log(`core modules: ${modules} in ${(bytes / 1024 / 1024).toFixed(1)} MB`);
console.log(`app directory ready: ${relative(ROOT, OUT)}`);

const target = MAC ? '--mac' : process.platform === 'linux' ? '--linux' : '--win';
/**
 * The Windows on Arm installer has its own file name and its own update file, `latest-arm64.yml`: the channel goes
 * into the app's app-update.yml, where electron-updater reads which file to fetch. The x64 installer keeps the
 * names in electron-builder.yml, which the installed x64 copies update from.
 */
const WIN_ARM64 = process.platform === 'win32' && ARCH === 'arm64'
  ? [`-c.nsis.artifactName=Coopanion-Setup-${rootPkg.version}-arm64.exe`, '-c.publish.channel=latest-arm64'] : [];
/**
 * 7za compresses Arm64 executables through its ARM64 filter, which the installer's unpacker (nsis7z.dll) does not
 * know: it leaves those files out, and the install directory has no Coopanion.exe and no DLL. BCJ is a filter it
 * decodes. Only the installer's package is a 7z; the portable zip is not affected.
 */
if (WIN_ARM64.length) process.env.ELECTRON_BUILDER_7Z_FILTER = 'BCJ';
/**
 * The signing electron-builder.yml leaves to this script (the module header says when which applies). The
 * certificate is picked by the team id in its name. Steam's overlay is a library Steam injects through a DYLD
 * variable, which the hardened runtime drops unless the app is entitled to it; only the Steam build is.
 */
const macSigning = (): string[] => {
  if (!MAC_SIGN) return ['-c.mac.notarize=false'];
  let entitlements = join(ROOT, 'installer', 'mac-entitlements.plist');
  if (STEAM) {
    const plist = readFileSync(entitlements, 'utf8').replace('</dict>', '  <key>com.apple.security.cs.allow-dyld-environment-variables</key>\n    <true/>\n  </dict>');
    entitlements = join(ROOT, 'build', 'mac-entitlements.steam.plist');
    writeFileSync(entitlements, plist);
  }
  return [`-c.mac.identity=${process.env.APPLE_TEAM_ID}`, '-c.mac.hardenedRuntime=true', `-c.mac.entitlements=${entitlements}`, `-c.mac.entitlementsInherit=${entitlements}`];
};
const BUILDER_ARCH = UNIVERSAL ? 'universal' : ARCH;
run(join(ROOT, 'node_modules', '.bin', process.platform === 'win32' ? 'electron-builder.cmd' : 'electron-builder'), [target, ...PORTABLE ? ['zip'] : [], `--${BUILDER_ARCH}`, ...STEAM ? ['--dir'] : [], '--publish', 'never', '--projectDir', OUT, '--config', join(ROOT, 'electron-builder.yml'), ...WIN_ARM64, ...MAC ? macSigning() : [], ...process.argv.slice(2)], ROOT);

const NATIVE = [...native(ARCH), ...UNIVERSAL ? native(OTHER_ARCH) : []];
// the app directory electron-builder packed: dist/mac, dist/win-unpacked, dist/linux-unpacked for x64, with -<arch> otherwise
const packed = MAC
  ? join(ROOT, 'dist', BUILDER_ARCH === 'x64' ? 'mac' : `mac-${BUILDER_ARCH}`, `${rootPkg.productName as string}.app`, 'Contents', 'Resources', 'app')
  : join(ROOT, 'dist', `${process.platform === 'win32' ? 'win' : 'linux'}${ARCH === 'x64' ? '' : `-${ARCH}`}-unpacked`, 'resources', 'app');
const missing = NATIVE.filter((name) => !existsSync(join(packed, 'node_modules', name, 'package.json')));
if (missing.length > 0) {
  console.error(`打包出的应用缺少 ${process.platform}-${BUILDER_ARCH} 的原生包:${missing.join('、')}(${relative(ROOT, packed)})`);
  process.exit(1);
}
console.log(`native packages in ${relative(ROOT, packed)}: ${NATIVE.join(', ')}`);
