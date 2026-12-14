import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { WorldHost } from 'cortico/core/types.ts';
import { readBrowserChannelSettings, watchBrowserChannel } from '../core/browser-channel.ts';
import { browserChatDir } from '../core/browser-chat.ts';
import {
  allowsEscalation, BrowserEscalationQueue, clampSensitivity,
  ESCALATION_DEFAULT_SENSITIVITY, ESCALATION_MAX_CHARS, ESCALATION_MAX_ITEMS,
  ESCALATION_MAX_PER_DAY, ESCALATION_MAX_PER_HOUR,
  type EscalationWake,
} from '../core/browser-escalation.ts';
import { NoticeWorld } from '../core/notice.ts';

const dirs: string[] = [];
const worlds: NoticeWorld[] = [];
afterEach(async () => {
  for (const world of worlds.splice(0)) { try { await world.stop(); } catch { /* ignore */ } }
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'coopanion-escalation-'));
  dirs.push(dir);
  return dir;
}

const noop: any = { trace() {}, debug() {}, info() {}, warn() {}, error() {}, emit() {}, child() { return noop; } };

async function noticeHarness(options: { sensitivity?: number; now?: number } = {}) {
  const root = tempRoot();
  let sensitivity = options.sensitivity ?? 0.5;
  let now = options.now ?? Date.parse('2026-12-14T16:49:00+08:00');
  const pushed: Array<{ type: string; meta?: Record<string, unknown>; render: () => string | null }> = [];
  const world = new NoticeWorld({
    version: 'dev', notesDir: join(root, 'notes'), stateFile: join(root, 'notice.json'),
    alarmsFile: join(root, 'alarms.json'),
    newInstall: () => true,
    read: (path: string) => (path === 'browser.escalation.sensitivity' ? sensitivity : undefined),
    petConnected: () => false,
    guiding: () => false,
    browserChatRoot: () => root,
    now: () => now,
    log: noop,
    refreshTools: async () => {},
    label: () => 'notice',
  } as any, 'UTC');
  worlds.push(world);
  await world.start({ pushDeferred: (event: any) => pushed.push(event) } as unknown as WorldHost);
  return {
    root, pushed, world,
    setSensitivity: (value: number) => { sensitivity = value; },
    setNow: (value: number) => { now = value; },
  };
}

describe('browser escalations', () => {
  it('an escalation without why is not sent, and one with why renders the excerpt with its why', async () => {
    const h = await noticeHarness({ sensitivity: 0.5 });
    const missing = h.world.browserEscalation({
      why: '   ', excerpt: 'Publish release', at: '2026-12-14T16:49:00+08:00', sessionId: 's_1', reason: 'stuck',
    });
    expect(missing).toMatchObject({ ok: false, code: 'missing_why', wake: null });
    expect(h.pushed).toHaveLength(0);

    const sent = h.world.browserEscalation({
      why: '它卡在发布页了', excerpt: 'Publish release', at: '2026-12-14T16:49:00+08:00', sessionId: 's_1', reason: 'stuck',
    });
    expect(sent.ok).toBe(true);
    expect(sent.wake).not.toBeNull();
    expect(h.pushed).toHaveLength(1);
    expect(h.pushed[0]).toMatchObject({
      type: 'coopanion.browserEscalation',
      meta: {
        why: '它卡在发布页了', excerpt: 'Publish release',
        at: '2026-12-14T16:49:00+08:00', sessionId: 's_1',
      },
    });
    const text = h.pushed[0]!.render()!;
    expect(text).toContain('侧边栏这段想让你看看');
    expect(text).toContain('Publish release');
    expect(text).toContain('它卡在发布页了');
    expect(text).toContain('它说：它卡在发布页了');

    // The wake-up is recorded in the day file: time, why, item count, truncation flag.
    const chatDir = browserChatDir(h.root);
    const dayFile = readdirSync(chatDir).find((name) => name.endsWith('.md'))!;
    const log = readFileSync(join(chatDir, dayFile), 'utf8');
    expect(log).toContain('[唤醒]');
    expect(log).toContain('它卡在发布页了');
    expect(log).toContain('1 条');
    expect(log).not.toContain('已截断');
  });

  it('truncates a delivery at 6 items with "还有 N 条没带" and holds the rest without losing them', () => {
    expect(ESCALATION_MAX_CHARS).toBe(1600);
    expect(ESCALATION_MAX_ITEMS).toBe(6);
    expect(ESCALATION_MAX_PER_HOUR).toBe(6);
    expect(ESCALATION_MAX_PER_DAY).toBe(40);

    let now = Date.parse('2026-12-14T04:00:00Z');
    const pushes: EscalationWake[] = [];
    const queue = new BrowserEscalationQueue({
      now: () => now,
      sensitivity: () => 1,
      push: (wake) => pushes.push(wake),
    });
    // Six wake-ups fill this hour; the next eight are held, not dropped.
    for (let i = 1; i <= 6; i++) {
      const result = queue.submit({ why: `why ${i}`, excerpt: `excerpt ${i}`, reason: 'stuck' });
      expect(result.ok).toBe(true);
      expect(result.wake).not.toBeNull();
    }
    for (let i = 7; i <= 14; i++) {
      const result = queue.submit({ why: `why ${i}`, excerpt: `excerpt ${i}`, reason: 'stuck' });
      expect(result.ok).toBe(true);
      expect(result.wake).toBeNull();
    }
    expect(pushes).toHaveLength(6);
    expect(queue.heldCount).toBe(8);

    now += 3_600_000;
    const firstHeld = queue.flush();
    expect(firstHeld).not.toBeNull();
    expect(firstHeld!.items).toHaveLength(6);
    expect(firstHeld!.omitted).toBe(2);
    expect(firstHeld!.truncated).toBe(true);
    expect(firstHeld!.text).toContain('还有 2 条没带');
    expect(firstHeld!.text).toContain('攒了 6 条一起带来');
    expect(queue.heldCount).toBe(2);

    const secondHeld = queue.flush();
    expect(secondHeld).not.toBeNull();
    expect(secondHeld!.items).toHaveLength(2);
    expect(secondHeld!.text).toContain('攒了 2 条一起带来');
    expect(queue.heldCount).toBe(0);

    const delivered = pushes.flatMap((wake) => wake.items.map((item) => item.excerpt)).sort();
    const expected = Array.from({ length: 14 }, (_, i) => `excerpt ${i + 1}`).sort();
    expect(delivered).toEqual(expected);
  });

  it('truncates a single delivery by the character budget and notes what was cut', () => {
    let now = Date.parse('2026-12-14T04:00:00Z');
    const pushes: EscalationWake[] = [];
    const queue = new BrowserEscalationQueue({
      now: () => now,
      sensitivity: () => 1,
      limits: { maxPerHour: 1, maxChars: 24, maxItems: 6 },
      push: (wake) => pushes.push(wake),
    });
    expect(queue.submit({ why: 'why one', excerpt: 'excerpt one', reason: 'stuck' }).wake).not.toBeNull();
    const heldTwo = queue.submit({ why: 'why two', excerpt: 'excerpt two long', reason: 'stuck' });
    const heldThree = queue.submit({ why: 'why three', excerpt: 'excerpt three long', reason: 'stuck' });
    expect(heldTwo.wake).toBeNull();
    expect(heldThree.wake).toBeNull();
    expect(queue.heldCount).toBe(2);
    now += 3_600_000;
    const wake = queue.flush()!;
    expect(wake.items).toHaveLength(1);
    expect(wake.truncated).toBe(true);
    expect(wake.omitted).toBe(1);
    expect(wake.text).toContain('还有 1 条没带');
    expect(queue.heldCount).toBe(1);
  });

  it('holds items at the daily limit and delivers them with the held count after the day resets', () => {
    let now = Date.parse('2026-12-14T04:00:00Z');
    const pushes: EscalationWake[] = [];
    const queue = new BrowserEscalationQueue({
      now: () => now,
      sensitivity: () => 1,
      limits: { maxPerDay: 2 },
      push: (wake) => pushes.push(wake),
    });
    expect(queue.submit({ why: 'a', excerpt: 'one', reason: 'stuck' }).wake).not.toBeNull();
    expect(queue.submit({ why: 'b', excerpt: 'two', reason: 'stuck' }).wake).not.toBeNull();
    const held = queue.submit({ why: 'c', excerpt: 'three', reason: 'stuck' });
    expect(held.wake).toBeNull();
    expect(queue.heldCount).toBe(1);

    now += 24 * 3_600_000;
    const wake = queue.flush()!;
    expect(wake).not.toBeNull();
    expect(wake.items.map((item) => item.excerpt)).toEqual(['three']);
    expect(wake.text).toContain('攒了 1 条一起带来');
    expect(queue.heldCount).toBe(0);
  });

  it('declares browser.escalation.sensitivity with default 0.5 and fires the watcher when it changes', () => {
    const config: any = {
      companion: { browserChannel: { enabled: true } },
      browser: { escalation: { sensitivity: 0.5 } },
    };
    let changes = 0;
    watchBrowserChannel(config, () => { changes += 1; });
    const read = () => readBrowserChannelSettings(config).escalationSensitivity;
    expect(read()).toBe(0.5);
    config.browser.escalation.sensitivity = 0;
    expect(changes).toBe(1);
    expect(read()).toBe(0);
    config.browser.escalation.sensitivity = 2;
    expect(changes).toBe(2);
    expect(read()).toBe(1);
    expect(readBrowserChannelSettings({} as any).escalationSensitivity).toBe(0.5);
  });

  it('sensitivity 0 passes only user_asked, sensitivity 1 passes everything but still respects the hourly limit', async () => {
    expect(clampSensitivity(undefined)).toBe(ESCALATION_DEFAULT_SENSITIVITY);
    expect(allowsEscalation(0, 'user_asked')).toBe(true);
    expect(allowsEscalation(0, 'stuck')).toBe(false);
    expect(allowsEscalation(0.5, 'stuck')).toBe(true);
    expect(allowsEscalation(0.5, 'debug')).toBe(false);
    expect(allowsEscalation(1, 'debug')).toBe(true);

    // Through the desktop setting path: at 0 only the explicit user-asked category wakes Coo.
    const h = await noticeHarness({ sensitivity: 0 });
    const filtered = h.world.browserEscalation({ why: '卡住了', excerpt: 'stuck here', reason: 'stuck' });
    expect(filtered).toMatchObject({ ok: false, code: 'filtered', wake: null });
    expect(h.pushed).toHaveLength(0);
    const asked = h.world.browserEscalation({ why: '用户点名要 Coo', excerpt: '让 Coo 看看', reason: 'user_asked' });
    expect(asked.ok).toBe(true);
    expect(h.pushed).toHaveLength(1);
    h.setSensitivity(0.5);
    const stuck = h.world.browserEscalation({ why: '卡住了', excerpt: 'stuck here', reason: 'stuck' });
    expect(stuck.ok).toBe(true);
    expect(h.pushed).toHaveLength(2);
    const debug = h.world.browserEscalation({ why: '只是调试', excerpt: 'debug me', reason: 'debug' });
    expect(debug).toMatchObject({ ok: false, code: 'filtered' });

    // At 1 everything passes, with the same six-per-hour hard cap.
    let now = Date.parse('2026-12-14T04:00:00Z');
    const pushes: EscalationWake[] = [];
    const queue = new BrowserEscalationQueue({
      now: () => now,
      sensitivity: () => 1,
      push: (wake) => pushes.push(wake),
    });
    const reasons = ['stuck', 'failed', 'contradiction', 'debug', 'other', 'user_asked', 'debug', 'stuck'];
    const results = reasons.map((reason) => queue.submit({ why: `why ${reason}`, excerpt: `ex ${reason}`, reason }));
    expect(results.every((result) => result.ok)).toBe(true);
    expect(results.slice(0, 6).every((result) => result.wake !== null)).toBe(true);
    expect(results.slice(6).every((result) => result.wake === null)).toBe(true);
    expect(pushes).toHaveLength(6);
    expect(queue.heldCount).toBe(2);
    now += 3_600_000;
    const heldWake = queue.flush()!;
    expect(heldWake.items).toHaveLength(2);
    expect(heldWake.text).toContain('攒了 2 条一起带来');
  });
});
