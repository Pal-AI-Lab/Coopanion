import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ActGuard, BrowserActResult, BrowserActStep, BrowserActStepResult } from '../core/browser-channel.ts';
import { NoticeWorld } from '../core/notice.ts';
import { runSkill, type ReplayDeps } from '../core/skill-replay.ts';
import { parseSkill, type Skill } from '../core/skills.ts';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'coopanion-replay-'));
  dirs.push(dir);
  return dir;
}

function makeSkill(overrides: {
  url?: string;
  origin?: string;
  crossSite?: 'confirm' | 'refuse';
  inputs?: unknown[];
  steps?: unknown[];
} = {}): Skill {
  return parseSkill({
    schema: 1,
    id: 'skill_test_001',
    name: '发版流程',
    description: '填版本号并发布',
    origin: overrides.origin ?? 'https://example.test/',
    recordedAgainst: {
      url: overrides.url ?? 'https://example.test/releases/new',
      at: '2026-12-14T13:20:00+08:00',
      appVersion: '0.2.30',
    },
    inputs: overrides.inputs ?? [{ key: 'tag', label: '版本号' }],
    steps: overrides.steps ?? [
      { type: 'click', text: 'New release', say: '点新建', expect: { selector: 'input[name=tag_name]' } },
      { type: 'type', selector: 'input[name=tag_name]', text: '{{tag}}', say: '填版本号', expect: { selector: 'input[name=tag_name]' } },
      { type: 'click', text: 'Publish', say: '发布', expect: { selector: '.release-header' } },
    ],
    guards: {
      maxSteps: 40,
      replay: { crossSite: overrides.crossSite ?? 'confirm', loginPage: 'refuse', paymentPage: 'refuse' },
    },
  });
}

type ActCall = { steps: BrowserActStep[]; fromStep: number; guard: ActGuard; signal?: AbortSignal };

function fakeAct(result: BrowserActResult): { deps: ReplayDeps; calls: ActCall[] } {
  const calls: ActCall[] = [];
  return {
    calls,
    deps: {
      act: async (steps, fromStep, guard, signal) => {
        calls.push({ steps, fromStep, guard, signal });
        return result;
      },
    },
  };
}

const okSteps: BrowserActStepResult[] = [
  { index: 0, ok: true, note: '点击「New release」' },
  { index: 1, ok: true, note: '输入版本号' },
  { index: 2, ok: true, note: '点击「Publish」' },
];

describe('skill replay', () => {
  it('runs three steps in order and reports them', async () => {
    const { deps, calls } = fakeAct({ ok: true, steps: okSteps });
    const outcome = await runSkill(deps, makeSkill(), { tag: 'v0.2.31' });
    expect(outcome.ok).toBe(true);
    expect(outcome.steps.map((step) => step.index)).toEqual([0, 1, 2]);
    expect(outcome.message).toContain('已完成 3 步');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.fromStep).toBe(0);
    expect(calls[0]!.steps).toHaveLength(3);
    expect(calls[0]!.steps.every((step) => 'expect' in step)).toBe(true);
    expect((calls[0]!.steps[1] as { text: string }).text).toBe('v0.2.31');
  });

  it('throws on a missing input before act is called', async () => {
    const { deps, calls } = fakeAct({ ok: true, steps: okSteps });
    await expect(runSkill(deps, makeSkill(), {})).rejects.toMatchObject({ code: 'missing_input' });
    expect(calls).toHaveLength(0);
  });

  it('reports the failed step with its scene and calls act once', async () => {
    const observed = {
      url: 'https://example.test/releases/new',
      title: 'New release',
      readyState: 'complete',
      candidates: [{ tag: 'button', label: 'Publish', visible: true, id: null, name: null, ariaLabel: null }],
    };
    const steps: BrowserActStepResult[] = [
      { index: 0, ok: true, note: '点击「New release」' },
      {
        index: 1, ok: false, note: '找不到要操作的元素', code: 'target_not_found',
        expected: { selector: '#publish', state: 'present', timeoutMs: 2500 },
        observed,
      },
      { index: 2, ok: false, note: '前面的步骤失败，未执行' },
    ];
    const { deps, calls } = fakeAct({ ok: false, code: 'target_not_found', steps });
    const outcome = await runSkill(deps, makeSkill(), { tag: 'v0.2.31' });
    expect(outcome.ok).toBe(false);
    expect(outcome.failedStep).toBe(1);
    expect(outcome.observed).toEqual(observed);
    expect(outcome.message).toContain('第 2 步没成');
    expect(outcome.message).toContain('Publish');
    expect(calls).toHaveLength(1);
  });

  it('passes refuse as the guard mismatch when the skill says so', async () => {
    const { deps, calls } = fakeAct({ ok: true, steps: okSteps });
    await runSkill(deps, makeSkill({ crossSite: 'refuse' }), { tag: 'v0.2.31' });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.guard).toEqual({ origin: 'https://example.test/', mismatch: 'refuse' });
  });

  it('refuses a skill recorded on a login or payment URL before act is called', async () => {
    const cases = [
      ['https://example.test/login', 'login'],
      ['https://example.test/signin?next=/', 'login'],
      ['https://shop.test/checkout/step-1', 'payment'],
      ['https://shop.test/pay', 'payment'],
    ] as const;
    for (const [url, rule] of cases) {
      const { deps, calls } = fakeAct({ ok: true, steps: okSteps });
      const outcome = await runSkill(deps, makeSkill({ url }), { tag: 'v0.2.31' });
      expect(outcome.ok).toBe(false);
      expect(outcome.code).toBe('unsafe_page');
      expect(outcome.rule).toBe(rule);
      expect(calls).toHaveLength(0);
    }
  });

  it('lists an empty skills directory without creating it', async () => {
    const root = tempDir();
    const skillsDir = join(root, 'skills');
    expect(existsSync(skillsDir)).toBe(false);
    const noop: any = { trace() {}, debug() {}, info() {}, warn() {}, error() {}, emit() {}, child() { return noop; } };
    const world = new NoticeWorld({
      version: 'dev', notesDir: '', stateFile: join(root, 'notice.json'), alarmsFile: join(root, 'alarms.json'),
      newInstall: () => true, read: () => 'zh', petConnected: () => false, guiding: () => false,
      browserAct: async () => ({ ok: true, steps: [] }),
      skillsDirectory: () => skillsDir,
      log: noop, refreshTools: async () => {}, label: () => 'notice',
    } as any, 'UTC');
    const tool = world.tools().find((entry) => entry.name === 'browser_skill')!;
    const outcome: any = await tool.handler({ action: 'list' }, { role: 'test', log: noop, signal: undefined });
    expect(outcome.failed).toBeFalsy();
    expect(outcome.text).toContain('还没有技能');
    expect(existsSync(skillsDir)).toBe(false);
  });
});
