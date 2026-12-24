/**
 * What a test of a model connection says: beside its button that it runs and that it passed; why it failed opens in a
 * popover at the button.
 */
import type { WebUi } from 'cortico/web/shared/client-panel.ts';
import { errText } from '../../../shared/ui/errors.ts';
import { actionProblem } from './problem.ts';
import { S } from './strings.ts';

export interface TestResult { ok: boolean; ms: number | null; why: string | null; /** Read after the time of a test that passed. */ detail?: string }

export interface ConnectionTest {
  /** Goes beside the button. */
  status: HTMLElement;
  clear(): void;
  /**
   * Runs `test` with `button` disabled and shows how it went. `busy` replaces what is shown while it runs. With `done`, a test
   * that passed says that in a popover at the button.
   * Null when it was left (`signal`) meanwhile, and then nothing is shown.
   */
  run(button: HTMLButtonElement, test: () => Promise<TestResult>, words?: { busy?: string; done?: string; signal?: AbortSignal }): Promise<TestResult | null>;
}

export function connectionTest(ui: WebUi, doc: Document, signal: AbortSignal): ConnectionTest {
  const status = ui.h('span', 'connection-test inline-status');
  status.setAttribute('role', 'status');
  const problem = actionProblem(ui, doc, signal);
  const show = (text: string, ok = false) => { status.textContent = text; status.classList.toggle('is-ok', ok); };
  return {
    status,
    clear: () => show(''),
    async run(button, test, words = {}) {
      button.disabled = true;
      show(words.busy ?? S.testing);
      const left = () => signal.aborted || !!words.signal?.aborted;
      try {
        const result = await test().catch((err: unknown): TestResult => ({ ok: false, ms: null, why: errText(err) }));
        show('');
        if (left()) return null;
        if (result.ok && words.done) problem(button, words.done, 'ok');
        else if (result.ok) show([S.testOk(result.ms), result.detail].filter(Boolean).join(' · '), true);
        else problem(button, S.testFailed(result.why ?? ''));
        return result;
      } finally { button.disabled = false; }
    },
  };
}
