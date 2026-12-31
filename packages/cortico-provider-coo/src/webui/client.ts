/**
 * The browser side of panel `chatgpt` on page `llm:coo`: a ChatGPT plan endpoint's account, signed in
 * and out through the module's panel methods (`chatgpt/index.ts`). The authorization page opens in a
 * new window, which the app sends to the system browser. An endpoint with a key has no account and gets nothing.
 *
 * A connection never saved has no account yet: its sign-in button saves it first, and the sign-in
 * starts in the panel the saved editor mounts. A sign-in that gives the connection the plan's model
 * puts it in the form, and saves the form when it held no other unsaved change.
 * Built by scripts/build-webui.mjs into dist/webui.js and dist/webui.css.
 */
import { errText } from '../../../../shared/ui/errors.ts';
import { actionProblem, listProblem, readFeedback } from '../../../../shared/ui/problem.ts';
import type { WebUiClientBundle, WebUiPanelContext } from 'cortico/web/shared/client-panel.ts';
import { signInWith, type SignInState } from '../connect.ts';
import { cooText, signInReason } from '../strings.ts';
import { accountBox } from './account.ts';
import './style.css';

/** How long a sign-in asked for before a save waits for the saved editor's panel. */
const PENDING_MS = 30_000;

type State = SignInState & { saved: boolean; editing: boolean; chosen?: string };

function mount(ctx: WebUiPanelContext): void {
  const t = cooText(ctx.language).chatgpt;
  const { ui } = ctx;
  const name = ctx.scope.instance ?? '';
  let saved = false;

  const account = accountBox(ui, t);
  // signed in, what signing in means; signed out, the wait, else nothing
  const sub = ui.h('span', 'coo-account-sub');
  account.info.append(sub);
  const signIn = ui.button(t.go, { variant: 'primary' });
  account.signOut.before(signIn);
  const { signOut } = account;
  const doc = ctx.root.ownerDocument;
  const problem = actionProblem(ui, doc, ctx.signal, ctx.language);
  const reading = readFeedback(doc, { signal: ctx.signal, language: ctx.language, retry: () => read() });
  /** Why the last sign-in failed, when it ended while this panel was not open. */
  const held = ui.h('div', 'read-feedback');
  ctx.root.append(reading.el, held, account.el);

  let note = '';
  const say = (text: string) => {
    sub.textContent = text || note;
    sub.title = sub.textContent;
    sub.dataset.kind = text ? 'busy' : 'note';
  };
  const failure = (state: State) => state.saved && !state.signedIn && state.phase === 'failed' ? t.failed(signInReason(state.reason ?? '', ctx.language)) : '';
  const show = (state: State) => {
    saved = state.saved;
    const { signedIn } = state;
    account.show(state);
    signIn.hidden = signedIn;
    note = signedIn ? t.quota : '';
    say('');
  };

  async function start() {
    signIn.disabled = true;
    held.replaceChildren();
    say(t.waiting);
    try {
      const state = await signInWith<State>((method, args) => ctx.invoke(method, args), name, (url) => { window.open(url, '_blank'); }, { pause: (ms) => new Promise((done) => { ctx.timeout(done, ms); }) });
      show(state);
      const why = failure(state);
      if (why) problem(signIn, why);
      if (state.chosen && !state.editing) await ctx.saveConnection?.();
    } catch (error) {
      if (ctx.signal.aborted) return;
      say('');
      problem(signIn, t.failed(errText(error)));
    } finally {
      signIn.disabled = false;
    }
  }

  signIn.addEventListener('click', () => void (async () => {
    if (saved) { await start(); return; }
    ctx.memo.set('pending', Date.now());
    if (!(await ctx.saveConnection?.())) ctx.memo.set('pending', 0);
  })(), { signal: ctx.signal });
  signOut.addEventListener('click', () => void (async () => {
    signOut.disabled = true;
    try { show(await ctx.invoke<State>('signOut', [name])); } catch (error) { problem(signOut, errText(error)); } finally { signOut.disabled = false; }
  })(), { signal: ctx.signal });

  const read = () => ctx.invoke<State | null>('state', [name]).then((state) => {
    reading.ok();
    account.el.hidden = !state;
    if (!state) return;
    show(state);
    const why = failure(state);
    held.replaceChildren(...why ? [listProblem(doc, why)] : []);
    const pending = ctx.memo.get<number>('pending', 0);
    if (saved && Date.now() - pending < PENDING_MS) { ctx.memo.set('pending', 0); void start(); }
  }, (error: unknown) => { account.el.hidden = true; reading.failed(error); });
  void read();
}

const bundle: WebUiClientBundle = { panels: { chatgpt: { mount } } };
export default bundle;
