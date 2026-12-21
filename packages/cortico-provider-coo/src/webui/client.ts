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
import type { WebUiClientBundle, WebUiPanelContext } from 'cortico/web/shared/client-panel.ts';
import type { SignInState } from '../connect.ts';
import { cooText, signInReason } from '../strings.ts';
import './style.css';

/** How long a sign-in asked for before a save waits for the saved editor's panel. */
const PENDING_MS = 30_000;
const POLL_MS = 1000;

type State = SignInState & { saved: boolean; editing: boolean; chosen?: string };

/** The signed-out circle: a person's outline. */
const PERSON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5c1.2-3.4 4-5 7-5s5.8 1.6 7 5"/></svg>';

function mount(ctx: WebUiPanelContext): void {
  const t = cooText(ctx.language).chatgpt;
  const { ui } = ctx;
  const name = ctx.scope.instance ?? '';
  let saved = false;

  // one frame for every state, the same size in each: a circle, two lines, one button
  const avatar = ui.h('span', 'coo-account-avatar');
  avatar.setAttribute('aria-hidden', 'true');
  const title = ui.h('span', 'coo-account-name');
  const email = ui.h('span', 'coo-account-email');
  const head = ui.h('div', 'coo-account-head');
  head.append(title, email);
  // signed in, what signing in means; signed out, the wait or the failure, else nothing
  const sub = ui.h('span', 'coo-account-sub');
  const info = ui.h('div', 'coo-account-info');
  info.append(head, sub);
  const signIn = ui.button(t.go, { variant: 'primary' });
  const signOut = ui.button(t.signOut, { size: 'sm' });
  const account = ui.h('div', 'coo-account');
  account.append(avatar, info, signIn, signOut);
  ctx.root.append(account);

  let note = '';
  const say = (text: string, kind: 'note' | 'busy' | 'bad' = 'busy') => {
    sub.textContent = text || note;
    sub.title = sub.textContent;
    sub.dataset.kind = text ? kind : 'note';
  };
  const show = (state: State) => {
    saved = state.saved;
    const address = state.email ?? '';
    const signedIn = state.signedIn;
    account.classList.toggle('signed-out', !signedIn);
    signIn.hidden = signedIn;
    signOut.hidden = !signedIn;
    // the name, when the sign-in carried one, with the address beside it; else the address alone
    title.textContent = signedIn ? state.name ?? address : t.signedOut;
    email.textContent = signedIn && state.name ? address : '';
    head.title = [title.textContent, email.textContent].filter(Boolean).join(' · ');
    avatar.replaceChildren();
    if (!signedIn) avatar.innerHTML = PERSON;
    else {
      const initial = ((state.name ?? address)[0] ?? '?').toUpperCase();
      avatar.append(initial);
      if (state.picture) {
        const picture = ui.h('img') as HTMLImageElement;
        picture.alt = '';
        picture.referrerPolicy = 'no-referrer';
        // a picture that does not load leaves the initial
        picture.addEventListener('error', () => avatar.replaceChildren(initial), { once: true });
        picture.src = state.picture;
        avatar.replaceChildren(picture);
      }
    }
    note = signedIn ? t.quota : '';
    const failure = state.saved && !signedIn && state.phase === 'failed';
    say(failure ? t.failed(signInReason(state.reason ?? '', ctx.language)) : '', 'bad');
  };
  const failed = (error: unknown) => say(t.failed(error instanceof Error ? error.message : String(error)), 'bad');

  async function start() {
    signIn.disabled = true;
    say(t.waiting);
    try {
      const { url } = await ctx.invoke<{ url: string }>('signIn', [name]);
      window.open(url, '_blank');
      let state: State;
      do {
        await new Promise<void>((done) => ctx.timeout(done, POLL_MS));
        state = await ctx.invoke<State>('state', [name]);
      } while (state.phase === 'waiting');
      show(state);
      if (state.chosen && !state.editing) await ctx.saveConnection?.();
    } catch (error) {
      if (!ctx.signal.aborted) failed(error);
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
    try { show(await ctx.invoke<State>('signOut', [name])); } catch (error) { failed(error); } finally { signOut.disabled = false; }
  })(), { signal: ctx.signal });

  void ctx.invoke<State | null>('state', [name]).then((state) => {
    if (!state) { account.remove(); return; }
    show(state);
    const pending = ctx.memo.get<number>('pending', 0);
    if (saved && Date.now() - pending < PENDING_MS) { ctx.memo.set('pending', 0); void start(); }
  }, failed);
}

const bundle: WebUiClientBundle = { panels: { chatgpt: { mount } } };
export default bundle;
