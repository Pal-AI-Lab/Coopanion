/**
 * The WebUI HTTP API as the settings window uses it (console/), against a real Cortico bot: the
 * routes, the request shapes they take and the fields of the replies the window reads. A Cortico
 * change to one of these fails here. The bot is Cormini with a `probe` World standing in for the
 * desktop-pet World's panel and stream, and an empty extensions directory; delivery stays paused, so no
 * model is called. Routes that reach the npm registry (extension search, updates, package details,
 * install, uninstall) or GitHub (the market's sign-in, comments, votes once signed in) and the native path
 * picker's dialog are not called. Coo Pet Provider is registered as the app does, for
 * the layout the endpoint editor draws. Another device is a World's code in this process that connects over
 * Cortico Link to the port for other devices, which listens on 127.0.0.1 here.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { WebSocket } from 'ws';
import { createBot, type Bot, type BotDefinition } from 'cortico/bot.ts';
import type { CoreConfig, WorldStreamSocket } from 'cortico/core/types.ts';
import { loadDeployment } from 'cortico/deploy.ts';
import { loadExtensions } from 'cortico/extensions.ts';
import { runLinkBody, type LinkBody } from 'cortico/link/body.ts';
import { webSocketLink } from 'cortico/link/transport-ws.ts';
import { withWorlds, type WorldDefinition } from 'cortico/world.ts';
import { CONSOLE } from 'cortico/worlds/console/definition.ts';
import { registerProviderModules } from 'cortico/providers/registry.ts';
import { CONNECTION_FIELDS } from 'cortico/providers/webui/types.ts';
import COO from 'cortico-provider-coo';

const CORTICO = resolve(import.meta.dirname, '../vendor/cortico');
const PROBE_PAGE = 'world:probe';
const LANGUAGE_KIND = 'probe.language';
/** While set, the probe's environment prompt fails to render. */
let envFails = false;

/** Stands in for the desktop-pet World: one panel whose methods echo, and a stream that greets and echoes. */
const PROBE: WorldDefinition = {
  id: 'probe',
  label: 'Probe',
  defaults: () => ({ enabled: false }),
  configOptions: (kind) => (kind === LANGUAGE_KIND ? [{ value: 'en', label: 'English' }] : []),
  create: () => ({
    id: 'probe',
    envPromptVars: () => {
      if (envFails) throw new Error('probe environment failed');
      return {};
    },
    tools: () => [],
    start: async () => {},
    stop: async () => {},
    webUi: () => ({
      panels: [{ id: 'pet', title: 'Pet' }],
      invoke: async (_panel: string, method: string, args: unknown[]) => {
        if (method === 'fail') throw new Error('probe failed');
        return { method, args };
      },
      stream: (_panel: string, socket: WorldStreamSocket) => {
        socket.send(JSON.stringify({ type: 'hello' }));
        socket.onMessage((text) => socket.send(text));
      },
    }),
  }),
};

let dir: string;
let bot: Bot<CoreConfig>;
let base: string;

const get = (path: string) => fetch(`${base}${path}`);
const post = (path: string, body?: unknown) => fetch(`${base}${path}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body ?? {}),
});
const json = async (res: Response) => ({ status: res.status, body: await res.json() as Record<string, any> });

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'coo-console-api-'));
  mkdirSync(join(dir, 'providers', 'fixture'), { recursive: true });
  // a closed local port: the endpoint test fails without leaving the machine
  writeFileSync(join(dir, 'providers', 'fixture', 'config.json'), JSON.stringify({ kind: 'openai-responses-compat', baseUrl: 'http://127.0.0.1:9/v1', spec: { model: 'test-model', thinking: false } }));
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ activeProvider: 'fixture' }));
  registerProviderModules([COO]);
  const cormini = (await import(join(CORTICO, 'bots', 'cormini', 'index.ts'))).default as BotDefinition<CoreConfig>;
  const definition = withWorlds({ ...cormini, declares: [...(cormini.declares ?? []), PROBE.id] }, [CONSOLE, PROBE] as WorldDefinition[]);
  const loaded = loadDeployment(definition, dir, CORTICO);
  loaded.config.web.port = 0;
  loaded.config.link = { enabled: false, port: 0, host: '127.0.0.1' };
  process.env.CORTICO_EXTENSIONS_DIR = join(dir, 'extensions');
  const extensions = await loadExtensions(CORTICO, { reserved: [CONSOLE.id, PROBE.id] });
  bot = createBot(loaded, definition, { extensions });
  bot.core.bus.setPaused(true);
  base = `http://127.0.0.1:${(await bot.start()).port}`;
}, 30000);

const DEVICE_ICON = '<svg xmlns="http://www.w3.org/2000/svg"/>';
/** Pairs a device over the port for other devices and serves the World `distant` from it until `stop()`. */
async function connectDevice(): Promise<{ hub: string; body: LinkBody }> {
  const { port } = (await json(await post('/api/link/settings', { enabled: true }))).body;
  const { code } = (await json(await post('/api/link/code'))).body;
  const remote = `127.0.0.1:${port}`;
  const paired = await json(await fetch(`http://${remote}/api/link/pair`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, app: { id: 'fixture-app', name: 'Fixture app', version: '1.0.0' }, device: 'Fixture phone' }),
  }));
  expect(paired.status).toBe(200);
  const body = runLinkBody({
    definition: { ...PROBE, id: 'distant', label: 'Distant', create: () => ({ id: 'distant', envPromptVars: () => null, tools: () => [], start: async () => {}, stop: async () => {} }) },
    package: { name: 'cortico-world-distant', version: '2.0.0', displayName: 'Distant', description: 'A World on a phone.' },
    connect: webSocketLink({ url: `ws://${remote}/link/v1` }),
    token: paired.body.token,
    assets: { icon: { bytes: new TextEncoder().encode(DEVICE_ICON), mime: 'image/svg+xml' } },
    pickPath: async () => '/storage/pictures',
    reconnect: false,
  });
  await vi.waitFor(async () => expect((await json(await get('/api/link'))).body.worlds).toEqual([expect.objectContaining({ id: 'distant', connected: true })]), { timeout: 10_000 });
  return { hub: paired.body.hub, body };
}

afterAll(async () => {
  await bot?.stop();
  rmSync(dir, { recursive: true, force: true });
});

/**
 * Routes outside the public table of Cortico's docs/webui.md that the advanced mode's pages (the copies of
 * Cortico's WebUI pages under console/advanced/) use: Cortico's internal routes, which only that
 * directory may call. A Cortico change to one fails here at the submodule bump.
 */
describe('routes the advanced mode uses beyond the public table', () => {
  const socketFrame = (path: string) => new Promise<Record<string, unknown>>((done, fail) => {
    const ws = new WebSocket(`${base.replace('http', 'ws')}${path}?language=en`, { headers: { Origin: base } });
    ws.on('message', (data) => { ws.close(); done(JSON.parse(String(data)) as Record<string, unknown>); });
    ws.on('error', fail);
  });

  it('manifest and lamps: every page with its panels; the lamps by page id', async () => {
    const manifest = await json(await get('/api/webui/manifest'));
    expect(manifest.body.protocolVersion).toEqual(expect.any(Number));
    const probe = manifest.body.providers.find((p: { id: string }) => p.id === PROBE_PAGE);
    expect(probe).toMatchObject({ id: PROBE_PAGE, kind: 'world', label: expect.any(String), availability: 'active', panels: [expect.objectContaining({ id: 'pet', title: 'Pet' })] });
    expect((await json(await get('/api/webui/lamps'))).body.lamps).toEqual(expect.any(Object));
  });

  it('run: the boot id the Console page watches for a restart', async () => {
    expect((await json(await get('/api/run/lifecycle'))).body).toEqual({ deployment: expect.any(String), bootId: expect.any(String), ready: expect.any(Boolean) });
  });

  it('events, runs, the run log and diagnostics for the Core and Console pages', async () => {
    expect((await json(await get('/api/events?limit=5'))).body).toMatchObject({ latest: expect.any(Number), events: expect.any(Array) });
    const runs = await json(await get('/api/runs'));
    expect(runs.body).toMatchObject({ current: expect.any(String), runs: expect.any(Array) });
    expect((await json(await get('/api/log?limit=5'))).body).toEqual(expect.any(Array));
    expect((await json(await get('/api/diagnostics'))).body).toEqual(expect.any(Object));
  });

  it('sessions: the list and one session\'s messages with their token estimate', async () => {
    const list = await json(await get('/api/sessions'));
    expect(list.body.sessions).toEqual(expect.arrayContaining([expect.objectContaining({ id: expect.any(String) })]));
    const id = list.body.sessions[0].id as string;
    expect((await json(await get(`/api/sessions/messages?id=${encodeURIComponent(id)}`))).body).toMatchObject({ id, messages: expect.any(Array), estTokens: expect.any(Number) });
  });

  it('the debug and sessions WebSockets send JSON object frames', async () => {
    expect(await socketFrame('/ws/debug')).toEqual(expect.any(Object));
    expect(await socketFrame('/ws/sessions')).toEqual(expect.any(Object));
  });

  it('storage: the parts with their keys and labels', async () => {
    const { body } = await json(await get('/api/storage'));
    expect(body.parts).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'session', label: expect.any(String) })]));
  });

  it('tool schemas: the list the Persona page reads', async () => {
    expect((await json(await get('/api/tool-schemas'))).body.tools).toEqual(expect.any(Array));
  });

  it('Worlds: a running World whose environment prompt fails to render stays active and carries the error', async () => {
    envFails = true;
    try {
      const { body } = await json(await get('/api/worlds'));
      expect(body.worlds.find((world: { id: string }) => world.id === PROBE.id)).toMatchObject({ status: 'active', envPrompt: '', envPromptError: 'probe environment failed' });
    } finally { envFails = false; }
  });

  it('Worlds: the list, visibility, restart, activation', async () => {
    const { body } = await json(await get('/api/worlds'));
    expect(body.worlds).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'probe', label: expect.any(String) })]));
    expect((await json(await post('/api/worlds/visibility', { id: CONSOLE.id, visible: true }))).body).toMatchObject({ result: expect.any(String), visibility: expect.any(Object) });
    expect((await json(await post('/api/worlds/restart', { id: CONSOLE.id }))).body).toMatchObject({ result: expect.any(String) });
    expect((await json(await post('/api/worlds/activation', { id: CONSOLE.id, enabled: true }))).body).toMatchObject({ result: expect.any(String) });
  });

  it('model modules: the list, a draft endpoint\'s config groups and default prices; an endpoint deleted at its revision', async () => {
    const modules = await json(await get('/api/provider-modules'));
    expect(modules.status).toBe(200);
    // the editor draws a module without a layout from its sections' builtin blocks
    const compat = (modules.body as unknown as Array<Record<string, unknown>>).find((m) => m.id === 'openai-responses-compat');
    expect(compat).toMatchObject({ id: expect.any(String), title: expect.any(String), defaultBaseUrl: expect.any(String), reasoningTiers: expect.any(Array), serviceTiers: expect.any(Array), sections: expect.any(Array) });
    expect(compat).not.toHaveProperty('layout');
    expect((compat!.sections as Array<{ builtin?: string }>).map((s) => s.builtin)).toEqual(expect.arrayContaining(['connection-endpoint', 'connection-model', 'connection-pricing', 'connection-protocol']));
    const entry = { kind: 'openai-responses-compat', baseUrl: 'http://127.0.0.1:9/v1', spec: { model: 'test-model', thinking: false } };
    expect((await json(await post('/api/provider-modules/config', { name: 'draft', entry }))).status).toBe(200);
    expect((await json(await post('/api/provider-modules/prices', { entry }))).body).toEqual({ prices: expect.any(Array) });
    const created = await json(await post('/api/providers', { name: 'spare', entry }));
    expect(created.status).toBe(200);
    const spare = await json(await get('/api/providers/spare'));
    expect((await json(await post('/api/providers/spare/delete', { expectedRevision: spare.body.revision }))).status).toBe(200);
  });

  it('model module layouts: the framework fields the editor draws, and a module layout as the list carries it', async () => {
    // the fields the endpoint editor (console/advanced/features/providers/detail.ts) draws by name
    expect([...CONNECTION_FIELDS].sort()).toEqual(['baseUrl', 'contextWindow', 'key', 'maxRetryAfterMs', 'maxTokens', 'model', 'multimodal', 'pricing', 'reasoning', 'secret', 'serviceTier', 'temperature']);
    const modules = (await json(await get('/api/provider-modules'))).body as unknown as Array<{ id: string; layout?: unknown }>;
    const layout = modules.find((m) => m.id === COO.id)?.layout as Array<{ id: string; title: string; defaultOpen?: boolean; items: unknown[] }>;
    expect(layout.map((group) => group.id)).toEqual(['connection', 'model', 'pricing', 'advanced']);
    expect(layout[0]).toEqual({ id: 'connection', title: expect.any(String), items: [{ field: 'baseUrl' }, { option: 'protocol' }, { field: 'key' }, { panel: 'chatgpt' }] });
    expect(layout[3]!.items).toEqual(expect.arrayContaining([{ caption: expect.any(String) }, { field: 'temperature' }, { field: 'maxRetryAfterMs' }]));
  });

  it('extensions: the installed list, the npm registry, an icon that is not there, a check that finds nothing', async () => {
    expect((await json(await get('/api/extensions'))).status).toBe(200);
    expect((await json(await get('/api/extensions/registry'))).body).toMatchObject({ configured: null });
    expect((await get('/api/extensions/icon?name=cortico-world-none')).status).toBe(404);
    const check = await json(await post('/api/extensions/check', { target: { path: join(dir, 'no-such-package') }, kind: 'world' }));
    expect(check.body.ok === false || typeof check.body.error === 'string').toBe(true);
  });

  it('the extension market signed out: no GitHub account; a vote or a comment answers 428 to ask for a sign-in', async () => {
    expect((await json(await get('/api/extensions/github'))).body).toEqual({});
    expect((await json(await post('/api/extensions/github/logout'))).body).toEqual({ ok: true });
    for (const [path, body] of [['/api/extensions/vote', { name: 'cortico-world-none', vote: 'up' }], ['/api/extensions/comments', { name: 'cortico-world-none', body: 'hi' }]] as const) {
      const reply = await json(await post(path, body));
      expect(reply.status).toBe(428);
      expect(reply.body.error).toEqual(expect.any(String));
    }
  });

  it('the path picker refuses a request it cannot read', async () => {
    const { status, body } = await json(await post('/api/path-picker', { kind: 'nonsense' }));
    expect(status).toBe(400);
    expect(body.error).toEqual(expect.any(String));
  });

  it('other devices: a World there keeps its icon here, and a path for its page is picked on its device', async () => {
    const { hub, body } = await connectDevice();
    const icon = await get('/api/link/worlds/distant/icon?v=2.0.0');
    expect(icon.headers.get('content-type')).toContain('image/svg+xml');
    expect(await icon.text()).toBe(DEVICE_ICON);
    expect((await json(await post('/api/path-picker', { kind: 'directory', page: 'world:distant' }))).body).toEqual({ path: '/storage/pictures' });
    // the market tells a World on another device from one that comes with Coopanion
    expect((await json(await get('/api/extensions'))).body.extensions.map((e: { worldId?: string }) => e.worldId)).not.toContain('distant');
    await body.stop();
    expect((await post(`/api/link/hubs/${hub}/remove`)).status).toBe(200);
  });

  it('onboarding: the one-time flag goes', async () => {
    expect((await json(await post('/api/onboarding/dismiss'))).body).toEqual({ ok: true });
  });

  // last of these: it clears every storage part
  it('storage: clearing every part answers part by part', async () => {
    const { body } = await json(await post('/api/storage/clear-all'));
    expect(body).toMatchObject({ ok: expect.any(Boolean), results: expect.arrayContaining([expect.objectContaining({ key: 'session', ok: true, result: expect.any(String) })]) });
  });
});

describe('the WebUI API the settings window reads', () => {
  it('status: the name, whether the run is paused, and the active endpoint', async () => {
    const { status, body } = await json(await get('/api/status'));
    expect(status).toBe(200);
    expect(body.displayName).toEqual(expect.any(String));
    expect(body.loop.paused).toBe(true);
    expect(body.modelConnection).toMatchObject({ ready: expect.any(Boolean), name: 'fixture', model: 'test-model', module: expect.any(String), moduleTitle: expect.any(String), baseUrl: 'http://127.0.0.1:9/v1' });
  });

  it('status: the context count, the limits the chat page fills its ring to, and the last handoff', async () => {
    const { body } = await json(await get('/api/status'));
    expect(body.loop.estTokens).toEqual(expect.any(Number));
    expect(body.loop.context.hardTokens === null || typeof body.loop.context.hardTokens === 'number').toBe(true);
    expect(body.loop.lastTruncateAt === null || typeof body.loop.lastTruncateAt === 'string').toBe(true);
    expect(body.loop.phase.state).toEqual(expect.any(String));
    expect(body.context).toMatchObject({ maxTokens: expect.any(Number), softRatio: expect.any(Number) });
    // the limits are the current config, not the values at start
    const maxTokens = body.context.maxTokens + 1000;
    expect((await post('/api/config', { group: 'cormini', values: { 'context.maxTokens': maxTokens } })).status).toBe(200);
    expect((await json(await get('/api/status'))).body.context.maxTokens).toBe(maxTokens);
  });

  it('capabilities: a table of booleans with the surfaces the window uses', async () => {
    const { body } = await json(await get('/api/capabilities'));
    for (const key of ['run', 'shutdown', 'storage', 'prompts', 'link']) expect(body.capabilities[key]).toBe(true);
  });

  it('config: groups with values, a write by group, and the options of a choice', async () => {
    const before = await json(await get('/api/config'));
    const core = before.body.groups.find((g: { group: { id: string } }) => g.group.id === 'core');
    expect(core.values.displayName).toEqual(expect.any(String));
    const written = await json(await post('/api/config', { group: 'core', values: { displayName: 'Probe bot' } }));
    expect(written).toMatchObject({ status: 200, body: { result: expect.any(String) } });
    const after = await json(await get('/api/config'));
    expect(after.body.groups.find((g: { group: { id: string } }) => g.group.id === 'core').values.displayName).toBe('Probe bot');
    expect((await json(await post('/api/config', { group: 'no-such-group', values: {} }))).body.error).toEqual(expect.any(String));
    const options = await json(await get(`/api/config/options/${LANGUAGE_KIND}`));
    expect(options.body.options).toEqual([{ value: 'en', label: 'English' }]);
  });

  it('other devices: the switch, a code that pairs once, the device with its World, and taking both off', async () => {
    const link = async () => (await json(await get('/api/link'))).body;
    expect((await json(await post('/api/link/settings', { enabled: false }))).body).toMatchObject({ enabled: false, listening: false, pairing: false, hubs: [], worlds: [] });
    const closed = await json(await post('/api/link/code'));
    expect(closed).toMatchObject({ status: 409, body: { error: expect.any(String) } });
    const opened = (await json(await post('/api/link/settings', { enabled: true }))).body;
    // no address to give out: here the port is open to this computer only
    expect(opened).toMatchObject({ enabled: true, listening: true, port: expect.any(Number), addresses: [] });
    const offer = (await json(await post('/api/link/code'))).body;
    expect(offer).toEqual({ code: expect.stringMatching(/^\d{6}$/), expiresAt: expect.any(String), addresses: [], uri: null });
    expect(Date.parse(offer.expiresAt)).toBeGreaterThan(Date.now());
    expect((await link()).pairing).toBe(true);

    const { hub, body } = await connectDevice();
    const { hubs, worlds, pairing } = await link();
    expect(pairing).toBe(false);
    expect(hubs).toEqual([{ id: hub, app: { id: 'fixture-app', name: 'Fixture app', version: '1.0.0' }, device: 'Fixture phone', pairedAt: expect.any(String), worlds: ['distant'], connected: true }]);
    expect(worlds).toEqual([{
      id: 'distant', connected: true, hub: { id: hub, app: 'Fixture app', device: 'Fixture phone' },
      package: { name: 'cortico-world-distant', version: '2.0.0', displayName: 'Distant', description: 'A World on a phone.' },
    }]);
    expect((await json(await get('/api/worlds'))).body.worlds).toContainEqual(expect.objectContaining({ id: 'distant', label: 'Distant' }));

    await body.stop();
    await vi.waitFor(async () => expect((await link()).worlds).toMatchObject([{ connected: false }]));
    expect((await post('/api/link/worlds/distant/remove')).status).toBe(200);
    expect((await link()).worlds).toEqual([]);
    expect((await json(await post('/api/link/worlds/distant/remove'))).body.error).toEqual(expect.any(String));
    expect((await post(`/api/link/hubs/${hub}/remove`)).status).toBe(200);
    expect((await link()).hubs).toEqual([]);
  });

  it('theme: no record until one is written, then the record as saved', async () => {
    const empty = await json(await get('/api/theme'));
    expect(empty.body).toEqual({ defaultScheme: expect.any(String), theme: null });
    const record = { selectedId: 'mint', mode: 'dark', custom: [] };
    const saved = await json(await post('/api/theme', record));
    expect(saved.body).toMatchObject({ ok: true, theme: record });
    expect((await json(await get('/api/theme'))).body.theme).toMatchObject(record);
  });

  it('World layout: no record until one is written, then the record as saved; a duplicate key is refused; a file that cannot be read fails the read', async () => {
    expect((await json(await get('/api/worlds/layout'))).body).toEqual({ layout: null });
    const layout = { top: ['group:g', 'world:probe'], groups: { g: { id: 'g', name: 'G', collapsed: true, items: ['some-mod'] } } };
    expect((await json(await post('/api/worlds/layout', layout))).body).toEqual({ ok: true, layout });
    expect((await json(await get('/api/worlds/layout'))).body).toEqual({ layout });
    const refused = await json(await post('/api/worlds/layout', { top: ['some-mod'], groups: layout.groups }));
    expect(refused.status).toBe(400);
    expect(refused.body.error).toEqual(expect.any(String));
    writeFileSync(join(dir, 'world-layout.json'), '{');
    const unreadable = await json(await get('/api/worlds/layout'));
    expect(unreadable.status).toBe(500);
    expect(unreadable.body.error).toEqual(expect.any(String));
  });

  it('avatar: a PNG written by POST is served by GET; anything else is refused', async () => {
    const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
    const up = await fetch(`${base}/api/avatar`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: png });
    expect((await json(up)).body.ok).toBe(true);
    const down = await get('/api/avatar');
    expect(down.headers.get('content-type')).toMatch(/^image\/png/);
    expect(Buffer.from(await down.arrayBuffer()).equals(png)).toBe(true);
    const bad = await fetch(`${base}/api/avatar`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: Buffer.from('not a png') });
    expect(bad.status).toBe(400);
  });

  it('blob: an unknown handle is 404', async () => {
    expect((await get('/api/blob?handle=log%3Anone')).status).toBe(404);
  });

  it('prompts: documents with a revision; a write with a stale revision is 409', async () => {
    const { body } = await json(await get('/api/prompts'));
    const constitution = body.prompts.find((p: { key: string }) => p.key === 'constitution');
    expect(constitution).toMatchObject({ key: 'constitution', title: expect.any(String), content: expect.any(String), revision: expect.any(String) });
    const saved = await json(await post('/api/prompts', { key: 'constitution', content: 'Probe persona\n', baseRevision: constitution.revision }));
    expect(saved).toMatchObject({ status: 200, body: { result: expect.any(String), revision: expect.any(String) } });
    const stale = await json(await post('/api/prompts', { key: 'constitution', content: 'Again\n', baseRevision: constitution.revision }));
    expect(stale.status).toBe(409);
    expect(stale.body.error).toEqual(expect.any(String));
  });

  it('prompts: the prefix by segment, a reset of a deployment override, the reload of the current prefix', async () => {
    const prefix = await json(await get('/api/prompts/prefix'));
    expect(prefix.body.segments).toEqual(expect.arrayContaining([expect.objectContaining({ title: expect.any(String), text: expect.any(String) })]));
    expect((await json(await post('/api/prompts/reset', { key: 'worlds.console.envPrompt' }))).body).toMatchObject({ result: expect.any(String) });
    expect((await json(await post('/api/session/reload-prefix'))).body).toMatchObject({ result: expect.any(String) });
  });

  it('usage: totals, a series and the breakdowns, empty before any model call', async () => {
    const { body } = await json(await get('/api/usage?bucket=day&days=7'));
    expect(body).toMatchObject({ currency: expect.any(String), bucket: expect.any(String), series: expect.any(Array), byRole: expect.any(Array), byModel: expect.any(Array), byWorld: expect.any(Array), unattributed: expect.objectContaining({ calls: 0 }) });
    expect('totals' in body).toBe(true);
  });

  it('panel methods: POST with { args } returns what the method returns; a throw is a status with { error }', async () => {
    const route = `/api/webui/providers/${encodeURIComponent(PROBE_PAGE)}/panels/pet`;
    expect((await json(await post(`${route}/state`, { args: [1, 'two'] }))).body).toEqual({ method: 'state', args: [1, 'two'] });
    const failed = await json(await post(`${route}/fail`, { args: [] }));
    expect(failed.status).toBeGreaterThanOrEqual(400);
    expect(failed.body.error).toEqual(expect.any(String));
  });

  it('panel stream: a WebSocket on the panel route carries the World\'s frames both ways', async () => {
    const ws = new WebSocket(`${base.replace('http', 'ws')}/ws/providers/${encodeURIComponent(PROBE_PAGE)}/panels/pet?language=en`, { headers: { Origin: base } });
    const frames: string[] = [];
    await new Promise<void>((done, fail) => {
      ws.on('message', (data) => {
        frames.push(String(data));
        if (frames.length === 1) ws.send('{"type":"echo"}');
        else { ws.close(); done(); }
      });
      ws.on('error', fail);
    });
    expect(frames).toEqual(['{"type":"hello"}', '{"type":"echo"}']);
  });

  it('a write from another origin is refused', async () => {
    const res = await fetch(`${base}/api/run/pause`, { method: 'POST', headers: { Origin: 'http://elsewhere.test' } });
    expect(res.status).toBe(403);
  });

  it('endpoints: the list, one endpoint with its revision, a test that reports failure in its reply', async () => {
    const list = await json(await get('/api/providers'));
    expect(list.body.providers.map((p: { name: string }) => p.name)).toContain('fixture');
    const detail = await json(await get('/api/providers/fixture'));
    expect(detail.body).toMatchObject({ name: 'fixture', entry: expect.any(Object), revision: expect.any(String) });
    const test = await json(await post('/api/providers/fixture/test', {}));
    expect(test.body.ok).toBe(false);
    expect(test.body.error ?? test.body.hint).toEqual(expect.any(String));
  }, 30000);

  it('storage: clearing the session part answers with a result line', async () => {
    const { status, body } = await json(await post('/api/storage/clear?owner=core&key=session'));
    expect(status).toBe(200);
    expect(body.result).toEqual(expect.any(String));
  });

  // near the end: resuming delivers what waited and starts a model call
  it('run: resume and pause answer with the new state', async () => {
    expect((await json(await post('/api/run/resume'))).body).toMatchObject({ paused: false, result: expect.any(String) });
    expect((await json(await post('/api/run/pause'))).body).toMatchObject({ paused: true, result: expect.any(String) });
  });

  // last: it stops the bot
  it('shutdown: answers with the steps it ran', async () => {
    const { status, body } = await json(await post('/api/run/shutdown'));
    expect(status).toBe(200);
    expect(body).toMatchObject({ ok: expect.any(Boolean), result: expect.any(String), steps: expect.any(Array) });
    expect(body.steps[0]).toMatchObject({ label: expect.any(String), ok: expect.any(Boolean), elapsedMs: expect.any(Number) });
  }, 60000);
});
