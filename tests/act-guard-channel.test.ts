import { readFileSync } from 'node:fs';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { createContext, runInContext, type Context } from 'node:vm';
import WebSocket from 'ws';
import { afterEach, describe, expect, it } from 'vitest';
import { BrowserActError, BrowserChannel } from '../core/browser-channel.ts';

const noopLog = { trace() {}, debug() {}, info() {}, warn() {}, error() {}, emit() {}, child() { return noopLog; } };
const spec = { model: 'smoke-model', thinking: false };
const TOKEN = 'smoke-token';
type Frame = Record<string, any>;

function channel() {
  return new BrowserChannel({
    llm: { respond: async () => ({ response: { output: [] }, origin: {}, attempts: [] }) } as never,
    spec: () => spec as never,
    language: () => 'en',
    version: 'smoke',
    token: () => TOKEN,
    vision: () => false,
    pageActions: () => true,
    actConfirmSeconds: () => 60,
    skillsDirectory: () => '',
    log: noopLog as never,
  });
}

async function startOnEphemeral(ch: BrowserChannel): Promise<number> {
  const original = net.Server.prototype.listen;
  (net.Server.prototype as any).listen = function (...args: any[]) {
    if (args[0] === 17789) return (original as any).call(this, 0, '127.0.0.1');
    return (original as any).apply(this, args);
  };
  try { await ch.start(); } finally { (net.Server.prototype as any).listen = original; }
  return ((ch as any).server.address() as AddressInfo).port;
}

async function client(port: number, capabilities?: unknown) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/coopanion/browser`, { headers: { Host: '127.0.0.1:17789' } });
  const queue: Frame[] = [];
  const waiters: Array<() => void> = [];
  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    queue.push(JSON.parse(String(data)) as Frame);
    waiters.shift()?.();
  });
  await new Promise<void>((resolveOpen, reject) => { ws.once('open', () => resolveOpen()); ws.once('error', reject); });
  const send = (value: unknown) => ws.send(JSON.stringify(value));
  send({
    type: 'hello', protocol: 1, token: TOKEN, client: { name: 'smoke', version: '1' },
    ...(capabilities !== undefined ? { capabilities } : {}),
  });
  const ready = await new Promise<Frame>((resolveReady) => {
    const read = () => queue.length ? resolveReady(queue.shift()!) : waiters.push(read);
    read();
  });
  expect(ready).toMatchObject({ type: 'ready' });
  const next = async (ms = 2000): Promise<Frame | null> => {
    if (!queue.length) {
      await Promise.race([
        new Promise<void>((resolveWait) => { waiters.push(resolveWait); }),
        new Promise<void>((resolveTimeout) => setTimeout(resolveTimeout, ms)),
      ]);
    }
    return queue.shift() ?? null;
  };
  return { ws, next, send };
}

const channels: BrowserChannel[] = [];
const clients: WebSocket[] = [];
afterEach(async () => {
  for (const ch of channels.splice(0)) await ch.stop();
  for (const ws of clients.splice(0)) { try { ws.close(); } catch { /* ignore */ } }
});

async function setup(capabilities?: unknown) {
  const ch = channel();
  channels.push(ch);
  const port = await startOnEphemeral(ch);
  const c = await client(port, capabilities);
  clients.push(c.ws);
  return { ch, c };
}

describe('the act guard capability handshake', () => {
  const guard = { origin: 'https://example.test/', mismatch: 'confirm' as const };

  it('refuses a guarded act when the extension did not advertise guard', async () => {
    const { ch, c } = await setup();
    const err = await ch.act([{ type: 'click', text: 'Go' }], undefined, 0, guard).then(() => null, (error) => error);
    expect(err).toBeInstanceOf(BrowserActError);
    expect(err.code).toBe('guard_unavailable');
    expect(err.message).toContain('too old');
    expect(await c.next(100)).toBeNull();
  });

  it('sends the guard to an extension that advertised it', async () => {
    const { ch, c } = await setup(['guard']);
    const pending = ch.act([{ type: 'click', text: 'Go' }], undefined, 0, guard);
    const act = await c.next();
    expect(act).toMatchObject({ type: 'act', guard });
    c.send({ type: 'act_result', id: act!.id, ok: true, steps: [] });
    await expect(pending).resolves.toMatchObject({ ok: true, steps: [] });
  });

  it('sends a guardless act to an extension with no capabilities', async () => {
    const { ch, c } = await setup([]);
    const pending = ch.act([{ type: 'click', text: 'Go' }]);
    const act = await c.next();
    expect(act).toMatchObject({ type: 'act' });
    expect(act!.guard).toBeUndefined();
    c.send({ type: 'act_result', id: act!.id, ok: true, steps: [] });
    await expect(pending).resolves.toMatchObject({ ok: true, steps: [] });
  });

  it('ignores unknown capabilities when guard is present', async () => {
    const { ch, c } = await setup(['guard', 'whatever']);
    const pending = ch.act([{ type: 'click', text: 'Go' }], undefined, 0, guard);
    const act = await c.next();
    expect(act).toMatchObject({ type: 'act', guard });
    c.send({ type: 'act_result', id: act!.id, ok: true, steps: [] });
    await expect(pending).resolves.toMatchObject({ ok: true, steps: [] });
  });
});

/** Load the service worker into its own context and return its message entry point. */
function loadBackground() {
  const sent: any[] = [];
  const runtimeListeners: Array<(message: any, sender: any, sendResponse: (value: any) => void) => unknown> = [];
  const storageKey = { value: '' };
  const noopEvent = () => ({ addListener: () => {} });
  const chrome = {
    runtime: {
      onInstalled: noopEvent(),
      onStartup: noopEvent(),
      onMessage: { addListener: (fn: (message: any, sender: any, sendResponse: (value: any) => void) => unknown) => runtimeListeners.push(fn) },
      getManifest: () => ({ version: '0.0.0' }),
      getURL: (path: string) => path,
    },
    action: { onClicked: noopEvent() },
    contextMenus: { onClicked: noopEvent(), create: () => {}, removeAll: () => {} },
    tabs: {
      onActivated: noopEvent(),
      get: async (id: number) => ({ id, url: 'https://example.test/' }),
      sendMessage: async (_id: number, message: any) => { sent.push(message); return { ok: true }; },
      query: async () => [],
      create: async () => ({}),
    },
    windows: { onRemoved: noopEvent() },
    storage: {
      local: { get: async () => ({ [storageKey.value]: { allowPageActions: true } }), set: async () => {} },
      session: { get: async () => ({}), set: async () => {}, remove: async () => {} },
      onChanged: { addListener: () => {} },
    },
    scripting: { executeScript: async () => {} },
    sidePanel: { open: async () => {}, setPanelBehavior: async () => {} },
    i18n: { getUILanguage: () => 'zh-CN' },
  };
  let context: Context;
  const sandbox: any = {
    console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    URL, AbortController,
    fetch: async () => ({ ok: false, json: async () => ({}) }),
    chrome,
    importScripts: (path: string) => runInContext(readFileSync(resolve(process.cwd(), 'extension', path), 'utf8'), context),
  };
  sandbox.self = sandbox;
  context = createContext(sandbox);
  runInContext(readFileSync(resolve(process.cwd(), 'extension/background.js'), 'utf8'), context, { filename: 'background.js' });
  storageKey.value = sandbox.CoopanionConfig.STORAGE.settings;

  function ask(message: any): Promise<any> {
    return new Promise((resolveAsk, reject) => {
      if (!runtimeListeners.length) { reject(new Error('background registered no message listener')); return; }
      const timer = setTimeout(() => reject(new Error('background did not answer')), 2000);
      let answered = false;
      for (const listener of runtimeListeners) {
        listener(message, {}, (value: any) => {
          if (answered) return;
          answered = true;
          clearTimeout(timer);
          resolveAsk(value);
        });
      }
    });
  }
  return { ask, sent };
}

describe('the background guard forwarding', () => {
  it('forwards a present malformed guard to the page unchanged', async () => {
    const bg = loadBackground();
    const result = await bg.ask({ type: 'coopanion:check-act-guard', tabId: 1, guard: { origin: 42 } });
    expect(result).toEqual({ ok: true });
    expect(bg.sent).toHaveLength(1);
    expect(bg.sent[0]).toMatchObject({ type: 'coopanion:check-act-guard', guard: { origin: 42 } });
    expect(bg.sent[0].guard).not.toBeNull();
  });

  it('omits the guard field when the act was sent without one', async () => {
    const bg = loadBackground();
    await bg.ask({ type: 'coopanion:check-act-guard', tabId: 1 });
    expect(bg.sent).toHaveLength(1);
    expect(bg.sent[0]).not.toHaveProperty('guard');
  });
});
