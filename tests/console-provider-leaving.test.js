// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mountProviders } from '../console/advanced/features/providers/index.ts';
import { S } from '../console/advanced/features/providers/strings.ts';
import { S as COMMON } from '../console/base/ui/strings.ts';
import { createConsoleUi } from '../console/base/ui/index.ts';
import { Lifecycle } from '../console/base/lifecycle.ts';
import { Router } from '../console/base/router.ts';
const MODULE = { id: 'sample', title: 'Sample', description: '', defaultBaseUrl: 'https://model.test/v1',
  reasoningTiers: [{ id: 'off', label: 'off', thinking: false }], effortSuggestions: [], serviceTiers: [], sections: [],
  layout: [{ id: 'c', title: 'C', items: [{ field: 'baseUrl' }, { field: 'key' }, { field: 'model' }] }] };
const entry = (m, u='https://model.test/v1') => ({ kind: 'sample', baseUrl: u, multimodal: false, spec: { model: m, thinking: false }, secret: 'K' });
let life, store, gate, log, listGate, prices, module;
beforeEach(() => {
  localStorage.clear(); document.body.replaceChildren(); history.replaceState(null, '', '/#/providers');
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
  vi.stubGlobal('matchMedia', (media) => ({ media, matches: true, addEventListener() {}, removeEventListener() {} }));
  store = new Map([['a', { entry: entry('ma'), rev: 1 }], ['b', { entry: entry('mb'), rev: 1 }]]); gate = null; log = []; listGate = null; prices = () => []; module = MODULE;
  vi.stubGlobal('fetch', async (path, init) => {
    const json = (v, s = 200) => new Response(JSON.stringify(v), { status: s });
    const body = init?.body ? JSON.parse(init.body) : null;
    const det = (n) => ({ name: n, entry: structuredClone(store.get(n).entry), revision: 'r' + store.get(n).rev, secretConfigured: 'env', readiness: { state: 'ready' }, references: [] });
    if (path === '/api/providers' && init.method === 'GET' && listGate) await listGate;
    if (path === '/api/providers' && init.method === 'GET') return json({ scope: 's', active: 'a', providers: [...store].map(([name, v]) => ({ name, module: 'sample', moduleTitle: 'Sample', baseUrl: v.entry.baseUrl, model: v.entry.spec.model, readiness: { state: 'ready' }, revision: 'r' + v.rev })) });
    if (path === '/api/provider-modules') return json([module]);
    if (path === '/api/provider-modules/config') return json([]);
    if (path === '/api/provider-modules/prices') return json({ prices: prices(body.entry) });
    if (path === '/api/providers') { // create, as the hub does it
      log.push(body);
      if (body.copyFrom) { const s = store.get(body.copyFrom.name); if (!s || 'r' + s.rev !== body.copyFrom.revision) return json({ error: 'changed elsewhere' }, 409); }
      if (store.has(body.name)) return json({ error: 'name taken' }, 409);
      store.set(body.name, { entry: body.entry, rev: 1 });
      if (gate) await gate; if (init.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      return json(det(body.name));
    }
    const m = /^\/api\/providers\/([^/]+)(?:\/(\w+))?$/.exec(path);
    if (m && !m[2]) return store.has(m[1]) ? json(det(m[1])) : json({ error: 'nope' }, 404);
    if (m && m[2] === 'save') { if (gate) await gate; store.set(m[1], { entry: { ...body.entry, ...(body.secretValue ? { secret: 'NEW_KEY' } : {}) }, rev: store.get(m[1]).rev + 1 }); log.push(body); return json(det(m[1])); }
    if (m && m[2] === 'test') return json({ ok: true, status: 200, elapsedMs: 5, model: 'ma' });
    throw new Error('unexpected ' + path);
  });
});
afterEach(() => { life?.dispose(); vi.unstubAllGlobals(); });
const wait = (f) => vi.waitFor(f, { timeout: 3000 });
const sleep = (n = 60) => new Promise((r) => setTimeout(r, n));
async function mount() {
  life = new Lifecycle((e) => { throw e; }); const root = document.createElement('div'); document.body.append(root);
  const ui = createConsoleUi({ doc: document, overlayHost: document.body, signal: life.signal, memo: { get: (_, f) => f, set() {} } });
  const router = new Router({ win: window, confirmLeave: async () => true }); life.own(router.start());
  mountProviders({ root, ui, router, route: router.route, signal: life.signal, lifecycle: life, capabilities: {}, onError: (e) => { throw e; } });
  await wait(() => expect(root.querySelector('.connection-actions')).not.toBeNull());
  const card = (n) => root.querySelector(`.connection-card[data-provider="${n}"]`);
  const field = (l) => root.querySelector(`input[aria-label="${l}"]`);
  const type = (l, v) => { const i = field(l); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
  const button = (t) => [...root.querySelectorAll('.connection-actions button')].find((b) => b.textContent === t);
  const open = async (n) => { card(n).click(); await sleep(); };
  return { root, card, field, type, button, open };
}
it('a read of the list that answers after a newer one is not shown', async () => {
  const p = await mount();
  let release; const read = globalThis.fetch;
  // the periodic read is held back with the list as it was; the save below reads the list again
  vi.stubGlobal('fetch', async (path, init) => {
    const answer = await read(path, init);
    if (path === '/api/providers' && init.method === 'GET' && !release) await new Promise((done) => { release = done; });
    return answer;
  });
  await vi.waitFor(() => expect(release).toBeDefined(), { timeout: 8000 });
  p.type(S.model, 'newer'); p.button(COMMON.save).click();
  await wait(() => expect(store.get('a').rev).toBe(2)); await sleep();
  release(); await sleep();
  expect(p.card('a').textContent).toContain('newer');
}, 15000);
it('an edit takes back a test result, and one still running is not shown', async () => {
  const p = await mount(); p.button(S.test).click();
  await wait(() => expect(p.root.querySelector('.connection-test').textContent).toContain('200'));
  p.type(S.url, 'https://wrong.test/v1');
  expect(p.root.querySelector('.connection-test').textContent).toBe('');
  p.button(S.test).click(); p.type(S.url, 'https://other.test/v1'); await sleep();
  expect(p.root.querySelector('.connection-test').textContent).toBe('');
  expect(p.button(S.test).disabled).toBe(false);
});
it('a key typed for a saved connection stays while another is open, and is not written to storage', async () => {
  const p = await mount(); await p.open('b'); p.type(S.key, 'sk-new'); await sleep();
  await p.open('a'); await p.open('b');
  expect(p.field(S.key).value).toBe('sk-new');
  expect(JSON.stringify({ ...localStorage })).not.toContain('sk-new');
});
it('a new card left while it saves is not kept as a draft', async () => {
  const p = await mount(); p.card('b').querySelector('.connection-copy').click(); await sleep(120);
  let go; gate = new Promise((r) => { go = r; });
  p.button(COMMON.save).click(); await sleep(); await p.open('a'); go();
  await wait(() => expect(store.size).toBe(3));
  await wait(() => expect(p.card('/new')).toBeNull());
  expect(p.card('a').getAttribute('aria-current') ?? p.card('a').className).toMatch(/true|selected/);
});
it('a copy saves after its source was saved again, and with a typed key does not need the source', async () => {
  const p = await mount(); p.card('b').querySelector('.connection-copy').click(); await sleep(120);
  expect(p.field(S.key).placeholder).not.toBe(S.keyEmpty);
  store.get('b').rev = 2;
  p.button(COMMON.save).click();
  await wait(() => expect(store.size).toBe(3));
  expect(log.map((body) => body.copyFrom?.revision)).toEqual(['r1', 'r2']);
  p.card('b').querySelector('.connection-copy').click(); await sleep(120);
  store.delete('b'); p.type(S.key, 'own'); p.button(COMMON.save).click();
  await wait(() => expect(store.size).toBe(3));
  expect(log.at(-1)).not.toHaveProperty('copyFrom');
});
it('an edit made while saving stays, unsaved', async () => {
  const p = await mount(); p.type(S.url, 'https://first.test/v1');
  let go; gate = new Promise((r) => { go = r; });
  p.button(COMMON.save).click(); await sleep(); p.type(S.url, 'https://second.test/v1'); go();
  await wait(() => expect(store.get('a').entry.baseUrl).toBe('https://first.test/v1'));
  await sleep(120);
  expect(p.field(S.url).value).toBe('https://second.test/v1');
  gate = null; p.button(COMMON.save).click();
  await wait(() => expect(store.get('a').entry.baseUrl).toBe('https://second.test/v1'));
});
it('a first key stays with the connection when something else is edited while it saves', async () => {
  delete store.get('a').entry.secret;
  const p = await mount(); p.type(S.key, 'sk-first');
  let go; gate = new Promise((r) => { go = r; });
  p.button(COMMON.save).click(); await sleep(); p.type(S.url, 'https://second.test/v1'); go();
  await wait(() => expect(store.get('a').entry.secret).toBe('NEW_KEY'));
  await wait(() => expect(p.field(S.key).value).toBe(''));
  gate = null; p.button(COMMON.save).click();
  await wait(() => expect(store.get('a').entry.baseUrl).toBe('https://second.test/v1'));
  expect(store.get('a').entry.secret).toBe('NEW_KEY');
});
it('an edit made after a new card is saved and before the list is read again goes to the saved one', async () => {
  const p = await mount(); p.card('b').querySelector('.connection-copy').click(); await sleep(120);
  const name = p.field(S.name).value;
  let go; listGate = new Promise((r) => { go = r; });
  p.button(COMMON.save).click();
  await wait(() => expect(store.has(name)).toBe(true)); await sleep();
  p.type(S.url, 'https://later.test/v1'); go(); listGate = null;
  await wait(() => expect(p.card(name)).not.toBeNull()); await sleep(120);
  expect(p.card('/new')).toBeNull();
  expect(p.field(S.url).value).toBe('https://later.test/v1');
  expect(p.card(name).querySelector('.connection-state').dataset.mode).toBe('draft');
});
it('the price a new model brings does not take back a test result', async () => {
  module = { ...MODULE, layout: [{ id: 'c', title: 'C', items: [{ field: 'baseUrl' }, { field: 'model' }] }, { id: 'p', title: 'P', items: [{ field: 'pricing' }] }] };
  prices = (entry) => [{ models: ['*'], currency: 'USD', basis: 'marginal', source: 'x', rules: [{ meter: 'output', perMillion: entry.spec.model === 'mz' ? 9 : 3 }] }];
  const p = await mount();
  [...p.root.querySelectorAll('.pricing-modes .seg')].find((b) => b.textContent === S.pricingModes.manual).click();
  p.type(S.model, 'mz'); p.button(S.test).click();
  await wait(() => expect(p.root.querySelector('.connection-test').textContent).toContain('200'));
  await wait(() => expect(p.field(S.rateOutput).value).toBe('9'));
  expect(p.root.querySelector('.connection-test').textContent).toContain('200');
});
