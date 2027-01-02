import { describe, expect, it } from 'vitest';
import type { ModelFailure, RunPhase } from 'cortico/core/types.ts';
import { USAGE_LIMIT } from 'cortico-provider-coo';
import { FailureHint } from '../../src/companion/failure.ts';
import { companionText } from '../../src/companion/i18n/index.ts';
import type { PetDialog } from '../../src/world.ts';

const S = companionText('en').failure;

/** A hint over a pet that shows each bubble, with what it showed; `fail` reports the next failure in every phase it stays in. */
function hint(settings = true) {
  const shown: PetDialog[] = [];
  const it = new FailureHint({
    text: () => S, dialog: (d) => { shown.push(d); return { answer: new Promise(() => {}), close() {}, update() {} }; },
    windows: () => (settings ? { open() {}, hideSettings() {}, browse() {} } : null),
  });
  let count = 0;
  const phase = (state: RunPhase['state'], failure?: ModelFailure) => it.onPhase({ state, ...(failure ? { failure } : {}) } as RunPhase);
  const fail = (failure: Omit<ModelFailure, 'count'>) => { count++; for (const state of ['backoff', 'model'] as const) phase(state, { ...failure, count }); };
  return { shown, fail, answered: () => { count = 0; phase('idle'); } };
}
const upstream = (status: number, message: string): Omit<ModelFailure, 'count'> =>
  ({ status, message: `LLM API ${status}: ${message}`, body: JSON.stringify({ error: { message } }) });
const five = (failure: Omit<ModelFailure, 'count'>, settings = true): PetDialog => {
  const { shown, fail } = hint(settings);
  for (let i = 0; i < 5; i++) fail(failure);
  expect(shown).toHaveLength(1);
  return shown[0]!;
};
const labels = (d: PetDialog) => (d.input?.kind === 'buttons' ? d.input.options.map((o) => o.label) : []);

describe('failure bubble', () => {
  it.each([
    { status: 401, advice: S.advice.key, settings: true },
    { status: 404, advice: S.advice.model, settings: true },
    { status: 503, advice: S.advice.later, settings: false },
  ])('status $status follows the reason with its advice', ({ status, advice, settings }) => {
    const d = five(upstream(status, 'upstream says no'));
    expect(d.text).toContain('upstream says no');
    expect(d.text).toContain(advice);
    expect(labels(d)).toEqual(settings ? [S.open, S.ok] : [S.ok]);
  });

  it.each([400, 0])('status %i says the reason alone, with no settings button', (status) => {
    const d = five(upstream(status, 'content rejected by moderation'));
    expect(d.text.endsWith('content rejected by moderation.')).toBe(true);
    expect(labels(d)).toEqual([S.ok]);
  });

  it('points at no settings page where there is none', () => {
    const d = five(upstream(401, 'upstream says no'), false);
    expect(d.text).not.toContain(S.advice.key);
    expect(labels(d)).toEqual([S.ok]);
  });

  it('reads the reason out of a body Core cut, and takes the innermost cause without one', () => {
    const long = JSON.stringify({ error: { message: 'quota used up', details: 'x'.repeat(900) } }).slice(0, 500);
    expect(five({ status: 429, message: 'LLM API 429', body: long }).text).toContain('quota used up');
    expect(five({ status: 0, message: 'fetch failed', cause: 'getaddrinfo ENOTFOUND api.example.invalid' }).text).toContain('getaddrinfo ENOTFOUND api.example.invalid');
  });

  it('says a run of failures once, and the next run again; a plan at its limit counts for neither', () => {
    const { shown, fail, answered } = hint();
    for (let i = 0; i < 9; i++) fail({ status: 429, message: 'limit', body: JSON.stringify({ error: { code: USAGE_LIMIT } }) });
    expect(shown).toHaveLength(0);
    for (let i = 0; i < 9; i++) fail(upstream(500, 'down'));
    expect(shown).toHaveLength(1);
    answered();
    for (let i = 0; i < 4; i++) fail(upstream(500, 'down'));
    expect(shown).toHaveLength(1);
    fail(upstream(500, 'down'));
    expect(shown).toHaveLength(2);
  });
});
