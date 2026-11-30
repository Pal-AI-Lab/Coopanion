import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  events: [] as string[],
  releaseWait: null as null | (() => void),
  releaseWriter: null as null | (() => void),
  writeCount: 2,
  blockWriter: false,
  target: 'before',
  selectedTarget: '',
  fallback: false,
  switchAfterFirst: false,
}));

vi.mock('../../src/cua/engine/wait-idle.ts', () => ({
  INPUT_POLL_MS: 100, recordActivity: () => {},
  waitIdle: () => new Promise((resolve) => {
    state.events.push('wait');
    state.releaseWait = () => resolve({ yielded: false, cancelled: false, waitedMs: 0, activity: {} });
  }),
}));

vi.mock('../../src/cua/engine/win32.ts', () => ({
  imeTextWriter: async () => {
    state.events.push('writer');
    state.selectedTarget = state.target;
    if (state.blockWriter) await new Promise<void>((resolve) => { state.releaseWriter = resolve; });
    if (state.fallback) return undefined;
    if (state.switchAfterFirst) {
      let first = true;
      return { keyboard: true, write: (chunk: string) => {
        if (!first) return 0;
        first = false;
        state.events.push('first field');
        return [...chunk].length;
      }, close: () => state.events.push('close') };
    }
    return { write: () => { state.events.push('write'); return state.writeCount; }, close: () => state.events.push('close') };
  },
  typeUnicode: () => { state.events.push('unicode'); },
  displays: () => [], foregroundWindow: () => null, cursor: () => ({ x: 0, y: 0 }),
  tick: () => 1000, lastInputTick: () => 0,
}));

describe.skipIf(process.platform !== 'win32')('typing engine and Windows writer', () => {
  const previousMessage = process.listeners('message');
  const previousDisconnect = process.listeners('disconnect');
  let send: ReturnType<typeof vi.spyOn>;
  beforeAll(async () => {
    send = vi.spyOn(process, 'send').mockImplementation(() => true);
    await import('../../src/cua/engine-child.ts');
  });
  afterAll(() => {
    for (const listener of process.listeners('message')) if (!previousMessage.includes(listener)) process.removeListener('message', listener);
    for (const listener of process.listeners('disconnect')) if (!previousDisconnect.includes(listener)) process.removeListener('disconnect', listener);
    send.mockRestore();
  });
  beforeEach(() => {
    state.events = [];
    state.releaseWait = state.releaseWriter = null;
    state.blockWriter = false;
    state.writeCount = 2;
    state.target = 'before';
    state.selectedTarget = '';
    state.fallback = false;
    state.switchAfterFirst = false;
    send.mockClear();
  });
  function request(id: number, text = '甲。') {
    process.emit('message', { id, req: { op: 'type', text, chunkDelayMs: 0, yield: { idleMs: 0, maxWaitMs: 0 } } }, undefined as never);
  }

  it('chooses the writer only after the idle wait', async () => {
    request(101);
    await vi.waitFor(() => expect(state.events).toEqual(['wait']));
    state.target = 'after';
    state.releaseWait!();
    await vi.waitFor(() => expect(send.mock.calls.some(([message]: [{ id?: number }]) => message?.id === 101)).toBe(true));
    expect(state.events).toEqual(['wait', 'writer', 'write', 'close']);
    expect(state.selectedTarget).toBe('after');
  });

  it('honours cancellation while preparing the writer', async () => {
    state.blockWriter = true;
    request(102);
    await vi.waitFor(() => expect(state.events).toEqual(['wait']));
    state.releaseWait!();
    await vi.waitFor(() => expect(state.releaseWriter).not.toBeNull());
    process.emit('message', { cancel: 102 }, undefined as never);
    state.releaseWriter!();
    await vi.waitFor(() => expect(send.mock.calls.some(([message]: [{ id?: number }]) => message?.id === 102)).toBe(true));
    expect(state.events).not.toContain('write');
    expect(send.mock.calls.find(([message]: [{ id?: number }]) => message?.id === 102)?.[0]).toMatchObject({ ok: true, value: { typed: 0, stoppedBy: 'cancel' } });
  });

  it('reports focus or layout changes separately from user activity', async () => {
    state.writeCount = 0;
    request(103);
    await vi.waitFor(() => expect(state.events).toEqual(['wait']));
    state.releaseWait!();
    await vi.waitFor(() => expect(send.mock.calls.some(([message]: [{ id?: number }]) => message?.id === 103)).toBe(true));
    expect(send.mock.calls.find(([message]: [{ id?: number }]) => message?.id === 103)?.[0]).toMatchObject({ ok: true, value: { typed: 0, stoppedBy: 'target' } });
  });

  it('uses Unicode input when the Windows writer cannot handle the control', async () => {
    state.fallback = true;
    request(104);
    await vi.waitFor(() => expect(state.events).toEqual(['wait']));
    state.releaseWait!();
    await vi.waitFor(() => expect(send.mock.calls.some(([message]: [{ id?: number }]) => message?.id === 104)).toBe(true));
    expect(state.events).toEqual(['wait', 'writer', 'unicode']);
    expect(send.mock.calls.find(([message]: [{ id?: number }]) => message?.id === 104)?.[0]).toMatchObject({ ok: true, value: { typed: 2, stoppedBy: null } });
  });

  it('reports a target change after a keyboard writer sends the first chunk', async () => {
    state.switchAfterFirst = true;
    request(105, '甲。'.repeat(20));
    await vi.waitFor(() => expect(state.events).toEqual(['wait']));
    state.releaseWait!();
    await vi.waitFor(() => expect(send.mock.calls.some(([message]: [{ id?: number }]) => message?.id === 105)).toBe(true));
    expect(state.events).toEqual(['wait', 'writer', 'first field', 'close']);
    expect(send.mock.calls.find(([message]: [{ id?: number }]) => message?.id === 105)?.[0]).toMatchObject({ ok: true, value: { typed: 16, stoppedBy: 'target' } });
  });
});
