/**
 * The box of a ChatGPT account: its picture, its name and address, and the button to sign out. The endpoint editor's
 * section shows it whole, the Start page small, the height of an input.
 */
import type { WebUi } from 'cortico/web/shared/client-panel.ts';
import type { SignInState } from '../connect.ts';
import './account.css';

/** The signed-out circle: a person's outline. */
const PERSON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5c1.2-3.4 4-5 7-5s5.8 1.6 7 5"/></svg>';

export interface AccountBox {
  el: HTMLElement;
  /** The name and address, whose place a line under them may share. */
  info: HTMLElement;
  signOut: HTMLButtonElement;
  /** Shows the account of `state`, or that none is signed in. */
  show(state: SignInState | null): void;
}

export function accountBox(ui: WebUi, text: { signedOut: string; signOut: string }, opts: { small?: boolean } = {}): AccountBox {
  const avatar = ui.h('span', 'coo-account-avatar');
  avatar.setAttribute('aria-hidden', 'true');
  const title = ui.h('span', 'coo-account-name'), email = ui.h('span', 'coo-account-email');
  const head = ui.h('div', 'coo-account-head');
  head.append(title, email);
  const info = ui.h('div', 'coo-account-info');
  info.append(head);
  const signOut = ui.button(text.signOut, { size: 'sm' });
  const el = ui.h('div', `coo-account${opts.small ? ' is-small' : ''}`);
  el.append(avatar, info, signOut);
  return {
    el, info, signOut,
    show(state) {
      const signedIn = !!state?.signedIn, address = state?.email ?? '';
      el.classList.toggle('signed-out', !signedIn);
      signOut.hidden = !signedIn;
      // the name, when the sign-in carried one, with the address beside it; else the address alone
      title.textContent = signedIn ? state.name ?? address : text.signedOut;
      email.textContent = signedIn && state.name ? address : '';
      head.title = [title.textContent, email.textContent].filter(Boolean).join('\u2003');
      avatar.replaceChildren();
      if (!signedIn) { avatar.innerHTML = PERSON; return; }
      const initial = ((state.name ?? address)[0] ?? '?').toUpperCase();
      avatar.append(initial);
      if (!state.picture) return;
      const picture = ui.h('img');
      picture.alt = '';
      picture.referrerPolicy = 'no-referrer';
      // a picture that does not load leaves the initial
      picture.addEventListener('error', () => avatar.replaceChildren(initial), { once: true });
      picture.src = state.picture;
      avatar.replaceChildren(picture);
    },
  };
}
