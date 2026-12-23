/**
 * After `FAILURES_BEFORE_HINT` model requests in a row fail, the pet says why in its bubble, once per run of
 * failures (`RunPhase.failure`, the main loop's requests). The status picks what follows the upstream's reason:
 * 401 and 403 point at the key and 404 at the model name, each with a button to the settings window's home
 * page, where both are set and tested; 429 and 5xx say the service is in trouble or limiting requests; any
 * other status, 0 included, adds nothing. Any answered request ends the run. A request refused for a ChatGPT
 * plan's usage limit does not count; it only reaches the log. A 400 the vendor preset caused by turning
 * `sendSyntheticReasoning` off is said as that, with no settings button: nothing the person can set fixes it.
 */
import type { ModelFailure, RunPhase } from 'cortico/core/types.ts';
import { USAGE_LIMIT } from 'cortico-provider-coo';
import type { PetDialog, PetDialogHandle } from '../world.ts';
import type { PetWindows } from './app.ts';
import type { CompanionText } from './i18n/index.ts';

/** Model requests failed in a row before the pet says so: Cortico's own alert threshold (`STALL_ALERT_THRESHOLD` in src/core/loop.ts), where the run of failures only reaches the log. */
const FAILURES_BEFORE_HINT = 5;
/** The upstream's reason is cut to this many characters: a gateway's error page is a whole HTML document. */
const REASON_MAX = 200;
/** What Cortico's Responses provider appends to a 400 that asks for reasoning while `sendSyntheticReasoning` is off. */
const SYNTHETIC_REASONING_OFF = 'sendSyntheticReasoning is off';

/**
 * The upstream's own words: `error.message` of a JSON body, else the body; without a body (no connection, a
 * timeout), the innermost cause, such as `getaddrinfo ENOTFOUND <host>`. Core cuts the body, so a long JSON one
 * may not parse: its first `message` is read out of the text.
 */
function reasonOf({ body, cause, message }: ModelFailure): string {
  let said = body?.trim() ?? '';
  try {
    const parsed = JSON.parse(said) as { error?: { message?: unknown }; message?: unknown };
    const inner = parsed.error?.message ?? parsed.message;
    if (typeof inner === 'string') said = inner;
  } catch {
    const inner = said.startsWith('{') ? /"message"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(said)?.[1] : undefined;
    if (inner) said = inner.replace(/\\(["\\/])/g, '$1').replace(/\\[nrt]/g, ' ');
  }
  // the line it goes into ends the sentence itself
  return (said || cause || message).slice(0, REASON_MAX).replace(/[\s.,!?;:。．，！？；：、]+$/, '');
}

export interface FailureHintOptions {
  text(): CompanionText['failure'];
  /** Shows a bubble, or null while no pet page is there. */
  dialog(d: PetDialog): PetDialogHandle | null;
  /** The settings window; without one the bubble has no button to its home page and no advice that names it. */
  windows(): PetWindows | null;
}

export class FailureHint {
  private failures = 0;
  /** `count` of the last failure seen: each phase until the next answer carries the same one. */
  private last = 0;
  private shown = false;

  constructor(private readonly options: FailureHintOptions) {}

  /** Returns true for a phase that brings a failure not seen before. */
  onPhase({ failure }: RunPhase): boolean {
    if (!failure) {
      this.failures = this.last = 0;
      this.shown = false;
      return false;
    }
    if (failure.count === this.last) return false;
    this.last = failure.count;
    if (`${failure.message}${failure.body ?? ''}`.includes(USAGE_LIMIT)) return true;
    this.failures++;
    if (this.failures >= FAILURES_BEFORE_HINT && !this.shown) this.say(failure);
    return true;
  }

  private say(failure: ModelFailure): void {
    const { text, dialog } = this.options;
    const S = text(), windows = this.options.windows();
    const { status } = failure;
    const fixable = windows !== null && (status === 401 || status === 403 || status === 404);
    const advice = fixable ? (status === 404 ? S.advice.model : S.advice.key) : status === 429 || status >= 500 ? S.advice.later : '';
    const handle = dialog({
      text: failure.message.includes(SYNTHETIC_REASONING_OFF) ? S.reasoningReplay(this.failures) : S.text(this.failures, status, reasonOf(failure), advice),
      actions: ['sad'], closable: true,
      input: { kind: 'buttons', options: fixable ? [{ label: S.open, primary: true }, { label: S.ok }] : [{ label: S.ok, primary: true }] },
    });
    if (!handle) return;
    this.shown = true;
    void handle.answer.then((a) => {
      if (fixable && 'index' in a && a.index === 0) windows!.open('#/home');
      // the page went away before it showed: the next failure tries again
      if ('unavailable' in a) this.shown = false;
    });
  }
}
