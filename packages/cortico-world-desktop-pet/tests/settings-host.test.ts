/**
 * The World's side of its own settings window, over a stand-in for host/settings-main.cjs: a process that writes down what
 * it is told, and says it has a window open the way the real one does.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { SettingsHost } from '../src/settings-host.ts';

const CORE = { url: 'http://127.0.0.1:7777', headers: { authorization: 'Bearer k' } };
let dir: string;
let language: 'zh' | 'en';
let hosts: SettingsHost[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pet-settings-'));
  language = 'zh';
  hosts = [];
  writeFileSync(join(dir, 'index.html'), '');
  // one file for each process, a line for each message; it ends with the test's directory
  writeFileSync(join(dir, 'main.cjs'), `
    const { appendFileSync, existsSync, writeFileSync } = require('node:fs');
    const data = process.argv.find((a) => a.startsWith('--data=')).slice(7);
    writeFileSync(data + '/open', '');
    process.on('message', (m) => {
      appendFileSync(data + '/' + process.pid + '.log', JSON.stringify(m) + '\\n');
      // closed by the person on its voice page
      if (m.route === '#/voice') { process.send({ route: '#/voice' }); setTimeout(() => process.exit(0), 100); }
    });
    setInterval(() => { if (!existsSync(__filename)) process.exit(0); }, 50);
  `);
});
afterEach(async () => {
  for (const host of hosts) host.release();
  rmSync(join(dir, 'main.cjs'));
  await new Promise((done) => setTimeout(done, 200));
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const host = (electron: string | null = process.execPath) => {
  const made = new SettingsHost({ dir: join(dir, 'data'), electron: () => electron, core: () => CORE, language: () => language, warn: (line) => { throw new Error(line); } }, { page: dir, main: join(dir, 'main.cjs') });
  hosts.push(made);
  return made;
};
/** What each process was told, in the order they started. */
const heard = () => {
  try { return readdirSync(join(dir, 'data')).filter((f) => f.endsWith('.log')).map((f) => readFileSync(join(dir, 'data', f), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as unknown)); }
  catch { return []; }
};

it('starts one process for the window and tells it of a new language', async () => {
  const settings = host();
  settings.sync();
  settings.open('#/chat');
  settings.open('');
  await expect.poll(heard).toEqual([[{ core: CORE, language: 'zh', route: '#/chat' }, { core: CORE, language: 'zh', route: '' }]]);
  settings.sync();
  language = 'en';
  settings.sync();
  await expect.poll(() => heard()[0]).toHaveLength(3);
  expect(heard()[0]!.at(-1)).toEqual({ core: CORE, language: 'en' });
});

it('opens again where it was closed', async () => {
  const settings = host();
  settings.open('#/voice');
  await expect.poll(heard).toHaveLength(1);
  await new Promise((done) => setTimeout(done, 500));
  settings.open('');
  await expect.poll(heard).toHaveLength(2);
  expect(heard().map((process) => process[0])).toEqual([1, 2].map(() => ({ core: CORE, language: 'zh', route: '#/voice' })));
});

it('leaves the window open when the World stops, and the next World says where Core is', async () => {
  const before = host();
  before.open('#/dress');
  await expect.poll(heard).toHaveLength(1);
  before.release();
  const after = host();
  after.sync();
  await expect.poll(heard).toHaveLength(2);
  expect(heard()).toContainEqual([{ core: CORE, language: 'zh' }]);
});

it('starts nothing for a window that is not open', async () => {
  const settings = host();
  settings.sync();
  settings.hideSettings();
  await new Promise((done) => setTimeout(done, 500));
  expect(heard()).toEqual([]);
});
