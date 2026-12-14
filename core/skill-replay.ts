/**
 * Replay: a saved skill expands into the same act steps the page-action path already runs.
 *
 * There is no second executor. `runSkill` renders the placeholders, sends one act with an origin
 * guard, and turns the per-step result into one Chinese outcome. It never retries the whole skill:
 * the caller can resume at `failedStep` through the act path's existing `fromStep`.
 */
import {
  BrowserActError,
  type ActGuard, type BrowserActExpect, type BrowserActObserved, type BrowserActResult,
  type BrowserActStep, type BrowserActStepResult,
} from './browser-channel.ts';
import { renderSkill, type Skill } from './skills.ts';

export interface ReplayDeps {
  act: (steps: BrowserActStep[], fromStep: number, guard: ActGuard, signal?: AbortSignal) => Promise<BrowserActResult>;
}

export type UnsafePageRule = 'login' | 'payment';

export interface ReplayOutcome {
  ok: boolean;
  /** Stable failure code; a step's own code wins, then the act's top-level code. */
  code?: string;
  /** The failing step's machine-readable reason, when the extension reported one. */
  reason?: BrowserActStepResult['reason'];
  /** 0-based index of the first failed step; absent when no step failed. */
  failedStep?: number;
  expected?: BrowserActExpect;
  observed?: BrowserActObserved;
  note?: string;
  /** Which rule refused the page, when `code` is `unsafe_page`. */
  rule?: UnsafePageRule;
  /** Which fields the connected extension reported it cannot honour. */
  missing?: string[];
  /** One Chinese line for people and the model; always present. */
  message: string;
  /** The raw per-step results, exactly as the act path returned them. */
  steps: BrowserActStepResult[];
}

const LOGIN_PATH = /(?:^|\/)(login|signin|sign-in|auth|session)(?:\/|$)/i;
const PAYMENT_PATH = /(?:^|\/)(checkout|pay|payment|billing|order)(?:\/|$)/i;

/** The URL rules for login and payment pages; the DOM half lives in the extension. */
export function unsafePageRule(url: string): UnsafePageRule | null {
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    return null;
  }
  if (LOGIN_PATH.test(path)) return 'login';
  if (PAYMENT_PATH.test(path)) return 'payment';
  return null;
}

export async function runSkill(
  deps: ReplayDeps,
  skill: Skill,
  values: Record<string, string>,
  opts: { signal?: AbortSignal } = {},
): Promise<ReplayOutcome> {
  // The skill's own URLs are the only ones the desktop can check reliably; the extension checks
  // the live URL and the visible fields again.
  const rule = unsafePageRule(skill.recordedAgainst.url) ?? unsafePageRule(skill.origin);
  if (rule) {
    return {
      ok: false,
      code: 'unsafe_page',
      rule,
      message: rule === 'login' ? '这个技能录在登录页上，不能回放。' : '这个技能录在支付页上，不能回放。',
      steps: [],
    };
  }
  // Missing input throws here, before the act path sees anything.
  const steps = renderSkill(skill, values);
  const guard: ActGuard = {
    origin: skill.origin,
    mismatch: skill.guards.replay.crossSite === 'refuse' ? 'refuse' : 'confirm',
  };
  let result: BrowserActResult;
  try {
    result = await deps.act(steps, 0, guard, opts.signal);
  } catch (err) {
    if (!(err instanceof BrowserActError)) throw err;
    return {
      ok: false, code: err.code,
      ...(err.missing ? { missing: err.missing } : {}),
      message: actMessage(err.code), steps: [],
    };
  }
  const failed = result.steps.find((step) => !step.ok);
  if (failed) {
    return {
      ok: false,
      code: failed.code ?? result.code ?? 'failed',
      ...(failed.reason ? { reason: failed.reason } : {}),
      failedStep: failed.index,
      ...(failed.expected ? { expected: failed.expected } : {}),
      ...(failed.observed ? { observed: failed.observed } : {}),
      note: failed.note,
      message: failedStepMessage(failed),
      steps: result.steps,
    };
  }
  if (!result.ok) {
    const code = result.code || 'failed';
    const rule = result.rule;
    const message = code === 'unsafe_page' && rule
      ? (rule === 'login' ? '当前页面是登录页，不能回放。' : '当前页面是支付页，不能回放。')
      : actMessage(code);
    return { ok: false, code, ...(rule ? { rule } : {}), message, steps: result.steps };
  }
  return { ok: true, message: `已完成 ${result.steps.length} 步。`, steps: result.steps };
}

/** One Chinese line with the step, the expectation, the page it saw and the note. */
function failedStepMessage(step: BrowserActStepResult): string {
  const retried = step.retried ? '，重试过一次' : '';
  const note = step.note && step.note !== '等待未成立' ? `（${step.note}）` : '';
  const expected = step.expected;
  if (!expected) {
    const why = step.note || '期望没有成立';
    return `第 ${step.index + 1} 步没成${retried}：${why}${sceneOf(step)}`;
  }
  const what = [
    `等 ${expected.selector} ${expected.state === 'absent' ? '消失' : '出现'}`,
    expected.count !== undefined ? `正好 ${expected.count} 个` : '',
    expected.text ? `包含「${expected.text}」` : '',
    `${(expected.timeoutMs / 1000).toFixed(1)}s 没等到`,
  ].filter(Boolean).join('，');
  return `第 ${step.index + 1} 步没成${retried}：${what}${note}${sceneOf(step)}`;
}

function sceneOf(step: BrowserActStepResult): string {
  const observed = step.observed;
  if (!observed) return '';
  const candidates = observed.candidates ?? [];
  const visible = candidates.filter((candidate) => candidate.visible).length;
  const labels = candidates.map((candidate) => candidate.label).filter(Boolean).slice(0, 5);
  const title = observed.title ? `（${observed.title}）` : '';
  return `；页面在 ${observed.url}${title}，${candidates.length} 个候选${candidates.length ? `，${visible} 个可见` : ''}${labels.length ? '：' + labels.map((label) => `「${label}」`).join('') : ''}`;
}

function actMessage(code: string): string {
  return {
    origin_refused: '技能录制的站点和当前站点不同，已按设置拒绝回放。',
    unsafe_page: '当前页面是登录页或支付页，不能回放。',
    guard_unavailable: '没能确认当前页面是否安全，回放没有开始。',
    unsupported_step: '当前扩展不支持这个技能用到的步骤字段，回放没有开始。',
    cancelled: '回放已取消。',
    stopped: '回放已停止。',
    timeout: '回放等待超时。',
    no_extension: '没有已连接的 Coopanion Edge 扩展。',
    page_actions_disabled: '桌面端没有开启「允许 Coo 操作网页」。',
    act_disabled: '扩展里没有开启「允许 Coo 操作网页」。',
    busy: '另一个网页操作还在进行。',
    bad_result: '扩展的回复无法识别。',
    failed: '回放没有完成。',
  }[code] ?? `回放没有完成（${code}）。`;
}
