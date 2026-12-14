/**
 * The side panel's local page-action loop: where a resumed act starts, and the retry policy a step
 * gets when its target is missing or its `expect` is still unmet.
 */

/** 0-based step to start at, clamped into a non-empty steps array. */
export function actStartIndex(fromStep, stepCount) {
  if (!Number.isInteger(fromStep) || fromStep < 0) return 0;
  if (fromStep >= stepCount) return Math.max(0, stepCount - 1);
  return fromStep;
}

/** Merges a step's tried resolution strategies, first seen first. */
function mergeTried(all, more) {
  if (!Array.isArray(more)) return;
  for (const item of more) {
    if (item !== 'selector' && item !== 'text' && item !== 'single-visible') continue;
    if (!all.includes(item)) all.push(item);
  }
}

/** The step's retry policy: absent means the old single `safe` retry. */
function retryPolicy(step) {
  if (step && step.retry === 'never') return 'never';
  if (step && step.retry === 'safe_with_verify') return 'safe_with_verify';
  return 'safe';
}

/** The failure fields a step result carries through, without inventing missing ones. */
function failureFields(result) {
  if (!result) return {};
  return {
    ...(result.code ? { code: result.code } : {}),
    ...(result.reason ? { reason: result.reason } : {}),
    ...(result.expected ? { expected: result.expected } : {}),
    ...(result.observed ? { observed: result.observed } : {})
  };
}

/**
 * Runs one step at most twice, honouring `retry`:
 *  - `safe` (default, or absent): today's single retry; the second attempt resolves by text first.
 *  - `never`: one attempt only; an unmet `expect` stops with its scene.
 *  - `safe_with_verify`: before the retry, `verifyRetry(retryVerify)` checks whether the first
 *    attempt already worked; if it did, the step is treated as ok.
 * `run(attempt, resolveMode)` executes the action (including any confirmation) and returns a
 * content result or `{stopped}`/`{skipped}`. `waitExpect(expect)` waits in the page. `aborted()`
 * reports a stop; `pause(ms)` waits before a retry.
 */
export async function runStepWithRetry(step, hooks) {
  const tried = [];
  const policy = retryPolicy(step);
  const attempts = policy === 'never' ? 1 : 2;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (hooks.aborted()) return { stopped: true };
    const resolveMode = attempt === 0 ? 'selector-first' : 'text-first';
    const result = await hooks.run(attempt, resolveMode);
    mergeTried(tried, result && result.tried);
    if (hooks.aborted() || (result && result.stopped)) return { stopped: true };
    if (result && result.skipped) return { skipped: true };
    if (result && result.code === 'target_not_found') {
      if (attempt === 0 && policy !== 'never') {
        await hooks.pause(250);
        continue;
      }
      return {
        ok: false, code: 'target_not_found', note: result.note, tried: tried,
        ...(result.reason ? { reason: result.reason } : {}),
        observed: result.observed,
        ...(attempt > 0 ? { retried: true } : {})
      };
    }
    if (!result || !result.ok) {
      return { ok: false, note: result && result.note, tried: tried, ...failureFields(result) };
    }
    if (!step.expect) {
      return { ok: true, note: result.note, tried: tried, retried: attempt > 0 };
    }
    const wait = await hooks.waitExpect(step.expect);
    if (hooks.aborted() || (wait && wait.aborted)) return { stopped: true };
    if (wait && wait.ok) {
      const suffix = tried.length ? '（换了找法，第二次成）' : '（第二次成）';
      const note = attempt > 0 ? (result.note || '') + suffix : result.note;
      return { ok: true, note: note, tried: tried, retried: attempt > 0 };
    }
    if (attempt === 0 && policy !== 'never') {
      if (policy === 'safe_with_verify' && step.retryVerify && typeof hooks.verifyRetry === 'function') {
        const verified = await hooks.verifyRetry(step.retryVerify);
        if (hooks.aborted() || (verified && verified.aborted)) return { stopped: true };
        if (verified && verified.ok) {
          return {
            ok: true, note: (result.note || '') + '（已确认第一次生效）',
            tried: tried, retried: false
          };
        }
      }
      continue;
    }
    return {
      ok: false, code: 'expect_failed', note: wait && wait.note, tried: tried,
      reason: (wait && wait.reason) || 'timeout_state',
      expected: step.expect, observed: wait && wait.observed,
      ...(attempt > 0 ? { retried: true } : {})
    };
  }
  return { ok: false, note: '步骤没有执行', tried: tried };
}
