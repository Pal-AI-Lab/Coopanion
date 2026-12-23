// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { ConsolePageHost } from '../console/advanced/console-pages/host.ts';
import { S as WORLD } from '../console/advanced/features/worlds/strings.ts';
import { CONSOLE_PROTOCOL_VERSION } from '../console/base/protocol.ts';
import { S as UI } from '../console/base/ui/strings.ts';

afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); });

it('keeps a page\'s availability note when its panel replaces everything in its root', async () => {
  const root = document.createElement('div');
  document.body.append(root);
  const reason = 'Fixture World is not signed in.';
  const host = new ConsolePageHost({
    doc: document, root, overlayHost: document.body,
    loader: { resolvePanel: async () => ({ mount: (ctx) => { ctx.root.replaceChildren(ctx.ui.h('div', 'fixture-panel', 'Fixture panel')); } }), useStyle: () => ({ dispose() {} }) },
    router: { navigate() {}, addLeaveGuard: () => ({ dispose() {} }) },
    fetchManifest: async () => ({
      protocolVersion: CONSOLE_PROTOCOL_VERSION,
      framework: { capabilities: {} },
      providers: [{
        id: 'world:fixture', kind: 'world', label: 'Fixture World', availability: 'inactive', reason,
        panels: [{ id: 'main', title: 'Main' }], client: { js: 'fixture.js' },
      }],
    }),
    memo: { get: (_, fallback) => fallback, set() {} },
    createSocket: () => { throw new Error('no stream in this test'); },
    wsUrl: (path) => path,
    onError: (err) => { throw err; },
  });
  await host.load();
  await host.show('world:fixture');
  expect(root.querySelector('.fixture-panel')).not.toBeNull();
  expect(root.textContent).toContain(reason);
  expect(root.querySelector('.panelslot').textContent).not.toContain(reason);
  host.unmount();
});

/** A page host over one page whose manifest entry the test rewrites between fetches. */
const pageHost = (root, page, mount = () => {}) => new ConsolePageHost({
  doc: document, root, overlayHost: document.body,
  loader: { resolvePanel: async () => ({ mount }), useStyle: () => ({ dispose() {} }) },
  router: { navigate() {}, addLeaveGuard: () => ({ dispose() {} }) },
  fetchManifest: async () => ({ protocolVersion: CONSOLE_PROTOCOL_VERSION, framework: { capabilities: { config: true } }, providers: [page()] }),
  memo: { get: (_, fallback) => fallback, set() {} },
  createSocket: () => { throw new Error('no stream in this test'); },
  wsUrl: (path) => path,
  onError: (err) => { throw err; },
});

it('refetches the manifest on entering a page, then refresh() replaces changed header badges and keeps the tabs, the mounted panel and the nav', async () => {
  const root = document.createElement('div');
  document.body.append(root);
  let online = 0;
  let mounts = 0;
  let navChanges = 0;
  const host = pageHost(root, () => ({
    id: 'world:fixture', kind: 'world', label: 'Fixture World', availability: 'active',
    badges: [{ label: 'Online', value: String(online), tone: 'plain' }],
    panels: [{ id: 'one', title: 'One' }, { id: 'two', title: 'Two' }], client: { js: 'fixture.js' },
  }), () => { mounts++; });
  host.onNavChange(() => { navChanges++; });
  await host.load();
  online = 1;
  await host.show('world:fixture', 'one');
  await vi.waitFor(() => expect(root.textContent).toContain('Online 1'));
  const tabs = root.querySelector('.providertabs');

  online = 2;
  await host.refresh();
  expect(root.textContent).toContain('Online 2');
  expect(root.textContent).not.toContain('Online 1');
  expect(root.querySelector('.providertabs')).toBe(tabs);
  expect(mounts).toBe(1);
  expect(navChanges).toBe(1);
  host.unmount();
});

it('sends the page with a path request from a panel and from the page\'s settings', async () => {
  const picks = [];
  const group = { id: 'worlds.fixture', owner: 'world:fixture', schema: { title: 'Fixture', properties: { 'worlds.fixture.folder': { type: 'string', title: 'Folder', 'x-path': { kind: 'directory' } } } } };
  vi.stubGlobal('fetch', async (path, options) => {
    if (path === '/api/path-picker') { picks.push(JSON.parse(options.body)); return new Response(JSON.stringify({ path: null })); }
    if (path === '/api/config') return new Response(JSON.stringify({ groups: [{ group, values: { 'worlds.fixture.folder': '' } }] }));
    throw new Error(`Unexpected request: ${path}`);
  });
  const root = document.createElement('div');
  document.body.append(root);
  let panel;
  const host = pageHost(root, () => ({
    id: 'world:fixture', kind: 'world', label: 'Fixture World', availability: 'active', configGroups: ['worlds.fixture'],
    panels: [{ id: 'main', title: 'Main' }], client: { js: 'fixture.js' },
  }), (ctx) => { panel = ctx; });
  await host.load();
  await host.show('world:fixture', 'main');
  expect(await panel.pickPath({ kind: 'file' })).toBeNull();
  await host.show('world:fixture', '~config');
  await vi.waitFor(() => expect(root.querySelector('.pathpick')).not.toBeNull());
  root.querySelector('.pathpick').click();
  await vi.waitFor(() => expect(picks).toHaveLength(2));
  expect(picks).toMatchObject([{ kind: 'file', page: 'world:fixture' }, { kind: 'directory', page: 'world:fixture' }]);
  host.unmount();
});

it('refresh() redraws the header of a page that has no panel', async () => {
  const root = document.createElement('div');
  document.body.append(root);
  let state = 'idle';
  const host = pageHost(root, () => ({
    id: 'memory', kind: 'memory', label: 'Fixture Memory', availability: 'active',
    badges: [{ label: 'State', value: state, tone: 'plain' }],
  }));
  await host.load();
  await host.show('memory');
  expect(root.textContent).toContain('State idle');

  state = 'running';
  await host.refresh();
  expect(root.textContent).toContain('State running');
  host.unmount();
});

it('saving a value in the configuration tab and restarting the World each refetch the header badges, and the field stays mounted', async () => {
  const root = document.createElement('div');
  document.body.append(root);
  let pin = '';
  let starts = 1;
  vi.stubGlobal('fetch', async (path, options) => {
    const json = (body) => new Response(JSON.stringify(body), { status: 200 });
    if (path === '/api/worlds/restart') { starts++; return json({ ok: true }); }
    if (path === '/api/config' && options.method === 'POST') { pin = JSON.parse(options.body).values['worlds.fixture.pin']; return json({ ok: true, result: 'Saved' }); }
    if (path === '/api/config') {
      return json({ groups: [{
        group: { id: 'worlds.fixture', owner: 'world:fixture', schema: { title: 'Fixture', properties: { 'worlds.fixture.pin': { type: 'string', title: 'Pin' } } } },
        values: { 'worlds.fixture.pin': pin },
      }] });
    }
    throw new Error(`Unexpected request: ${path}`);
  });
  const host = pageHost(root, () => ({
    id: 'world:fixture', kind: 'world', label: 'Fixture World', availability: 'active',
    badges: [{ label: 'Pin', value: pin ? 'set' : 'unset', tone: 'plain' }, { label: 'Starts', value: String(starts), tone: 'plain' }],
    configGroups: ['worlds.fixture'],
  }));
  await host.load();
  await host.show('world:fixture', '~config');
  expect(root.textContent).toContain('Pin unset');

  const input = root.querySelector('.configview input');
  input.value = '123456';
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await vi.waitFor(() => expect(root.textContent).toContain('Pin set'));
  expect(root.querySelector('.configview input')).toBe(input);

  [...root.querySelectorAll('.actionbar button')].find((button) => button.textContent === WORLD.restartWorld).click();
  await vi.waitFor(() => [...document.querySelectorAll('.modal button')].find((button) => button.textContent === UI.confirm).click());
  await vi.waitFor(() => expect(root.textContent).toContain('Starts 2'));
  host.unmount();
});
