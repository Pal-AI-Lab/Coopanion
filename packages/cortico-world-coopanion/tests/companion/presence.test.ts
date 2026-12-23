/** What the bot is told of someone being at the computer: only beside another device's app, once a change, and not for its own input. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Presence } from '../../src/companion/presence.ts';

const PHONE = { id: 'handset', appWorld: true, connected: true };
const MINUTE = 60_000;
let worlds: Array<{ id: string; appWorld?: boolean; connected: boolean }>;
let queue: Array<() => string | null>;
beforeEach(() => { vi.useFakeTimers({ now: 1_800_000_000_000 }); worlds = [PHONE]; queue = []; });
afterEach(() => { vi.useRealTimers(); });

async function watched(): Promise<Presence> {
  const presence = new Presence({ call: async <T>() => ({ worlds }) as T, language: () => 'zh', tell: (render) => { queue.push(render); } });
  presence.sync();
  await vi.advanceTimersByTimeAsync(0);
  return presence;
}
const delivered = () => queue.splice(0).map((render) => render()).filter((text) => text !== null);

it('asks for nothing and tells nothing unless another device’s app is connected: the pet itself, extensions elsewhere and a paired phone that is away are none', async () => {
  worlds = [{ id: 'desktop-pet', appWorld: true, connected: true }, { id: 'game', connected: true }, { ...PHONE, connected: false }];
  const presence = await watched();
  expect(presence.watching).toBe(false);
  presence.report({ locked: true, idleSec: 900 });
  expect(delivered()).toEqual([]);
  expect(presence.note()).toBe('');
});

it('tells a lock and an idle keyboard once each, with the minutes as they are at delivery, and that they are over', async () => {
  const presence = await watched();
  presence.report({ locked: false, idleSec: 0 });
  vi.advanceTimersByTime(6 * MINUTE);
  presence.report({ locked: false, idleSec: 360 });
  presence.report({ locked: false, idleSec: 375 });
  vi.advanceTimersByTime(3 * MINUTE);
  expect(delivered()).toEqual(['[电脑] 键盘鼠标 9 分钟没动过了。']);
  expect(presence.note()).toBe('键盘鼠标 9 分钟没动过了。');
  presence.report({ locked: true, idleSec: 540 });
  expect(delivered()).toEqual(['[电脑] 电脑锁着屏。']);
  presence.report({ locked: false, idleSec: 0 });
  expect(delivered()).toEqual(['[电脑] 键盘鼠标又有动静了。']);
  expect(presence.note()).toBe('');
});

it('stops when the phone goes away', async () => {
  const presence = await watched();
  presence.report({ locked: true, idleSec: 0 });
  expect(presence.note()).not.toBe('');
  worlds = [{ ...PHONE, connected: false }];
  vi.advanceTimersByTime(MINUTE);
  presence.sync();
  await vi.advanceTimersByTimeAsync(0);
  expect(presence.watching).toBe(false);
  expect(presence.note()).toBe('');
  expect(delivered()).toEqual([]);
});

it('says nothing of an absence that was over before any event was delivered', async () => {
  const presence = await watched();
  presence.report({ locked: true, idleSec: 0 });
  presence.report({ locked: false, idleSec: 0 });
  expect(delivered()).toEqual([]);
});

it('does not take computer use for the person, and the person’s own input after it counts', async () => {
  const presence = await watched();
  presence.report({ locked: false, idleSec: 0 });
  vi.advanceTimersByTime(10 * MINUTE);
  presence.report({ locked: false, idleSec: 600 });
  delivered();
  const click = presence.acting();
  vi.advanceTimersByTime(1000);
  click();
  vi.advanceTimersByTime(5000);
  presence.acting()();
  presence.report({ locked: false, idleSec: 5 });
  expect(delivered()).toEqual([]);
  expect(presence.note()).toContain('10 分钟');
  vi.advanceTimersByTime(20_000);
  presence.report({ locked: false, idleSec: 1 });
  expect(delivered()).toEqual(['[电脑] 键盘鼠标又有动静了。']);
});
