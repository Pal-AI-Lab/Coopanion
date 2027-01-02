/**
 * The World with its companion over a Core that is a local HTTP server: without an app, as the package's default export
 * makes it but for the settings window's files, and with one.
 */
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Language } from 'cortico/core/language.ts';
import { fakeWorldContext } from 'cortico/extensions/dry-mount.ts';
import type { PetApp } from '../../src/companion/app.ts';
import { companionText } from '../../src/companion/i18n/index.ts';
import { desktopPetDefinition } from '../../src/definition.ts';
import { petText } from '../../src/i18n/index.ts';
import type { DesktopPetWorld } from '../../src/world.ts';
import { FakeHost } from '../helpers/fake-host.ts';
import { FakePage } from '../helpers/page.ts';

const cleanup: Array<() => unknown> = [];
afterEach(async () => { for (const undo of cleanup.splice(0).reverse()) await undo(); });

/** Core's HTTP API, as far as the companion asks: \`answers\` by path, and the requests that came, with their credential. */
async function fakeCore(answers: Record<string, (body: unknown) => unknown>) {
  const asked: Array<{ path: string; body: unknown; credential: string | undefined }> = [];
  const server = createServer((req, res) => {
    let text = '';
    req.on('data', (chunk) => { text += chunk; });
    req.on('end', async () => {
      const path = req.url!.split('?')[0]!;
      const body = text ? JSON.parse(text) as unknown : undefined;
      asked.push({ path: req.url!, body, credential: req.headers.authorization });
      const answer = answers[path] as ((body: unknown) => unknown) | undefined;
      const said = await answer?.(body);
      res.writeHead(answer ? 200 : 404, { 'content-type': 'application/json' }).end(JSON.stringify(answer ? said ?? {} : { error: 'not here' }));
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  cleanup.push(() => { server.closeAllConnections(); server.close(); });
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, asked };
}

class CoreHost extends FakeHost {
  isPaused = false;
  lang: Language = 'en';
  refreshed = 0;
  constructor(private readonly url: string) { super(); }
  coreApi = () => ({ url: this.url, headers: { authorization: 'Bearer local' } });
  paused = () => this.isPaused;
  language = () => this.lang;
  refreshPrefix = async () => { this.refreshed++; };
}

/** The World as \`definition\` makes it, started without its window, with a pet page connected. */
async function started(app: Partial<PetApp> | undefined, host: CoreHost, dir = mkdtempSync(join(tmpdir(), 'pet-companion-')), prepare?: (world: DesktopPetWorld) => void) {
  cleanup.push(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  const definition = desktopPetDefinition(app ? { app: {
    version: 'dev', notesDir: dir, stateDir: join(dir, 'state'), language: () => 'en', selfUpdate: false, telemetryUrl: 'http://127.0.0.1:9/',
    open() {}, hideSettings() {}, browse() {}, quit() {}, onLanguage() {}, onAutoUpdate() {}, installUpdate() {}, showReleases() {}, autostart: () => false, extensions: () => [], crashes: () => [], ...app,
  } } : { settings: { page: dir, main: join(dir, 'main.cjs') } });
  const ctx = fakeWorldContext(definition, { scratchDir: dir });
  Object.assign(ctx.cfg, { enabled: true, port: 0, telemetry: false });
  ctx.cfg.window.enabled = false;
  ctx.cfg.window.electronFile = join(dir, 'no-electron');
  ctx.cfg.asr.enabled = false;
  const world = definition.create(ctx) as DesktopPetWorld;
  prepare?.(world);
  await world.start(host);
  cleanup.push(() => world.stop());
  const page = await FakePage.open(new URL(world.petUrl).origin);
  cleanup.push(() => page.close());
  return { world, page, definition, ctx, dir };
}
/** A data directory where the introduction has run: one still waiting in a stopped World would hold back the next. */
function introduced(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pet-companion-'));
  // where fakeWorldContext puts the World's data
  const state = join(dir, 'deployment', 'data', 'desktop-pet');
  mkdirSync(state, { recursive: true });
  writeFileSync(join(state, 'guide.json'), '{}');
  return dir;
}
/** The keys of the companion's own config group. */
const settings = (world: DesktopPetWorld) => Object.keys(world.webUi('en').config!.at(-1)!.schema.properties);
const bot = (page: FakePage) => page.init.bot as { buttons: Record<string, boolean>; quitLabel: string; paused: boolean | null };

describe('without an app', () => {
  it('pauses and resumes the run through Core with the credential Core gives, and offers no settings window while there is no Electron', async () => {
    const core = await fakeCore({ '/api/run/pause': () => ({}), '/api/run/resume': () => ({}) });
    const host = new CoreHost(core.url);
    const { world, page, definition } = await started(undefined, host, introduced());
    expect(bot(page).buttons).toMatchObject({ pause: true, settings: false, dress: false, worlds: false, chat: false, quit: true });
    expect(bot(page).quitLabel).toBe(petText('en').menu.quit);
    page.send({ t: 'control', action: 'pause' });
    await expect.poll(() => core.asked.map((a) => [a.path, a.credential])).toContainEqual(['/api/run/pause', 'Bearer local']);
    host.isPaused = true;
    await page.next((m) => m.t === 'prefs' && (m.bot as { paused?: boolean }).paused === true);
    expect(definition.defaults()).toMatchObject({ telemetry: false });
    expect(definition.defaults()).not.toHaveProperty('autoUpdate');
    expect(settings(world)).toEqual(['telemetry', 'contextRing'].map((key) => `worlds.desktop-pet.${key}`));
  });

  it('opens a settings window of its own from the menu once there is an Electron, and quitting puts the pet away', async () => {
    const core = await fakeCore({});
    const host = new CoreHost(core.url);
    const dir = introduced();
    writeFileSync(join(dir, 'index.html'), '');
    writeFileSync(join(dir, 'main.cjs'), "process.on('message', (m) => { require('node:fs').writeFileSync(__dirname + '/told.json', JSON.stringify(m)); process.exit(0); });");
    const { world, page, ctx } = await started(undefined, host, dir);
    expect(world.petState().settingsNeed).toBe('runtime');
    ctx.cfg.window.electronFile = process.execPath;
    const { bot: now } = await page.next((m) => m.t === 'prefs' && (m.bot as { buttons: { settings: boolean } }).buttons.settings) as { bot: { buttons: Record<string, boolean>; quitLabel: string } };
    expect(now.buttons).toMatchObject({ pause: true, settings: true, dress: true, worlds: true, chat: true, quit: true });
    expect(now.quitLabel).toBe(petText('en').menu.quit);
    page.send({ t: 'control', action: 'dress' });
    await expect.poll(() => { try { return JSON.parse(readFileSync(join(dir, 'told.json'), 'utf8')) as unknown; } catch { return null; } })
      .toEqual({ core: host.coreApi(), language: 'en', route: '#/dress' });
  });

  it('has the statistics off by default, which an app has on', async () => {
    expect(desktopPetDefinition().defaults().telemetry).toBe(false);
    expect(desktopPetDefinition({ app: { selfUpdate: false } as PetApp }).defaults().telemetry).toBe(true);
  });

  it('introduces itself on a first start, asking what the bot and the endpoint in use leave open', async () => {
    const core = await fakeCore({ '/api/webui/manifest': () => ({ providers: [{ id: 'persona:some-bot' }] }), '/api/status': () => ({ modelConnection: { ready: true, model: 'm', baseUrl: 'https://api.example.com' } }) });
    const { page } = await started(undefined, new CoreHost(core.url));
    const S = companionText('en').guide;
    const lines: string[] = [];
    for (let last = ''; last !== S.finishMenu;) {
      const { id, text, input } = await page.next((m) => m.t === 'dialog', 10_000) as { id: string; text: string; input?: { kind: string; link?: { url: string } } };
      if (text === S.finishMenu) expect(input?.link?.url).toBe('https://coo.palailab.org/guide/en/');
      lines.push(last = text);
      page.send({ t: 'dialog', id, ...(input?.kind === 'text' ? { text: 'Sam' } : input?.kind === 'pick' ? { picked: [0] } : input ? { index: 0 } : {}) });
    }
    expect(lines).toContain(S.askName);
    for (const asked of [S.askPersona, S.noService, S.askSource]) expect(lines).not.toContain(asked);
  }, 30_000);

  it('speaks Core’s language as it is', async () => {
    const core = await fakeCore({});
    const host = new CoreHost(core.url);
    const { world, page } = await started(undefined, host, introduced());
    expect(page.init.language).toBe('en');
    expect((await world.envPromptVars())['pet.reply']).toBe('');
    host.lang = 'ja';
    await page.next((m) => m.t === 'prefs' && m.language === 'ja');
    expect((await world.envPromptVars())['pet.reply']).toContain('Japanese');
  });
});

describe('with an app', () => {
  /** An active endpoint, with or without its key. */
  const endpoint = (key: { set: boolean }) => ({
    '/api/providers': () => ({ active: 'a', providers: [{ name: 'a', module: 'coo', baseUrl: 'https://api.example.com', model: 'm' }] }),
    '/api/providers/a': () => ({ entry: { kind: 'coo', baseUrl: 'https://api.example.com', secret: 'KEY' }, secretConfigured: key.set ? 'file' : 'none', readiness: { state: 'needs-setup' } }),
    '/api/theme': () => ({ defaultScheme: 'mint', theme: null }),
  });

  it('opens its windows and quits it from the menu, and tells it of a new language and of automatic updates', async () => {
    const calls: unknown[] = [];
    const core = await fakeCore(endpoint({ set: true }));
    const host = new CoreHost(core.url);
    const { world, page, ctx } = await started({ selfUpdate: true, open: (route) => calls.push(route), quit: () => calls.push('quit'), onLanguage: (l) => calls.push(l), onAutoUpdate: (on) => calls.push(on) }, host);
    expect(bot(page).quitLabel).toBe(companionText('en').quit);
    expect(settings(world)).toEqual(['telemetry', 'contextRing', 'autoUpdate'].map((key) => `worlds.desktop-pet.${key}`));
    expect(calls.splice(0)).toEqual([true]);
    page.send({ t: 'control', action: 'settings' });
    page.send({ t: 'control', action: 'dress' });
    page.send({ t: 'control', action: 'quit' });
    await expect.poll(() => calls.splice(0)).toEqual(['', '#/dress', 'quit']);
    host.lang = 'fr';
    await expect.poll(() => calls.splice(0)).toEqual(['fr']);
    ctx.cfg.autoUpdate = false;
    await expect.poll(() => calls.splice(0)).toEqual([false]);
  });

  it('asks for a missing key once the introduction has run, waits while Core is away, and stops when the key is there', async () => {
    const key = { set: false };
    const core = await fakeCore(endpoint(key));
    const host = new CoreHost('http://127.0.0.1:9');
    const dir = mkdtempSync(join(tmpdir(), 'pet-companion-'));
    writeFileSync(join(dir, 'guide.json'), '{}');
    const { world, page } = await started({ stateDir: dir }, host, dir);
    await new Promise((r) => setTimeout(r, 2500));
    expect(page.messages.filter((m) => m.t === 'dialog')).toEqual([]);
    host.coreApi = () => ({ url: core.url, headers: { authorization: 'Bearer local' } });
    const ask = await page.next((m) => m.t === 'dialog');
    expect(ask.text).toBe(companionText('en').guide.askFirst);
    key.set = true;
    page.send({ t: 'dialog', id: ask.id, closed: true });
    await new Promise((r) => setTimeout(r, 2500));
    const asked = core.asked.length;
    await new Promise((r) => setTimeout(r, 2500));
    expect(core.asked.length).toBe(asked);
    // the key is gone when Core comes back
    key.set = false;
    world.coreConnection(false);
    world.coreConnection(true);
    expect((await page.next((m) => m.t === 'dialog')).text).toBe(companionText('en').guide.askFirst);
  }, 30_000);

  it('has Core rebuild the prompt only for a setting that changes the tools', async () => {
    const core = await fakeCore(endpoint({ set: true }));
    const host = new CoreHost(core.url);
    const dir = mkdtempSync(join(tmpdir(), 'pet-companion-'));
    // during the introduction no setting is told as changed
    writeFileSync(join(dir, 'guide.json'), '{}');
    // computer use as on a system that has it, whichever this one is
    const { ctx } = await started({ stateDir: dir }, host, dir, (world) => { (world as unknown as { cua: { unsupported: () => string | null } }).cua.unsupported = () => null; });
    ctx.cfg.sound = !ctx.cfg.sound;
    await new Promise((r) => setTimeout(r, 1500));
    expect(host.refreshed).toBe(0);
    ctx.cfg.cua.enabled = true;
    await expect.poll(() => host.refreshed).toBe(1);
  });

  it('has the pet window report presence only while another device’s app is on Core, and says it in the receipt', async () => {
    const linked: { worlds: unknown[] } = { worlds: [{ id: 'handset', appWorld: true, connected: true }] };
    // Core answers once the page is open: the World asks from its start, which may be before that
    let open!: () => void;
    const opened = new Promise<void>((done) => { open = done; });
    const core = await fakeCore({ ...endpoint({ set: true }), '/api/link': () => opened.then(() => linked) });
    const dir = mkdtempSync(join(tmpdir(), 'pet-companion-'));
    writeFileSync(join(dir, 'guide.json'), '{}');
    const { world, page } = await started({ stateDir: dir }, new CoreHost(core.url), dir);
    expect(page.init.watchPresence).toBe(false);
    open();
    await page.next((m) => m.t === 'prefs' && m.watchPresence === true);
    page.send({ t: 'presence', locked: true, idleSec: 30 });
    const say = world.tools().find((tool) => tool.name === 'pet_say')!;
    const receipt = async () => (await say.handler({ script: 'hi' }, { role: 'main' } as never) as { text: string }).text;
    await expect.poll(receipt).toContain('The screen is locked.');
    page.send({ t: 'presence', locked: false, idleSec: 0 });
    await expect.poll(receipt).not.toContain('locked');
  });

  it('keeps its files where the app says', async () => {
    const core = await fakeCore(endpoint({ set: true }));
    const { dir } = await started({ version: '0.3.0' }, new CoreHost(core.url));
    await expect.poll(() => { try { return JSON.parse(readFileSync(join(dir, 'state', 'telemetry.json'), 'utf8')).enabled; } catch { return null; } }).toBe(false);
  });
});
