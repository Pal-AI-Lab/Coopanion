// Runs with the installed Electron executable in Node mode, and starts the installed Core as the app does.
const { existsSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');

const [app, data] = process.argv.slice(2).map((path) => resolve(path));
const { CoreHost } = require(join(app, 'app', 'core-host.cjs'));

const home = join(data, 'home');
const deploy = join(home, 'companion');
mkdirSync(deploy, { recursive: true });
writeFileSync(join(deploy, 'config.json'), JSON.stringify({ companion: { telemetry: false, autoUpdate: false } }));

/** What the start imports by path (scripts/core-modules.ts ENTRIES). A module the file lacks is loaded from disk, so a start alone would not show it. */
const ENTRIES = [
  'core/boot.ts', 'core/companion.ts', 'core/system-proxy.ts', 'core/steam/workshop.ts', 'build/cortico/src/extensions/runtime.ts',
  'build/cortico/bots/cormini/index.ts', 'build/cortico/bots/cormini/persona/persona.ts', 'build/cortico/bots/cormini/persona/config.ts',
];
const file = join(app, 'build', 'core-modules.json');
const { sources } = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { sources: {} };
const lacking = ENTRIES.filter((entry) => !sources[entry]);

const logDir = join(data, 'logs');
const core = new CoreHost({
  appRoot: app,
  logDir,
  resolveProxy: async () => 'DIRECT',
  env: { ...process.env, CORTICO_HOME: home, CORTICO_EXTENSIONS_DIR: join(data, 'extensions'), CORTICO_SUPERVISED: '1' },
});

function fail(reason) {
  console.error(reason);
  const log = join(logDir, 'core.log');
  if (existsSync(log)) console.error(readFileSync(log, 'utf8'));
  core.child?.kill('SIGKILL');
  process.exit(1);
}

if (lacking.length) fail(`${file} lacks ${lacking.join(', ')}`);
setTimeout(() => fail('Timed out starting or stopping the installed Core'), 30_000);
core.on('state', (state) => {
  if (state === 'restarting' || state === 'failed') fail('The installed Core exited before it was asked to');
});
core.once('ready', async () => {
  let code;
  core.child.once('exit', (exitCode, signal) => { code = exitCode ?? signal; });
  await core.stop();
  if (code !== 0) fail(`The installed Core exited with ${code}`);
  console.log(readFileSync(join(logDir, 'core.log'), 'utf8'));
  console.log('The installed Core started and shut down');
  process.exit(0);
});
core.start();
