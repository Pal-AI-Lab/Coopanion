// @vitest-environment jsdom
/** 「其他设备」 on the 「习惯」 page (console/features/devices), against a server that keeps the link state as Core does. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { transferableAbortController } from 'node:util';
import { petPage } from '../console/features/pet/index.ts';
import { S } from '../console/features/devices/strings.ts';
import { S as UI } from '../console/base/ui/strings.ts';
import { createConsoleUi } from '../console/base/ui/index.ts';
import { Lifecycle } from '../console/base/lifecycle.ts';

const nativeFetch = globalThis.fetch;
const PHONE = { id: 'h1', app: { id: 'fixture-app', name: 'Fixture app', version: '1.0.0' }, device: '客厅的平板', pairedAt: '2026-12-20T08:00:00.000Z', worlds: [], connected: false };
let server, life, link, code, down, refuse, hold, removed;

/** Core's side: the state changes only here, and `pairing` ends when the code is used or over. */
function answer(method, url) {
  if (down) return [503, { error: 'offline' }];
  if (method === 'POST' && refuse) return [500, { error: refuse }];
  if (url === '/api/link') return [200, link];
  if (url === '/api/link/settings') return [200, link];
  if (url === '/api/link/code') { link = { ...link, pairing: true }; return [200, code]; }
  const gone = /^\/api\/link\/hubs\/(.+)\/remove$/.exec(url);
  if (gone) {
    removed.push(gone[1]);
    link = { ...link, hubs: link.hubs.filter((hub) => hub.id !== gone[1]), worlds: link.worlds.filter((world) => world.hub.id !== gone[1]) };
    return [200, { ok: true }];
  }
  if (url === '/api/worlds') return [200, { worlds: [{ id: 'handset', label: '平板' }] }];
  if (url === '/api/config') return [200, { groups: [] }];
  if (url.startsWith('/api/config/options/')) return [200, { options: [] }];
  if (url.endsWith('/panels/pet/state')) return [200, {}];
  return [404, { error: url }];
}

beforeEach(async () => {
  link = { enabled: true, port: 17790, listening: true, addresses: ['192.0.2.7:17790'], pairing: false, hubs: [], worlds: [] };
  code = { code: '204816', expiresAt: new Date(Date.now() + 600_000).toISOString(), addresses: ['192.0.2.7:17790'], uri: 'cortico-link://192.0.2.7:17790?core=c1&code=204816' };
  down = false; refuse = ''; hold = null; removed = [];
  document.body.replaceChildren();
  history.replaceState(null, '', '/#/pet');
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    if (req.url === '/api/link/settings' && !refuse && !down) { const { enabled } = JSON.parse(body); link = { ...link, enabled, listening: enabled, pairing: false }; }
    const [status, reply] = answer(req.method, req.url);
    const text = JSON.stringify(reply);
    // a reply worked out now and sent later: a read that a change overtakes
    if (hold && req.url === '/api/link') await hold;
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(text);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  vi.stubGlobal('fetch', (path, opts) => {
    const controller = transferableAbortController();
    const abort = () => controller.abort(opts.signal.reason);
    if (opts.signal?.aborted) abort();
    opts.signal?.addEventListener('abort', abort, { once: true });
    return nativeFetch(new URL(path, base), { ...opts, signal: controller.signal }).finally(() => opts.signal?.removeEventListener('abort', abort));
  });
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
});

afterEach(async () => {
  life?.dispose();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  document.body.replaceChildren();
});

const poll = () => vi.advanceTimersByTimeAsync(3000);
const text = (el) => el.textContent.trim();
/** The dialog on top, and a press of its button. */
const dialog = () => document.querySelector('.confirm-card');
const press = (el, label) => [...el.querySelectorAll('button')].find((b) => text(b) === label).click();

async function mount(capabilities = { link: true, worlds: true }) {
  life = new Lifecycle((err) => { throw err; });
  const root = document.createElement('div');
  document.body.append(root);
  const ui = createConsoleUi({ doc: document, overlayHost: document.body, signal: life.signal, memo: { get: (_, fallback) => fallback, set() {} } });
  const refreshNav = vi.fn(async () => {});
  await petPage.mount({ root, ui, signal: life.signal, lifecycle: life, capabilities, refreshNav, router: { navigate() {} }, onError(err) { throw err; } });
  const sheet = root.querySelector('.device-pair')?.closest('.sheet');
  if (!sheet) return { root };
  const toggle = sheet.querySelector('input[type="checkbox"]');
  const $ = (selector) => sheet.querySelector(selector);
  await vi.waitFor(() => expect(toggle.disabled && !$('[role="alert"]').textContent).toBe(false));
  /** The rows that only mean something with the switch on. */
  const opened = $('.device-pair').closest('.companion-row').parentElement;
  const names = () => [...sheet.querySelectorAll('.device-name')].map(text);
  const makeCode = async () => { press(sheet, S.create); await vi.waitFor(() => expect($('.device-card').hidden).toBe(false)); };
  return { root, sheet, toggle, $, opened, names, makeCode, refreshNav };
}

it('is left out, with its tab, when Core has no other devices to offer', async () => {
  const { root } = await mount({ worlds: true });
  expect(root.querySelector('.sectiontabs')).not.toBeNull();
  expect(root.textContent).not.toContain(S.title);
});

it('shows how to add a device only while the switch is on', async () => {
  link = { ...link, enabled: false, listening: false };
  const { toggle, opened, root } = await mount();
  expect(text(root.querySelector('.sectiontabs'))).toContain(S.title);
  expect(toggle.checked).toBe(false);
  expect(opened.hidden).toBe(true);
  toggle.click();
  await vi.waitFor(() => expect(opened.hidden).toBe(false));
  expect(link.enabled).toBe(true);
  toggle.click();
  await vi.waitFor(() => expect(opened.hidden).toBe(true));
  expect(link.enabled).toBe(false);
});

it('gives a code with its address, as digits and as a QR code, until a device uses it', async () => {
  const { $, names, makeCode, refreshNav } = await mount();
  expect($('.device-none').textContent).toBe(S.none);
  await makeCode();
  expect($('.device-code').textContent).toBe('204816');
  expect($('.device-facts code').textContent).toBe('192.0.2.7:17790');
  expect($('.qrcode').getAttribute('aria-label')).toBe(S.pairQr);
  expect($('.device-countdown').textContent).toMatch(/9:\d\d|10:00/);
  await poll();
  await vi.waitFor(() => expect($('.device-card').hidden).toBe(false));

  link = { ...link, pairing: false, hubs: [PHONE] };
  await poll();
  await vi.waitFor(() => expect($('.device-card').hidden).toBe(true));
  expect(document.querySelector('.toast').textContent).toContain(S.pairDone('客厅的平板'));
  expect(names()).toEqual(['客厅的平板']);
  expect($('.device-status').textContent).toBe(S.offline);
  expect(refreshNav).not.toHaveBeenCalled();

  // its World arrives with the connection: named by its label, and listed in the rail
  link = { ...link, hubs: [{ ...PHONE, worlds: ['handset'], connected: true }], worlds: [{ id: 'handset', package: { name: 'cortico-world-handset', version: '1.0.0' }, connected: true, hub: { id: 'h1', app: 'Fixture app', device: PHONE.device } }] };
  await poll();
  await vi.waitFor(() => expect($('.device-row').textContent).toContain(S.gives('平板')));
  expect($('.device-status').textContent).toBe(S.online);
  expect(refreshNav).toHaveBeenCalledTimes(1);
});

it('keeps the code when a read sent before it arrives after it', async () => {
  const { $, makeCode } = await mount();
  let release;
  hold = new Promise((resolve) => { release = resolve; });
  // differs from the state shown, so it would be taken up if it still counted
  link = { ...link, addresses: ['192.0.2.8:17790'] };
  await poll();
  await makeCode();
  hold = null; release();
  await new Promise((resolve) => setTimeout(resolve, 80));
  expect($('.device-card').hidden).toBe(false);
});

it('says so when a code ends without a device, and gives a new one from the card', async () => {
  const { $, makeCode, sheet } = await mount();
  await makeCode();
  code = { ...code, code: '731009' };
  press(sheet, S.renew);
  await vi.waitFor(() => expect($('.device-code').textContent).toBe('731009'));
  link = { ...link, pairing: false };
  await poll();
  await vi.waitFor(() => expect($('.device-card').hidden).toBe(true));
  expect($('.device-ended').textContent).toBe(S.pairEnded);
  expect(document.querySelector('.toast')).toBeNull();
});

it('explains a computer without an address instead of showing a QR code that leads nowhere', async () => {
  code = { ...code, addresses: [], uri: null };
  const { $, makeCode } = await mount();
  await makeCode();
  expect($('.qrcode')).toBeNull();
  expect($('.device-facts').textContent).toContain(S.pairNoAddress);
  expect($('.device-card').textContent).not.toContain(S.pairHelp);
});

it('lists every address of a computer that has several, and says to try another', async () => {
  code = { ...code, addresses: ['192.0.2.7:17790', '198.51.100.4:17790'] };
  const { sheet, $, makeCode } = await mount();
  await makeCode();
  expect([...sheet.querySelectorAll('.device-facts code')].map(text)).toEqual(code.addresses);
  expect($('.device-facts').textContent).toContain(S.pairManyAddresses);
});

it('removes a device after saying what Coo loses', async () => {
  link = { ...link, hubs: [{ ...PHONE, worlds: ['handset'], connected: true }], worlds: [{ id: 'handset', package: { name: 'cortico-world-handset', version: '1.0.0' }, connected: true, hub: { id: 'h1', app: 'Fixture app', device: PHONE.device } }] };
  const { $, names, refreshNav } = await mount();
  await vi.waitFor(() => expect($('.device-row').textContent).toContain(S.gives('平板')));
  press($('.device-row'), S.remove);
  expect(dialog().textContent).toContain(S.removeTitle('客厅的平板'));
  expect(dialog().textContent).toContain(S.removeBody('平板'));
  press(dialog(), UI.cancel);
  await vi.waitFor(() => expect(dialog()).toBeNull());
  expect(removed).toEqual([]);
  press($('.device-row'), S.remove);
  press(dialog(), S.remove);
  await vi.waitFor(() => expect(names()).toEqual([]));
  expect(removed).toEqual(['h1']);
  expect($('.device-none')).not.toBeNull();
  expect(refreshNav).toHaveBeenCalledTimes(1);
});

it('says why no device can connect: the port did not open, or Core cannot be read, until it can', async () => {
  link = { ...link, listening: false, addresses: [] };
  const { $, sheet } = await mount();
  await vi.waitFor(() => expect($('[role="alert"]').textContent).toBe(S.portClosed(17790)));
  expect([...sheet.querySelectorAll('button')].find((b) => text(b) === S.create).disabled).toBe(true);
  down = true;
  await poll();
  await vi.waitFor(() => expect($('[role="alert"]').textContent).toBe(S.loadFailed('offline')));
  // readable again with nothing changed: the reason from before is back
  down = false;
  await poll();
  await vi.waitFor(() => expect($('[role="alert"]').textContent).toBe(S.portClosed(17790)));
  link = { ...link, listening: true };
  await poll();
  await vi.waitFor(() => expect($('[role="alert"]').hidden).toBe(true));
  expect([...sheet.querySelectorAll('button')].find((b) => text(b) === S.create).disabled).toBe(false);
});

it('puts the switch back and says why when Core refuses it', async () => {
  const { toggle, opened } = await mount();
  refuse = 'port taken';
  toggle.click();
  await vi.waitFor(() => expect(toggle.checked).toBe(true));
  await vi.waitFor(() => expect(document.body.textContent).toContain(S.failed('port taken')));
  expect(toggle.disabled).toBe(false);
  expect(opened.hidden).toBe(false);
});
