import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { distillDraftToSkill } from '../core/skill-distill.ts';
import { listSkillViews, readSkillDetail, saveSkillEdit } from '../core/skill-manage.ts';
import { appendRun, readRuns, runsFile } from '../core/skill-runs.ts';
import {
  parseSkill, readSkill, writeDraft, writeSkill, type Skill, type SkillDraft,
} from '../core/skills.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempSkills(): string {
  const root = mkdtempSync(join(tmpdir(), 'coopanion-manage-'));
  dirs.push(root);
  return join(root, 'skills');
}

function validSkill(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema: 1,
    id: 'skill_manage_001',
    name: '发版流程',
    description: '建 tag → 填说明 → 发布',
    origin: 'https://example.test/',
    recordedAgainst: { url: 'https://example.test/releases/new', at: '2026-12-14T13:20:00+08:00', appVersion: '0.2.30' },
    inputs: [{ key: 'tag', label: '版本号', example: 'v0.2.31' }],
    steps: [
      { type: 'click', text: 'New release', say: '点新建', expect: { selector: 'input[name=tag_name]', timeoutMs: 2500 } },
      { type: 'type', selector: 'input[name=tag_name]', text: '{{tag}}', say: '填版本号', expect: { selector: 'input[name=tag_name]' } },
      { type: 'click', text: 'Publish release', say: '发布', retry: 'never', expect: { selector: '.release-header' } },
    ],
    guards: { maxSteps: 40, replay: { crossSite: 'confirm', loginPage: 'refuse', paymentPage: 'refuse' } },
    ...overrides,
  };
}

function sampleRun(ok: boolean) {
  return {
    at: '2026-12-14T16:50:12+08:00',
    appVersion: '0.2.30',
    ok,
    stepsRun: ok ? 3 : 3,
    totalSteps: 3,
    failedStep: ok ? null : 3,
    ...(ok ? {} : { code: 'expect_failed', reason: 'timeout_state', note: '等待未成立' }),
  };
}

const answer = JSON.stringify({
  name: '新的发版流程',
  description: '重新录制后的步骤',
  inputs: [{ key: 'tag', label: '版本号' }],
  steps: [
    { type: 'click', text: 'New release', say: '点新建', expect: { selector: 'input[name=tag_name]' } },
    { type: 'type', selector: 'input[name=tag_name]', text: '{{tag}}', say: '填版本号', expect: { selector: 'input[name=tag_name]' } },
    { type: 'type', selector: 'textarea[name=body]', text: '{{tag}}', say: '填说明', expect: { selector: 'textarea[name=body]' } },
    { type: 'click', text: 'Publish release', say: '发布', expect: { selector: '.release-header' } },
  ],
});

const fakeComplete = { complete: async () => answer };

describe('the operator skill detail and edit', () => {
  it('editing a step and saving bumps revision and keeps the run history', () => {
    const dir = tempSkills();
    const id = 'skill_manage_001';
    writeSkill(dir, validSkill() as unknown as Skill);
    appendRun(dir, id, sampleRun(true));
    appendRun(dir, id, sampleRun(false));
    const runsPath = runsFile(dir, id);
    const runsBefore = readFileSync(runsPath, 'utf8');
    const before = readSkill(dir, id);
    expect(before.revision).toBe(1);
    expect(before.experimental).toBe(true);

    const editedSteps = structuredClone(before.steps);
    const typeStep = editedSteps[1] as any;
    typeStep.say = '填写版本号';
    typeStep.selector = 'input[name=tag_name]';
    const result = saveSkillEdit(dir, id, {
      name: '发版流程（改）',
      description: '改过的说明',
      inputs: [{ key: 'tag', label: '版本标签' }],
      steps: editedSteps,
    }, new Date('2026-12-15T10:00:00.000Z'));

    expect(result.ok).toBe(true);
    expect(result.problems).toEqual([]);
    const saved = readSkill(dir, id);
    expect(saved.id).toBe(id);
    expect(saved.revision).toBe(2);
    expect(saved.updatedAt).toBe('2026-12-15T10:00:00.000Z');
    expect(saved.name).toBe('发版流程（改）');
    expect(saved.inputs[0]).toEqual({ key: 'tag', label: '版本标签' });
    expect((saved.steps[1] as any).say).toBe('填写版本号');
    expect(saved.experimental).toBe(true);
    // The run history file is untouched and still read back under the same id.
    expect(readFileSync(runsPath, 'utf8')).toBe(runsBefore);
    expect(readRuns(dir, id)).toHaveLength(2);
    const detail = readSkillDetail(dir, id);
    expect(detail.skill.revision).toBe(2);
    expect(detail.runs).toHaveLength(2);
    expect(detail.runs[1]).toMatchObject({ ok: false, failedStep: 3, reason: 'timeout_state' });

    const second = saveSkillEdit(dir, id, { name: '再改一次' }, new Date('2026-12-15T11:00:00.000Z'));
    expect(second.ok).toBe(true);
    expect(readSkill(dir, id).revision).toBe(3);
  });

  it('refuses an invalid edit (expect removed), names the step and code, and leaves the file unchanged', () => {
    const dir = tempSkills();
    const id = 'skill_manage_001';
    writeSkill(dir, validSkill() as unknown as Skill);
    const file = join(dir, `${id}.json`);
    const before = readFileSync(file, 'utf8');
    const valid = readSkill(dir, id);
    const badSteps = structuredClone(valid.steps) as any[];
    badSteps[1] = { type: 'type', selector: 'input[name=tag_name]', text: '{{tag}}', say: '缺 expect' };
    const result = saveSkillEdit(dir, id, { steps: badSteps });
    expect(result.ok).toBe(false);
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toMatchObject({ code: 'step_missing_expect', step: 2 });
    expect(result.problems[0]!.message).toContain('step 2');
    expect(readFileSync(file, 'utf8')).toBe(before);
    const after = readSkill(dir, id);
    expect(after.revision).toBe(1);
    expect(after.steps[1]).toHaveProperty('expect');
  });

  it('the list view reads stale from the stored skill, not a constant', () => {
    const dir = tempSkills();
    writeSkill(dir, parseSkill(validSkill({
      id: 'skill_stale_001', name: '需要重录的', stale: true,
      lastRun: { ok: false, at: '2026-12-14T16:50:12+08:00', step: 2, code: 'expect_failed' },
    })));
    writeSkill(dir, parseSkill(validSkill({ id: 'skill_fresh_001', name: '正常的', stale: false })));
    const listed = listSkillViews(dir);
    const stale = listed.skills.find((skill) => skill.id === 'skill_stale_001');
    const fresh = listed.skills.find((skill) => skill.id === 'skill_fresh_001');
    expect(stale).toMatchObject({ stale: true, revision: 1, experimental: true });
    expect(stale!.lastRun).toMatchObject({ ok: false, step: 2, code: 'expect_failed' });
    expect(stale!.updatedAt).toBe('2026-12-14T13:20:00+08:00');
    expect(fresh).toMatchObject({ stale: false });
    expect(fresh!.lastRun).toBeNull();

    // Changing the stored flag changes the list: nothing is hard-coded.
    writeSkill(dir, parseSkill(validSkill({ id: 'skill_fresh_001', name: '正常的', stale: true })));
    const again = listSkillViews(dir);
    expect(again.skills.find((skill) => skill.id === 'skill_fresh_001')?.stale).toBe(true);
  });
});

describe('re-recording an existing flow', () => {
  it('offers an explicit update instead of overwriting, and updating keeps the runs file', async () => {
    const dir = tempSkills();
    const existingId = 'skill_old_001';
    writeSkill(dir, validSkill({ id: existingId, name: '旧流程' }) as unknown as Skill);
    appendRun(dir, existingId, sampleRun(false));
    const runsPath = runsFile(dir, existingId);
    const runsBefore = readFileSync(runsPath, 'utf8');
    const draft: SkillDraft = {
      schema: 1,
      id: 'draft_new_001',
      origin: 'https://example.test/',
      url: 'https://example.test/releases/new',
      title: '发版',
      at: '2026-12-15T09:00:00+08:00',
      events: [{ kind: 'click', at: 1, selector: 'input[name=tag_name]', text: 'New release', tag: 'a', weak: false }],
    };
    writeDraft(dir, draft);

    const offer = await distillDraftToSkill(fakeComplete, dir, draft.id);
    expect(offer.ok).toBe(false);
    expect(offer.existing).toEqual({ id: existingId, name: '旧流程' });
    expect(offer.problems[0]?.code).toBe('existing_skill');
    expect(readSkill(dir, existingId).name).toBe('旧流程');
    expect(readSkill(dir, existingId).revision).toBe(1);
    expect(readFileSync(runsPath, 'utf8')).toBe(runsBefore);

    const updated = await distillDraftToSkill(fakeComplete, dir, draft.id, undefined, { updateSkillId: existingId });
    expect(updated.ok).toBe(true);
    expect(updated.updated).toBe(true);
    expect(updated.skillId).toBe(existingId);
    const saved = readSkill(dir, existingId);
    expect(saved.id).toBe(existingId);
    expect(saved.name).toBe('新的发版流程');
    expect(saved.revision).toBe(2);
    expect(saved.steps).toHaveLength(4);
    expect(saved.experimental).toBe(true);
    expect(readFileSync(runsPath, 'utf8')).toBe(runsBefore);
    expect(readRuns(dir, existingId)).toHaveLength(1);
  });
});

describe('the experimental label', () => {
  it('shows the exact text in the side panel and stores experimental: true in skill files', () => {
    const dir = tempSkills();
    const saved = writeSkill(dir, validSkill() as unknown as Skill);
    expect(saved.experimental).toBe(true);
    const disk = JSON.parse(readFileSync(join(dir, `${saved.id}.json`), 'utf8'));
    expect(disk.experimental).toBe(true);
    const html = readFileSync('extension/sidepanel/panel.html', 'utf8');
    expect(html).toContain('实验性功能，目前不成熟');
  });
});
