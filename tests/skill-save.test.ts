import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { NoticeWorld } from '../core/notice.ts';
import { distillDraftToSkill } from '../core/skill-distill.ts';
import { listSkills, readDraft, writeDraft, type RecordedEvent, type SkillDraft } from '../core/skills.ts';

const dirs: string[] = [];
const noop: any = { trace() {}, debug() {}, info() {}, warn() {}, error() {}, emit() {}, child() { return noop; } };

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function skillsDir(): string {
  const root = mkdtempSync(join(tmpdir(), 'coopanion-save-'));
  dirs.push(root);
  return join(root, 'skills');
}

function draft(id = 'draft_save_001'): SkillDraft {
  const events: RecordedEvent[] = [
    { kind: 'click', at: 1, selector: '[data-testid="new-release"]', text: 'New release', tag: 'a', weak: false },
    { kind: 'input', at: 2, selector: 'input[name=tag_name]', tag: 'input', inputType: 'text', weak: false, length: 'medium', key: 'text1' },
    { kind: 'navigate', at: 3, url: 'https://example.test/releases/new' },
  ];
  return {
    schema: 1,
    id,
    origin: 'https://example.test/',
    url: 'https://example.test/releases/new',
    title: '发版',
    at: '2026-12-14T13:20:00+08:00',
    events,
  };
}

function answer(steps: unknown[], inputs: unknown[] = [{ key: 'tag', label: '版本号', example: 'v0.2.31' }]): string {
  return JSON.stringify({
    name: '发版流程',
    description: '建 tag 并发布',
    inputs,
    steps,
  });
}

const fourSteps = [
  { type: 'click', text: 'New release', say: '点新建', expect: { selector: '[data-testid="new-release"]' } },
  { type: 'type', selector: 'input[name=tag_name]', text: '{{tag}}', say: '填版本号', expect: { selector: 'input[name=tag_name]' } },
  { type: 'type', selector: 'textarea[name=body]', text: '{{tag}}', say: '填说明', expect: { selector: 'textarea[name=body]' } },
  { type: 'click', text: 'Publish', say: '发布', expect: { selector: '.release-header', text: '{{tag}}' } },
];

function fakeComplete(reply: string) {
  const requests: Array<{ system: string; user: string }> = [];
  return {
    requests,
    deps: {
      complete: async (request: { system: string; user: string }) => {
        requests.push(request);
        return reply;
      },
    },
  };
}

function noticeWorld(dir: string, reply: string) {
  const requests: Array<{ system: string; user: string }> = [];
  const root = join(dir, '..');
  const world = new NoticeWorld({
    version: '0.2.30', notesDir: '', stateFile: join(root, 'notice.json'), alarmsFile: join(root, 'alarms.json'),
    newInstall: () => true, read: () => 'zh', petConnected: () => false, guiding: () => false,
    browserAct: async () => ({ ok: true, steps: [] }),
    skillsDirectory: () => dir,
    complete: async (request: { system: string; user: string }) => {
      requests.push(request);
      return reply;
    },
    log: noop, refreshTools: async () => {}, label: () => 'notice',
  } as any, 'UTC');
  return { tool: world.tools().find((entry) => entry.name === 'browser_skill')!, requests };
}

describe('draft -> distill -> skill', () => {
  it('saves a valid 4-step answer, lists it, and updates the index', async () => {
    const dir = skillsDir();
    writeDraft(dir, draft());
    const { deps, requests } = fakeComplete(answer(fourSteps));
    const result = await distillDraftToSkill(deps, dir, 'draft_save_001');
    expect(result.ok).toBe(true);
    expect(result.skillId).toBe('skill_save_001');
    expect(result.steps).toHaveLength(4);
    expect(result.problems).toEqual([]);
    expect(requests).toHaveLength(1);
    expect(existsSync(join(dir, 'skill_save_001.json'))).toBe(true);
    const listed = listSkills(dir);
    expect(listed.skills).toEqual([{
      id: 'skill_save_001', name: '发版流程', origin: 'https://example.test/', stale: false, lastRun: null,
    }]);
    const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
    expect(index.skills).toEqual(listed.skills);
    expect(readDraft(dir, 'draft_save_001').id).toBe('draft_save_001');
  });

  it('is reachable through the browser_skill tool and names the new skill', async () => {
    const dir = skillsDir();
    writeDraft(dir, draft());
    const { tool, requests } = noticeWorld(dir, answer(fourSteps));
    const outcome: any = await tool.handler({ action: 'distill', draftId: 'draft_save_001' }, { role: 'test', log: noop });
    expect(outcome.failed).toBeFalsy();
    expect(outcome.text).toContain('skill_save_001');
    expect(outcome.text).toContain('发版流程');
    expect(requests).toHaveLength(1);
    expect(existsSync(join(dir, 'skill_save_001.json'))).toBe(true);
  });

  it('refuses a step without expect, writes nothing, and keeps the draft', async () => {
    const dir = skillsDir();
    writeDraft(dir, draft());
    const steps = [
      fourSteps[0],
      { type: 'click', text: 'Go', say: '点这里' },
      fourSteps[2],
      fourSteps[3],
    ];
    const { deps } = fakeComplete(answer(steps));
    const result = await distillDraftToSkill(deps, dir, 'draft_save_001');
    expect(result.ok).toBe(false);
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toMatchObject({ code: 'missing_expect', step: 2 });
    expect(result.problems[0]!.message).toContain('第 2 步');
    expect(existsSync(join(dir, 'skill_save_001.json'))).toBe(false);
    expect(existsSync(join(dir, 'index.json'))).toBe(false);
    expect(readDraft(dir, 'draft_save_001').events).toHaveLength(3);
  });

  it('reports the failed step and code through the tool without writing', async () => {
    const dir = skillsDir();
    writeDraft(dir, draft());
    const steps = [fourSteps[0], { type: 'click', text: 'Go', say: '点这里' }, fourSteps[2], fourSteps[3]];
    const { tool } = noticeWorld(dir, answer(steps));
    const outcome: any = await tool.handler({ action: 'distill', draftId: 'draft_save_001' }, { role: 'test', log: noop });
    expect(outcome.failed).toBe(true);
    expect(outcome.text).toContain('missing_expect');
    expect(outcome.text).toContain('第 2 步');
    expect(outcome.text).toContain('草稿保留');
    expect(readdirSync(dir).filter((name) => name.startsWith('skill_'))).toEqual([]);
  });

  it('refuses a positional selector', async () => {
    const dir = skillsDir();
    writeDraft(dir, draft());
    const steps = [
      fourSteps[0],
      { type: 'click', text: 'Tag', say: '点标签', expect: { selector: ':nth-child(7)' } },
      fourSteps[2],
      fourSteps[3],
    ];
    const { deps } = fakeComplete(answer(steps));
    const result = await distillDraftToSkill(deps, dir, 'draft_save_001');
    expect(result.ok).toBe(false);
    expect(result.problems[0]).toMatchObject({ code: 'positional_selector', step: 2 });
    expect(existsSync(join(dir, 'skill_save_001.json'))).toBe(false);
    expect(readDraft(dir, 'draft_save_001').id).toBe('draft_save_001');
  });

  it('refuses a placeholder used but not declared in inputs', async () => {
    const dir = skillsDir();
    writeDraft(dir, draft());
    const steps = [
      fourSteps[0],
      { type: 'type', selector: 'input[name=title]', text: '{{title}}', say: '填标题', expect: { selector: 'input[name=title]' } },
      fourSteps[2],
      fourSteps[3],
    ];
    const { deps } = fakeComplete(answer(steps, []));
    const result = await distillDraftToSkill(deps, dir, 'draft_save_001');
    expect(result.ok).toBe(false);
    expect(result.problems[0]).toMatchObject({ code: 'undeclared_placeholder', step: 2 });
    expect(existsSync(join(dir, 'skill_save_001.json'))).toBe(false);
    expect(readDraft(dir, 'draft_save_001').id).toBe('draft_save_001');
  });

  it('refuses a two-step answer with step_count', async () => {
    const dir = skillsDir();
    writeDraft(dir, draft());
    const { deps } = fakeComplete(answer([fourSteps[0], fourSteps[1]]));
    const result = await distillDraftToSkill(deps, dir, 'draft_save_001');
    expect(result.ok).toBe(false);
    expect(result.problems.map((problem) => problem.code)).toEqual(['step_count']);
    expect(existsSync(join(dir, 'skill_save_001.json'))).toBe(false);
  });

  it('refuses a confirm step with bad_type', async () => {
    const dir = skillsDir();
    writeDraft(dir, draft());
    const steps = [
      fourSteps[0],
      { type: 'confirm', question: '继续吗？', say: '确认' },
      fourSteps[2],
      fourSteps[3],
    ];
    const { deps } = fakeComplete(answer(steps));
    const result = await distillDraftToSkill(deps, dir, 'draft_save_001');
    expect(result.ok).toBe(false);
    expect(result.problems[0]).toMatchObject({ code: 'bad_type', step: 2 });
    expect(existsSync(join(dir, 'skill_save_001.json'))).toBe(false);
  });
});
