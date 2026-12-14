import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { afterEach, describe, expect, it } from 'vitest';
import { BrowserChannel } from '../core/browser-channel.ts';
import { appendChatLog, appendWakeRecord, browserChatDir, formatWakeLine } from '../core/browser-chat.ts';

const dirs: string[] = [];
const channels: BrowserChannel[] = [];
const sockets: WebSocket[] = [];
const noopLog = { trace() {}, debug() {}, info() {}, warn() {}, error() {}, emit() {}, child() { return noopLog; } };
afterEach(async () => {
  for (const ch of channels.splice(0)) { try { await ch.stop(); } catch { /* ignore */ } }
  for (const ws of sockets.splice(0)) { try { ws.close(); } catch { /* ignore */ } }
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function startChannel(root: string) {
  const ch = new BrowserChannel({
    llm: { respond: async () => ({ response: { output: [] }, origin: {}, attempts: [] }) } as never,
    spec: () => ({ model: 'test', thinking: false }) as never,
    language: () => 'en',
    version: 'test',
    token: () => 'token',
    vision: () => false,
    pageActions: () => true,
    actConfirmSeconds: () => 60,
    skillsDirectory: () => '',
    chatRoot: () => root,
    escalationSensitivity: () => 0.25,
    log: noopLog as never,
  });
  channels.push(ch);
  const original = net.Server.prototype.listen;
  (net.Server.prototype as any).listen = function (...args: any[]) {
    if (args[0] === 17789) return (original as any).call(this, 0, '127.0.0.1');
    return (original as any).apply(this, args);
  };
  try { await ch.start(); } finally { (net.Server.prototype as any).listen = original; }
  const port = ((ch as any).server.address() as AddressInfo).port;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/coopanion/browser`, { headers: { Host: '127.0.0.1:17789' } });
  sockets.push(ws);
  const frames: any[] = [];
  ws.on('message', (data, isBinary) => {
    if (!isBinary) frames.push(JSON.parse(String(data)));
  });
  await new Promise<void>((resolveOpen, reject) => { ws.once('open', () => resolveOpen()); ws.once('error', reject); });
  ws.send(JSON.stringify({ type: 'hello', protocol: 1, token: 'token', client: { name: 'test', version: '1' } }));
  await new Promise((resolveWait) => setTimeout(resolveWait, 120));
  return { ws, frames };
}

function tempRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'coopanion-chat-log-'));
  dirs.push(dir);
  return dir;
}

function msg(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'm_user_001',
    at: '2026-12-14T16:49:00+08:00',
    role: 'user',
    text: '帮我看看这个页面',
    sessionId: 's_session_001',
    pageUrl: 'https://example.test/page',
    ...overrides,
  };
}

describe('the browser chat day log', () => {
  it('a chat line lands in the right day file and the same id twice writes once', () => {
    const root = tempRoot();
    const first = appendChatLog(root, msg(), { now: () => Date.parse('2026-12-14T16:49:10+08:00') });
    expect(first).toMatchObject({ ok: true, written: true });
    const file = join(browserChatDir(root), '2026-12-14.md');
    expect(first.file).toBe(file);
    expect(readFileSync(file, 'utf8')).toBe('- 16:49 [我] 帮我看看这个页面\n');

    const duplicate = appendChatLog(root, msg({ text: '重连后又发了一遍' }), {
      now: () => Date.parse('2026-12-14T16:50:00+08:00'),
    });
    expect(duplicate).toMatchObject({ ok: true, written: false, duplicate: true });
    expect(readFileSync(file, 'utf8')).toBe('- 16:49 [我] 帮我看看这个页面\n');

    const assistant = appendChatLog(root, msg({
      id: 'm_assistant_001', role: 'assistant', at: '2026-12-14T16:50:05+08:00', text: '第一行\n第二行',
    }), { now: () => Date.parse('2026-12-14T16:50:06+08:00') });
    expect(assistant).toMatchObject({ ok: true, written: true });
    expect(readFileSync(file, 'utf8')).toBe(
      '- 16:49 [我] 帮我看看这个页面\n- 16:50 [Coo] 第一行 第二行\n',
    );
  });

  it('a day change opens a new file, leaves the old one untouched, and moves a 30-day-old file to archive', () => {
    const root = tempRoot();
    const dayOne = appendChatLog(root, msg({ id: 'm_day1', at: '2026-01-01T10:00:00+08:00', text: '第一天' }), {
      now: () => Date.parse('2026-01-01T10:00:05+08:00'),
    });
    const firstContent = readFileSync(dayOne.file!, 'utf8');
    const dayTwo = appendChatLog(root, msg({ id: 'm_day2', at: '2026-01-02T09:00:00+08:00', text: '第二天' }), {
      now: () => Date.parse('2026-01-02T09:00:05+08:00'),
    });
    expect(dayTwo.written).toBe(true);
    expect(dayTwo.file).toBe(join(browserChatDir(root), '2026-01-02.md'));
    expect(readFileSync(dayOne.file!, 'utf8')).toBe(firstContent);

    // Jump past the 30-day retention window: the old day file is moved, not deleted.
    const later = appendChatLog(root, msg({ id: 'm_day3', at: '2026-02-05T12:00:00+08:00', text: '很久以后' }), {
      now: () => Date.parse('2026-02-05T12:00:05+08:00'),
    });
    expect(later.written).toBe(true);
    expect(later.file).toBe(join(browserChatDir(root), '2026-02-05.md'));
    expect(existsSync(dayOne.file!)).toBe(false);
    expect(readFileSync(join(browserChatDir(root), 'archive', '2026-01-01.md'), 'utf8')).toBe(firstContent);
    // 2026-01-02 is 34 days old at 2026-02-05 too, so it moved as well.
    expect(readFileSync(join(browserChatDir(root), 'archive', '2026-01-02.md'), 'utf8')).toContain('第二天');
  });

  it('a write failure does not throw into the chat path and reports a problem', () => {
    const root = tempRoot();
    // Block the browser-chat directory with a file; every write attempt fails deterministically.
    writeFileSync(join(root, 'browser-chat'), 'not a directory');
    let result: ReturnType<typeof appendChatLog> | null = null;
    expect(() => {
      result = appendChatLog(root, msg(), { now: () => Date.parse('2026-12-14T16:49:10+08:00') });
    }).not.toThrow();
    expect(result).toMatchObject({ ok: false, written: false });
    expect((result as any).problem.code).toBe('chat_log_write_failed');

    let wakeResult: ReturnType<typeof appendWakeRecord> | null = null;
    expect(() => {
      wakeResult = appendWakeRecord(root, {
        at: '2026-12-14T16:49:00+08:00', why: '试一试', count: 1, truncated: false,
      });
    }).not.toThrow();
    expect(wakeResult).toMatchObject({ ok: false, written: false });
  });

  it('formats wake audit lines with time, why, item count and truncation', () => {
    const line = formatWakeLine({
      at: '2026-12-14T16:49:00+08:00', why: '它卡在付款页了', count: 3, truncated: true,
    });
    expect(line).toBe('- 16:49 [唤醒] 它卡在付款页了 · 3 条 · 已截断');
    const root = tempRoot();
    const result = appendWakeRecord(root, {
      at: '2026-12-14T16:49:00+08:00', why: '它卡在付款页了', count: 1, truncated: false,
    });
    expect(result).toMatchObject({ ok: true, written: true });
    expect(readdirSync(browserChatDir(root))).toContain('2026-12-14.md');
    expect(readFileSync(join(browserChatDir(root), '2026-12-14.md'), 'utf8'))
      .toBe('- 16:49 [唤醒] 它卡在付款页了 · 1 条\n');
  });

  it('accepts chat_log frames over the channel once per id and announces the sensitivity in ready', async () => {
    const root = tempRoot();
    const { ws, frames } = await startChannel(root);
    expect(frames.find((frame) => frame.type === 'ready')).toMatchObject({ escalationSensitivity: 0.25 });
    const frame = {
      type: 'chat_log', id: 'm_channel_1', at: '2026-12-14T16:49:00+08:00',
      role: 'user', text: '来自面板', sessionId: 's_1', pageUrl: 'https://example.test/',
    };
    ws.send(JSON.stringify(frame));
    ws.send(JSON.stringify(frame));
    await new Promise((resolveWait) => setTimeout(resolveWait, 120));
    const file = join(browserChatDir(root), '2026-12-14.md');
    expect(readFileSync(file, 'utf8')).toBe('- 16:49 [我] 来自面板\n');
  });
});
