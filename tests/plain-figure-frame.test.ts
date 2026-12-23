// scripts/plain-figure-frame.ts: what Claude's browser pane gets from the test Core, and that no other browser gets it.
import { readFileSync } from 'node:fs';
import { createServer, ServerResponse, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';

const WEB = new URL('../packages/cortico-world-desktop-pet/', import.meta.url);
const source = readFileSync(new URL('web/body-host.js', WEB), 'utf8');
const { writeHead, end } = ServerResponse.prototype;
let server: Server, at = '';

beforeAll(async () => {
  await import('../scripts/plain-figure-frame.ts');
  server = createServer((req, res) => {
    res.writeHead(200, { 'content-security-policy': "sandbox allow-scripts; default-src 'none'" });
    res.end(req.url === '/web/body-host.js' ? Buffer.from(source) : 'page');
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  Object.assign(ServerResponse.prototype, { writeHead, end });
  await new Promise((done) => server.close(done));
});

const get = async (path: string, agent: string) => {
  const res = await fetch(at + path, { headers: { 'user-agent': agent } });
  return { csp: res.headers.get('content-security-policy'), text: await res.text() };
};

it('leaves the frame\'s sandbox out for Claude\'s browser pane only', async () => {
  const pane = 'Mozilla/5.0 Claude/19.1 Chrome/156.0', chrome = 'Mozilla/5.0 Chrome/156.0';
  expect((await get('/web/body-host.js', pane)).text).not.toContain("setAttribute('sandbox'");
  expect((await get('/figure-frame?pack=coo', pane)).csp).toBe("default-src 'none'");
  expect((await get('/web/body-host.js', chrome)).text).toBe(source);
  expect((await get('/figure-frame?pack=coo', chrome)).csp).toContain('sandbox allow-scripts');
  expect((await get('/packs/a/b.js', pane)).csp).toContain('sandbox allow-scripts');
});

it('finds the directive it leaves out in the server\'s own CSP', () => {
  expect(readFileSync(new URL('src/server.ts', WEB), 'utf8')).toContain("'sandbox allow-scripts', \"default-src 'none'\"");
});
