import { describe, expect, it } from 'vitest';
import { DistillError, distillDraft, type DistillDeps } from '../core/skill-distill.ts';
import type { RecordedEvent, SkillDraft } from '../core/skills.ts';

function draft(events: RecordedEvent[], overrides: Partial<SkillDraft> = {}): SkillDraft {
  return {
    schema: 1,
    id: 'draft_test_001',
    origin: 'https://example.test/',
    url: 'https://example.test/releases/new',
    title: '发版',
    at: '2026-12-14T13:20:00+08:00',
    events,
    ...overrides,
  };
}

function sampleEvents(): RecordedEvent[] {
  return [
    { kind: 'click', at: 1, selector: '[data-testid="new-release"]', text: 'New release', tag: 'button', weak: false },
    { kind: 'input', at: 2, selector: 'input[name=tag_name]', tag: 'input', inputType: 'text', weak: false, length: 'medium', key: 'text1' },
    { kind: 'submit', at: 3, selector: '[data-testid="publish"]', text: 'Publish', weak: false },
  ];
}

function validAnswer(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    name: '发版流程',
    description: '填版本号并发布',
    inputs: [{ key: 'tag', label: '版本号', example: 'v0.2.31' }],
    steps: [
      { type: 'click', text: 'Draft a new release', say: '点新建发布', expect: { selector: 'input[name=tag_name]', timeoutMs: 2500 } },
      { type: 'type', selector: 'input[name=tag_name]', text: '{{tag}}', say: '填版本号', expect: { selector: 'input[name=tag_name]' } },
      { type: 'click', text: 'Publish release', say: '发布', expect: { selector: '.release-header', timeoutMs: 8000 } },
    ],
    ...overrides,
  });
}

function fake(answer: string): { deps: DistillDeps; requests: Array<{ system: string; user: string }> } {
  const requests: Array<{ system: string; user: string }> = [];
  return {
    requests,
    deps: {
      complete: async (request) => {
        requests.push(request);
        return answer;
      },
    },
  };
}

async function errorOf(promise: Promise<unknown>): Promise<any> {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error('expected the promise to reject');
}

describe('skill distillation', () => {
  it('turns valid JSON into a validated skill with the draft origin and recording', async () => {
    const { deps, requests } = fake(validAnswer());
    const source = draft(sampleEvents());
    const result = await distillDraft(deps, source);
    expect(requests).toHaveLength(1);
    expect(result.skill.name).toBe('发版流程');
    expect(result.skill.steps).toHaveLength(3);
    for (const step of result.skill.steps) expect(step).toHaveProperty('expect');
    expect(result.skill.origin).toBe(source.origin);
    expect(result.skill.recordedAgainst).toEqual({ url: source.url, at: source.at, appVersion: '' });
    expect(result.skill.id).toMatch(/^skill_[a-z0-9_]{1,40}$/);
  });

  it('backfills a click step without text from the recorded click or submit on the same selector', async () => {
    const answer = validAnswer({
      steps: [
        { type: 'click', selector: '[data-testid="new-release"]', say: '点新建发布', expect: { selector: 'input[name=tag_name]', timeoutMs: 2500 } },
        { type: 'type', selector: 'input[name=tag_name]', text: '{{tag}}', say: '填版本号', expect: { selector: 'input[name=tag_name]' } },
        { type: 'click', selector: '[data-testid="publish"]', say: '发布', expect: { selector: '.release-header', timeoutMs: 8000 } },
      ],
    });
    const result = await distillDraft(fake(answer).deps, draft(sampleEvents()));
    expect(result.skill.steps[0]).toMatchObject({ selector: '[data-testid="new-release"]', text: 'New release' });
    // The backfilled "Publish" is what the deterministic retry suggestion reads.
    expect(result.skill.steps[2]).toMatchObject({ selector: '[data-testid="publish"]', text: 'Publish', retry: 'never' });
  });

  it('keeps the model answer when a recorded label is sensitive', async () => {
    const events: RecordedEvent[] = [
      { kind: 'click', at: 1, selector: '[data-testid="sign-in"]', text: 'Sign in', tag: 'button', weak: false },
      { kind: 'click', at: 2, selector: '[data-testid="verify"]', text: '验证码', tag: 'button', weak: false },
    ];
    const answer = validAnswer({
      steps: [
        { type: 'click', selector: '[data-testid="sign-in"]', say: '登录', expect: { selector: '.home' } },
        { type: 'click', selector: '[data-testid="verify"]', say: '验证', expect: { selector: '.done' } },
        { type: 'wait', ms: 500, say: '等一下', expect: { selector: '.done' } },
      ],
    });
    const result = await distillDraft(fake(answer).deps, draft(events));
    expect(result.skill.steps[0]).toMatchObject({ text: 'Sign in' });
    expect(result.skill.steps[1]).not.toHaveProperty('text');
  });

  it('parses JSON inside a code fence', async () => {
    const { deps } = fake('```json\n' + validAnswer() + '\n```');
    const result = await distillDraft(deps, draft(sampleEvents()));
    expect(result.skill.name).toBe('发版流程');
  });

  it('rejects a step without expect and keeps the raw answer in the error', async () => {
    const answer = JSON.stringify({
      name: '发版流程',
      description: '',
      inputs: [],
      steps: [{ type: 'click', text: 'Go', say: '点' }],
    });
    const error = await errorOf(distillDraft(fake(answer).deps, draft(sampleEvents())));
    expect(error).toBeInstanceOf(DistillError);
    expect(error.code).toBe('invalid_skill');
    expect(error.skillCode).toBe('step_missing_expect');
    expect(error.message).toContain('step_missing_expect');
    expect(error.message).toContain(answer);
  });

  it('rejects a positional-only selector', async () => {
    const answer = validAnswer({
      steps: [{ type: 'click', text: 'Go', say: '点', expect: { selector: ':nth-child(7)' } }],
    });
    const error = await errorOf(distillDraft(fake(answer).deps, draft(sampleEvents())));
    expect(error).toBeInstanceOf(DistillError);
    expect(error.code).toBe('invalid_skill');
    expect(error.skillCode).toBe('positional_selector');
  });

  it('rejects a placeholder that no input declares', async () => {
    const answer = validAnswer({
      inputs: [],
      steps: [{
        type: 'type', selector: 'input[name=title]', text: '{{title}}', say: '填标题',
        expect: { selector: 'input[name=title]' },
      }],
    });
    const error = await errorOf(distillDraft(fake(answer).deps, draft(sampleEvents())));
    expect(error).toBeInstanceOf(DistillError);
    expect(error.code).toBe('invalid_skill');
    expect(error.skillCode).toBe('undeclared_placeholder');
  });

  it('caps the user prompt at 6000 characters and warns', async () => {
    const selector = (index: number): string => `[data-testid="${String(index).padStart(2, '0')}-${'x'.repeat(120)}"]`;
    const events: RecordedEvent[] = Array.from({ length: 60 }, (_, index) => ({
      kind: 'click', at: index, selector: selector(index), text: 'Button', tag: 'button', weak: false,
    }));
    const { deps, requests } = fake(validAnswer());
    const result = await distillDraft(deps, draft(events));
    const user = requests[0]!.user;
    expect(user).toHaveLength(6000);
    expect(result.warnings.some((warning) => warning.includes('truncated'))).toBe(true);
    expect(user).not.toContain(selector(59));
  });

  it('never renders a sensitive selector, input type or key into the prompt', async () => {
    const events: RecordedEvent[] = [
      { kind: 'click', at: 1, selector: 'input[name=password]', text: '密码', tag: 'input', weak: false },
      { kind: 'input', at: 2, selector: 'form#login input', tag: 'input', inputType: 'password', weak: false, length: 'medium', key: 'password' },
      { kind: 'click', at: 3, selector: '[data-testid="sign-in"]', text: 'Sign in', tag: 'button', weak: false },
    ];
    const { deps, requests } = fake(validAnswer());
    const result = await distillDraft(deps, draft(events, { title: 'Sign in', url: 'https://example.test/login' }));
    const user = requests[0]!.user;
    expect(user).not.toContain('password');
    expect(user).not.toContain('密码');
    expect(user).toContain('[data-testid="sign-in"]');
    expect(result.warnings).toContain('skipped 2 sensitive events');
  });
});
