/** Which starts with `--core` have to pair: the code in a shortcut is good for one use, and the shortcut stays. */
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { HubHost } = createRequire(import.meta.url)('../app/hub-host.cjs');

let dir, server, url, paired, knows;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'coo-hub-host-'));
  paired = [];
  knows = true;
  // the Hub's own interface and the Core, in one server
  server = createServer((req, res) => {
    if (req.url === '/api/run/lifecycle') { res.writeHead(knows ? 200 : 401).end('{}'); return; }
    let text = '';
    req.on('data', (chunk) => { text += chunk; });
    req.on('end', () => {
      const { code } = JSON.parse(text);
      paired.push(code);
      res.writeHead(code === '111111' ? 200 : 403).end(JSON.stringify(code === '111111' ? {} : { error: 'used code' }));
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  url = `http://127.0.0.1:${server.address().port}`;
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  rmSync(dir, { recursive: true, force: true });
});

function host(core, code) {
  const hub = new HubHost({ appRoot: dir, logDir: dir, env: {}, resolveProxy: async () => 'DIRECT' }, {
    dir, core, code, version: '1', language: () => 'en',
    text: () => ({ remoteUnpaired: (at) => `unpaired ${at}`, remoteRefused: (at, detail) => `refused ${at}: ${detail}` }),
  });
  hub.control = { url, headers: {} };
  return hub;
}
const start = (core, code) => {
  const hub = host(core, code);
  hub.target = { url, token: 't' };
  return hub.join();
};

it('pairs once, then starts with the same arguments and their used code', async () => {
  const first = host('192.168.1.5:17790', '111111');
  expect(await first.join()).toBe(null);
  expect(await start('192.168.1.5:17790', '111111')).toBe(null);
  expect(await start('192.168.1.5:17790', '')).toBe(null);
  expect(paired).toEqual(['111111']);
});

it('pairs again when another Core is asked for or this one no longer knows the device', async () => {
  await host('192.168.1.5:17790', '111111').join();
  expect(await start('192.168.1.6:17790', '')).toBe('unpaired 192.168.1.6:17790');
  knows = false;
  expect(await start('192.168.1.5:17790', '')).toBe('unpaired 192.168.1.5:17790');
  expect(await start('192.168.1.5:17790', '222222')).toBe('refused 192.168.1.5:17790: used code');
  expect(await start('192.168.1.5:17790', '111111')).toBe(null);
});

it('starts while the Core is away', async () => {
  await host('192.168.1.5:17790', '111111').join();
  const hub = host('192.168.1.5:17790', '');
  hub.target = { url: 'http://127.0.0.1:1', token: 't' };
  expect(await hub.join()).toBe(null);
});
