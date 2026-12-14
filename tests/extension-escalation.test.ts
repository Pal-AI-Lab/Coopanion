import { describe, expect, it } from 'vitest';
// @ts-expect-error the shared escalation helpers are a plain browser module with no declaration file
import { escalationDedupeKey, escalationReasonForKind, loadEscalationSensitivity, persistEscalationSensitivity, sanitizeEscalationSensitivity, shouldEscalateFailure } from '../extension/shared/escalation.js';

function storage(initial: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = { ...initial };
  return {
    data,
    async get(key: string) { return key in data ? { [key]: data[key] } : {}; },
    async set(values: Record<string, unknown>) { Object.assign(data, values); },
  };
}

describe('the extension escalation dial', () => {
  it('sanitizes the sensitivity to 0–1 with 0.5 as the default', () => {
    expect(sanitizeEscalationSensitivity(undefined)).toBe(0.5);
    expect(sanitizeEscalationSensitivity(null)).toBe(0.5);
    expect(sanitizeEscalationSensitivity('not a number')).toBe(0.5);
    expect(sanitizeEscalationSensitivity(-1)).toBe(0);
    expect(sanitizeEscalationSensitivity(2)).toBe(1);
    expect(sanitizeEscalationSensitivity(0.25)).toBe(0.25);
    expect(sanitizeEscalationSensitivity('0.75')).toBe(0.75);
  });

  it('persists the dial in the settings store without losing the other settings, and loads it back', async () => {
    const key = 'coopanion.settings.v2';
    const store = storage({ [key]: { theme: 'dark', allowPageActions: true } });
    const saved = await persistEscalationSensitivity(store, key, 0);
    expect(saved).toBe(0);
    expect(store.data[key]).toEqual({ theme: 'dark', allowPageActions: true, escalationSensitivity: 0 });
    expect(await loadEscalationSensitivity(store, key)).toBe(0);

    store.data[key] = { theme: 'light', escalationSensitivity: 4 };
    expect(await loadEscalationSensitivity(store, key)).toBe(1);
    await persistEscalationSensitivity(store, key, 'bad');
    expect((store.data[key] as any).escalationSensitivity).toBe(0.5);

    const empty = storage();
    expect(await loadEscalationSensitivity(empty, key)).toBe(0.5);
  });

  it('decides which deterministic failure kinds pass at each sensitivity level', () => {
    expect(shouldEscalateFailure(0, { kind: 'user_asked' })).toBe(true);
    expect(shouldEscalateFailure(0, { kind: 'failed' })).toBe(false);
    expect(shouldEscalateFailure(0, { kind: 'refused' })).toBe(false);
    expect(shouldEscalateFailure(0, { kind: 'recovered' })).toBe(false);

    expect(shouldEscalateFailure(0.5, { kind: 'failed' })).toBe(true);
    expect(shouldEscalateFailure(0.5, { kind: 'refused' })).toBe(true);
    expect(shouldEscalateFailure(0.5, { kind: 'recovered' })).toBe(false);

    expect(shouldEscalateFailure(1, { kind: 'failed' })).toBe(true);
    expect(shouldEscalateFailure(1, { kind: 'recovered' })).toBe(true);
    expect(shouldEscalateFailure(1, { kind: 'user_asked' })).toBe(true);
    expect(shouldEscalateFailure(1, { kind: 'unknown' })).toBe(false);
  });

  it('uses the desktop-compatible reason and a per-session dedupe key', () => {
    expect(escalationReasonForKind('user_asked')).toBe('user_asked');
    expect(escalationReasonForKind('recovered')).toBe('debug');
    expect(escalationReasonForKind('failed')).toBe('failed');
    expect(escalationDedupeKey('s_1', 'why')).not.toBe(escalationDedupeKey('s_2', 'why'));
    expect(escalationDedupeKey('s_1', ' a ')).toBe(escalationDedupeKey('s_1', 'a'));
  });
});
