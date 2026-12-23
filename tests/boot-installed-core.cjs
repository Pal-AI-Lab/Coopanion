// Runs with the installed Electron executable in Node mode, and starts the installed Core and desktop pet as the app does.
const { existsSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');

const [app, data] = process.argv.slice(2).map((path) => resolve(path));
const { CoreHost } = require(join(app, 'app', 'core-host.cjs'));
const { PetHost } = require(join(app, 'app', 'pet-host.cjs'));

const home = join(data, 'home');
const deploy = join(home, 'companion');
mkdirSync(deploy, { recursive: true });
writeFileSync(join(deploy, 'config.json'), JSON.stringify({ worlds: { 'desktop-pet': { enabled: true, telemetry: false, autoUpdate: false, window: { enabled: false } } } }));

/** What the two processes import by path (scripts/core-modules.ts ENTRIES). A module the file lacks is loaded from disk, so a start alone would not show it. */
const ENTRIES = [
  'core/boot.ts', 'core/prepare.ts', 'core/pet.ts', 'core/system-proxy.ts',
  'build/cortico/src/extensions/runtime.ts', 'build/cortico/src/launcher.ts', 'build/cortico/src/worlds/console/definition.ts',
  'build/cortico/bots/cormini/index.ts',
];
const file = join(app, 'build', 'core-modules.json');
const { sources } = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { sources: {} };
const lacking = ENTRIES.filter((entry) => !sources[entry]);

const options = {
  appRoot: app,
  logDir: join(data, 'logs'),
  resolveProxy: async () => 'DIRECT',
  env: { ...process.env, CORTICO_HOME: home, CORTICO_EXTENSIONS_DIR: join(data, 'extensions'), CORTICO_SUPERVISED: '1' },
};
const core = new CoreHost(options), pet = new PetHost(options);

function printLogs(print) {
  for (const { logFile } of [core, pet]) if (existsSync(logFile)) print(readFileSync(logFile, 'utf8'));
}
function fail(reason) {
  console.error(reason);
  printLogs(console.error);
  for (const host of [core, pet]) host.child?.kill('SIGKILL');
  process.exit(1);
}
async function stop(name, host) {
  let code;
  host.child.once('exit', (exitCode, signal) => { code = exitCode ?? signal; });
  await host.stop();
  if (code !== 0) fail(`The installed ${name} exited with ${code}`);
}

if (lacking.length) fail(`${file} lacks ${lacking.join(', ')}`);
setTimeout(() => fail('Timed out starting or stopping the installed Core and pet'), 60_000);
for (const [name, host] of [['Core', core], ['pet', pet]]) {
  host.on('state', (state) => {
    if (state === 'restarting' || state === 'failed') fail(`The installed ${name} exited before it was asked to`);
  });
}
core.once('ready', async () => {
  pet.tell({ type: 'companion:core', core: { port: core.port, token: core.token } });
  // answered by the pet's process, once it has connected
  const panel = `http://127.0.0.1:${core.port}/api/webui/providers/${encodeURIComponent('world:desktop-pet')}/panels/pet/state`;
  const ask = () => fetch(panel, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"args":[]}' }).then((res) => res.ok, () => false);
  while (!await ask()) await new Promise((r) => setTimeout(r, 250));
  await stop('pet', pet);
  await stop('Core', core);
  printLogs(console.log);
  console.log('The installed Core and pet started, connected and shut down');
  process.exit(0);
});
core.start();
pet.start();
