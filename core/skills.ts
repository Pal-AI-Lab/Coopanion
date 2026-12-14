/**
 * Skills: a recorded, replayable page path, one JSON file each under `<data dir>/skills/`.
 *
 * This is the store only: validation, files and the index. Recording, distillation and replay
 * build on it. The extension's `sensitiveField` predicate is re-declared here because `core/` must
 * not import from `extension/`; the two must agree on what counts as a password, card, captcha or
 * one-time-code field.
 */
import { mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { basename, join } from 'node:path';
import { replaceFile, retryBusy } from 'cortico/core/fs-busy.ts';
import { readTextFile } from 'cortico/core/util.ts';
import { BrowserActError, parseBrowserActSteps, type BrowserActExpect, type BrowserActRetryMode, type BrowserActStep } from './browser-channel.ts';
import { isRecord } from './state-file.ts';

/** Every failure `parseSkill` and the store can report; the codes are stable for callers. */
export type SkillErrorCode =
  | 'bad_schema'
  | 'bad_id'
  | 'bad_name'
  | 'bad_description'
  | 'bad_origin'
  | 'bad_recorded_against'
  | 'bad_input'
  | 'duplicate_input'
  | 'bad_guards'
  | 'bad_steps'
  | 'bad_step'
  | 'bad_retry'
  | 'step_missing_expect'
  | 'too_many_steps'
  | 'undeclared_placeholder'
  | 'positional_selector'
  | 'sensitive_target'
  | 'not_found'
  | 'id_mismatch'
  | 'corrupt_skill'
  | 'missing_input'
  | 'bad_draft';

export type SkillRetryMode = BrowserActRetryMode;

export class SkillError extends Error {
  constructor(readonly code: SkillErrorCode, message = '') {
    super(message || code);
    this.name = 'SkillError';
  }
}

export interface SkillInput {
  key: string;
  label: string;
  example?: string;
  multiline?: boolean;
}

export interface SkillRecordedAgainst {
  url: string;
  /** ISO 8601 timestamp. */
  at: string;
  appVersion: string;
}

export interface SkillReplayGuards {
  crossSite: 'confirm' | 'refuse';
  loginPage: 'confirm' | 'refuse';
  paymentPage: 'confirm' | 'refuse';
}

export interface SkillGuards {
  /** 1–100; a skill has at most this many steps. */
  maxSteps: number;
  replay: SkillReplayGuards;
}

type SkillActStep = Exclude<BrowserActStep, { type: 'confirm' }>;

/** A skill step: an ordinary page-action step with an `expect`, or a confirm step. `say` is a hint for people. */
export type SkillStep =
  | (SkillActStep & { expect: BrowserActExpect; say?: string })
  | (Extract<BrowserActStep, { type: 'confirm' }> & { say?: string });

export interface Skill {
  schema: 1;
  id: string;
  name: string;
  description: string;
  origin: string;
  recordedAgainst: SkillRecordedAgainst;
  inputs: SkillInput[];
  steps: SkillStep[];
  guards: SkillGuards;
  /** Operator-facing edit counter, starting at 1; bumped on every save from the skills view. */
  revision: number;
  /** ISO 8601 timestamp of the last save; starts at the recording time. */
  updatedAt: string;
  /** The whole skill system is experimental; the record says so and the UI labels it. */
  experimental: true;
  /** Written from replay history: both of the last two non-cancelled runs failed. */
  stale?: boolean;
  /** The newest replay run's outcome. */
  lastRun?: SkillLastRun | null;
  /** Unknown top-level fields a person may have added by hand survive a rewrite. */
  [key: string]: unknown;
}

/** The last replay's outcome, kept in the index; replay is not part of this task yet. */
export interface SkillLastRun {
  ok: boolean;
  at: string;
  step?: number;
  code?: string;
}

export interface SkillIndexEntry {
  id: string;
  name: string;
  origin: string;
  stale: boolean;
  lastRun: SkillLastRun | null;
}

export interface SkillProblem {
  path: string;
  code: string;
  message?: string;
}

export interface SkillIndex {
  skills: SkillIndexEntry[];
  problems: SkillProblem[];
}

/** One raw event from the recorder; no field ever holds a typed value. */
export type RecordedEvent =
  /** `editable` marks a target inside contenteditable, where `text` is always empty. */
  | { kind: 'click'; at: number; selector: string; text: string; tag: string; weak: boolean; editable?: boolean }
  /** `key` is the placeholder assigned in order (text1, text2, …); it is never a value. */
  | { kind: 'input'; at: number; selector: string; tag: string; inputType: string; weak: boolean; length: 'short' | 'medium' | 'long'; key?: string }
  | { kind: 'submit'; at: number; selector: string; text: string; weak: boolean; editable?: boolean }
  | { kind: 'navigate'; at: number; url: string };

/** A finished recording waiting for distillation; a draft is not a skill. */
export interface SkillDraft {
  schema: 1;
  id: string;
  origin: string;
  url: string;
  title: string;
  at: string;
  events: RecordedEvent[];
}

const SKILL_ID = /^skill_[a-z0-9_]{1,40}$/;
const DRAFT_ID = /^draft_[a-z0-9_]{1,80}$/;
const INPUT_KEY = /^[a-z][a-z0-9_]{0,30}$/;
const PLACEHOLDER = /{{([a-z][a-z0-9_]{0,30})}}/g;
const POSITIONAL = /:nth-child\(|:nth-of-type\(|:first-child|:last-child/;
/** Kept in step with the extension's sensitiveField table (extension/content/page.js). */
const SENSITIVE = /password|passwd|pwd|card|cvv|cvc|credit|payment|billing|one-time|one_time|cc-|otp|captcha|银行卡|信用卡|密码|支付|验证码/i;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const MAX_STEPS_DEFAULT = 40;
const MAX_STEPS_LIMIT = 100;
const DEFAULT_REPLAY: SkillReplayGuards = { crossSite: 'confirm', loginPage: 'refuse', paymentPage: 'refuse' };

/** `<rootDir>/skills`, where rootDir is the app data directory that holds config.json. */
export function skillsDir(rootDir: string): string {
  return join(rootDir, 'skills');
}

/** The recording drafts beside the skill files; `listSkills` never scans inside it. */
export function draftsDir(skillsDirectory: string): string {
  return join(skillsDirectory, '.drafts');
}

/**
 * Validates and normalises one skill. `warnings` collects allowed-but-worth-noting facts, such as
 * an input declared and never used.
 */
export function parseSkill(raw: unknown, warnings: string[] = []): Skill {
  if (!isRecord(raw) || raw.schema !== 1) throw new SkillError('bad_schema', 'schema must be 1');
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!SKILL_ID.test(id)) throw new SkillError('bad_id', 'id must match skill_[a-z0-9_]{1,40}');
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (name.length < 1 || name.length > 80) throw new SkillError('bad_name', 'name must be 1 to 80 characters');
  const description = raw.description === undefined ? '' : typeof raw.description === 'string' ? raw.description.trim() : null;
  if (description === null || description.length > 400) throw new SkillError('bad_description', 'description must be at most 400 characters');
  const origin = parseOrigin(raw.origin);
  const recordedAgainst = parseRecordedAgainst(raw.recordedAgainst);
  const inputs = parseInputs(raw.inputs);
  const guards = parseGuards(raw.guards);
  const steps = parseSteps(raw.steps, guards.maxSteps);
  checkPlaceholders(steps, inputs, warnings);
  steps.forEach((step, index) => checkTargets(step, index));
  const stale = typeof raw.stale === 'boolean' ? raw.stale : undefined;
  const lastRun = raw.lastRun === undefined ? undefined : parseLastRun(raw.lastRun);
  const revision = raw.revision === undefined ? 1 : raw.revision;
  if (typeof revision !== 'number' || !Number.isInteger(revision) || revision < 1) {
    throw new SkillError('bad_schema', 'revision must be a positive integer');
  }
  const updatedAt = raw.updatedAt === undefined ? recordedAgainst.at : raw.updatedAt;
  if (typeof updatedAt !== 'string' || !ISO_TIME.test(updatedAt) || Number.isNaN(Date.parse(updatedAt))) {
    throw new SkillError('bad_schema', 'updatedAt must be an ISO timestamp');
  }
  const known = new Set([
    'schema', 'id', 'name', 'description', 'origin', 'recordedAgainst', 'inputs', 'steps', 'guards',
    'revision', 'updatedAt', 'experimental', 'stale', 'lastRun',
  ]);
  const extras: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (known.has(key) || key === '__proto__') continue;
    extras[key] = value;
  }
  return {
    schema: 1, id, name, description, origin, recordedAgainst, inputs, steps, guards,
    revision,
    updatedAt,
    experimental: true,
    ...(stale !== undefined ? { stale } : {}),
    ...(lastRun !== undefined ? { lastRun } : {}),
    ...extras,
  };
}

function parseOrigin(raw: unknown): string {
  if (typeof raw !== 'string') throw new SkillError('bad_origin', 'origin must be a URL');
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new SkillError('bad_origin', 'origin must be a URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new SkillError('bad_origin', 'origin must use http or https');
  }
  return url.href;
}

function parseRecordedAgainst(raw: unknown): SkillRecordedAgainst {
  if (!isRecord(raw)) throw new SkillError('bad_recorded_against', 'recordedAgainst must be an object');
  const url = typeof raw.url === 'string' ? raw.url.trim() : '';
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new SkillError('bad_recorded_against', 'recordedAgainst.url must be a URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SkillError('bad_recorded_against', 'recordedAgainst.url must use http or https');
  }
  const at = typeof raw.at === 'string' ? raw.at : '';
  if (!ISO_TIME.test(at) || Number.isNaN(Date.parse(at))) {
    throw new SkillError('bad_recorded_against', 'recordedAgainst.at must be an ISO timestamp');
  }
  const appVersion = raw.appVersion === undefined ? '' : typeof raw.appVersion === 'string' ? raw.appVersion.trim().slice(0, 100) : null;
  if (appVersion === null) throw new SkillError('bad_recorded_against', 'recordedAgainst.appVersion must be a string');
  return { url: parsed.href, at, appVersion };
}

function parseInputs(raw: unknown): SkillInput[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new SkillError('bad_input', 'inputs must be an array');
  const keys = new Set<string>();
  return raw.map((item, index): SkillInput => {
    if (!isRecord(item)) throw new SkillError('bad_input', `input ${index + 1} is not an object`);
    const key = typeof item.key === 'string' ? item.key.trim() : '';
    if (!INPUT_KEY.test(key)) throw new SkillError('bad_input', `input ${index + 1} key must match [a-z][a-z0-9_]{0,30}`);
    if (keys.has(key)) throw new SkillError('duplicate_input', `input key ${key} is declared twice`);
    keys.add(key);
    const label = typeof item.label === 'string' ? item.label.trim() : null;
    if (label === null || label.length > 40) throw new SkillError('bad_input', `input ${key} label must be at most 40 characters`);
    const example = item.example === undefined ? undefined : typeof item.example === 'string' ? item.example : null;
    if (example === null) throw new SkillError('bad_input', `input ${key} example must be a string`);
    const multiline = item.multiline === undefined ? undefined : typeof item.multiline === 'boolean' ? item.multiline : null;
    if (multiline === null) throw new SkillError('bad_input', `input ${key} multiline must be a boolean`);
    return {
      key,
      label,
      ...(example !== undefined ? { example } : {}),
      ...(multiline !== undefined ? { multiline } : {}),
    };
  });
}

function parseGuards(raw: unknown): SkillGuards {
  if (raw === undefined) return { maxSteps: MAX_STEPS_DEFAULT, replay: { ...DEFAULT_REPLAY } };
  if (!isRecord(raw)) throw new SkillError('bad_guards', 'guards must be an object');
  let maxSteps = MAX_STEPS_DEFAULT;
  if (raw.maxSteps !== undefined) {
    if (typeof raw.maxSteps !== 'number' || !Number.isInteger(raw.maxSteps)
      || raw.maxSteps < 1 || raw.maxSteps > MAX_STEPS_LIMIT) {
      throw new SkillError('bad_guards', `guards.maxSteps must be an integer from 1 to ${MAX_STEPS_LIMIT}`);
    }
    maxSteps = raw.maxSteps;
  }
  if (raw.replay !== undefined && !isRecord(raw.replay)) throw new SkillError('bad_guards', 'guards.replay must be an object');
  const replay = { ...DEFAULT_REPLAY };
  for (const key of ['crossSite', 'loginPage', 'paymentPage'] as const) {
    const value = raw.replay?.[key];
    if (value === undefined) continue;
    if (value !== 'confirm' && value !== 'refuse') {
      throw new SkillError('bad_guards', `guards.replay.${key} must be confirm or refuse`);
    }
    replay[key] = value;
  }
  return { maxSteps, replay };
}

function parseSteps(raw: unknown, maxSteps: number): SkillStep[] {
  if (!Array.isArray(raw) || raw.length < 1) throw new SkillError('bad_steps', 'steps must be a non-empty array');
  if (raw.length > maxSteps) throw new SkillError('too_many_steps', `a skill has at most ${maxSteps} steps`);
  return raw.map((item, index): SkillStep => {
    let parsed: BrowserActStep;
    try {
      parsed = parseBrowserActSteps([item])[0]!;
    } catch (err) {
      if (err instanceof BrowserActError && err.code === 'bad_retry') {
        throw new SkillError('bad_retry', `step ${index + 1}: ${err.message}`);
      }
      throw new SkillError('bad_step', `step ${index + 1}: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (parsed.type !== 'confirm' && !parsed.expect) {
      throw new SkillError('step_missing_expect', `step ${index + 1} must carry expect`);
    }
    const rawSay = isRecord(item) ? item.say : undefined;
    if (rawSay !== undefined && typeof rawSay !== 'string') {
      throw new SkillError('bad_step', `step ${index + 1} say must be a string`);
    }
    const say = typeof rawSay === 'string' ? rawSay.trim() : '';
    return { ...parsed, ...(say ? { say } : {}) } as SkillStep;
  });
}

/** Every {{key}} in a step's text or expect must be declared; an unused declaration is only a warning. */
function checkPlaceholders(steps: readonly SkillStep[], inputs: readonly SkillInput[], warnings: string[]): void {
  const declared = new Set(inputs.map((input) => input.key));
  const used = new Set<string>();
  const scan = (text: string | undefined, stepIndex: number): void => {
    if (typeof text !== 'string') return;
    for (const match of text.matchAll(PLACEHOLDER)) {
      const key = match[1]!;
      if (!declared.has(key)) {
        throw new SkillError('undeclared_placeholder', `step ${stepIndex + 1} uses {{${key}}} but no input declares it`);
      }
      used.add(key);
    }
  };
  steps.forEach((step, index) => {
    if (step.type === 'confirm') return;
    if ('text' in step) scan(step.text, index);
    scan(step.expect.selector, index);
    scan(step.expect.text, index);
    if (step.retryVerify) scan(step.retryVerify.selector, index);
  });
  for (const input of inputs) {
    if (!used.has(input.key)) warnings.push(`unused input: ${input.key}`);
  }
}

/** Refuses positional-only selectors and targets that name a sensitive field or its trigger. */
function checkTargets(step: SkillStep, index: number): void {
  const selectors: string[] = [];
  if (step.type === 'click' && step.selector) selectors.push(step.selector);
  if (step.type === 'type') selectors.push(step.selector);
  if (step.type !== 'confirm') selectors.push(step.expect.selector);
  if (step.type !== 'confirm' && step.retryVerify) selectors.push(step.retryVerify.selector);
  for (const selector of selectors) {
    if (POSITIONAL.test(selector) && !/[#.\[]/.test(selector)) {
      throw new SkillError('positional_selector', `step ${index + 1} selector is positional-only: ${selector}`);
    }
  }
  const targets: string[] = [];
  if (step.type === 'click') {
    if (step.selector) targets.push(step.selector);
    if (step.text) targets.push(step.text);
  }
  if (step.type === 'type') targets.push(step.selector);
  if (step.type !== 'confirm') {
    targets.push(step.expect.selector);
    if (step.expect.text) targets.push(step.expect.text);
  }
  for (const target of targets) {
    if (SENSITIVE.test(target)) {
      throw new SkillError('sensitive_target', `step ${index + 1} targets a sensitive field: ${target.slice(0, 80)}`);
    }
  }
}

/** One skill file, named by its id; rejects an id that could leave the directory. */
function skillFile(dir: string, id: string): string {
  if (!SKILL_ID.test(id)) throw new SkillError('bad_id', `invalid skill id: ${id}`);
  return join(dir, `${id}.json`);
}

function readJsonFile(file: string): unknown {
  let text: string;
  try {
    text = retryBusy(() => readTextFile(file));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') throw new SkillError('not_found', file);
    throw err;
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new SkillError('corrupt_skill', `${file}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function readSkill(dir: string, id: string): Skill {
  const file = skillFile(dir, id);
  const skill = parseSkill(readJsonFile(file));
  if (skill.id !== id) throw new SkillError('id_mismatch', `${file} holds ${skill.id}`);
  return skill;
}

/** Validates, normalises and writes one skill atomically; the index rebuilds on the next list. */
export function writeSkill(dir: string, skill: Skill): Skill {
  const normalized = parseSkill(skill);
  mkdirSync(dir, { recursive: true });
  replaceFile(join(dir, `${normalized.id}.json`), `${JSON.stringify(normalized, null, 2)}\n`);
  return normalized;
}

export function deleteSkill(dir: string, id: string): boolean {
  const file = skillFile(dir, id);
  try {
    retryBusy(() => unlinkSync(file));
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw err;
  }
}

/** The `*.json` skill files in `dir`, index and temporary files aside. */
function skillFiles(dir: string): string[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
  return names
    .filter((name) => name.endsWith('.json') && name !== 'index.json' && !name.startsWith('.'))
    .sort()
    .map((name) => join(dir, name));
}

function sortEntries(entries: SkillIndexEntry[]): void {
  entries.sort((a, b) => (
    a.name < b.name ? -1 : a.name > b.name ? 1
      : a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  ));
}

function parseLastRun(raw: unknown): SkillLastRun | null | undefined {
  if (raw === undefined || raw === null) return null;
  if (!isRecord(raw) || typeof raw.ok !== 'boolean' || typeof raw.at !== 'string') return undefined;
  if (raw.step !== undefined && (typeof raw.step !== 'number' || !Number.isInteger(raw.step) || raw.step < 0)) return undefined;
  if (raw.code !== undefined && typeof raw.code !== 'string') return undefined;
  return {
    ok: raw.ok,
    at: raw.at,
    ...(raw.step !== undefined ? { step: raw.step } : {}),
    ...(raw.code !== undefined ? { code: raw.code } : {}),
  };
}

/** The entries of an index file, or null when it is missing, unreadable or the wrong shape. */
function readIndexFile(file: string): SkillIndexEntry[] | null {
  let text: string;
  try {
    text = readTextFile(file);
  } catch {
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(raw) || raw.schema !== 1 || !Array.isArray(raw.skills)) return null;
  const entries: SkillIndexEntry[] = [];
  for (const item of raw.skills) {
    if (!isRecord(item)) return null;
    const id = typeof item.id === 'string' ? item.id : '';
    const name = typeof item.name === 'string' ? item.name : '';
    const origin = typeof item.origin === 'string' ? item.origin : '';
    if (!SKILL_ID.test(id) || !name || !origin || typeof item.stale !== 'boolean') return null;
    const lastRun = parseLastRun(item.lastRun);
    if (lastRun === undefined) return null;
    entries.push({ id, name, origin, stale: item.stale, lastRun });
  }
  return entries;
}

/** The index when its ids and mtime still match the files; null asks for a rebuild. */
function freshIndex(dir: string): SkillIndexEntry[] | null {
  const indexFile = join(dir, 'index.json');
  let indexStat;
  try {
    indexStat = statSync(indexFile);
  } catch {
    return null;
  }
  const entries = readIndexFile(indexFile);
  if (!entries) return null;
  const files = skillFiles(dir);
  const ids = new Set(files.map((file) => basename(file, '.json')));
  if (entries.length !== ids.size) return null;
  for (const entry of entries) if (!ids.has(entry.id)) return null;
  if (files.length) {
    let newest = 0;
    for (const file of files) {
      try {
        newest = Math.max(newest, statSync(file).mtimeMs);
      } catch {
        return null;
      }
    }
    if (indexStat.mtimeMs < newest) return null;
  }
  return entries;
}

/** Every readable skill file, validated and sorted by name; a bad file becomes a problem. */
export function scanSkills(dir: string): { skills: Skill[]; problems: SkillProblem[] } {
  const skills: Skill[] = [];
  const problems: SkillProblem[] = [];
  for (const file of skillFiles(dir)) {
    try {
      const skill = parseSkill(readJsonFile(file));
      if (skill.id !== basename(file, '.json')) throw new SkillError('id_mismatch', `${file} holds ${skill.id}`);
      skills.push(skill);
    } catch (err) {
      problems.push({
        path: file,
        code: err instanceof SkillError ? err.code : 'corrupt_skill',
        ...(err instanceof Error ? { message: err.message } : {}),
      });
    }
  }
  skills.sort((a, b) => (
    a.name < b.name ? -1 : a.name > b.name ? 1
      : a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  ));
  return { skills, problems };
}

/** Writes index.json from the skill files, sorted by name; a bad file becomes a problem, not a failure. */
export function rebuildIndex(dir: string): SkillIndex {
  const scanned = scanSkills(dir);
  const skills: SkillIndexEntry[] = scanned.skills.map((skill) => ({
    id: skill.id, name: skill.name, origin: skill.origin,
    stale: skill.stale === true, lastRun: skill.lastRun ?? null,
  }));
  sortEntries(skills);
  mkdirSync(dir, { recursive: true });
  replaceFile(join(dir, 'index.json'), `${JSON.stringify({ schema: 1, skills }, null, 2)}\n`);
  return { skills, problems: scanned.problems };
}

export function listSkills(dir: string): SkillIndex {
  const fresh = freshIndex(dir);
  if (fresh) {
    sortEntries(fresh);
    return { skills: fresh, problems: [] };
  }
  return rebuildIndex(dir);
}

function parseDraftEvent(raw: unknown, index: number): RecordedEvent {
  if (!isRecord(raw)) throw new SkillError('bad_draft', `event ${index + 1} is not an object`);
  const at = typeof raw.at === 'number' && Number.isFinite(raw.at) ? Math.round(raw.at) : NaN;
  if (!Number.isFinite(at)) throw new SkillError('bad_draft', `event ${index + 1} has no timestamp`);
  const kind = raw.kind;
  const weak = raw.weak === true;
  const selector = typeof raw.selector === 'string' ? raw.selector.slice(0, 1_000) : '';
  const tag = typeof raw.tag === 'string' ? raw.tag.slice(0, 40) : '';
  const text = typeof raw.text === 'string' ? raw.text.slice(0, 80) : '';
  const editable = raw.editable === true;
  if (kind === 'click') {
    if (!selector) throw new SkillError('bad_draft', `event ${index + 1} has no selector`);
    return { kind, at, selector, text: editable ? '' : text, tag, weak, ...(editable ? { editable: true } : {}) };
  }
  if (kind === 'input') {
    if (!selector) throw new SkillError('bad_draft', `event ${index + 1} has no selector`);
    const length = raw.length;
    if (length !== 'short' && length !== 'medium' && length !== 'long') {
      throw new SkillError('bad_draft', `event ${index + 1} has an unknown length bucket`);
    }
    const key = typeof raw.key === 'string' && /^text[0-9]{1,4}$/.test(raw.key) ? raw.key : undefined;
    const inputType = typeof raw.inputType === 'string' ? raw.inputType.slice(0, 40) : '';
    return { kind, at, selector, tag, inputType, weak, length, ...(key ? { key } : {}) };
  }
  if (kind === 'submit') {
    if (!selector) throw new SkillError('bad_draft', `event ${index + 1} has no selector`);
    return { kind, at, selector, text: editable ? '' : text, weak, ...(editable ? { editable: true } : {}) };
  }
  if (kind === 'navigate') {
    const url = typeof raw.url === 'string' ? raw.url.slice(0, 2_000) : '';
    if (!url) throw new SkillError('bad_draft', `event ${index + 1} has no url`);
    return { kind, at, url };
  }
  throw new SkillError('bad_draft', `event ${index + 1} has an unknown kind`);
}

/** Validates and normalises one recorded draft; the same check guards writes and reads. */
function parseDraft(raw: unknown): SkillDraft {
  if (!isRecord(raw) || raw.schema !== 1) throw new SkillError('bad_draft', 'draft schema must be 1');
  const id = typeof raw.id === 'string' ? raw.id : '';
  if (!DRAFT_ID.test(id)) throw new SkillError('bad_draft', 'draft id must match draft_[a-z0-9_]{1,80}');
  if (typeof raw.origin !== 'string') throw new SkillError('bad_draft', 'draft origin must be a URL');
  let origin: URL;
  try {
    origin = new URL(raw.origin);
  } catch {
    throw new SkillError('bad_draft', 'draft origin must be a URL');
  }
  if (origin.protocol !== 'http:' && origin.protocol !== 'https:') {
    throw new SkillError('bad_draft', 'draft origin must use http or https');
  }
  if (typeof raw.url !== 'string') throw new SkillError('bad_draft', 'draft url must be a URL');
  let url: URL;
  try {
    url = new URL(raw.url);
  } catch {
    throw new SkillError('bad_draft', 'draft url must be a URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new SkillError('bad_draft', 'draft url must use http or https');
  }
  const title = typeof raw.title === 'string' ? raw.title.slice(0, 300) : null;
  const at = typeof raw.at === 'string' && ISO_TIME.test(raw.at) && !Number.isNaN(Date.parse(raw.at)) ? raw.at : null;
  if (title === null || at === null) throw new SkillError('bad_draft', 'draft title and ISO time are required');
  if (!Array.isArray(raw.events)) throw new SkillError('bad_draft', 'draft events must be an array');
  if (raw.events.length > 5_000) throw new SkillError('bad_draft', 'draft has too many events');
  const events = raw.events.map((event, index) => parseDraftEvent(event, index));
  return {
    schema: 1,
    id,
    origin: origin.origin,
    url: url.href,
    title,
    at,
    events,
  };
}

/**
 * Validates one finished recording and writes it atomically to
 * `<skillsDirectory>/.drafts/<id>.json`, leaving it out of the skill index.
 */
export function writeDraft(skillsDirectory: string, draft: SkillDraft): SkillDraft {
  const value = parseDraft(draft);
  const dir = draftsDir(skillsDirectory);
  mkdirSync(dir, { recursive: true });
  replaceFile(join(dir, `${value.id}.json`), `${JSON.stringify(value, null, 2)}\n`);
  return value;
}

/** Reads one draft by its id; the id must be a draft id and match the file's own id. */
export function readDraft(skillsDirectory: string, id: string): SkillDraft {
  if (!DRAFT_ID.test(id)) throw new SkillError('bad_draft', `invalid draft id: ${id}`);
  const draft = parseDraft(readJsonFile(join(draftsDir(skillsDirectory), `${id}.json`)));
  if (draft.id !== id) throw new SkillError('bad_draft', `${id}.json holds ${draft.id}`);
  return draft;
}

/**
 * Substitutes `{{key}}` in step text and expect text/selector and returns steps ready for
 * `browserAct`. Missing values throw; the skill itself is not changed.
 */
export function renderSkill(skill: Skill, values: Record<string, string | number | boolean | undefined>): BrowserActStep[] {
  const fill = (text: string): string => text.replace(PLACEHOLDER, (_match, key: string) => {
    if (!Object.prototype.hasOwnProperty.call(values, key) || values[key] === undefined) {
      throw new SkillError('missing_input', `no value for {{${key}}}`);
    }
    return String(values[key]);
  });
  return skill.steps.map((original) => {
    const step = structuredClone(original) as SkillStep & { say?: string };
    delete step.say;
    if (step.type !== 'confirm') {
      if ('text' in step && typeof step.text === 'string') step.text = fill(step.text);
      step.expect.selector = fill(step.expect.selector);
      if (typeof step.expect.text === 'string') step.expect.text = fill(step.expect.text);
      if (step.retryVerify) step.retryVerify.selector = fill(step.retryVerify.selector);
    }
    return step as BrowserActStep;
  });
}
