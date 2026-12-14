import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { BrowserActResult } from '../core/browser-channel.ts';
import { NoticeWorld } from '../core/notice.ts';
import { distillDraft, distillDraftToSkill } from '../core/skill-distill.ts';
import { runSkill } from '../core/skill-replay.ts';
import {
  appendRun, computeStale, lastFailure, readRuns, runsDir, runsFile, summariseRuns, type SkillRun,
} from '../core/skill-runs.ts';
import {
  parseSkill, readSkill, rebuildIndex, writeDraft, writeSkill, type Skill, type SkillDraft,
} from '../core/skills.ts';

const dirs: string[] = [];
const noop: any = { trace() {}, debug() {}, info() {}, warn() {}, error() {}, emit() {}, child() { return noop; } };

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempSkills(): string {
  const root = mkdtempSync(join(tmpdir(), 'coopanion-runs-'));
  dirs.push(root);
  return join(root, 'skills');
}

function makeSkill(id = 'skill_run_001'): Skill {
  return parseSkill({
    schema: 1,
    id,
    name: '发版流程',
    description: '填版本号并发布',
    origin: 'https://example.test/',
    recordedAgainst: { url: 'https://example.test/releases/new', at: '2026-12-14T13:20:00+08:00', appVersion: '0.2.30' },
    inputs: [{ key: 'tag', label: '版本号' }],
    steps: [
      { type: 'click', text: 'New release', say: '点新建', expect: { selector: '[data-testid="new-release"]' } },
      { type: 'type', selector: 'input[name=tag_name]', text: '{{tag}}', say: '填版本号', expect: { selector: 'input[name=tag_name]' } },
      { type: 'click', text: 'Publish', say: '发布', expect: { selector: '.release-header' } },
    ],
    guards: { maxSteps: 40, replay: { crossSite: 'confirm', loginPage: 'refuse', paymentPage: 'refuse' } },
  });
}

function run(ok: boolean, extra: Partial<SkillRun> = {}): SkillRun {
  return {
    at: '2026-12-14T16:50:12+08:00',
    appVersion: '0.2.30',
    ok,
    stepsRun: ok ? 3 : 2,
    totalSteps: 3,
    failedStep: ok ? null : 2,
    ...extra,
  };
}

const scene = {
  url: 'https://example.test/releases/new',
  title: 'New release',
  readyState: 'complete',
  candidates: [{ tag: 'input', label: 'tag_name', visible: true, id: null, name: null, ariaLabel: null }],
};

function failResult(): BrowserActResult {
  return {
    ok: false,
    code: 'expect_failed',
    steps: [
      { index: 0, ok: true, note: '点击「New release」' },
      {
        index: 1, ok: false, note: '等待未成立', code: 'expect_failed',
        expected: { selector: 'input[name=tag_name]', state: 'present', timeoutMs: 2500 },
        observed: scene,
      },
      { index: 2, ok: false, note: '前面的步骤失败，未执行' },
    ],
  };
}

function okResult(): BrowserActResult {
  return {
    ok: true,
    steps: [
      { index: 0, ok: true, note: '点击「New release」' },
      { index: 1, ok: true, note: '输入版本号' },
      { index: 2, ok: true, note: '点击「Publish」' },
    ],
  };
}

function noticeTool(dir: string, results: BrowserActResult[] | ((call: number) => BrowserActResult)) {
  const calls: BrowserActResult[] = [];
  const world = new NoticeWorld({
    version: '0.2.30', notesDir: '', stateFile: join(dir, '..', 'notice.json'), alarmsFile: join(dir, '..', 'alarms.json'),
    newInstall: () => true, read: () => 'zh', petConnected: () => false, guiding: () => false,
    browserAct: async () => {
      const result = typeof results === 'function'
        ? results(calls.length)
        : results[Math.min(calls.length, results.length - 1)]!;
      calls.push(result);
      return result;
    },
    skillsDirectory: () => dir,
    log: noop, refreshTools: async () => {}, label: () => 'notice',
  } as any, 'UTC');
  return { tool: world.tools().find((entry) => entry.name === 'browser_skill')!, calls };
}

function runTool(tool: any, id: string, values: Record<string, string> = {}): Promise<any> {
  return tool.handler({ action: 'run', id, values }, { role: 'test', log: noop });
}

describe('skill run history', () => {
  it('appends one JSON line per run, creates .runs, and skips corrupt lines on read', () => {
    const dir = tempSkills();
    const id = 'skill_run_001';
    expect(runsDir(dir)).toBe(join(dir, '.runs'));
    appendRun(dir, id, run(false, { code: 'expect_failed', inputs: ['tag'], observed: scene }));
    appendRun(dir, id, run(true));
    const file = runsFile(dir, id);
    expect(file).toBe(join(dir, '.runs', `${id}.jsonl`));
    expect(readFileSync(file, 'utf8').trim().split('\n')).toHaveLength(2);
    appendFileSync(file, '{not json\n');
    appendRun(dir, id, run(false, { code: 'target_not_found', inputs: ['tag'] }));
    const all = readRuns(dir, id);
    expect(all).toHaveLength(3);
    expect(all[0]).toMatchObject({ ok: false, failedStep: 2, code: 'expect_failed', inputs: ['tag'], observed: scene });
    expect(all[1]).toMatchObject({ ok: true, failedStep: null });
    expect(all[2]).toMatchObject({ ok: false, code: 'target_not_found' });
    expect(readRuns(dir, id, 2)).toHaveLength(2);
    expect(readRuns(dir, id, 2)[0]).toMatchObject({ ok: true });
    expect(readRuns(dir, id, 2)[1]).toMatchObject({ code: 'target_not_found' });
  });

  it('reads no runs for a missing file and refuses an invalid skill id', () => {
    const dir = tempSkills();
    expect(readRuns(dir, 'skill_missing')).toEqual([]);
    expect(() => runsFile(dir, '../escape')).toThrow();
  });

  it('summarises and computes consecutive failures without counting cancellations', () => {
    const failed = run(false, { code: 'expect_failed' });
    const cancelled = run(false, { code: 'cancelled', failedStep: null });
    const missing = run(false, { code: 'missing_input', stepsRun: 0, failedStep: null });
    const summary = summariseRuns([run(true), failed, failed, cancelled, failed]);
    expect(summary).toMatchObject({ total: 5, ok: 1, failed: 4, consecutiveFailures: 1 });
    expect(summary.last).toEqual(failed);
    expect(summariseRuns([])).toEqual({ total: 0, ok: 0, failed: 0, consecutiveFailures: 0, last: null });
    expect(summariseRuns([failed, missing]).consecutiveFailures).toBe(0);
    expect(summariseRuns([missing, failed, failed]).consecutiveFailures).toBe(2);

    expect(computeStale([failed, failed])).toBe(true);
    expect(computeStale([run(true), failed, failed])).toBe(true);
    expect(computeStale([failed, failed, run(true)])).toBe(false);
    expect(computeStale([failed, cancelled])).toBe(false);
    expect(computeStale([failed, failed, cancelled])).toBe(false);
    expect(computeStale([failed, cancelled, failed])).toBe(false);
    expect(computeStale([failed, failed, failed])).toBe(true);
    expect(computeStale([missing, missing])).toBe(false);
    expect(computeStale([failed, missing])).toBe(false);
    expect(computeStale([failed, missing, failed])).toBe(false);
    expect(computeStale([missing, failed, failed])).toBe(true);
  });

  it('lastFailure returns the newest non-cancelled failed run evidence', () => {
    const dir = tempSkills();
    const id = 'skill_run_001';
    expect(lastFailure(dir, id)).toBeNull();
    appendRun(dir, id, run(true));
    appendRun(dir, id, run(false, { code: 'target_not_found', observed: scene }));
    appendRun(dir, id, run(false, { code: 'cancelled', failedStep: null }));
    expect(lastFailure(dir, id)).toEqual({ observed: scene, failedStep: 2 });
    const newer = { ...scene, title: 'Newer page' };
    appendRun(dir, id, run(false, { code: 'expect_failed', observed: newer }));
    expect(lastFailure(dir, id)).toEqual({ observed: newer, failedStep: 2 });
    appendRun(dir, id, run(false, { code: 'missing_input', stepsRun: 0, failedStep: null }));
    expect(lastFailure(dir, id)).toEqual({ observed: newer, failedStep: 2 });
  });

  it('parseSkill preserves stale, lastRun and hand-added fields through writeSkill and the index', () => {
    const dir = tempSkills();
    const base = makeSkill('skill_hand');
    const lastRun = { ok: false, at: '2026-12-14T16:50:12+08:00', step: 2, code: 'expect_failed' };
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'skill_hand.json'), JSON.stringify({ ...base, stale: true, lastRun, note: 'keep me' }));
    const read = readSkill(dir, 'skill_hand');
    expect(read.stale).toBe(true);
    expect(read.lastRun).toEqual(lastRun);
    expect((read as any).note).toBe('keep me');
    writeSkill(dir, read);
    const disk = JSON.parse(readFileSync(join(dir, 'skill_hand.json'), 'utf8'));
    expect(disk.stale).toBe(true);
    expect(disk.lastRun).toEqual(lastRun);
    expect(disk.note).toBe('keep me');
    const built = rebuildIndex(dir);
    expect(built.skills[0]).toMatchObject({ id: 'skill_hand', stale: true, lastRun });
    const indexed = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
    expect(indexed.skills[0]).toMatchObject({ id: 'skill_hand', stale: true, lastRun });
  });

  it('appends a run once per replay and writes stale/lastRun after two failures and a success', async () => {
    const dir = tempSkills();
    const id = 'skill_run_001';
    const skill = makeSkill(id);
    writeSkill(dir, skill);
    const { tool, calls } = noticeTool(dir, [failResult(), failResult(), okResult()]);
    const values = { tag: 'v0.2.31' };

    const first: any = await runTool(tool, id, values);
    expect(first.failed).toBe(true);
    expect(first.text).not.toContain('建议重录');
    let lines = readFileSync(runsFile(dir, id), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      ok: false, stepsRun: 2, totalSteps: 3, failedStep: 2, failedType: 'type', code: 'expect_failed',
      expected: { selector: 'input[name=tag_name]', state: 'present', timeoutMs: 2500 },
      observed: scene, note: '等待未成立', inputs: ['tag'], appVersion: '0.2.30',
    });
    expect(lines[0].at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(readFileSync(runsFile(dir, id), 'utf8')).not.toContain('v0.2.31');
    expect(readSkill(dir, id).stale).toBe(false);
    expect(readSkill(dir, id).lastRun).toMatchObject({ ok: false, step: 2, code: 'expect_failed' });

    const second: any = await runTool(tool, id, values);
    expect(second.failed).toBe(true);
    expect(second.text).not.toContain('建议重录');
    lines = readFileSync(runsFile(dir, id), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    expect(lines).toHaveLength(2);
    expect(readSkill(dir, id).stale).toBe(true);
    expect(readSkill(dir, id).lastRun).toMatchObject({ ok: false, step: 2, code: 'expect_failed' });
    const staleIndex = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
    expect(staleIndex.skills[0]).toMatchObject({
      id, stale: true, lastRun: { ok: false, step: 2, code: 'expect_failed' },
    });
    expect(lastFailure(dir, id)).toEqual({ observed: scene, failedStep: 2 });

    const third: any = await runTool(tool, id, values);
    expect(third.failed).toBeFalsy();
    expect(third.text.startsWith('这个技能连续 2 次回放失败，建议重录。')).toBe(true);
    lines = readFileSync(runsFile(dir, id), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    expect(lines).toHaveLength(3);
    expect(lines[2]).toMatchObject({ ok: true, stepsRun: 3, totalSteps: 3, failedStep: null, inputs: ['tag'] });
    expect(readSkill(dir, id).stale).toBe(false);
    expect(readSkill(dir, id).lastRun).toMatchObject({ ok: true });
    const clearedIndex = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
    expect(clearedIndex.skills[0]).toMatchObject({ id, stale: false, lastRun: { ok: true } });
    expect(calls).toHaveLength(3);
  });

  it('appends the refused and cancelled paths once each', async () => {
    const dir = tempSkills();
    const refusedId = 'skill_refused';
    writeSkill(dir, makeSkill(refusedId));
    const refused = noticeTool(dir, [{ ok: false, code: 'unsafe_page', rule: 'login', steps: [] }]);
    const refusedOutcome: any = await runTool(refused.tool, refusedId, { tag: 'v1' });
    expect(refusedOutcome.failed).toBe(true);
    expect(refusedOutcome.text).toContain('登录页');
    const refusedLines = readFileSync(runsFile(dir, refusedId), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    expect(refusedLines).toHaveLength(1);
    expect(refusedLines[0]).toMatchObject({
      ok: false, stepsRun: 0, totalSteps: 3, failedStep: null, code: 'unsafe_page', inputs: ['tag'],
    });
    expect(refusedLines[0].note).toContain('登录页');

    const cancelledId = 'skill_cancelled';
    writeSkill(dir, makeSkill(cancelledId));
    const cancelled = noticeTool(dir, [{ ok: false, code: 'cancelled', steps: [] }]);
    await runTool(cancelled.tool, cancelledId, { tag: 'v1' });
    const cancelledLines = readFileSync(runsFile(dir, cancelledId), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    expect(cancelledLines).toHaveLength(1);
    expect(cancelledLines[0]).toMatchObject({ ok: false, code: 'cancelled' });
  });

  it('keeps observed for a target_not_found failure without an expect in the act result', async () => {
    const dir = tempSkills();
    const id = 'skill_not_found';
    const skill = makeSkill(id);
    writeSkill(dir, skill);
    const missing: BrowserActResult = {
      ok: false,
      steps: [{ index: 0, ok: false, note: '没有找到', code: 'target_not_found', observed: scene }],
    };
    const outcome = await runSkill({ act: async () => missing }, skill, { tag: 'v1' });
    expect(outcome.failedStep).toBe(0);
    expect(outcome.code).toBe('target_not_found');
    expect(outcome.observed).toEqual(scene);
    const { tool } = noticeTool(dir, [missing]);
    await runTool(tool, id, { tag: 'v1' });
    const runLine = JSON.parse(readFileSync(runsFile(dir, id), 'utf8').trim());
    expect(runLine).toMatchObject({
      ok: false, stepsRun: 1, totalSteps: 3, failedStep: 1, failedType: 'click', code: 'target_not_found',
      observed: scene, inputs: ['tag'],
    });
    expect(runLine.expected).toEqual({ selector: '[data-testid="new-release"]', state: 'present', timeoutMs: 2500 });
  });

  it('appends a run when runSkill throws missing_input and does not count it as a failure', async () => {
    const dir = tempSkills();
    const id = 'skill_missing_input';
    writeSkill(dir, makeSkill(id));
    const { tool, calls } = noticeTool(dir, [failResult(), failResult()]);
    await runTool(tool, id, { tag: 'v1' });
    await runTool(tool, id, { tag: 'v1' });
    expect(readSkill(dir, id).stale).toBe(true);

    const outcome: any = await runTool(tool, id, {});
    expect(outcome.failed).toBe(true);
    expect(outcome.text).toContain('缺少输入');
    expect(calls).toHaveLength(2);
    const lines = readFileSync(runsFile(dir, id), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    expect(lines).toHaveLength(3);
    expect(lines[2]).toMatchObject({
      ok: false, stepsRun: 0, totalSteps: 3, failedStep: null, code: 'missing_input', inputs: [],
    });
    expect(lines[2].note).toContain('no value for {{tag}}');
    const updated = readSkill(dir, id);
    expect(updated.lastRun).toMatchObject({ ok: false, code: 'missing_input' });
    expect(updated.stale).toBe(false);
    const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
    expect(index.skills[0]).toMatchObject({ id, stale: false, lastRun: { ok: false, code: 'missing_input' } });
    expect(lastFailure(dir, id)).toEqual({ observed: scene, failedStep: 2 });
  });

  it('records a non-SkillError throw before returning as a non-failure run', async () => {
    const dir = tempSkills();
    const id = 'skill_error_run';
    writeSkill(dir, makeSkill(id));
    const { tool } = noticeTool(dir, () => { throw new Error('boom'); });
    const outcome: any = await runTool(tool, id, { tag: 'v1' });
    expect(outcome.failed).toBe(true);
    expect(outcome.text).toContain('boom');
    const lines = readFileSync(runsFile(dir, id), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ ok: false, stepsRun: 0, totalSteps: 3, failedStep: null, code: 'error', inputs: ['tag'] });
    expect(readSkill(dir, id).lastRun).toMatchObject({ ok: false, code: 'error' });
    expect(readSkill(dir, id).stale).toBe(false);
    expect(computeStale([lines[0], lines[0]])).toBe(false);
  });
});

describe('distillation with prior failure evidence', () => {
  const draft: SkillDraft = {
    schema: 1,
    id: 'draft_save_001',
    origin: 'https://example.test/',
    url: 'https://example.test/releases/new',
    title: '发版',
    at: '2026-12-14T13:20:00+08:00',
    events: [{ kind: 'click', at: 1, selector: '[data-testid="new-release"]', text: 'New release', tag: 'a', weak: false }],
  };
  const answer = JSON.stringify({
    name: '发版流程',
    description: '建 tag 并发布',
    inputs: [{ key: 'tag', label: '版本号' }],
    steps: [
      { type: 'click', text: 'New release', say: '点新建', expect: { selector: '[data-testid="new-release"]' } },
      { type: 'type', selector: 'input[name=tag_name]', text: '{{tag}}', say: '填版本号', expect: { selector: 'input[name=tag_name]' } },
      { type: 'type', selector: 'textarea[name=body]', text: '{{tag}}', say: '填说明', expect: { selector: 'textarea[name=body]' } },
      { type: 'click', text: 'Publish', say: '发布', expect: { selector: '.release-header', text: '{{tag}}' } },
    ],
  });

  function fake(reply: string) {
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

  it('adds the prior failure candidates to the prompt as a hint, not truth', async () => {
    const { deps, requests } = fake(answer);
    await distillDraft(deps, draft, undefined, {
      failedStep: 2,
      observed: { candidates: [{ tag: 'button', label: 'Old Anchor', visible: true }] },
    });
    expect(requests[0]!.user).toContain('Old Anchor');
    expect(requests[0]!.user).toContain('button');
    expect(requests[0]!.user).toContain('不是事实');
    const plain = fake(answer);
    await distillDraft(plain.deps, draft);
    expect(plain.requests[0]!.user).not.toContain('Old Anchor');
  });

  it('wires lastFailure into the draft-to-skill entry', async () => {
    const dir = tempSkills();
    writeDraft(dir, draft);
    appendRun(dir, 'skill_save_001', run(false, {
      code: 'expect_failed', failedStep: 2,
      observed: { candidates: [{ tag: 'input', label: 'Tag field', visible: true }] },
    }));
    const { deps, requests } = fake(answer);
    const result = await distillDraftToSkill(deps, dir, 'draft_save_001');
    expect(result.ok).toBe(true);
    expect(requests[0]!.user).toContain('Tag field');
    expect(requests[0]!.user).toContain('不是事实');
    expect(existsSync(join(dir, 'skill_save_001.json'))).toBe(true);
  });
});
