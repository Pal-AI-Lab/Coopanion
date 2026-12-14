/**
 * Replay history: one JSON line per replay under `<skillsDirectory>/.runs/<id>.jsonl`.
 *
 * Files are append-only. A corrupt line is skipped on read. Input values are never written:
 * `inputs` holds the input keys only.
 */
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { retryBusy } from 'cortico/core/fs-busy.ts';
import { isRecord } from './state-file.ts';
import { readSkill, rebuildIndex, SkillError, writeSkill, type SkillLastRun } from './skills.ts';

export type SkillRun = {
  /** ISO 8601 with offset. */
  at: string;
  appVersion?: string;
  ok: boolean;
  stepsRun: number;
  totalSteps: number;
  /** 1-based; null when ok. */
  failedStep: number | null;
  failedType?: string;
  /** Reuses BrowserActStepResult['code'] and 'cancelled'. */
  code?: string;
  /** The failing step's machine-readable reason, when the extension reported one. */
  reason?: string;
  /** The failing step's expect, verbatim. */
  expected?: unknown;
  /** BrowserActObserved, verbatim: the failure evidence. */
  observed?: unknown;
  note?: string;
  /** Input keys only, never a value the person typed. */
  inputs?: string[];
};

const SKILL_ID = /^skill_[a-z0-9_]{1,40}$/;

/** `<skills>/.runs`. */
export function runsDir(skillsDirectory: string): string {
  return join(skillsDirectory, '.runs');
}

/** `<skills>/.runs/<id>.jsonl`. */
export function runsFile(skillsDirectory: string, id: string): string {
  if (typeof id !== 'string' || !SKILL_ID.test(id)) throw new SkillError('bad_id', `invalid skill id: ${id}`);
  return join(runsDir(skillsDirectory), `${id}.jsonl`);
}

/** Appends one run as a single line, creating `.runs/` when missing; the file is never rewritten. */
export function appendRun(skillsDirectory: string, id: string, run: SkillRun): void {
  const file = runsFile(skillsDirectory, id);
  if (typeof run.at !== 'string' || !run.at) throw new TypeError('run.at must be an ISO time');
  // Copy only the known fields: a stray value can never ride along into the history file.
  const record: SkillRun = {
    at: run.at,
    ...(run.appVersion !== undefined ? { appVersion: run.appVersion } : {}),
    ok: run.ok,
    stepsRun: run.stepsRun,
    totalSteps: run.totalSteps,
    failedStep: run.failedStep,
    ...(run.failedType !== undefined ? { failedType: run.failedType } : {}),
    ...(run.code !== undefined ? { code: run.code } : {}),
    ...(run.reason !== undefined ? { reason: run.reason } : {}),
    ...(run.expected !== undefined ? { expected: run.expected } : {}),
    ...(run.observed !== undefined ? { observed: run.observed } : {}),
    ...(run.note !== undefined ? { note: run.note } : {}),
    ...(run.inputs !== undefined ? { inputs: run.inputs.filter((key) => typeof key === 'string').slice(0, 50) } : {}),
  };
  mkdirSync(runsDir(skillsDirectory), { recursive: true });
  retryBusy(() => appendFileSync(file, `${JSON.stringify(record)}\n`, 'utf8'));
}

/** Reads a skill's runs, oldest first; a missing file is empty and corrupt lines are skipped. */
export function readRuns(skillsDirectory: string, id: string, limit?: number): SkillRun[] {
  const file = runsFile(skillsDirectory, id);
  let text: string;
  try {
    text = retryBusy(() => readFileSync(file, 'utf8'));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
  const runs: SkillRun[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const run = parseRunLine(line);
    if (run) runs.push(run);
  }
  if (typeof limit === 'number' && Number.isFinite(limit)) {
    const count = Math.max(0, Math.floor(limit));
    return count === 0 ? [] : runs.slice(-count);
  }
  return runs;
}

function parseRunLine(line: string): SkillRun | null {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isRecord(raw)) return null;
  if (typeof raw.at !== 'string' || typeof raw.ok !== 'boolean') return null;
  if (typeof raw.stepsRun !== 'number' || !Number.isFinite(raw.stepsRun)) return null;
  if (typeof raw.totalSteps !== 'number' || !Number.isFinite(raw.totalSteps)) return null;
  if (raw.failedStep !== null && (typeof raw.failedStep !== 'number' || !Number.isInteger(raw.failedStep))) return null;
  return {
    at: raw.at,
    ...(typeof raw.appVersion === 'string' ? { appVersion: raw.appVersion } : {}),
    ok: raw.ok,
    stepsRun: raw.stepsRun,
    totalSteps: raw.totalSteps,
    failedStep: raw.failedStep,
    ...(typeof raw.failedType === 'string' ? { failedType: raw.failedType } : {}),
    ...(typeof raw.code === 'string' ? { code: raw.code } : {}),
    ...(typeof raw.reason === 'string' ? { reason: raw.reason } : {}),
    ...(raw.expected !== undefined ? { expected: raw.expected } : {}),
    ...(raw.observed !== undefined ? { observed: raw.observed } : {}),
    ...(typeof raw.note === 'string' ? { note: raw.note } : {}),
    ...(Array.isArray(raw.inputs) ? { inputs: raw.inputs.filter((key): key is string => typeof key === 'string') } : {}),
  };
}

/** Codes for runs that are not replay failures: cancelled, never started, or a throw before any step. */
const NON_FAILURE_CODES = new Set(['cancelled', 'missing_input', 'error']);

function isFailure(run: SkillRun): boolean {
  return !run.ok && !NON_FAILURE_CODES.has(run.code ?? '');
}

export function summariseRuns(runs: SkillRun[]): { total: number; ok: number; failed: number; consecutiveFailures: number; last: SkillRun | null } {
  const total = runs.length;
  const ok = runs.filter((run) => run.ok).length;
  let consecutiveFailures = 0;
  for (let index = runs.length - 1; index >= 0; index -= 1) {
    if (!isFailure(runs[index]!)) break;
    consecutiveFailures += 1;
  }
  return {
    total,
    ok,
    failed: total - ok,
    consecutiveFailures,
    last: runs.length ? runs[runs.length - 1]! : null,
  };
}

/** The last two runs both failed (cancelled and never-started runs do not count) within the last three. */
export function computeStale(runs: readonly SkillRun[]): boolean {
  const window = runs.slice(-3);
  if (window.length < 2) return false;
  return window.slice(-2).every((run) => isFailure(run));
}

export interface LastFailure {
  observed: unknown;
  failedStep: number | null;
}

/** The newest failed run's evidence, or null when there is none. */
export function lastFailure(skillsDirectory: string, id: string): LastFailure | null {
  const runs = readRuns(skillsDirectory, id);
  for (let index = runs.length - 1; index >= 0; index -= 1) {
    const run = runs[index]!;
    if (!isFailure(run)) continue;
    return { observed: run.observed, failedStep: run.failedStep };
  }
  return null;
}

/** Writes the newest run and the stale flag back into the skill file and rebuilds the index. */
export function updateSkillHistory(skillsDirectory: string, id: string): void {
  const runs = readRuns(skillsDirectory, id);
  const last = runs.length ? runs[runs.length - 1]! : null;
  const lastRun: SkillLastRun | null = last ? {
    ok: last.ok,
    at: last.at,
    ...(last.failedStep !== null ? { step: last.failedStep } : {}),
    ...(last.code ? { code: last.code } : {}),
  } : null;
  const skill = readSkill(skillsDirectory, id);
  writeSkill(skillsDirectory, { ...skill, stale: computeStale(runs), lastRun });
  rebuildIndex(skillsDirectory);
}
