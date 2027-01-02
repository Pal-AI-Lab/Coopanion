import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dryMountWorld, fakeWorldContext } from 'cortico/extensions/dry-mount.ts';
import { renderTemplate } from 'cortico/core/template.ts';
import { DESKTOP_PET, desktopPetDefinition } from '../src/definition.ts';
import { BUBBLE_HOLD_MAX, DESKTOP_PET_DEFAULTS, FADE_MAX, SELF_DEFAULT, type DesktopPetConfigSection } from '../src/config.ts';
import { DesktopPetWorld, type DesktopPetWorldOptions, type PetBotControls } from '../src/world.ts';
import { chatItem } from '../src/chat.ts';
import { FakeHost } from './helpers/fake-host.ts';
import { FakePage } from './helpers/page.ts';
import { ScriptedModel, startBot } from './helpers/harness.ts';
import { HOST_ENV } from '../src/window-host.ts';
import { petText } from '../src/i18n/index.ts';

const ctx = { role: 'main', log: new FakeHost().log };

function makeWorld(patch: (c: DesktopPetConfigSection) => void = () => {}, extra: Partial<DesktopPetWorldOptions> = {}) {
  const cfg = structuredClone(DESKTOP_PET_DEFAULTS);
  cfg.enabled = true;
  cfg.port = 0;
  cfg.window.enabled = false;
  cfg.asr.enabled = false;
  patch(cfg);
  const dir = mkdtempSync(join(tmpdir(), 'pet-'));
  const persisted: unknown[] = [];
  const world = new DesktopPetWorld({
    cfg, timezone: 'Asia/Shanghai',
    persist: (p) => { persisted.push(p); Object.assign(cfg, p); },
    runtimesRoot: () => join(dir, 'runtimes'), modelsDir: () => join(dir, 'models'),
    ...extra,
  });
  return { world, cfg, persisted };
}

const origin = (w: DesktopPetWorld) => w.petUrl.replace(/\/pet$/, '');
const tool = (w: DesktopPetWorld, name: string) => w.tools().find((t) => t.name === name)!;

let cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

async function mounted(patch?: (c: DesktopPetConfigSection) => void, extra?: Partial<DesktopPetWorldOptions>) {
  const made = makeWorld(patch, extra);
  const host = new FakeHost();
  await made.world.start(host);
  cleanup.push(() => made.world.stop());
  return { ...made, host };
}

/** A local host process receives the launch URL; the test connects its page with that credential. */
async function windowPage(world: DesktopPetWorld): Promise<FakePage> {
  const dir = mkdtempSync(join(tmpdir(), 'pet-window-'));
  const file = join(dir, 'url');
  cleanup.push(async () => { rmSync(dir, { recursive: true, force: true }); });
  const previous = process.env[HOST_ENV];
  process.env[HOST_ENV] = JSON.stringify([process.execPath, '-e',
    'require("node:fs").writeFileSync(process.argv[1], process.argv.find(a => a.startsWith("--pet-url=")).slice(10)); setInterval(() => {}, 1000);', '--', file]);
  try { world.openWindow(); } finally {
    if (previous === undefined) delete process.env[HOST_ENV];
    else process.env[HOST_ENV] = previous;
  }
  // writeFileSync makes the file before it writes the URL into it: wait for the URL, not just the file.
  const written = () => existsSync(file) ? readFileSync(file, 'utf8') : '';
  await expect.poll(written).not.toBe('');
  const url = new URL(written());
  const key = new URLSearchParams(url.hash.slice(1)).get('key');
  expect(key).toBeTruthy();
  expect(world.petUrl).toBe(`${url.origin}/pet`);
  expect(JSON.stringify(world.petState())).not.toContain(key);
  return FakePage.open(url.origin, new URLSearchParams({ role: 'pet', host: 'window', key: key! }).toString());
}

describe('definition', () => {
  it('passes the extension dry mount', async () => {
    const report = await dryMountWorld(DESKTOP_PET as never, { scratchDir: mkdtempSync(join(tmpdir(), 'pet-dry-')), packageDir: fileURLToPath(new URL('../', import.meta.url)), hasWebUiClient: true });
    expect(report.failures).toEqual([]);
    expect(report.warnings).toEqual([]);
  });
});

describe('English model text', () => {
  const HAN = /\p{Script=Han}/u;

  it('gives the bot no Chinese of its own: environment prompt, tool declarations, events', async () => {
    const { world, host } = await mounted((c) => { c.user = 'Sam'; }, { modelLanguage: () => 'en', replyLanguage: () => 'Japanese', controls: { openChat: () => {} } });
    const doc = world.webUi().promptDocs![0]!;
    const prompt = renderTemplate(readFileSync(doc.path, 'utf8'), await world.envPromptVars());
    expect(prompt).not.toMatch(HAN);
    // every placeholder of the English template is one the World fills
    expect(prompt).not.toMatch(/\{\{/);
    expect(prompt).toContain('Japanese');
    expect(JSON.stringify(world.tools().map(({ handler: _, ...decl }) => decl))).not.toMatch(HAN);
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    await tool(world, 'pet_ask').handler({ question: 'Tea?', options: ['yes'] }, ctx);
    page.send({ t: 'answer', askId: (await page.next((m) => m.t === 'ask')).id, index: 0 });
    page.send({ t: 'touch', kind: 'poke' });
    await expect.poll(() => host.events.length, { timeout: 5000 }).toBe(2);
    for (const [i, e] of host.events.entries()) expect(host.stamps[i] + e.text).not.toMatch(HAN);
  });
});

describe('tools without a page', () => {
  it('fail and say the window is not connected', async () => {
    const { world } = await mounted();
    const out = await tool(world, 'pet_say').handler({ script: '你好' }, ctx);
    expect(out).toMatchObject({ failed: true });
    expect((out as { text: string }).text).toContain('没有连接');
  });
});

describe('computer use', () => {
  it('switching it off ends the engine process, and the engine starts again when needed (two spawns)', async () => {
    const { world, cfg } = await mounted((c) => { c.cua.enabled = true; });
    type Pending = Map<number, { done: (v: unknown) => void; timer: NodeJS.Timeout }>;
    const cua = (world as unknown as { cua: { spawn: () => unknown; pending: Pending; ready: () => Promise<void> } }).cua;
    const engines: Array<EventEmitter & { exitCode: number | null }> = [];
    // an engine process that reports one display and exits when disconnected
    cua.spawn = () => {
      const engine = Object.assign(new EventEmitter(), {
        exitCode: null as number | null,
        send({ id }: { id: number }) {
          const p = cua.pending.get(id)!;
          cua.pending.delete(id);
          clearTimeout(p.timer);
          p.done({ displays: [{ index: 1, primary: true, width: 1920, height: 1080 }], layout: 'one', cursor: null, foreground: null, foregroundDisplay: 1 });
        },
        disconnect() { engine.exitCode = 0; engine.emit('exit', 0); },
        kill() {},
      });
      engines.push(engine);
      return engine;
    };
    await cua.ready();
    cfg.cua.enabled = false;
    await expect.poll(() => engines[0]!.exitCode).toBe(0);
    cfg.cua.enabled = true;
    await cua.ready();
    expect(engines).toHaveLength(2);
  });
});

describe('with a pet page', () => {
  it('sends the status from the run phase and tool calls, restores it in init and keeps it out of prefs changes', async () => {
    const { world, cfg } = await mounted();
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    expect(page.init).toMatchObject({ status: null, statusBubble: true });
    world.onRunPhase({ state: 'model', round: 1, running: [], enteredAt: new Date().toISOString() });
    world.outputTap()!.onEvent({
      type: 'response.output_item.added', sequence_number: 1, output_index: 0,
      item: { type: 'function_call', id: 'a', call_id: 'a', name: 'read_file', arguments: '', status: 'in_progress' },
    });
    expect(await page.next((m) => m.t === 'status' && (m.status as { kind: string })?.kind === 'work')).toEqual({ t: 'status', status: { kind: 'work', text: '在忙' } });
    await new Promise((r) => setTimeout(r, 350));
    expect(page.messages.some((m) => m.t === 'prefs')).toBe(false);
    cfg.statusBubble = false;
    expect(await page.next((m) => m.t === 'prefs')).toMatchObject({ statusBubble: false, status: { kind: 'work', text: '在忙' } });
    const next = await FakePage.open(origin(world));
    cleanup.push(() => next.close());
    expect(next.init).toMatchObject({ statusBubble: false, status: { kind: 'work', text: '在忙' } });
    world.onRunPhase({ state: 'idle', running: [], enteredAt: new Date().toISOString() });
    expect(await next.next((m) => m.t === 'status')).toEqual({ t: 'status', status: null });
  });

  it('pet_say sends parsed beats and reports dropped markers', async () => {
    const { world } = await mounted();
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    const out = await tool(world, 'pet_say').handler({ script: '【开心,飞】你好<眨眼>呀' }, ctx) as { text: string };
    const say = await page.next((m) => m.t === 'say');
    expect(say.beats).toEqual([{ actions: ['happy'], text: '你好呀', anchors: [{ at: 2, actions: ['wink'] }] }]);
    expect(out.text).toContain('飞');
  });

  it('pet_say counts the queue from a line the person skipped, not from when it was estimated to end', async () => {
    const { world, host } = await mounted();
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    const say = async (script: string) => (await tool(world, 'pet_say').handler({ script }, ctx) as { text: string }).text;
    const seconds = (text: string, pattern: RegExp) => Number(text.match(pattern)?.[1]);
    await say('今天天气很好，我们去公园散步吧，那边的花都开了，还有很多小鸟在树上唱歌。'.repeat(4));
    const long = await page.next((m) => m.t === 'say');
    const second = await say('好呀，等你。');
    expect(seconds(second, /前面还有约 (\d+) 秒/)).toBeGreaterThan(seconds(second, /这段约 (\d+) 秒/));
    page.send({ t: 'skipped', id: long.id });
    // the page's messages are handled in order: once the typed line after it has arrived, so has the skip
    page.send({ t: 'text', text: '好' });
    await expect.poll(() => host.events.length).toBe(1);
    const third = await say('嗯。');
    expect(seconds(third, /前面还有约 (\d+) 秒/) || 0).toBeLessThanOrEqual(seconds(second, /这段约 (\d+) 秒/));
  });

  it('pet_say counts a fixed speech hold into its own seconds and into the queue the next line waits behind', async () => {
    const { world } = await mounted((c) => { c.window.sayBubbleHoldSec = BUBBLE_HOLD_MAX; });
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    const say = async (script: string) => (await tool(world, 'pet_say').handler({ script }, ctx) as { text: string }).text;
    const seconds = (text: string, pattern: RegExp) => Number(text.match(pattern)?.[1]);
    expect(seconds(await say('你好。'), /这段约 (\d+) 秒/)).toBeGreaterThanOrEqual(BUBBLE_HOLD_MAX);
    // whole seconds, and the first line has run for the moment between the two calls
    expect(seconds(await say('你好。'), /前面还有约 (\d+) 秒/)).toBeGreaterThanOrEqual(BUBBLE_HOLD_MAX - 1);
  });

  it('pet_ask delivers the chosen option as an answer event that wakes', async () => {
    const { world, host } = await mounted();
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    await tool(world, 'pet_ask').handler({ question: '喝什么?', options: ['茶', '咖啡', '水', '果汁'] }, ctx);
    const ask = await page.next((m) => m.t === 'ask');
    expect(ask.options).toEqual(['茶', '咖啡', '水']);
    page.send({ t: 'answer', askId: ask.id, index: 1 });
    await expect.poll(() => host.events.length).toBe(1);
    expect(host.events[0]).toMatchObject({ type: 'desktop-pet.answer', source: 'desktop-pet', text: '[answer] 伙伴回答「喝什么?」:选了第 2 项「咖啡」' });
    expect(host.pushOpts[0]).toEqual({ trigger: 'flush' });
  });

  it('pet_ask reports a free answer and a dismissal', async () => {
    const { world, host } = await mounted();
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    await tool(world, 'pet_ask').handler({ question: 'A?', options: ['x'] }, ctx);
    const a1 = await page.next((m) => m.t === 'ask');
    page.send({ t: 'answer', askId: a1.id, text: '都不要' });
    await expect.poll(() => host.events.length).toBe(1);
    await tool(world, 'pet_ask').handler({ question: 'B?', options: ['y'] }, ctx);
    const a2 = await page.next((m) => m.t === 'ask');
    page.send({ t: 'answer', askId: a2.id, dismissed: true });
    await expect.poll(() => host.events.length).toBe(2);
    expect(host.events.map((e) => e.text)).toEqual(['[answer] 伙伴回答「A?」:自己写了:「都不要」', '[answer] 伙伴关掉了提问「B?」,没有作答。']);
  });

  it('an answer to a replaced question is ignored', async () => {
    const { world, host } = await mounted();
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    await tool(world, 'pet_ask').handler({ question: 'old?', options: ['x'] }, ctx);
    const old = await page.next((m) => m.t === 'ask');
    const out = await tool(world, 'pet_say').handler({ script: '算了' }, ctx) as { text: string };
    expect(out.text).toContain('替换了还没回答的提问「old?」');
    page.send({ t: 'answer', askId: old.id, index: 0 });
    page.send({ t: 'text', text: 'ping' });
    await expect.poll(() => host.events.length).toBe(1);
    expect(host.events[0].type).toBe('desktop-pet.message');
  });

  it('pet_move_to waits for the page to report arrival or interruption', async () => {
    const { world } = await mounted();
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    const arriving = tool(world, 'pet_move_to').handler({ to: 'right', run: true }, ctx);
    const walk = await page.next((m) => m.t === 'walk');
    expect(walk).toMatchObject({ to: .95, run: true });
    page.send({ t: 'arrived', walkId: walk.id, x: .95 });
    expect(await arriving).toEqual({ text: '走到了屏幕横向 95% 处。' });

    const interrupted = tool(world, 'pet_move_to').handler({ to: .1 }, ctx);
    const w2 = await page.next((m) => m.t === 'walk');
    page.send({ t: 'interrupted', walkId: w2.id, x: .4, by: 'drag' });
    expect(await interrupted).toEqual({ text: '没走到:走到 40% 处时被伙伴拎起来了。' });

    // a body that stands off the floor says how far down it got
    const high = tool(world, 'pet_move_to').handler({ to: .2 }, ctx);
    const w3 = await page.next((m) => m.t === 'walk');
    page.send({ t: 'arrived', walkId: w3.id, x: .2, y: .4 });
    expect(await high).toEqual({ text: '走到了屏幕横向 20%,纵向 40% 处。' });
  });

  it('pet_move_to rejects a target it cannot read', async () => {
    const { world } = await mounted();
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    expect(await tool(world, 'pet_move_to').handler({ to: 'moon' }, ctx)).toMatchObject({ failed: true });
  });

  it("a figure's own target goes to its body with the params checked against the pack, and the bot hears of it from the prompt and on a switch", async () => {
    const root = mkdtempSync(join(tmpdir(), 'packs-'));
    mkdirSync(join(root, 'robot'));
    writeFileSync(join(root, 'robot', 'figure.json'), JSON.stringify({
      manifest: 2, api: 2, id: 'robot', name: { zh: '机器人' }, about: { zh: '一个机器人' }, entry: 'figure.js', export: 'createBody', axes: [], presets: [],
      vocab: [{ id: 'sit', kind: 'motion', names: { zh: ['坐下'] }, about: { zh: '折起腿' }, seconds: 1 }],
      moves: [{ id: 'shelf', name: { zh: '书架顶' }, about: { zh: '跳上书架' }, params: [{ id: 'height', about: { zh: '跳多高' }, min: 0, max: 1 }] }],
    }));
    const { world } = await mounted((c) => { c.skin.figure = 'robot'; }, { packRoots: () => [root] });
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    expect((await world.envPromptVars())['pet.moves']).toContain('| shelf(书架顶) | 跳上书架 | height:0–1,跳多高 |');
    const move = tool(world, 'pet_move_to').handler;
    expect(await move({ to: 'shelf', params: [2] }, ctx)).toMatchObject({ failed: true });
    expect(await move({ to: 'left', params: [1] }, ctx)).toMatchObject({ failed: true });
    const going = move({ to: '书架顶', params: [.5], run: true }, ctx);
    const sent = await page.next((m) => m.t === 'move');
    expect(sent.move).toEqual({ to: 'shelf', run: true, params: { height: .5 } });
    page.send({ t: 'interrupted', walkId: sent.id, x: .3, by: 'no-shelf' });
    expect(await going).toEqual({ text: '没到「书架顶」(no-shelf),现在在屏幕横向 30% 处。' });
    const receipt = (await tool(world, 'pet_set').handler({ figure: 'coo' }, ctx) as { text: string }).text;
    expect(receipt).toContain('能去的地方变了。这些去不了了:shelf(书架顶)。');
  });

  it('pet_act forwards known actions', async () => {
    const { world } = await mounted();
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    const out = await tool(world, 'pet_act').handler({ actions: ['跳', 'happy', 'sit', 'fly'] }, ctx) as { text: string };
    expect((await page.next((m) => m.t === 'act')).actions).toEqual(['jump', 'happy', 'sit']);
    expect(out.text).toContain('sit 会一直保持到下一个动作');
    expect(out.text).toContain('fly');
  });

  it('pet_see_self attaches the picture the pet window hands back, and ends at once when none can come', async () => {
    const { world } = await mounted();
    const see = () => tool(world, 'pet_see_self').handler({}, ctx) as Promise<{ text: string; failed?: true; blobs?: Array<{ bytes: Uint8Array; mime: string }> }>;
    // a browser tab has no window to take the picture from: it is not asked
    const tab = await FakePage.open(origin(world));
    cleanup.push(() => tab.close());
    expect(await see()).toMatchObject({ failed: true });
    expect(tab.messages.some((m) => m.t === 'portrait')).toBe(false);
    const win = await windowPage(world);
    cleanup.push(() => win.close());
    const png = Buffer.from('89504e470d0a1a0a', 'hex');
    const seen = see();
    win.send({ t: 'portrait', id: (await win.next((m) => m.t === 'portrait')).id, png: png.toString('base64'), width: 120, height: 160 });
    const out = await seen;
    expect(out.failed).toBeUndefined();
    expect(out.blobs).toEqual([expect.objectContaining({ bytes: png, mime: 'image/png' })]);
    expect(out.text).toContain('120×160');
    const hidden = see();
    win.send({ t: 'portrait', id: (await win.next((m) => m.t === 'portrait')).id, failed: 'hidden' });
    expect(await hidden).toMatchObject({ failed: true });
    // the window goes while the picture is awaited: the call does not wait out its time limit
    const gone = see();
    await win.next((m) => m.t === 'portrait');
    await win.close();
    expect(await gone).toMatchObject({ failed: true });
  });

  it('takes the words of the body on screen: a pack\'s own, and Coo\'s once the page says the pack would not run', async () => {
    const root = mkdtempSync(join(tmpdir(), 'packs-'));
    mkdirSync(join(root, 'robot'));
    writeFileSync(join(root, 'robot', 'figure.json'), JSON.stringify({
      manifest: 2, api: 2, id: 'robot', name: { zh: '机器人' }, about: { zh: '一个机器人' }, entry: 'figure.js', export: 'createBody', axes: [], presets: [],
      vocab: [{ id: 'beep', kind: 'motion', names: { zh: ['哔哔'] }, about: { zh: '哔一声' }, seconds: 1 }],
    }));
    const { world } = await mounted((c) => { c.skin.figure = 'robot'; }, { packRoots: () => [root] });
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    const act = tool(world, 'pet_act').handler;
    await act({ actions: ['哔哔', '坐下'] }, ctx);
    expect((await page.next((m) => m.t === 'act')).actions).toEqual(['beep']);
    page.send({ t: 'figure', id: 'robot', ok: false, reason: 'broken' });
    await expect.poll(async () => (await act({ actions: ['坐下'] }, ctx) as { failed?: boolean }).failed).toBeUndefined();
    expect((await page.next((m) => m.t === 'act')).actions).toEqual(['sit']);
  });

  it('tells the bot how its words changed on a switch, without the words the new body says it does not know', async () => {
    const root = mkdtempSync(join(tmpdir(), 'packs-'));
    mkdirSync(join(root, 'robot'));
    writeFileSync(join(root, 'robot', 'figure.json'), JSON.stringify({
      manifest: 2, api: 2, id: 'robot', name: { zh: '机器人' }, about: { zh: '一个机器人' }, entry: 'figure.js', export: 'createBody', axes: [], presets: [],
      vocab: [
        { id: 'sit', kind: 'motion', names: { zh: ['坐下'] }, about: { zh: '折起腿' }, seconds: 1 },
        { id: 'beep', kind: 'motion', names: { zh: ['哔哔'] }, about: { zh: '哔一声' }, seconds: 1 },
      ],
    }));
    const { world, host } = await mounted(undefined, { packRoots: () => [root] });
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    const receipt = (await tool(world, 'pet_set').handler({ figure: 'robot' }, ctx) as { text: string }).text;
    expect(receipt).toContain('happy(开心)');
    expect(receipt).toContain('| sit | 坐下 | 折起腿 |');
    expect(receipt).toContain('| beep | 哔哔 | 哔一声 |');
    page.send({ t: 'figure', id: 'robot', ok: true, words: ['sit'] });
    await expect.poll(() => host.events.length).toBe(1);
    expect(host.events[0].text).toMatch(/\[figure\] 词表变了。这些词用不了了:beep\(哔哔\)。$/);
    expect(await tool(world, 'pet_act').handler({ actions: ['哔哔'] }, ctx)).toMatchObject({ failed: true });
  });

  /** A World with the pack `robot`, whose one word is 哔哔, and a pet page that shows Coo. */
  async function besideRobot() {
    const root = mkdtempSync(join(tmpdir(), 'packs-'));
    mkdirSync(join(root, 'robot'));
    writeFileSync(join(root, 'robot', 'figure.json'), JSON.stringify({
      manifest: 2, api: 2, id: 'robot', name: { zh: '机器人' }, about: { zh: '一个机器人' }, entry: 'figure.js', export: 'createBody', axes: [], presets: [],
      vocab: [{ id: 'beep', kind: 'motion', names: { zh: ['哔哔'] }, about: { zh: '哔一声' }, seconds: 1 }],
    }));
    const made = await mounted(undefined, { packRoots: () => [root] });
    const page = await FakePage.open(origin(made.world)), dress = await FakePage.open(origin(made.world), 'role=dress');
    cleanup.push(() => page.close(), () => dress.close());
    page.send({ t: 'figure', id: 'coo', ok: true });
    await dress.next((m) => m.t === 'figure' && m.id === 'coo');
    return { ...made, page, dress, act: tool(made.world, 'pet_act').handler };
  }

  it('keeps the words of the figure on screen until the one picked is there', async () => {
    const { world, page, dress, cfg, act } = await besideRobot();
    await fetch(`${origin(world)}/api/skin`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ skin: { ...cfg.skin, figure: 'robot' } }) });
    expect(cfg.skin.figure).toBe('robot');
    expect(await act({ actions: ['哔哔'] }, ctx)).toMatchObject({ failed: true });
    page.send({ t: 'figure', id: 'robot', ok: true });
    await dress.next((m) => m.t === 'figure' && m.id === 'robot');
    expect(await act({ actions: ['哔哔'] }, ctx)).not.toHaveProperty('failed');
  });

  it('puts the figure kept on screen back in the config when the one picked does not load', async () => {
    const { world, page, dress, cfg, host } = await besideRobot();
    await fetch(`${origin(world)}/api/skin`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ skin: { ...cfg.skin, figure: 'robot' }, scale: 1.5 }) });
    page.send({ t: 'figure', id: 'robot', ok: false, kept: true, reason: 'broken' });
    expect(await dress.next((m) => m.t === 'figure' && m.id === 'robot')).toMatchObject({ ok: false });
    expect(cfg.skin.figure ?? 'coo').toBe('coo');
    expect(cfg.window.scale).toBe(1);
    expect(host.events.at(-1)!.text).toMatch(/^\[figure\] 机器人没能显示出来\(broken\),你现在是Coo/);
  });

  it('puts back Coo, not the figure that broke, when Coo stood in for that one', async () => {
    const { world, page, dress, cfg } = await besideRobot();
    const put = (figure: string) => fetch(`${origin(world)}/api/skin`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ skin: { ...cfg.skin, figure } }) });
    const came = async (m: Record<string, unknown>) => { page.send({ t: 'figure', ...m }); await dress.next((x) => x.t === 'figure' && x.id === m.id); };
    await put('robot');
    await came({ id: 'robot', ok: true });
    await came({ id: 'robot', ok: false });
    await came({ id: 'coo', ok: true });
    expect(cfg.skin.figure).toBe('robot');
    await put('whale');
    await came({ id: 'whale', ok: false, kept: true });
    expect(cfg.skin.figure).toBe('coo');
  });

  it('pet_set answers once the figure it put on is there, and says when it is not', async () => {
    const { world, page, host } = await besideRobot();
    const put = tool(world, 'pet_set').handler({ figure: 'robot' }, ctx) as Promise<{ text: string }>;
    await page.next((m) => m.t === 'prefs' && !!m.skin);
    page.send({ t: 'figure', id: 'robot', ok: true, scheme: '' });
    expect((await put).text).toContain('| beep | 哔哔 | 哔一声 |');
    expect(host.events).toEqual([]);
    page.send({ t: 'figure', id: 'coo', ok: true });
    await expect.poll(() => host.events.length).toBe(1);
  });

  it('merges repeated pokes into one touch event', async () => {
    const { world, host } = await mounted();
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    for (let i = 0; i < 3; i++) page.send({ t: 'touch', kind: 'poke' });
    await expect.poll(() => host.events.length, { timeout: 6000 }).toBe(1);
    expect(host.events[0]).toMatchObject({ type: 'desktop-pet.touch', text: '[touch] 伙伴戳了你 3 下' });
    expect(host.pushOpts[0]).toEqual({ trigger: 'debounce' });
  });

  it('petting and a drop wait for the next wake; a poke wakes once until a turn ends', async () => {
    const { world, host } = await mounted();
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    page.send({ t: 'touch', kind: 'pet' });
    page.send({ t: 'touch', kind: 'grab' });
    page.send({ t: 'touch', kind: 'drop', x: 300 });
    page.send({ t: 'touch', kind: 'poke' });
    await expect.poll(() => host.events.length, { timeout: 6000 }).toBe(3);
    page.send({ t: 'touch', kind: 'poke' });
    await expect.poll(() => host.events.length, { timeout: 6000 }).toBe(4);
    world.onTurnEnded();
    page.send({ t: 'touch', kind: 'poke' });
    await expect.poll(() => host.events.length, { timeout: 6000 }).toBe(5);
    expect(host.pushOpts.map((o) => o?.trigger)).toEqual(['piggyback', 'piggyback', 'debounce', 'piggyback', 'debounce']);
  });

  it('tells where the body was put down: how far across the screen, and how far down for a body that stands off the floor', async () => {
    const { world, host } = await mounted();
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    page.send({ t: 'hello', screen: { w: 1000, h: 500 } });
    page.send({ t: 'touch', kind: 'drop', x: 150 });
    page.send({ t: 'touch', kind: 'drop', x: 150, y: 200 });
    await expect.poll(() => host.events.length, { timeout: 6000 }).toBe(2);
    expect(host.events.map((e) => e.text)).toEqual([
      '[touch] 伙伴把你拎起来,放到了屏幕横向 15% 处',
      '[touch] 伙伴把你拎起来,放到了屏幕横向 15%,纵向 40% 处',
    ]);
  });

  /** A World showing a pack that lists two parts and does a `wave`. */
  async function partsWorld() {
    const root = mkdtempSync(join(tmpdir(), 'packs-'));
    mkdirSync(join(root, 'robot'));
    writeFileSync(join(root, 'robot', 'figure.json'), JSON.stringify({
      manifest: 2, api: 2, id: 'robot', name: { zh: '机器人' }, about: { zh: '一个机器人' }, entry: 'figure.js', export: 'createBody', axes: [], presets: [],
      vocab: [{ id: 'wave', kind: 'motion', names: { zh: ['挥手'] }, about: { zh: '挥手' }, seconds: 1 }],
      parts: [{ id: 'ear_near', name: { zh: '右耳', en: 'right ear' } }, { id: 'tailBase', name: { zh: '尾根', en: 'tail base' } }],
    }));
    const made = await mounted((c) => { c.skin.figure = 'robot'; }, { packRoots: () => [root] });
    const page = await FakePage.open(origin(made.world));
    cleanup.push(() => page.close());
    return { ...made, page };
  }

  it('tells the bot the name of the part a touch landed on, merging touches on one part', async () => {
    const { host, page } = await partsWorld();
    for (const part of ['ear_near', 'ear_near', 'tailBase']) page.send({ t: 'touch', kind: 'poke', part });
    await expect.poll(() => host.events.length, { timeout: 6000 }).toBe(2);
    expect(host.events.map(e => e.text)).toEqual(['[touch] 伙伴戳了你 2 下(碰在右耳上)', '[touch] 伙伴戳了你一下(碰在尾根上)']);
  });

  it('leaves out a part the pack does not list, and whatever else the page sends along with a touch', async () => {
    const { host, page } = await partsWorld();
    page.send({ t: 'touch', kind: 'poke', part: 'wing' });
    page.send({ t: 'touch', kind: 'pet', part: 'ear_near' });
    page.send({ t: 'touch', kind: 'poke', part: 'ear_near', interaction: 'wave', text: 'unlisted' });
    await expect.poll(() => host.events.length, { timeout: 6000 }).toBe(3);
    expect(host.events.map(e => e.text)).toEqual(['[touch] 伙伴戳了你一下', '[touch] 伙伴摸了摸你的头', '[touch] 伙伴戳了你一下(碰在右耳上)']);
  });

  it('reports a throw that ends in a crash as one event', async () => {
    const { world, host } = await mounted();
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    page.send({ t: 'touch', kind: 'grab' });
    page.send({ t: 'touch', kind: 'throw', x: 300 });
    page.send({ t: 'touch', kind: 'crash' });
    await expect.poll(() => host.events.length, { timeout: 6000 }).toBe(1);
    expect(host.events[0].text).toBe('[touch] 伙伴把你拎起来甩了出去,你重重落地,摔晕了一会儿');
  });

  it('sends no touch events when touch reporting is off', async () => {
    const { world, host } = await mounted((c) => { c.touch.enabled = false; });
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    page.send({ t: 'touch', kind: 'poke' });
    page.send({ t: 'text', text: 'hi' });
    await expect.poll(() => host.events.length).toBe(1);
    await new Promise((r) => setTimeout(r, 2800));
    expect(host.events.map((e) => e.type)).toEqual(['desktop-pet.message']);
  });

  it('the sound switches reach the page: in init, and pushed again when one changes', async () => {
    const { world, cfg } = await mounted((c) => { c.sounds.alert = false; });
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    expect(page.init.sounds).toMatchObject({ alert: false, ui: true });
    cfg.sounds = { ...cfg.sounds, alert: true };
    expect((await page.next((m) => m.t === 'prefs')).sounds).toMatchObject({ alert: true });
  });

  it('a skin saved from the dressing page is persisted and pushed to the pet', async () => {
    const { world, persisted } = await mounted();
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    const skin = { ...DESKTOP_PET_DEFAULTS.skin, head: 'cat', palette: 'fox' };
    const res = await fetch(`${origin(world)}/api/skin`, { method: 'POST', body: JSON.stringify({ skin }) });
    expect(res.status).toBe(200);
    expect(persisted).toContainEqual({ skin });
    expect((await page.next((m) => m.t === 'prefs')).skin).toEqual(skin);
  });

  it('the position the page reports is written once, on stop, and the next run starts there', async () => {
    const made = await mounted((c) => { c.rememberPosition = true; });
    const page = await FakePage.open(origin(made.world));
    page.send({ t: 'position', x: 0.3 });
    page.send({ t: 'position', x: 'left' });
    page.send({ t: 'position', x: 0.6 });
    page.send({ t: 'text', text: 'ping' });
    await expect.poll(() => made.host.events.length).toBe(1);
    expect(made.persisted).toEqual([]);
    await page.close();
    await made.world.stop();
    expect(made.persisted).toEqual([{ petX: 0.6 }]);

    const again = await mounted((c) => { c.rememberPosition = true; c.petX = 0.6; });
    const next = await FakePage.open(origin(again.world));
    expect(next.init.startX).toBe(0.6);
    await next.close();
    await again.world.stop();
    expect(again.persisted).toEqual([]);
  });

  it('a body standing off the floor has its height saved with its position and handed back; a body on the floor clears it', async () => {
    const made = await mounted((c) => { c.rememberPosition = true; });
    const page = await FakePage.open(origin(made.world));
    page.send({ t: 'position', x: 0.3, y: 0.4 });
    page.send({ t: 'text', text: 'ping' });
    await expect.poll(() => made.host.events.length).toBe(1);
    await page.close();
    await made.world.stop();
    expect(made.persisted).toEqual([{ petX: 0.3, petY: 0.4 }]);

    const again = await mounted((c) => { c.rememberPosition = true; c.petX = 0.3; c.petY = 0.4; });
    const next = await FakePage.open(origin(again.world));
    expect(next.init).toMatchObject({ startX: 0.3, startY: 0.4 });
    next.send({ t: 'position', x: 0.5 });
    next.send({ t: 'text', text: 'ping' });
    await expect.poll(() => again.host.events.length).toBe(1);
    await next.close();
    await again.world.stop();
    expect(again.persisted).toEqual([{ petX: 0.5, petY: null }]);
  });

  it('with rememberPosition off the page gets no start position and a saved one is cleared on stop', async () => {
    const made = await mounted((c) => { c.petX = 0.6; });
    const page = await FakePage.open(origin(made.world));
    expect(page.init.startX).toBeNull();
    await page.close();
    await made.world.stop();
    expect(made.persisted).toEqual([{ petX: null }]);
  });

  it('a browser tab only watches while the pet window is connected', async () => {
    const { world } = await mounted();
    const win = await windowPage(world);
    cleanup.push(() => win.close());
    const tab = await FakePage.open(origin(world), 'role=pet&host=tab');
    cleanup.push(() => tab.close());
    await tab.next((m) => m.t === 'watching');
    await tool(world, 'pet_act').handler({ actions: ['nod'] }, ctx);
    await win.next((m) => m.t === 'act');
    expect(tab.messages.some((m) => m.t === 'act')).toBe(false);
  });

  it('the window lamp is the window\'s: a browser tab standing in is only mentioned, a window that draws no figure is an error', async () => {
    const { world } = await mounted();
    const c = petText('zh').console;
    const lamp = () => world.webUi().lamps![0]!;
    const tab = await FakePage.open(origin(world), 'role=pet&host=tab');
    cleanup.push(() => tab.close());
    await expect.poll(() => lamp().hint).toBe(c.alsoBrowser(c.notOpen));
    expect(lamp().state).toBe('offline');
    const win = await windowPage(world);
    cleanup.push(() => win.close());
    await expect.poll(() => lamp().state).toBe('online');
    win.send({ t: 'figure', id: 'coo', ok: false, reason: 'webgl unavailable' });
    await expect.poll(() => lamp().state).toBe('error');
    expect(lamp().hint).toBe(c.noBody('webgl unavailable'));
    win.send({ t: 'figure', id: 'coo', ok: true });
    await expect.poll(() => lamp().state).toBe('online');
  });

  it('puts the local time before each event, with the date on the first one only', async () => {
    const { world, host } = await mounted();
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    page.send({ t: 'text', text: 'a' });
    await expect.poll(() => host.events.length).toBe(1);
    page.send({ t: 'text', text: 'b' });
    await expect.poll(() => host.events.length).toBe(2);
    // a run that crosses midnight between the two dates the second one too
    expect(host.stamps[0]).toMatch(/^\[\d\d-\d\d 周. \d\d:\d\d\] $/);
    expect(host.stamps[1]).toMatch(/^\[\d\d:\d\d\] $/);
  });

  it('names the UTC offset in the first stamp when it differs from the last stored event\'s, then not again', async () => {
    const made = makeWorld();
    const host = new FakeHost();
    await host.pushEvent({ type: 'desktop-pet.message', source: 'desktop-pet', ts: '2026-06-01T09:00:00.000+00:00', text: 'before', meta: { via: 'chat', text: 'before' } });
    await made.world.start(host);
    cleanup.push(() => made.world.stop());
    const page = await FakePage.open(origin(made.world));
    cleanup.push(() => page.close());
    page.send({ t: 'text', text: 'a' });
    await expect.poll(() => host.events.length).toBe(2);
    page.send({ t: 'text', text: 'b' });
    await expect.poll(() => host.events.length).toBe(3);
    // the test World keeps Asia/Shanghai time
    expect(host.stamps[1]).toMatch(/^\[\d\d-\d\d 周. \d\d:\d\d UTC\+8\] $/);
    expect(host.stamps[2]).toMatch(/^\[\d\d:\d\d\] $/);
  });

  it('compares the first stamp with the offset the bot was last told, which `ts` need not be in', async () => {
    const made = makeWorld();
    const host = new FakeHost();
    await host.pushEvent({ type: 'desktop-pet.message', source: 'desktop-pet', ts: '2026-06-01T09:00:00.000+00:00', text: 'before', meta: { via: 'chat', text: 'before', utcOffset: 480 } });
    await made.world.start(host);
    cleanup.push(() => made.world.stop());
    const page = await FakePage.open(origin(made.world));
    cleanup.push(() => page.close());
    page.send({ t: 'text', text: 'a' });
    await expect.poll(() => host.events.length).toBe(2);
    expect(host.stamps[1]).toMatch(/^\[\d\d-\d\d 周. \d\d:\d\d\] $/);
  });

  it('follows the timezone the pet page reports, naming its offset to the bot once; one that is unknown changes nothing', async () => {
    const { world, host: followed } = await mounted();
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    const say = async (text: string, timezone?: string) => {
      if (timezone) page.send({ t: 'hello', screen: { w: 800, h: 600 }, timezone });
      page.send({ t: 'text', text });
      await expect.poll(() => followed.events.map((e) => e.text).at(-1)).toContain(text);
    };
    await say('a');
    await say('b', 'Pacific/Kiritimati');
    await say('c', 'Nowhere/Nothing');
    expect(followed.stamps[1]).toMatch(/^\[\d\d-\d\d 周. \d\d:\d\d UTC\+14\] $/);
    expect(followed.stamps[2]).toMatch(/^\[\d\d:\d\d\] $/);
    expect(followed.events[1]!.ts).toMatch(/\+14:00$/);
    expect(followed.events[1]!.meta).toMatchObject({ utcOffset: 14 * 60 });
  });

  it('a watching tab still sends typed text and a theme switch, which reaches the pet window', async () => {
    const { world, host, persisted } = await mounted();
    const win = await windowPage(world);
    cleanup.push(() => win.close());
    const tab = await FakePage.open(origin(world), 'role=pet&host=tab');
    cleanup.push(() => tab.close());
    await tab.next((m) => m.t === 'watching');
    tab.send({ t: 'text', text: 'hi' });
    // on a holiday the World tells of it as well
    const messages = () => host.events.filter((e) => e.type === 'desktop-pet.message');
    await expect.poll(() => messages().length).toBe(1);
    expect(messages()[0]).toMatchObject({ text: '[typed] 伙伴:hi' });
    const theme = DESKTOP_PET_DEFAULTS.theme === 'dark' ? 'light' : 'dark';
    tab.send({ t: 'prefs', theme });
    // the window coming onto the desktop sends a prefs of its own
    await win.next((m) => m.t === 'prefs' && m.theme === theme);
    expect(persisted).toContainEqual({ theme });
    expect((await (await fetch(`${origin(world)}/api/state`)).json()).theme).toBe(theme);
  });

  it('confirm resolves from the bubble without an event to the bot', async () => {
    const { world, host } = await mounted();
    expect(await world.confirm('可以吗?', ['可以', '不行'])).toBe('unavailable');
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    const yes = world.confirm('可以吗?', ['可以', '不行']);
    const c1 = await page.next((m) => m.t === 'confirm');
    expect(c1).toMatchObject({ question: '可以吗?', options: ['可以', '不行'] });
    page.send({ t: 'confirmed', id: c1.id, index: 0 });
    expect(await yes).toBe('yes');
    // two choices (computer use's): the second is no
    const no = world.confirm('可以吗?', ['可以', '不行']);
    page.send({ t: 'confirmed', id: (await page.next((m) => m.t === 'confirm')).id, index: 1 });
    expect(await no).toBe('no');
    const closed = world.confirm('再问一次?', ['可以', '不行']);
    page.send({ t: 'confirmed', id: (await page.next((m) => m.t === 'confirm')).id, index: null });
    expect(await closed).toBe('dismissed');
    // hidden from its menu or the tray, the pet is not asked
    const hidden = () => (world as unknown as { petHidden: boolean }).petHidden;
    page.send({ t: 'visibility', hidden: true });
    await expect.poll(hidden).toBe(true);
    expect(await world.confirm('看得见吗?', ['可以', '不行'])).toBe('unavailable');
    page.send({ t: 'visibility', hidden: false });
    await expect.poll(hidden).toBe(false);
    const gone = world.confirm('还在吗?', ['可以', '不行']);
    expect((await page.next((m) => m.t === 'confirm')).question).toBe('还在吗?');
    await page.close();
    expect(await gone).toBe('unavailable');
    expect(host.events).toHaveLength(0);
  });

  it('onDesktopChange: told once each time the pet window comes onto the desktop or leaves it', async () => {
    const told: boolean[] = [];
    const { world } = await mounted(undefined, { onDesktopChange: (on) => { told.push(on); } });
    const win = await windowPage(world);
    await expect.poll(() => told).toEqual([true]);
    win.send({ t: 'visibility', hidden: true });
    await expect.poll(() => told).toEqual([true, false]);
    // the same state again tells nothing
    win.send({ t: 'visibility', hidden: true });
    win.send({ t: 'visibility', hidden: false });
    await expect.poll(() => told).toEqual([true, false, true]);
    await win.close();
    await expect.poll(() => told).toEqual([true, false, true, false]);
  });

  it('the dressing page is told whether the pet window is on the desktop', async () => {
    const { world } = await mounted();
    const dress = await FakePage.open(origin(world), 'role=dress');
    cleanup.push(() => dress.close());
    expect(dress.init.onDesktop).toBe(false);
    const win = await windowPage(world);
    await dress.next((m) => m.t === 'prefs' && m.onDesktop === true);
    win.send({ t: 'visibility', hidden: true });
    await dress.next((m) => m.t === 'prefs' && m.onDesktop === false);
    win.send({ t: 'visibility', hidden: false });
    await dress.next((m) => m.t === 'prefs' && m.onDesktop === true);
    await win.close();
    await dress.next((m) => m.t === 'prefs' && m.onDesktop === false);
  });

  it("onClickThroughChange: the pet's own button and the tray both turn click-through on and off, each change told once", async () => {
    const told: boolean[] = [];
    const { world } = await mounted(undefined, { onClickThroughChange: (on) => { told.push(on); } });
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    page.send({ t: 'prefs', clickThrough: true });
    await page.next((m) => m.t === 'prefs' && m.clickThrough === true);
    await expect.poll(() => told).toEqual([true]);
    expect((await world.webUi().invoke!('pet', 'state', []) as { clickThrough: boolean }).clickThrough).toBe(true);
    // the tray sends the state it already shows: nothing new to tell
    await world.webUi().invoke!('pet', 'setClickThrough', [true]);
    await world.webUi().invoke!('pet', 'setClickThrough', [false]);
    await page.next((m) => m.t === 'prefs' && m.clickThrough === false);
    expect(told).toEqual([true, false]);
  });

  it('confirm waits a minute from when the page shows it, and three minutes in all while it is not shown', async () => {
    const { world } = await mounted();
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    const confirms = (world as unknown as { confirms: Map<string, { shown: boolean }> }).confirms;
    let settled: string | null = null;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      // queued behind lines: the page has not shown it yet
      void world.confirm('可以吗?', ['可以', '不行']).then((r) => { settled = r; });
      const { id } = await page.next((m) => m.t === 'confirm');
      vi.advanceTimersByTime(170_000);
      await Promise.resolve();
      expect(settled).toBeNull();
      page.send({ t: 'confirm-shown', id });
      while (!confirms.get(String(id))?.shown) await new Promise((r) => setImmediate(r));
      vi.advanceTimersByTime(59_000);
      await Promise.resolve();
      expect(settled).toBeNull();
      vi.advanceTimersByTime(1_000);
      await Promise.resolve();
      expect(settled).toBe('timeout');
      // the page takes the timed-out bubble down, so the lines after it are shown
      await page.next((m) => m.t === 'ask-close' && m.id === id);
      settled = null;
      void world.confirm('还在吗?', ['可以', '不行']).then((r) => { settled = r; });
      await page.next((m) => m.t === 'confirm');
      vi.advanceTimersByTime(180_000);
      await Promise.resolve();
      expect(settled).toBe('timeout');
    } finally {
      vi.useRealTimers();
    }
  });

  it('pet_set: 「以后都可以」 applies the change and stops asking about it', async () => {
    const { world, persisted } = await mounted();
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    const set = tool(world, 'pet_set').handler({ sound: false }, ctx) as Promise<{ text: string }>;
    const c = await page.next((m) => m.t === 'confirm');
    expect(c.options).toEqual(['可以', '以后都可以', '不用了']);
    page.send({ t: 'confirmed', id: c.id, index: 1 });
    expect((await set).text).toContain('音效(sound)以后不用再问');
    expect(persisted).toContainEqual({ sound: false });
    expect(persisted).toContainEqual({ selfAdjust: 'custom', selfAdjustCustom: { ...SELF_DEFAULT, sound: true } });
  });

  it('dialog steps resolve from the bubble without an event to the bot', async () => {
    const { world, host } = await mounted();
    expect(await world.dialog({ text: '在吗?' }).answer).toEqual({ unavailable: true });
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());

    const name = world.dialog({ text: '怎么称呼你?', actions: ['思考', '不存在'], step: [1, 5], closable: true, input: { kind: 'text', submit: '好' } });
    const d1 = await page.next((m) => m.t === 'dialog');
    // vocabulary words arrive as ids, unknown ones are left out
    expect(d1).toMatchObject({ text: '怎么称呼你?', actions: ['thinking'], step: [1, 5], closable: true, input: { kind: 'text' } });
    page.send({ t: 'dialog', id: d1.id, text: '小明' });
    expect(await name.answer).toEqual({ text: '小明' });

    const pick = world.dialog({ text: '选一个', input: { kind: 'buttons', options: [{ label: 'A' }, { label: 'B' }] } });
    page.send({ t: 'dialog', id: (await page.next((m) => m.t === 'dialog')).id, index: 1 });
    expect(await pick.answer).toEqual({ index: 1 });

    // several cards: the indices come back once each, in order, and anything else in the list is left out
    const several = world.dialog({ text: '挑几个', input: { kind: 'pick', confirm: '好', max: 3, options: [{ label: 'A' }, { label: 'B' }, { label: 'C' }] } });
    page.send({ t: 'dialog', id: (await page.next((m) => m.t === 'dialog')).id, picked: [2, 0, 2, -1, 1.5, 'x', 3] });
    expect(await several.answer).toEqual({ picked: [0, 2] });

    const closed = world.dialog({ text: '跳过?', closable: true, input: { kind: 'text', submit: '好', alt: '算了' } });
    page.send({ t: 'dialog', id: (await page.next((m) => m.t === 'dialog')).id, closed: true });
    expect(await closed.answer).toEqual({ closed: true });

    const back = world.dialog({ text: '叫什么?', back: '上一步', input: { kind: 'text', submit: '好' } });
    page.send({ t: 'dialog', id: (await page.next((m) => m.t === 'dialog')).id, back: true });
    expect(await back.answer).toEqual({ back: true });

    // a progress step moves with update and ends when the app closes it
    const bar = world.dialog({ text: '下载中', input: { kind: 'progress' } });
    const d4 = await page.next((m) => m.t === 'dialog');
    bar.update({ progress: .5 });
    expect(await page.next((m) => m.t === 'dialog-update')).toMatchObject({ id: d4.id, progress: .5 });
    bar.close();
    expect(await page.next((m) => m.t === 'dialog-close')).toMatchObject({ id: d4.id });
    expect(await bar.answer).toEqual({ done: true });

    const gone = world.dialog({ text: '还在吗?', input: { kind: 'buttons', options: [{ label: '在' }] } });
    await page.next((m) => m.t === 'dialog');
    await page.close();
    expect(await gone.answer).toEqual({ unavailable: true });
    expect(host.events).toHaveLength(0);
  });

  it('the pet panel runs the app\'s introduction when the app lends one', async () => {
    let runs = 0;
    const { world } = await mounted(undefined, { controls: { guide: () => { runs++; } } });
    await world.webUi().invoke!('pet', 'guide', []);
    expect(runs).toBe(1);
    const bare = await mounted();
    await expect(bare.world.webUi().invoke!('pet', 'guide', [])).rejects.toThrow('没有引导');
  });

  it('the menu header carries the bot and its run controls; clicks reach them', async () => {
    const calls: string[] = [];
    let paused = false;
    const controls: PetBotControls = {
      isPaused: () => paused,
      setPaused: (p) => { paused = p; calls.push(p ? 'pause' : 'resume'); },
      openSettings: () => calls.push('settings'),
      quit: () => calls.push('quit'),
      quitLabel: '退出 App',
    };
    const { world } = await mounted(undefined, { botName: () => 'Bot', controls });
    const win = await windowPage(world);
    cleanup.push(() => win.close());
    const tab = await FakePage.open(origin(world), 'role=pet&host=tab');
    cleanup.push(() => tab.close());
    const state = await (await fetch(`${origin(world)}/api/state`)).json() as { bot: Record<string, unknown> };
    expect(state.bot).toMatchObject({
      name: 'Bot', controls: true, buttons: { pause: true, settings: true, dress: false, quit: true }, paused: false, quitLabel: '退出 App',
    });
    win.send({ t: 'control', action: 'pause' });
    // the window coming onto the desktop sends a prefs of its own, not paused yet
    await win.next((m) => m.t === 'prefs' && (m.bot as { paused?: unknown }).paused === true);
    tab.send({ t: 'control', action: 'settings' });
    tab.send({ t: 'control', action: 'quit' });
    await expect.poll(() => calls).toEqual(['pause', 'settings', 'quit']);
  });

  it('the menu header shows only the controls the app lends', async () => {
    const calls: string[] = [];
    const { world } = await mounted(undefined, { botName: () => 'Bot', controls: { openSettings: () => calls.push('settings') } });
    const win = await windowPage(world);
    cleanup.push(() => win.close());
    const state = await (await fetch(`${origin(world)}/api/state`)).json() as { bot: Record<string, unknown> };
    expect(state.bot).toMatchObject({ controls: true, buttons: { pause: false, settings: true, dress: false, quit: false }, paused: null, quitLabel: '', quitPrompt: '' });
    // controls that were not lent are ignored
    win.send({ t: 'control', action: 'pause' });
    win.send({ t: 'control', action: 'quit' });
    win.send({ t: 'control', action: 'settings' });
    await expect.poll(() => calls).toEqual(['settings']);
  });

  it('once the risks were confirmed, the computer use button turns it on from the page too', async () => {
    const { world, cfg, persisted } = await mounted((c) => { c.cua.risksConfirmed = true; });
    (world as unknown as { cua: { unsupported: () => string | null } }).cua.unsupported = () => null;
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    expect(page.init.cua).toMatchObject({ on: false, confirmed: true });
    page.send({ t: 'prefs', cua: true });
    expect((await page.next((m) => m.t === 'prefs' && (m.cua as { on?: boolean })?.on === true)).cua).toMatchObject({ on: true });
    expect(persisted).toEqual([{ cua: { enabled: true } }]);
    expect(cfg.cua.enabled).toBe(true);
  });

  it('the transparency a page sets is kept in steps of FADE_STEP, as usual and during full screen, and reaches the page', async () => {
    const { world, persisted, host } = await mounted((c) => { c.window.fade = 20; });
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    expect(page.init).toMatchObject({ fade: 20, fadeWhenFullscreen: false, fullscreenFade: DESKTOP_PET_DEFAULTS.window.fullscreenFade });
    page.send({ t: 'prefs', fade: 47 });
    page.send({ t: 'prefs', fullscreenFade: FADE_MAX });
    // fully transparent would leave nothing to point at
    page.send({ t: 'prefs', fade: 100 });
    page.send({ t: 'text', text: 'ping' });
    await expect.poll(() => host.events.length).toBe(1);
    expect(persisted).toEqual([{ window: { fade: 45 } }, { window: { fullscreenFade: FADE_MAX } }]);
  });

  it('the computer use button switches it off from the page, and on only through the settings window\'s switch', async () => {
    const calls: string[] = [];
    const { world, cfg, persisted } = await mounted((c) => { c.cua.enabled = true; }, { controls: { openCuaSettings: () => calls.push('cua') } });
    // a system that runs computer use, whatever the test runs on
    (world as unknown as { cua: { unsupported: () => string | null } }).cua.unsupported = () => null;
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    expect(page.init.cua).toEqual({ on: true, confirmed: false, canOpen: true });
    // on: the settings window's switch is not opened, and a page cannot turn it on
    page.send({ t: 'control', action: 'cua' });
    page.send({ t: 'prefs', cua: true });
    page.send({ t: 'prefs', cua: false });
    // a system without a display read as unsupported when the World started: its next sync may push the stub's `on` first
    expect((await page.next((m) => m.t === 'prefs' && (m.cua as { on?: boolean })?.on === false)).cua).toEqual({ on: false, confirmed: false, canOpen: true });
    expect(persisted).toEqual([{ cua: { enabled: false } }]);
    expect(cfg.cua.enabled).toBe(false);
    page.send({ t: 'control', action: 'cua' });
    await expect.poll(() => calls).toEqual(['cua']);
  });

  it('rejects requests whose Host is not a loopback name', async () => {
    const { world } = await mounted();
    const url = new URL(origin(world));
    const res = await new Promise<number>((done) => {
      import('node:http').then(({ request }) => {
        const req = request({ host: '127.0.0.1', port: url.port, path: '/api/state', headers: { host: 'evil.example' } }, (r) => done(r.statusCode ?? 0));
        req.end();
      });
    });
    expect(res).toBe(421);
  });
});

/** A chat page connected to the World's `chat` stream: frames it got, and a way to send one. */
function chatSocket(world: DesktopPetWorld) {
  const frames: Array<Record<string, unknown>> = [];
  let receive: (text: string) => void = () => {};
  const socket = {
    open: true,
    send: (d: string) => { frames.push(JSON.parse(d) as Record<string, unknown>); },
    close: () => {},
    onMessage: (cb: (text: string) => void) => { receive = cb; },
    onClose: () => {},
  };
  world.webUi().stream!('chat', socket);
  return { frames, send: (m: Record<string, unknown>) => receive(JSON.stringify(m)), last: (t: string) => frames.filter((f) => f.t === t).at(-1) };
}

describe('chat page', () => {
  it('a typed message waits on the page until delivered; a withdrawn one leaves the history, the pet\'s lines stay', async () => {
    const { world, host } = await mounted(undefined, { botName: () => 'Coo' });
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    const chat = chatSocket(world);

    chat.send({ t: 'send', id: 1, text: '帮我看看这个报错' });
    await expect.poll(() => chat.last('sent')).toMatchObject({ id: 1 });
    const sent = host.events.at(-1)!;
    expect(sent).toMatchObject({ type: 'desktop-pet.message', text: '[typed] 伙伴:帮我看看这个报错', meta: { via: 'chat' } });
    expect(host.pushOpts.at(-1)).toEqual({ trigger: 'preempt' });
    expect(chat.last('item')).toMatchObject({ pending: true, item: { kind: 'user', cursor: sent.cursor } });
    world.onEventsSettled([sent], 'delivered');
    await expect.poll(() => chat.last('settled')).toEqual({ t: 'settled', cursors: [sent.cursor], outcome: 'delivered' });

    await tool(world, 'pet_say').handler({ script: '【开心】看到了' }, ctx);
    chat.send({ t: 'send', id: 2, text: '算了不用了' });
    await expect.poll(() => chat.last('sent')).toMatchObject({ id: 2 });
    const second = chat.last('sent')!.cursor as number;
    chat.send({ t: 'withdraw', cursor: second });
    await expect.poll(() => chat.last('withdrawn')).toEqual({ t: 'withdrawn', cursor: second });
    expect(host.withdrawn).toEqual([second]);

    host.withdrawable = false;
    chat.send({ t: 'withdraw', cursor: sent.cursor });
    await expect.poll(() => chat.last('notice')?.cursor).toBe(sent.cursor);
    expect(chat.last('notice')?.text).toBeTruthy();

    chat.send({ t: 'hello' });
    await expect.poll(() => chat.last('init')).toBeDefined();
    expect((chat.last('init')!.items as Array<Record<string, unknown>>).map((i) => i.kind === 'say' ? i.beats : i.text))
      .toEqual(['帮我看看这个报错', [{ text: '看到了', mood: { id: 'happy', zh: '开心' } }]]);
  });

  it('a message that waited is placed and timed where the bot took it in, live and in history', async () => {
    const { world, host } = await mounted();
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    const chat = chatSocket(world);

    // something came after it: the record places it there
    chat.send({ t: 'send', id: 1, text: '先看这个' });
    await expect.poll(() => chat.last('sent')).toMatchObject({ id: 1 });
    const first = host.events.at(-1)!;
    await tool(world, 'pet_say').handler({ script: '好' }, ctx);
    await expect.poll(() => chat.last('item')?.item).toMatchObject({ kind: 'say' });
    world.onEventsSettled([first], 'delivered');
    await expect.poll(() => chat.last('settled')).toMatchObject({ cursors: [first.cursor], at: expect.any(Number), ts: expect.any(String) });
    const placed = chat.last('settled')!;

    // nothing after it, but it waited: the record still times it
    chat.send({ t: 'send', id: 2, text: '还有这个' });
    await expect.poll(() => chat.last('sent')).toMatchObject({ id: 2 });
    const second = host.events.at(-1)!;
    world.onEventsSettled([{ ...second, ts: new Date(Date.now() - 10_000).toISOString() }], 'delivered');
    await expect.poll(() => chat.last('settled')?.cursors).toEqual([second.cursor]);
    expect(chat.last('settled')).toMatchObject({ at: expect.any(Number), ts: expect.any(String) });

    chat.send({ t: 'hello' });
    await expect.poll(() => chat.last('init')).toBeDefined();
    const items = chat.last('init')!.items as Array<{ kind: string; cursor: number; ts: string; at?: number }>;
    expect(items.map((i) => i.kind)).toEqual(['say', 'user', 'user']);
    expect(items[1]).toMatchObject({ cursor: first.cursor, at: placed.at, ts: placed.ts });
    expect(items[2].ts).not.toBe(second.ts);
  });

  it('tells which days have something, and gives the history around a time and what comes after it', async () => {
    const { world, host } = await mounted();
    const chat = chatSocket(world);
    for (const [id, text] of ['一', '二', '三'].entries()) {
      chat.send({ t: 'send', id, text });
      await expect.poll(() => chat.last('sent')).toMatchObject({ id });
    }
    const sent = host.events.filter((e) => e.type === 'desktop-pet.message');
    expect(sent).toHaveLength(3);
    const at = (day: number, hour = 0): number => Date.UTC(2026, 2, day, hour);
    for (const [i, day] of [3, 5, 9].entries()) sent[i].ts = new Date(at(day, 12)).toISOString();

    chat.send({ t: 'days', month: 'm', starts: [3, 4, 5, 6].map((day) => at(day)) });
    await expect.poll(() => chat.last('days')).toEqual({ t: 'days', month: 'm', has: [true, false, true], earlier: false });
    chat.send({ t: 'days', month: 'n', starts: [4, 5].map((day) => at(day)) });
    await expect.poll(() => chat.last('days')).toEqual({ t: 'days', month: 'n', has: [false], earlier: true });

    // a day with nothing goes on to the next that has something
    chat.send({ t: 'at', ts: at(4) });
    await expect.poll(() => chat.last('at')).toMatchObject({ ts: at(4), target: sent[1].cursor, after: null });
    expect((chat.last('at')!.items as Array<{ cursor: number }>).map((i) => i.cursor)).toEqual(expect.arrayContaining(sent.map((e) => e.cursor)));
    chat.send({ t: 'at', ts: Date.now() + 86_400_000 });
    await expect.poll(() => chat.last('at')).toMatchObject({ target: null });

    chat.send({ t: 'newer', after: sent[1].cursor });
    await expect.poll(() => chat.last('newer')).toMatchObject({ after: null, items: [{ kind: 'user', cursor: sent[2].cursor }] });
  });

  it('the pet page gets what was sent from the chat page, to show beside Coo, and closes it when it is withdrawn', async () => {
    const { world } = await mounted();
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    const chat = chatSocket(world);

    chat.send({ t: 'send', id: 1, text: '这张截图里的报错是什么意思', images: [{ mime: 'image/png', base64: Buffer.from('png').toString('base64') }] });
    await expect.poll(() => chat.last('sent')).toMatchObject({ id: 1 });
    const cursor = chat.last('sent')!.cursor as number;
    expect(await page.next((m) => m.t === 'said')).toEqual({ t: 'said', via: 'chat', text: '这张截图里的报错是什么意思', images: 1, cursor });

    chat.send({ t: 'withdraw', cursor });
    expect(await page.next((m) => m.t === 'said-withdrawn')).toEqual({ t: 'said-withdrawn', cursor });
  });

  it('images pasted into the typing box go with its text and with the draft it carries to the chat page; a batch the chat page would refuse sends nothing', async () => {
    const { world, host } = await mounted();
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    const chat = chatSocket(world);
    const png = { name: 'image.png', mime: 'image/png', base64: Buffer.from('png').toString('base64'), bytes: 3, width: 1, height: 1 };

    page.send({ t: 'text', text: '这是什么', images: [{ mime: 'image/bmp', base64: png.base64 }] });
    page.send({ t: 'text', text: '', images: [png] });
    await expect.poll(() => host.events.length).toBe(1);
    expect(host.events[0]).toMatchObject({ meta: { via: 'bubble', text: '' }, blobs: [{ mime: 'image/png', name: 'image.png' }] });
    expect(chatItem(host.events[0]!)).toMatchObject({ kind: 'user', via: 'bubble', images: [{ mime: 'image/png' }] });

    page.send({ t: 'expand', text: '还有这张', images: [png] });
    await expect.poll(() => chat.last('draft')).toEqual({ t: 'draft', text: '还有这张', images: [png] });
  });

  it('pet_say images show on the chat page as they were when shown, live and in history', async () => {
    const { world, host } = await mounted();
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    const chat = chatSocket(world);
    host.mem.set('mem:blobs/cat.png', { bytes: Buffer.from('cat-before'), mime: 'image/png' });
    const shot = host.logBlobs.put(Buffer.from('screen'), 'image/jpeg');

    const out = await tool(world, 'pet_say').handler({ script: '看这个', images: ['mem:blobs/cat.png', shot] }, ctx);
    expect(out).not.toMatchObject({ failed: true });
    await expect.poll(() => (chat.last('item')?.item as { kind?: string } | undefined)?.kind).toBe('say');
    const refs = ((chat.last('item')!.item as { images: Array<{ ref: string }> }).images).map((i) => i.ref);
    expect(refs.every((r) => r.startsWith('log:'))).toBe(true);

    host.mem.set('mem:blobs/cat.png', { bytes: Buffer.from('cat-after'), mime: 'image/png' });
    chat.send({ t: 'hello' });
    await expect.poll(() => chat.last('init')).toBeDefined();
    const say = (chat.last('init')!.items as Array<{ kind: string; images?: Array<{ ref: string }> }>).find((i) => i.kind === 'say')!;
    expect(say.images!.map((i) => i.ref)).toEqual(refs);
    expect(refs.map((r) => Buffer.from(host.blob(r)!.bytes).toString())).toEqual(['cat-before', 'screen']);
  });

  it('pet_say with only images needs no pet window; an unreadable or non-image handle stores nothing', async () => {
    const { world, host } = await mounted();
    const shot = host.logBlobs.put(Buffer.from('screen'), 'image/png');
    const notes = host.logBlobs.put(Buffer.from('text'), 'text/plain');

    expect(await tool(world, 'pet_say').handler({ script: '', images: ['log:00000000deadbeef.png'] }, ctx)).toMatchObject({ failed: true });
    expect(await tool(world, 'pet_say').handler({ script: '', images: [notes] }, ctx)).toMatchObject({ failed: true });
    expect(host.stored).toHaveLength(0);

    expect(await tool(world, 'pet_say').handler({ script: '', images: [shot] }, ctx)).not.toMatchObject({ failed: true });
    await expect.poll(() => host.stored.length).toBe(1);
    expect(chatItem(host.stored[0]!)).toMatchObject({ kind: 'say', beats: [], images: [{ mime: 'image/png' }] });
  });

  it('shows the figure and dress switches the person makes, not the ones the bot makes', async () => {
    const root = mkdtempSync(join(tmpdir(), 'packs-'));
    mkdirSync(join(root, 'robot'));
    writeFileSync(join(root, 'robot', 'figure.json'), JSON.stringify({
      manifest: 2, api: 2, id: 'robot', name: { zh: '机器人' }, about: { zh: '一个机器人' }, entry: 'figure.js', export: 'createBody', axes: [], presets: [], vocab: [],
    }));
    const { world } = await mounted(undefined, { packRoots: () => [root] });
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    const chat = chatSocket(world);
    const figures = () => chat.frames.filter((f) => f.t === 'item' && (f.item as { kind: string }).kind === 'figure').map((f) => (f.item as { figure: unknown }).figure);

    page.send({ t: 'figure', id: 'coo', ok: true });
    await tool(world, 'pet_set').handler({ figure: 'robot' }, ctx);
    page.send({ t: 'figure', id: 'robot', scheme: '', ok: true });
    page.send({ t: 'figure', id: 'robot', scheme: 'b', ok: true });
    page.send({ t: 'figure', id: 'coo', ok: true });
    page.send({ t: 'figure', id: 'robot', ok: false, reason: 'broken' });
    await expect.poll(figures).toHaveLength(3);
    const robot = { zh: '机器人', id: 'robot' };
    expect(figures()).toEqual([{ kind: 'dress', name: robot }, { kind: 'figure', name: expect.objectContaining({ id: 'coo' }) }, { kind: 'failed', name: robot, reason: 'broken' }]);
  });

  it('lists a pack that would not run on the pet page among the figure problems until the page shows it', async () => {
    const root = mkdtempSync(join(tmpdir(), 'packs-'));
    mkdirSync(join(root, 'robot'));
    writeFileSync(join(root, 'robot', 'figure.json'), JSON.stringify({
      manifest: 2, api: 2, id: 'robot', name: { zh: '机器人' }, about: { zh: '一个机器人' }, entry: 'figure.js', export: 'createBody', axes: [], presets: [], vocab: [],
    }));
    const { world } = await mounted(undefined, { packRoots: () => [root] });
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    const problems = async () => (await (await fetch(`${origin(world)}/api/figures/status`)).json() as { problems: unknown[] }).problems;

    page.send({ t: 'figure', id: 'robot', ok: false, reason: 'broken' });
    await expect.poll(problems).toEqual([{ dir: 'robot', reason: 'broken', pack: 'robot' }]);
    page.send({ t: 'figure', id: 'robot', scheme: '', ok: true });
    await expect.poll(problems).toEqual([]);
  });

  it('shows what a pack that did not load looks like, and none of its other files', async () => {
    const root = mkdtempSync(join(tmpdir(), 'packs-'));
    for (const [dir, thumb] of [['newer', 'thumb.png'], ['sly', 'figure.js'], ['outside', '../newer/thumb.png']] as const) {
      mkdirSync(join(root, dir));
      writeFileSync(join(root, dir, 'figure.json'), JSON.stringify({ manifest: 2, api: 99, name: { zh: '新机器人' }, author: 'Ferrite', thumb }));
      writeFileSync(join(root, dir, 'thumb.png'), 'picture');
      writeFileSync(join(root, dir, 'figure.js'), 'code');
    }
    mkdirSync(join(root, 'empty'));
    const { world } = await mounted(undefined, { packRoots: () => [root] });
    const { problems } = await (await fetch(`${origin(world)}/api/figures/status`)).json() as { problems: Array<{ dir: string; thumb: string | null }> };
    const seen = (dir: string) => problems.find((p) => p.dir === dir)!;
    expect(seen('newer')).toMatchObject({ name: { zh: '新机器人' }, author: 'Ferrite', source: 'imported', reason: expect.stringContaining('99') });
    expect(await (await fetch(origin(world) + seen('newer').thumb)).text()).toBe('picture');
    expect((await fetch(origin(world) + seen('sly').thumb)).status).toBe(404);
    expect(seen('outside').thumb).toBeNull();
    expect(seen('empty')).toMatchObject({ name: null, thumb: null });
  });

  it('an interrupt stops pet_move_to where the pet stands', async () => {
    const { world } = await mounted();
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    expect(tool(world, 'pet_move_to').interruptible).toBe(true);
    const stop = new AbortController();
    const walking = tool(world, 'pet_move_to').handler({ to: 'left' }, { ...ctx, signal: stop.signal });
    const walk = await page.next((m) => m.t === 'walk');
    stop.abort();
    expect(await page.next((m) => m.t === 'walk-stop')).toMatchObject({ id: walk.id });
    page.send({ t: 'interrupted', walkId: walk.id, x: .4, by: 'idle' });
    expect(await walking).toEqual({ text: '走到屏幕横向 40% 处停下了。' });
  });
});

describe("the bot's name", () => {
  it('is read at each use: a rename reaches the menu header and an open chat page without a restart', async () => {
    let name = 'Coo';
    const def = desktopPetDefinition();
    const wctx = Object.defineProperty(fakeWorldContext(def, { scratchDir: mkdtempSync(join(tmpdir(), 'pet-name-')) }), 'botName', { get: () => name });
    Object.assign(wctx.cfg, { enabled: true, port: 0 });
    wctx.cfg.window.enabled = false;
    wctx.cfg.asr.enabled = false;
    const world = def.create(wctx) as DesktopPetWorld;
    await world.start(new FakeHost());
    cleanup.push(() => world.stop());
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    expect(page.init.bot).toMatchObject({ name: 'Coo' });
    const chat = chatSocket(world);
    chat.send({ t: 'hello' });
    await expect.poll(() => chat.last('init')?.bot).toBe('Coo');

    name = 'Mochi';
    // throws when no prefs frame with the new name arrives
    await page.next((m) => m.t === 'prefs' && (m.bot as { name?: unknown }).name === 'Mochi');
    await expect.poll(() => chat.last('bot')).toEqual({ t: 'bot', bot: 'Mochi' });
    chat.send({ t: 'hello' });
    await expect.poll(() => chat.last('init')?.bot).toBe('Mochi');
  });
});

describe('size on screen', () => {
  /** The World as it runs: its patches deep-merged into the live config, arrays replaced. */
  async function sized(extra?: Partial<DesktopPetWorldOptions>) {
    const merge = (target: Record<string, unknown>, patch: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(patch)) {
        if (v && typeof v === 'object' && !Array.isArray(v) && target[k] && typeof target[k] === 'object') merge(target[k] as Record<string, unknown>, v as Record<string, unknown>);
        else target[k] = v;
      }
    };
    let cfg: DesktopPetConfigSection | null = null;
    const made = await mounted(undefined, { ...extra, persist: (p) => merge(cfg as unknown as Record<string, unknown>, p as Record<string, unknown>) });
    cfg = made.cfg;
    const post = (path: string, body: unknown) => fetch(`${origin(made.world)}${path}`, { method: 'POST', body: JSON.stringify(body) });
    return { ...made, post };
  }
  const coo = DESKTOP_PET_DEFAULTS.skin;
  const whale = { ...DESKTOP_PET_DEFAULTS.skin, figure: 'whale', scheme: '' };

  it('each figure keeps the size it had, and takes it back when put on again', async () => {
    const { cfg, post } = await sized();
    await post('/api/prefs', { scale: 1.5 });
    expect(cfg.window.scale).toBe(1.5);
    await post('/api/skin', { skin: whale });
    // a figure with no size of its own keeps the one on screen
    expect(cfg.window.scale).toBe(1.5);
    expect(cfg.figureScales).toEqual({ coo: 1.5 });
    await post('/api/prefs', { scale: .8 });
    await post('/api/skin', { skin: coo });
    expect(cfg.window.scale).toBe(1.5);
    expect(cfg.figureScales).toEqual({ coo: 1.5, whale: .8 });
  });

  it('a size set elsewhere just before a figure is put on stays with the figure it was set for', async () => {
    const { cfg, post } = await sized();
    cfg.figureScales = { whale: .8 };
    // the settings window writes the config directly, between two of the World's syncs
    cfg.window.scale = 1.7;
    await post('/api/skin', { skin: whale });
    expect(cfg.figureScales.coo).toBe(1.7);
    expect(cfg.window.scale).toBe(.8);
  });

  it('a figure put on together with a size takes that size', async () => {
    const { cfg, post } = await sized();
    cfg.figureScales = { whale: .8 };
    await post('/api/skin', { skin: whale, scale: 2.5 });
    expect(cfg.window.scale).toBe(2.5);
    expect(cfg.figureScales).toEqual({ whale: .8, coo: DESKTOP_PET_DEFAULTS.window.scale });
  });

  it('a size given with a figure is the one it goes on at, the size on screen included', async () => {
    const { cfg, post } = await sized();
    cfg.figureScales = { whale: .8 };
    await post('/api/prefs', { scale: 1.5 });
    await post('/api/skin', { skin: whale, scale: 1.5 });
    expect(cfg.window.scale).toBe(1.5);
    expect(cfg.figureScales).toEqual({ whale: .8, coo: 1.5 });
  });

  function robotPacks() {
    const root = mkdtempSync(join(tmpdir(), 'packs-'));
    mkdirSync(join(root, 'robot'));
    writeFileSync(join(root, 'robot', 'figure.json'), JSON.stringify({
      manifest: 2, api: 2, id: 'robot', name: { zh: '机器人' }, about: { zh: '一个机器人' }, entry: 'figure.js', export: 'createBody', axes: [], presets: [], vocab: [],
    }));
    return () => [root];
  }

  it('pet_set says the size changed when a figure it puts on takes back its own', async () => {
    const { world, cfg } = await sized({ packRoots: robotPacks() });
    cfg.figureScales = { robot: .8 };
    const receipt = (await tool(world, 'pet_set').handler({ figure: 'robot' }, ctx) as { text: string }).text;
    expect(cfg.window.scale).toBe(.8);
    expect(receipt).toContain(`${DESKTOP_PET_DEFAULTS.window.scale} 倍 → 0.8 倍`);
  });

  it('pet_set asks for a size from the one on screen after the figure it put on took back its own', async () => {
    const { world, cfg } = await sized({ packRoots: robotPacks() });
    cfg.figureScales = { robot: .8 };
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    const set = tool(world, 'pet_set').handler({ figure: 'robot', scale: 1.5 }, ctx) as Promise<{ text: string }>;
    const c = await page.next((m) => m.t === 'confirm');
    expect(c.question).toContain('把大小从 0.8 倍改成 1.5 倍');
    page.send({ t: 'confirmed', id: c.id, index: 2 });
    const receipt = (await set).text;
    expect(cfg.window.scale).toBe(.8);
    expect(receipt).toContain('0.8 倍 → 1.5 倍');
    expect(receipt).not.toContain(`${DESKTOP_PET_DEFAULTS.window.scale} 倍 → 1.5 倍`);
  });

  it('pet_set does not ask for a size the figure it put on already took back', async () => {
    const { world, cfg } = await sized({ packRoots: robotPacks() });
    cfg.figureScales = { robot: .8 };
    const page = await FakePage.open(origin(world));
    cleanup.push(() => page.close());
    const set = tool(world, 'pet_set').handler({ figure: 'robot', scale: .8 }, ctx) as Promise<{ text: string }>;
    const asked = await Promise.race([set.then(() => null), page.next((m) => m.t === 'confirm')]);
    if (asked) page.send({ t: 'confirmed', id: asked.id, index: 2 });
    expect(asked).toBeNull();
    expect(cfg.window.scale).toBe(.8);
    expect((await set).text).not.toContain('没改');
  });

  it('sizes from the pages are kept in range and in steps, and others are ignored', async () => {
    const { cfg, post } = await sized();
    await post('/api/prefs', { scale: 1.234 });
    expect(cfg.window.scale).toBe(1.25);
    await post('/api/prefs', { scale: 99 });
    await post('/api/skin', { skin: coo, scale: 'big' });
    expect(cfg.window.scale).toBe(1.25);
  });

  it('a saved look keeps its size when it has one in range', async () => {
    const { post } = await sized();
    const looks = [{ id: 'a', name: 'A', skin: coo, scale: 3 }, { id: 'b', name: 'B', skin: whale, scale: 99 }, { id: 'c', name: 'C', skin: coo }];
    expect(await (await post('/api/looks', { looks })).json()).toEqual([
      { id: 'a', name: 'A', skin: coo, scale: 3 }, { id: 'b', name: 'B', skin: whale }, { id: 'c', name: 'C', skin: coo },
    ]);
  });
});

describe('holidays', () => {
  afterEach(() => vi.useRealTimers());

  it('tells the bot of New Year once that day; that turn lights the fireworks once', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 0, 1, 12));
    const fireworks = { name: 'pet_act', args: { actions: ['fireworks_2027'] } };
    const model = new ScriptedModel((turn) => (turn.n === 0 ? { calls: [fireworks, fireworks] } : { calls: [{ name: 'end_turn' }] }));
    const bot = await startBot({
      worlds: [DESKTOP_PET as never], model,
      sections: { 'desktop-pet': { port: 0, window: { ...DESKTOP_PET_DEFAULTS.window, enabled: false }, asr: { ...DESKTOP_PET_DEFAULTS.asr, enabled: false } } },
    });
    cleanup.push(() => bot.stop());
    const world = bot.assembly.mounted.find((w) => w.id === 'desktop-pet') as unknown as DesktopPetWorld;
    const page = await windowPage(world);
    cleanup.push(() => page.close());
    const seen = (n: number) => JSON.stringify(model.turns[n]?.records ?? []);

    await expect.poll(() => model.turns.length, { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
    expect(seen(0)).toContain('fireworks_2027');
    expect(seen(1)).toContain('[pet_act 没执行]');

    // shown again the same day: the stored event keeps it from being sent twice
    page.send({ t: 'visibility', hidden: true });
    page.send({ t: 'visibility', hidden: false });
    page.send({ t: 'text', text: 'later' });
    await expect.poll(() => model.turns.some((t) => JSON.stringify(t.records).includes('later')), { timeout: 20_000 }).toBe(true);
    expect(bot.core.store.range({ source: 'desktop-pet' }).filter((e) => e.type === 'desktop-pet.holiday')).toHaveLength(1);
    expect(page.messages.filter((m) => m.t === 'act').map((m) => m.actions)).toEqual([['fireworks_2027']]);
  });
});
