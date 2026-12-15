import net from 'node:net';
import type { AddressInfo } from 'node:net';
import WebSocket from 'ws';
import { afterEach, describe, expect, it } from 'vitest';
import { BrowserActError, BrowserChannel, parseBrowserActSteps, type BrowserActStep } from '../core/browser-channel.ts';

const noopLog = { trace() {}, debug() {}, info() {}, warn() {}, error() {}, emit() {}, child() { return noopLog; } };
const spec = { model: 'smoke-model', thinking: false };
const TOKEN = 'smoke-token';
type Frame = Record<string, any>;

const FULL_CAPABILITIES = {
  features: ['guard'],
  stepTypes: ['click', 'type', 'scroll', 'wait', 'back', 'forward', 'confirm'],
  expectFields: ['selector', 'state', 'count', 'text', 'timeoutMs'],
  retryModes: ['safe', 'never', 'safe_with_verify'],
};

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

async function client(port: number, capabilities?: unknown, role?: string) {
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
    type: 'hello', protocol: 1, token: TOKEN,
    client: { name: 'smoke', version: '1', ...(role !== undefined ? { role } : {}) },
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

function steps(raw: unknown): BrowserActStep[] {
  return parseBrowserActSteps(raw);
}

describe('the act capability list check', () => {
  it('refuses with unsupported_step before sending when the reported list lacks the step retry mode', async () => {
    const { ch, c } = await setup({ ...FULL_CAPABILITIES, retryModes: ['safe'] });
    const actSteps = steps([{ type: 'click', text: 'Go', retry: 'never' }]);
    const error = await ch.act(actSteps).then(() => null, (err) => err);
    expect(error).toBeInstanceOf(BrowserActError);
    expect(error.code).toBe('unsupported_step');
    expect(error.missing).toEqual(['retry:never']);
    expect(await c.next(100)).toBeNull();
  });

  it('sends an act when the extension reports the full list', async () => {
    const { ch, c } = await setup(FULL_CAPABILITIES);
    const pending = ch.act(steps([{
      type: 'click', text: 'Go', retry: 'never', expect: { selector: '.done', text: 'Done' },
    }]));
    const act = await c.next();
    expect(act).toMatchObject({ type: 'act' });
    expect(act!.steps[0]).toMatchObject({ retry: 'never', expect: { selector: '.done', text: 'Done' } });
    c.send({ type: 'act_result', id: act!.id, ok: true, steps: [{ index: 0, ok: true, note: 'ok' }] });
    await expect(pending).resolves.toMatchObject({ ok: true });
  });

  it('sends to an old hello shape that reports no lists at all', async () => {
    for (const capabilities of [['guard'], undefined]) {
      const { ch, c } = await setup(capabilities);
      const pending = ch.act(steps([{
        type: 'click', text: 'Go', retry: 'never', expect: { selector: '.done', text: 'Done' },
      }]));
      const act = await c.next();
      expect(act).toMatchObject({ type: 'act' });
      expect(act!.steps[0]).toMatchObject({ retry: 'never' });
      c.send({ type: 'act_result', id: act!.id, ok: true, steps: [{ index: 0, ok: true, note: 'ok' }] });
      await expect(pending).resolves.toMatchObject({ ok: true });
    }
  });

  it('refuses an unknown step type or expect field the client did not report', async () => {
    const { ch, c } = await setup({
      ...FULL_CAPABILITIES,
      stepTypes: ['click', 'type'],
      expectFields: ['selector', 'state', 'timeoutMs'],
    });
    const actSteps = steps([
      { type: 'scroll', dy: 10, expect: { selector: '.done', text: 'Done' } },
    ]);
    const error = await ch.act(actSteps).then(() => null, (err) => err);
    expect(error).toBeInstanceOf(BrowserActError);
    expect(error.code).toBe('unsupported_step');
    expect(error.missing).toEqual(['type:scroll', 'expect.text']);
    expect(await c.next(100)).toBeNull();
  });
});

describe('act client selection by hello role', () => {
  it('prefers an open panel over a background connection that said hello later', async () => {
    const ch = channel();
    channels.push(ch);
    const port = await startOnEphemeral(ch);
    const panel = await client(port, undefined, 'panel');
    clients.push(panel.ws);
    const background = await client(port, undefined, 'background');
    clients.push(background.ws);
    const pending = ch.act(steps([{ type: 'click', text: 'Go' }]));
    const act = await panel.next();
    expect(act).toMatchObject({ type: 'act' });
    expect(await background.next(100)).toBeNull();
    panel.send({ type: 'act_result', id: act!.id, ok: true, steps: [{ index: 0, ok: true, note: 'ok' }] });
    await expect(pending).resolves.toMatchObject({ ok: true });
  });

  it('falls back to the background when no panel is connected and ignores an options probe', async () => {
    const ch = channel();
    channels.push(ch);
    const port = await startOnEphemeral(ch);
    const background = await client(port, undefined, 'background');
    clients.push(background.ws);
    const options = await client(port, undefined, 'options');
    clients.push(options.ws);
    const pending = ch.act(steps([{ type: 'click', text: 'Go' }]));
    const act = await background.next();
    expect(act).toMatchObject({ type: 'act' });
    expect(await options.next(100)).toBeNull();
    background.send({ type: 'act_result', id: act!.id, ok: true, steps: [{ index: 0, ok: true, note: 'ok' }] });
    await expect(pending).resolves.toMatchObject({ ok: true });
  });
});

describe('the serialized failure reason and candidate fields', () => {
  it('keeps reason and id/name/ariaLabel through act_result, filling null when absent', async () => {
    const { ch, c } = await setup(FULL_CAPABILITIES);
    const pending = ch.act(steps([{ type: 'click', text: 'Go' }]));
    const act = await c.next();
    c.send({
      type: 'act_result', id: act!.id, ok: false,
      steps: [{
        index: 0, ok: false, code: 'target_not_found', reason: 'found_hidden', note: '没有找到',
        observed: {
          url: 'https://example.test/', title: 'Edit', readyState: 'complete',
          candidates: [
            { tag: 'button', label: 'Go', visible: false, id: 'go', name: 'goBtn', ariaLabel: 'Go button' },
            { tag: 'input', label: 'Old extension candidate', visible: true },
          ],
        },
      }],
    });
    const result = await pending;
    expect(result.ok).toBe(false);
    expect(result.steps[0]).toMatchObject({ reason: 'found_hidden' });
    expect(result.steps[0]!.observed?.candidates).toEqual([
      { tag: 'button', label: 'Go', visible: false, id: 'go', name: 'goBtn', ariaLabel: 'Go button' },
      { tag: 'input', label: 'Old extension candidate', visible: true, id: null, name: null, ariaLabel: null },
    ]);
  });
});
