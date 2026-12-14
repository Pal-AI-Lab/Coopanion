import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseBrowserActSteps } from '../core/browser-channel.ts';
import { distillDraftToSkill } from '../core/skill-distill.ts';
import { parseSkill, readSkill, SkillError, writeDraft, type SkillDraft } from '../core/skills.ts';
// @ts-expect-error the shared loop is a plain browser script with no declaration file
import { runStepWithRetry } from '../extension/shared/act-loop.js';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempSkills(): string {
  const root = mkdtempSync(join(tmpdir(), 'coopanion-retry-'));
  dirs.push(root);
  return join(root, 'skills');
}

const scene = {
  url: 'https://example.test/form',
  title: 'Form',
  readyState: 'complete',
  candidates: [{ tag: 'button', label: 'Submit', visible: true, id: null, name: null, ariaLabel: null }],
};

function baseSkill(steps: unknown[]): Record<string, unknown> {
  return {
    schema: 1,
    id: 'skill_retry_001',
    name: '提交表单',
    description: '',
    origin: 'https://example.test/',
    recordedAgainst: { url: 'https://example.test/form', at: '2026-12-14T13:20:00+08:00', appVersion: '0.2.30' },
    inputs: [],
    steps,
    guards: { maxSteps: 40, replay: { crossSite: 'confirm', loginPage: 'refuse', paymentPage: 'refuse' } },
  };
}

describe('the per-step retry policy', () => {
  it('keeps the old single retry when retry is absent', async () => {
    let runs = 0;
    let waits = 0;
    const result = await runStepWithRetry({
      type: 'click', text: 'Go', expect: { selector: '.done', state: 'present', timeoutMs: 2500 },
    }, {
      aborted: () => false,
      pause: async () => {},
      run: async () => { runs += 1; return { ok: true, note: 'clicked' }; },
      waitExpect: async () => {
        waits += 1;
        return waits === 1 ? { ok: false, note: '等待未成立', reason: 'timeout_state' } : { ok: true };
      },
    });
    expect(runs).toBe(2);
    expect(waits).toBe(2);
    expect(result).toMatchObject({ ok: true, retried: true });
  });

  it('never does not click twice: an expect timeout stops after exactly one click', async () => {
    const page = { clicks: 0, click() { this.clicks += 1; } };
    const waits: string[] = [];
    const step = {
      type: 'click', selector: '#submit', text: 'Submit', retry: 'never',
      expect: { selector: '.done', state: 'present', timeoutMs: 2500 },
    };
    const result = await runStepWithRetry(step, {
      aborted: () => false,
      pause: async () => { waits.push('paused'); },
      run: async () => { page.click(); return { ok: true, note: 'clicked' }; },
      waitExpect: async () => ({ ok: false, note: '等待未成立', reason: 'timeout_state', observed: scene }),
    });
    expect(page.clicks).toBe(1);
    expect(waits).toEqual([]);
    expect(result).toMatchObject({
      ok: false, code: 'expect_failed', reason: 'timeout_state', expected: step.expect, observed: scene,
    });
    expect(result.retried).toBeFalsy();
  });

  it('safe_with_verify skips the retry when the verify selector is already there', async () => {
    const page = { clicks: 0, click() { this.clicks += 1; } };
    let verifyCalls = 0;
    let verifiedWith: unknown = null;
    const retryVerify = { selector: '.success-banner', state: 'present' as const };
    const result = await runStepWithRetry({
      type: 'click', selector: '#submit', text: 'Submit', retry: 'safe_with_verify', retryVerify,
      expect: { selector: '.done', state: 'present', timeoutMs: 2500 },
    }, {
      aborted: () => false,
      pause: async () => { throw new Error('must not retry'); },
      run: async () => { page.click(); return { ok: true, note: 'clicked' }; },
      waitExpect: async () => ({ ok: false, note: '等待未成立', reason: 'timeout_state' }),
      verifyRetry: async (value: unknown) => { verifyCalls += 1; verifiedWith = value; return { ok: true }; },
    });
    expect(page.clicks).toBe(1);
    expect(verifyCalls).toBe(1);
    expect(verifiedWith).toEqual(retryVerify);
    expect(result.ok).toBe(true);
    expect(result.retried).toBe(false);
    expect(result.note).toContain('第一次生效');
  });

  it('actually retries safe_with_verify when the verification condition does not hold', async () => {
    let runs = 0;
    let waits = 0;
    const result = await runStepWithRetry({
      type: 'click', selector: '#submit', text: 'Submit', retry: 'safe_with_verify',
      retryVerify: { selector: '.success-banner', state: 'present' },
      expect: { selector: '.done', state: 'present', timeoutMs: 2500 },
    }, {
      aborted: () => false,
      pause: async () => {},
      run: async () => { runs += 1; return { ok: true, note: 'clicked' }; },
      waitExpect: async () => {
        waits += 1;
        return waits === 1 ? { ok: false, note: '等待未成立', reason: 'timeout_state' } : { ok: true };
      },
      verifyRetry: async () => ({ ok: false }),
    });
    expect(runs).toBe(2);
    expect(result).toMatchObject({ ok: true, retried: true });
  });
});

describe('retry validation', () => {
  it('parseSkill accepts and preserves retry and rejects an unknown mode with bad_retry', () => {
    const retryVerify = { selector: '.success-banner', state: 'present' as const };
    const parsed = parseSkill(baseSkill([{
      type: 'click', text: 'Submit', retry: 'never', retryVerify,
      expect: { selector: '.done' },
    }]));
    expect(parsed.steps[0]).toMatchObject({ retry: 'never', retryVerify });

    let error: unknown;
    try {
      parseSkill(baseSkill([{ type: 'click', text: 'Submit', retry: 'sometimes', expect: { selector: '.done' } }]));
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(SkillError);
    expect((error as SkillError).code).toBe('bad_retry');

    expect(() => parseBrowserActSteps([{ type: 'click', text: 'Go', retry: 'often' }])).toThrow(/bad_retry|retry must be/);
  });
});

describe('distillation retry suggestion', () => {
  it('proposes never for destructive click text through the recorder-to-skill path and keeps an explicit choice', async () => {
    const dir = tempSkills();
    const draft: SkillDraft = {
      schema: 1,
      id: 'draft_retry_001',
      origin: 'https://example.test/',
      url: 'https://example.test/form',
      title: 'Form',
      at: '2026-12-14T13:20:00+08:00',
      events: [{ kind: 'submit', at: 1, selector: '#submit', text: 'Publish', weak: false }],
    };
    writeDraft(dir, draft);
    const answer = JSON.stringify({
      name: '发布流程',
      description: '填表并发布',
      inputs: [{ key: 'tag', label: '版本号' }],
      steps: [
        { type: 'click', text: 'Publish release', say: '发布', expect: { selector: '.done' } },
        { type: 'click', text: 'Delete draft', retry: 'safe', say: '删除草稿', expect: { selector: '.done' } },
        { type: 'type', selector: 'input[name=tag]', text: '{{tag}}', say: '填版本号', expect: { selector: 'input[name=tag]' } },
        { type: 'click', text: 'Next', say: '下一步', expect: { selector: '.next' } },
      ],
    });
    const result = await distillDraftToSkill({ complete: async () => answer }, dir, draft.id);
    expect(result.ok).toBe(true);
    const saved = readSkill(dir, result.skillId!);
    expect(saved.steps[0]).toMatchObject({ retry: 'never' });
    // An explicit choice is a suggestion boundary: never override it.
    expect(saved.steps[1]).toMatchObject({ retry: 'safe' });
    expect(saved.steps[3]).not.toHaveProperty('retry');
  });
});
