/**
 * Operator-facing skill management: the side panel's list and detail views, and validated edits.
 *
 * A skill stays one JSON file keyed by its id. Editing keeps that id (and therefore its
 * `.runs/<id>.jsonl` history), bumps `revision` and updates `updatedAt`. Validation is the same
 * `parseSkill` as everywhere else; a refused edit writes nothing.
 */
import {
  parseSkill, readSkill, rebuildIndex, scanSkills, SkillError, writeSkill,
  type Skill, type SkillInput, type SkillLastRun, type SkillProblem, type SkillStep,
} from './skills.ts';
import { readRuns, type SkillRun } from './skill-runs.ts';

/** How many recent runs the detail view returns. */
export const SKILL_DETAIL_RUN_LIMIT = 10;

export interface SkillListItem {
  id: string;
  name: string;
  origin: string;
  /** Copied from the stored skill file, never a constant. */
  stale: boolean;
  lastRun: SkillLastRun | null;
  updatedAt: string;
  revision: number;
  experimental: true;
}

export interface SkillListView {
  skills: SkillListItem[];
  problems: SkillProblem[];
}

export interface SkillDetail {
  skill: Skill;
  runs: SkillRun[];
}

export interface SkillEdit {
  name?: unknown;
  description?: unknown;
  inputs?: unknown;
  steps?: unknown;
}

export interface SkillSaveProblem {
  code: string;
  /** 1-based step number when the validation problem names one. */
  step?: number;
  message: string;
}

export interface SkillSaveResult {
  ok: boolean;
  skill?: Skill;
  /** When refused: the validation code, and the 1-based step when the problem names one. */
  problems: SkillSaveProblem[];
}

/** Every skill in the directory, with the list fields the skills view shows. */
export function listSkillViews(skillsDirectory: string): SkillListView {
  const scanned = scanSkills(skillsDirectory);
  const skills: SkillListItem[] = scanned.skills.map((skill) => ({
    id: skill.id,
    name: skill.name,
    origin: skill.origin,
    stale: skill.stale === true,
    lastRun: skill.lastRun ?? null,
    updatedAt: skill.updatedAt,
    revision: skill.revision,
    experimental: true,
  }));
  return { skills, problems: scanned.problems };
}

/** One skill plus its latest runs from `.runs/<id>.jsonl` (oldest first, newest last). */
export function readSkillDetail(skillsDirectory: string, id: string): SkillDetail {
  const skill = readSkill(skillsDirectory, id);
  return { skill, runs: readRuns(skillsDirectory, id, SKILL_DETAIL_RUN_LIMIT) };
}

/** One problem object for a refused skill; carries the step number when the message names one. */
export function skillProblemFromError(err: SkillError | unknown): SkillSaveProblem {
  const code = err instanceof SkillError ? err.code : 'corrupt_skill';
  const message = err instanceof Error ? err.message : String(err);
  const match = /\bstep (\d+)/i.exec(message);
  return {
    code,
    ...(match ? { step: Number(match[1]) } : {}),
    message,
  };
}

/**
 * Applies an operator edit to an existing skill. `parseSkill` validates the merged record first;
 * only a valid record is written. The id, run history and unknown hand-added fields are kept;
 * revision increments and updatedAt is set to `now`.
 */
export function saveSkillEdit(
  skillsDirectory: string,
  id: string,
  edit: SkillEdit,
  now: Date = new Date(),
): SkillSaveResult {
  let existing: Skill;
  try {
    existing = readSkill(skillsDirectory, id);
  } catch (err) {
    return { ok: false, problems: [skillProblemFromError(err)] };
  }
  const candidate: Record<string, unknown> = {
    ...existing,
    ...(edit.name !== undefined ? { name: edit.name } : {}),
    ...(edit.description !== undefined ? { description: edit.description } : {}),
    ...(edit.inputs !== undefined ? { inputs: edit.inputs } : {}),
    ...(edit.steps !== undefined ? { steps: edit.steps } : {}),
    revision: existing.revision + 1,
    updatedAt: now.toISOString(),
    experimental: true,
  };
  let validated: Skill;
  try {
    validated = parseSkill(candidate);
  } catch (err) {
    if (!(err instanceof SkillError)) throw err;
    return { ok: false, problems: [skillProblemFromError(err)] };
  }
  const saved = writeSkill(skillsDirectory, validated);
  rebuildIndex(skillsDirectory);
  return { ok: true, skill: saved, problems: [] };
}

/** Replaces a skill's editable fields from a fresh distillation of the same origin, keeping id and runs. */
export function updateSkillFromDistill(
  skillsDirectory: string,
  existing: Skill,
  fresh: Pick<Skill, 'name' | 'description' | 'inputs' | 'steps' | 'recordedAgainst'>,
  now: Date = new Date(),
): Skill {
  const validated = parseSkill({
    ...existing,
    name: fresh.name,
    description: fresh.description,
    inputs: fresh.inputs,
    steps: fresh.steps,
    recordedAgainst: fresh.recordedAgainst,
    revision: existing.revision + 1,
    updatedAt: now.toISOString(),
    experimental: true,
  });
  const saved = writeSkill(skillsDirectory, validated);
  rebuildIndex(skillsDirectory);
  return saved;
}

/** The editable fields only; what the side panel's detail form owns. */
export function editableSkillFields(skill: Skill): {
  name: string;
  description: string;
  inputs: SkillInput[];
  steps: SkillStep[];
} {
  return {
    name: skill.name,
    description: skill.description,
    inputs: skill.inputs,
    steps: skill.steps,
  };
}
