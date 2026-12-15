/**
 * Distillation: one recorded draft becomes a validated skill through one plain model turn.
 *
 * The model only proposes the name, description, inputs and steps. The id, origin and
 * recordedAgainst are set here, guards take the store defaults, and `parseSkill` decides whether
 * the answer is a skill at all. There is one attempt and no partial result; a human edits or runs
 * it again.
 */
import type { ResponseClient } from 'cortico/core/generation.ts';
import type { ModelSpec } from 'cortico/core/types.ts';
import { itemText, message } from 'cortico/protocol/open-responses/context.ts';
import { responseRequest } from 'cortico/protocol/open-responses/context-helpers.ts';
import type { Response } from 'cortico/protocol/open-responses/index.ts';
import {
  parseSkill, readDraft, readSkill, rebuildIndex, scanSkills, SkillError, writeSkill,
  type RecordedEvent, type Skill, type SkillDraft, type SkillErrorCode, type SkillStep,
} from './skills.ts';
import { isRecord } from './state-file.ts';
import { lastFailure } from './skill-runs.ts';
import { updateSkillFromDistill } from './skill-manage.ts';

export interface DistillDeps {
  /** One tool-less model turn; the caller adapts Core's client. */
  complete: (request: { system: string; user: string }) => Promise<string>;
}

export interface DistillResult {
  skill: Skill;
  warnings: string[];
}

/** What a prior replay failure left behind; the prompt may use its candidates as a hint only. */
export interface DistillPriorFailure {
  failedStep: number | null;
  observed?: unknown;
}

export type DistillProblemCode =
  | 'missing_expect'
  | 'positional_selector'
  | 'undeclared_placeholder'
  | 'sensitive_selector'
  | 'step_count'
  | 'bad_type'
  | 'bad_retry'
  | 'invalid_skill'
  | 'draft_not_found'
  | 'bad_draft'
  | 'existing_skill'
  | 'update_target';

export interface DistillProblem {
  code: DistillProblemCode;
  /** 1-based step number when the problem is about one step. */
  step?: number;
  message: string;
}

export interface DistillToSkillResult {
  ok: boolean;
  skillId?: string;
  name?: string;
  steps: SkillStep[];
  problems: DistillProblem[];
  warnings: string[];
  /** An existing same-origin skill the operator must explicitly choose to update (or save anew). */
  existing?: { id: string; name: string };
  /** True when the result replaced an existing skill's editable fields (same id, runs kept). */
  updated?: boolean;
}

export interface DistillDraftOptions {
  /** Explicit choice: update this existing skill (same id, revision bumped, runs kept). */
  updateSkillId?: string;
  /** Explicit choice: save as a new skill even though a same-origin skill already exists. */
  saveNew?: boolean;
}

/** The answer could not become a skill; the raw answer stays available for a human to read. */
export class DistillError extends Error {
  constructor(
    readonly code: 'invalid_skill',
    message: string,
    /** The model's answer, trimmed to 2000 characters. */
    readonly rawAnswer: string,
    /** The first parseSkill code, when validation got that far. */
    readonly skillCode?: SkillErrorCode,
  ) {
    super(message);
    this.name = 'DistillError';
  }
}

/** Caps on the draft rendering; a longer draft is cut and the caller is warned. */
const MAX_RENDER_EVENTS = 200;
const MAX_RENDER_CHARS = 6_000;
const MAX_HINT_CHARS = 500;
const MAX_RAW_ANSWER = 2_000;
/** Kept in step with parseSkill's target check and the extension's sensitiveField table. */
const SENSITIVE = /password|passwd|pwd|card|cvv|cvc|credit|payment|billing|one-time|one_time|cc-|otp|captcha|银行卡|信用卡|密码|支付|验证码/i;
const POSITIONAL = /:nth-child\(|:nth-of-type\(|:first-child|:last-child/;

const SYSTEM_PROMPT = `你会收到一个人在同一个网页上的操作记录。把它压缩成 3–8 步，能复现同一个结果；丢掉试探性点击、滚动和重复动作。
每一步必须是 click、type、scroll、wait、back、forward 之一。
每一步都必须带 expect，包含 selector，可选 state（present/absent）、count、text，以及可选 timeoutMs（200–10000）。
wait 步必须带 ms（0–10000 的整数），并且同样必须带 expect；其他步不要带 ms。
选择器优先用 [data-testid]、id、name、aria-label；绝不要用只靠 :nth-child/:nth-of-type/:first-child/:last-child 定位的选择器。
每个 click 步除了 selector 还必须带 text：被点控件上看得见的文字，从操作记录里照原样抄，不缩写、不翻译、不改写；记录里这个控件没有文字就写 ""。
输入的值必须写成 {{key}} 占位符，并在 inputs 里用中文 label 声明；不要编造具体值。
不要包含任何操作密码、银行卡、验证码字段的步骤。
每一步给一句简短的中文 say（不超过 20 个字），用人的话说明它在做什么。
可以在步骤上给出 retry（safe/never/safe_with_verify），只是建议：点击文字是提交、删除、发布、支付、确认、购买之类的不可逆操作时，建议 "retry":"never"；不确定就不要写 retry。
只回答一个 JSON 对象，不要任何解释，形状为：
{"name","description","inputs":[{"key","label","example"?}],"steps":[{"type","selector"?,"text"?,"say","retry"?,"expect":{…}}]}
这里的 "text" 有两种意思，别混：click 步的 "text" 是被点控件的可见文字，照抄原样，回放时选择器找不到还能靠它认人，也是判断该不该重试的依据；type 步的 "text" 才是要输入的值，写 {{key}} 占位符。
实验性功能目前不成熟，可能有 bug。`;

/**
 * Adapts Core's active model client into the one tool-less turn distillation needs. The model,
 * reasoning and sampling settings are read from the active spec on every turn; no tools, session,
 * world or history are passed.
 */
export function coreComplete(llm: ResponseClient, spec: () => ModelSpec): DistillDeps['complete'] {
  return async ({ system, user }) => {
    const active = spec();
    const generation = await llm.respond(
      responseRequest(active, [message('system', system), message('user', user)]),
      { role: 'distill', nativeSpec: active },
    );
    return responseText(generation.response);
  };
}

/** Only assistant message text; reasoning items are not part of the answer. */
function responseText(response: Response): string {
  let text = '';
  for (const item of response.output) {
    if (item.type === 'message') text += itemText(item);
  }
  return text;
}

export async function distillDraft(
  deps: DistillDeps,
  draft: SkillDraft,
  hint?: string,
  priorFailure?: DistillPriorFailure | null,
): Promise<DistillResult> {
  const warnings: string[] = [];
  const user = renderDraft(draft, hint, warnings, priorFailure);
  const answer = await deps.complete({ system: SYSTEM_PROMPT, user });
  const rawAnswer = answer.trim().slice(0, MAX_RAW_ANSWER);
  const proposal = parseAnswer(answer, rawAnswer);
  let skill: Skill;
  try {
    skill = parseSkill({
      schema: 1,
      id: skillIdForDraft(draft.id),
      name: proposal.name,
      description: proposal.description ?? '',
      origin: draft.origin,
      recordedAgainst: { url: draft.url, at: draft.at, appVersion: '' },
      inputs: proposal.inputs,
      steps: proposal.steps,
      revision: 1,
      updatedAt: new Date().toISOString(),
      experimental: true,
    }, warnings);
  } catch (err) {
    if (!(err instanceof SkillError)) throw err;
    throw new DistillError(
      'invalid_skill',
      `skill validation failed (${err.code}): ${err.message}\n\n${rawAnswer}`,
      rawAnswer,
      err.code,
    );
  }
  // Deterministic backfill before any suggestion reads the text: a click step the model left without
  // `text` gets the visible words of the recorded click/submit on the same selector.
  skill = backfillClickText(draft, skill, warnings);
  // Deterministic suggestion: never retry a click whose visible text sounds destructive. An
  // explicit retry from the model (and later a person's edit) always wins.
  const steps = skill.steps.map(proposeRetry);
  if (steps.some((step, index) => step !== skill.steps[index])) {
    skill = { ...skill, steps };
  }
  warnWeakSelectors(skill, warnings);
  return { skill, warnings };
}

/** Words on a clicked control that commit or destroy something; used only to propose `retry: never`. */
const DESTRUCTIVE_CLICK = /提交|删除|发布|支付|确认|购买|(?:^|[^a-z])(submit|delete|publish|pay|buy)(?:[^a-z]|$)/i;

function proposeRetry(step: SkillStep): SkillStep {
  if (step.type !== 'click') return step;
  if (step.retry !== undefined) return step;
  const visible = typeof step.text === 'string' ? step.text : '';
  if (!visible || !DESTRUCTIVE_CLICK.test(visible)) return step;
  return { ...step, retry: 'never' };
}

/**
 * Deterministic backfill for a click step the model left without `text`: the visible words of the
 * recorded click/submit on the same selector, copied as-is. A label that trips SENSITIVE is never
 * copied, and the backfilled skill goes through parseSkill once more; if that refuses, the skill as
 * the model wrote it stands and the refusal is only a warning.
 */
function backfillClickText(draft: SkillDraft, skill: Skill, warnings: string[]): Skill {
  const recorded = new Map<string, string>();
  for (const event of draft.events) {
    if (event.kind !== 'click' && event.kind !== 'submit') continue;
    const text = typeof event.text === 'string' ? event.text.trim() : '';
    if (!text || !event.selector || recorded.has(event.selector)) continue;
    if (SENSITIVE.test(text)) continue;
    recorded.set(event.selector, text);
  }
  if (!recorded.size) return skill;
  let changed = false;
  const steps = skill.steps.map((step): SkillStep => {
    if (step.type !== 'click' || !step.selector) return step;
    if (typeof step.text === 'string' && step.text.trim()) return step;
    const text = recorded.get(step.selector);
    if (!text) return step;
    changed = true;
    return { ...step, text };
  });
  if (!changed) return skill;
  try {
    return parseSkill({ ...skill, steps }, warnings);
  } catch (err) {
    if (!(err instanceof SkillError)) throw err;
    warnings.push(`backfilled click text rejected (${err.code}): ${err.message}`);
    return skill;
  }
}

function sameOrigin(left: string, right: string): boolean {
  try {
    return new URL(left).origin === new URL(right).origin;
  } catch {
    return left === right;
  }
}

/** A free `skill_...` id near `base`, used only when saving a new skill would collide. */
function freshSkillId(skillsDirectory: string, base: string): string {
  const used = new Set(scanSkills(skillsDirectory).skills.map((skill) => skill.id));
  if (!used.has(base)) return base;
  for (let index = 1; index < 10_000; index += 1) {
    const suffix = `_${index}`;
    const candidate = `${base.slice(0, 40 - suffix.length).replace(/_+$/, '')}${suffix}`;
    if (/^skill_[a-z0-9_]{1,40}$/.test(candidate) && !used.has(candidate)) return candidate;
  }
  throw new Error('no free skill id');
}

const ALLOWED_STEP_TYPES = new Set(['click', 'type', 'scroll', 'wait', 'back', 'forward']);
const MIN_DISTILLED_STEPS = 3;
const MAX_DISTILLED_STEPS = 20;

/**
 * The desktop entry point for a recorded draft: read it, distill it with the caller's model turn,
 * validate it like the skill store does, and only then write the skill and rebuild the index.
 * A refused answer writes nothing and leaves the draft on disk.
 */
export async function distillDraftToSkill(
  deps: DistillDeps,
  skillsDirectory: string,
  draftId: string,
  hint?: string,
  options: DistillDraftOptions = {},
): Promise<DistillToSkillResult> {
  let draft: SkillDraft;
  try {
    draft = readDraft(skillsDirectory, draftId);
  } catch (err) {
    const code: DistillProblemCode = err instanceof SkillError && err.code === 'not_found' ? 'draft_not_found' : 'bad_draft';
    return {
      ok: false,
      steps: [],
      problems: [{ code, message: `读不到草稿 ${draftId}：${errorText(err)}` }],
      warnings: [],
    };
  }
  let distilled: DistillResult;
  try {
    const priorSkillId = options.updateSkillId ?? skillIdForDraft(draft.id);
    const prior = lastFailure(skillsDirectory, priorSkillId);
    distilled = await distillDraft(deps, draft, hint, prior);
  } catch (err) {
    if (!(err instanceof DistillError)) throw err;
    return { ok: false, steps: [], problems: [distillProblem(err)], warnings: [] };
  }
  const { skill, warnings } = distilled;
  const problems: DistillProblem[] = [];
  if (skill.steps.length < MIN_DISTILLED_STEPS || skill.steps.length > MAX_DISTILLED_STEPS) {
    problems.push({
      code: 'step_count',
      message: `技能必须有 ${MIN_DISTILLED_STEPS} 到 ${MAX_DISTILLED_STEPS} 步，现在是 ${skill.steps.length} 步`,
    });
  }
  skill.steps.forEach((step, index) => {
    if (!ALLOWED_STEP_TYPES.has(step.type)) {
      problems.push({
        code: 'bad_type',
        step: index + 1,
        message: `第 ${index + 1} 步的类型 ${step.type} 不在允许的六种里（click/type/scroll/wait/back/forward）`,
      });
    }
  });
  if (problems.length) return { ok: false, steps: [], problems, warnings };

  if (options.updateSkillId) {
    let existing: Skill;
    try {
      existing = readSkill(skillsDirectory, options.updateSkillId);
    } catch (err) {
      return {
        ok: false,
        steps: [],
        problems: [{ code: 'update_target', message: `读不到要更新的技能 ${options.updateSkillId}：${errorText(err)}` }],
        warnings,
      };
    }
    if (!sameOrigin(existing.origin, skill.origin)) {
      return {
        ok: false,
        steps: [],
        problems: [{
          code: 'update_target',
          message: `技能 ${existing.id} 录在 ${existing.origin}，和这次草稿的站点 ${skill.origin} 不同，不能这样更新。`,
        }],
        warnings,
      };
    }
    const updated = updateSkillFromDistill(skillsDirectory, existing, skill);
    return {
      ok: true, skillId: updated.id, name: updated.name, steps: updated.steps,
      problems: [], warnings, updated: true,
    };
  }

  const scanned = scanSkills(skillsDirectory).skills;
  if (!options.saveNew) {
    const existing = scanned.find((candidate) => sameOrigin(candidate.origin, skill.origin));
    if (existing) {
      return {
        ok: false,
        name: skill.name,
        steps: skill.steps,
        problems: [{
          code: 'existing_skill',
          message: `已经有一个同站点的技能 ${existing.id}「${existing.name}」；要更新它，还是另存为新技能？`,
        }],
        warnings,
        existing: { id: existing.id, name: existing.name },
      };
    }
  }
  let toSave: Skill = skill;
  if (scanned.some((candidate) => candidate.id === skill.id)) {
    toSave = { ...skill, id: freshSkillId(skillsDirectory, skill.id) };
  }
  const saved = writeSkill(skillsDirectory, toSave);
  rebuildIndex(skillsDirectory);
  return { ok: true, skillId: saved.id, name: saved.name, steps: saved.steps, problems: [], warnings };
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

const PROBLEM_REASONS: Record<DistillProblemCode, string> = {
  missing_expect: '缺少 expect',
  positional_selector: '选择器只靠位置，不能保存',
  undeclared_placeholder: '占位符没有在 inputs 里声明',
  sensitive_selector: '步骤指向密码、银行卡或验证码字段',
  step_count: '步数不在允许范围',
  bad_type: '步骤类型不在允许的六种里',
  bad_retry: '重试设置不合法',
  invalid_skill: '模型给出的技能没有通过校验',
  draft_not_found: '找不到草稿',
  bad_draft: '草稿格式不对',
  existing_skill: '已经有一个同站点的技能，需要明确选择更新还是另存',
  update_target: '要更新的技能不存在或站点不一致',
};

const STABLE_CODES: Partial<Record<SkillErrorCode, DistillProblemCode>> = {
  step_missing_expect: 'missing_expect',
  positional_selector: 'positional_selector',
  undeclared_placeholder: 'undeclared_placeholder',
  sensitive_target: 'sensitive_selector',
  too_many_steps: 'step_count',
  bad_steps: 'step_count',
  bad_retry: 'bad_retry',
};

function distillProblem(err: DistillError): DistillProblem {
  const detail = err.message.split('\n\n')[0] || err.message;
  const match = /\bstep (\d+)/i.exec(detail);
  const step = match ? Number(match[1]) : undefined;
  let code: DistillProblemCode = 'invalid_skill';
  if (err.skillCode && STABLE_CODES[err.skillCode]) code = STABLE_CODES[err.skillCode]!;
  else if (err.skillCode === 'bad_step' && /unknown type/i.test(detail)) code = 'bad_type';
  const where = step ? `第 ${step} 步：` : '';
  return {
    code,
    ...(step ? { step } : {}),
    message: `${where}${PROBLEM_REASONS[code]}（${detail}）`,
  };
}

/** One skill per draft: its suffix keeps the id stable and inside the skill id grammar. */
function skillIdForDraft(draftId: string): string {
  const suffix = draftId.replace(/^draft_/, '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 40);
  return `skill_${suffix || 'recorded'}`;
}

/** The first balanced {...} in the answer, fences and surrounding prose aside. */
function extractJson(answer: string): string | null {
  const text = answer.replace(/```[a-zA-Z0-9_-]*/g, '');
  const start = text.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const char = text[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

function parseAnswer(answer: string, rawAnswer: string): Record<string, unknown> {
  const json = extractJson(answer);
  if (json === null) {
    throw new DistillError('invalid_skill', `model answer has no JSON object\n\n${rawAnswer}`, rawAnswer);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new DistillError('invalid_skill', `model answer is not valid JSON: ${detail}\n\n${rawAnswer}`, rawAnswer);
  }
  if (!isRecord(parsed)) {
    throw new DistillError('invalid_skill', `model answer is not a JSON object\n\n${rawAnswer}`, rawAnswer);
  }
  return parsed;
}

/** Candidates from a prior failed replay, as a hint only — never truth. */
function priorFailureLines(priorFailure: DistillPriorFailure | null | undefined): string[] {
  if (!priorFailure || typeof priorFailure !== 'object') return [];
  const observed = priorFailure.observed;
  const candidates = isRecord(observed) && Array.isArray(observed.candidates) ? observed.candidates : [];
  const lines: string[] = [];
  for (const candidate of candidates) {
    if (!isRecord(candidate)) continue;
    const tag = typeof candidate.tag === 'string' ? candidate.tag.trim().slice(0, 40) : '';
    const label = typeof candidate.label === 'string' ? candidate.label.trim().slice(0, 120) : '';
    if (!tag && !label) continue;
    lines.push(label ? `- ${tag || 'element'} "${label}"${candidate.visible === false ? ' (hidden)' : ''}` : `- ${tag}`);
    if (lines.length >= 5) break;
  }
  if (!lines.length) return [];
  const step = typeof priorFailure.failedStep === 'number' && priorFailure.failedStep > 0
    ? `第 ${priorFailure.failedStep} 步失败时，` : '';
  return [`上次失败只是线索，不是事实：${step}页面上这些锚点出现过：`, ...lines];
}

/** A deterministic prompt body, capped by event count and characters. */
function renderDraft(
  draft: SkillDraft,
  hint: string | undefined,
  warnings: string[],
  priorFailure?: DistillPriorFailure | null,
): string {
  const lines = [`title: ${draft.title}`, `url: ${draft.url}`, `origin: ${draft.origin}`];
  const cleanHint = hint?.trim().slice(0, MAX_HINT_CHARS);
  if (cleanHint) lines.push(`hint: ${cleanHint}`);
  lines.push(...priorFailureLines(priorFailure));
  let rendered = 0;
  let eventCapped = false;
  let skippedSensitive = 0;
  for (let index = 0; index < draft.events.length; index += 1) {
    const event = draft.events[index]!;
    if (isSensitiveEvent(event)) {
      skippedSensitive += 1;
      continue;
    }
    if (rendered >= MAX_RENDER_EVENTS) {
      eventCapped = true;
      continue;
    }
    lines.push(renderEvent(event, index));
    rendered += 1;
  }
  if (skippedSensitive) {
    warnings.push(`skipped ${skippedSensitive} sensitive event${skippedSensitive === 1 ? '' : 's'}`);
  }
  if (eventCapped) warnings.push(`draft rendering truncated to ${MAX_RENDER_EVENTS} events`);
  const text = lines.join('\n');
  if (text.length <= MAX_RENDER_CHARS) return text;
  warnings.push(`draft rendering truncated to ${MAX_RENDER_CHARS} characters`);
  return text.slice(0, MAX_RENDER_CHARS);
}

/** A draft should never carry these, but the prompt is built before parseSkill checks again. */
function isSensitiveEvent(event: RecordedEvent): boolean {
  const parts: string[] = [];
  if ('selector' in event) parts.push(event.selector);
  if ('text' in event && event.text) parts.push(event.text);
  if (event.kind === 'input') {
    parts.push(event.inputType);
    if (event.key) parts.push(event.key);
  }
  return parts.some((part) => SENSITIVE.test(part));
}

function renderEvent(event: RecordedEvent, index: number): string {
  const at = `#${index + 1}`;
  switch (event.kind) {
    case 'click':
      return `${at} click ${event.selector}${event.text ? ` "${event.text}"` : ''}`;
    case 'input':
      return `${at} input ${event.selector} length=${event.length}${event.key ? ` key=${event.key}` : ''}`;
    case 'submit':
      return `${at} submit ${event.selector}${event.text ? ` "${event.text}"` : ''}`;
    case 'navigate':
      return `${at} navigate ${event.url}`;
  }
}

/** A bare tag path or any positional fragment can survive parseSkill; report it for the human. */
function warnWeakSelectors(skill: Skill, warnings: string[]): void {
  skill.steps.forEach((step: SkillStep, index: number) => {
    if (step.type === 'confirm') return;
    const selectors: string[] = [];
    if (step.type === 'click' && step.selector) selectors.push(step.selector);
    if (step.type === 'type') selectors.push(step.selector);
    selectors.push(step.expect.selector);
    for (const selector of selectors) {
      if (POSITIONAL.test(selector) || !/[#.\[]/.test(selector)) {
        warnings.push(`weak selector accepted: step ${index + 1}: ${selector}`);
      }
    }
  });
}
