// @vitest-environment jsdom
/** The ChatGPT account panel of Coo Pet Provider (`packages/cortico-provider-coo/src/webui/client.ts`) mounted on the settings window's own UI kit. */
import { afterEach, expect, it, vi } from 'vitest';
import bundle from '../packages/cortico-provider-coo/src/webui/client.ts';
import { cooText, signInReason } from '../packages/cortico-provider-coo/src/strings.ts';
import { createConsoleUi } from '../console/base/ui/index.ts';

const t = cooText('en').chatgpt;
let life;
afterEach(() => { life?.abort(); document.body.replaceChildren(); vi.restoreAllMocks(); });

/** Mounts the panel for endpoint `a`; `invoke` answers the module's methods, `memo` lives across mounts. */
function mount(invoke, memo, saveConnection) {
  life = new AbortController();
  const root = document.createElement('div');
  document.body.append(root);
  const ui = createConsoleUi({ doc: document, overlayHost: document.body, signal: life.signal, memo: { get: (_k, fallback) => fallback, set() {} } });
  const ctx = {
    ui, root, language: 'en', signal: life.signal, scope: { instance: 'a' },
    memo: { get: (key, fallback) => memo.has(key) ? memo.get(key) : fallback, set: (key, value) => { memo.set(key, value); } },
    invoke: async (method) => invoke(method),
    timeout: (fn) => { queueMicrotask(fn); return { dispose() {} }; },
    saveConnection,
  };
  void bundle.panels.chatgpt.mount(ctx);
  const button = (label) => [...root.querySelectorAll('button')].find((b) => b.textContent === label);
  /** The account the panel shows signed in, or null while it offers the sign-in. */
  const account = () => root.querySelector('.coo-account').classList.contains('signed-out') ? null : root.querySelector('.coo-account-name').textContent;
  return { root, button, account, line: () => root.querySelector('.coo-account-sub').textContent };
}

it('shows a failure Core still holds from an earlier sign-in in a card above the account, and once signed in the account instead of the button', async () => {
  const failed = mount(() => ({ saved: true, editing: false, signedIn: false, email: null, phase: 'failed', reason: 'access_denied' }), new Map());
  await vi.waitFor(() => expect(failed.root.querySelector('.extension-list-problem')?.textContent).toBe(t.failed(signInReason('access_denied', 'en'))));
  expect(failed.account()).toBeNull();
  expect(failed.root.querySelector('.coo-account-name').textContent).toBe(t.signedOut);
  expect(failed.button(t.signOut).hidden).toBe(true);
  document.body.replaceChildren();
  const signed = mount(() => ({ saved: true, editing: true, signedIn: true, email: 'p@example.test', phase: 'done' }), new Map());
  await vi.waitFor(() => expect(signed.account()).toBe('p@example.test'));
  // signed in, signing out replaces the sign-in button, and the note says what signing in means
  expect(signed.button(t.go).hidden).toBe(true);
  expect(signed.button(t.signOut).hidden).toBe(false);
  expect(signed.line()).toBe(t.quota);
  expect(signed.root.querySelector('.coo-account-avatar').textContent).toBe('P');
});

it('a sign-in that fails says why in the problem popover or its toast, and not in the account; an unreadable account offers to read it again', async () => {
  vi.spyOn(window, 'open').mockReturnValue(null);
  const idle = { saved: true, editing: false, signedIn: false, email: null, phase: 'idle' };
  const panel = mount((method) => { if (method === 'signIn') throw new Error('port in use'); return idle; }, new Map());
  await vi.waitFor(() => expect(panel.account()).toBeNull());
  panel.button(t.go).click();
  await vi.waitFor(() => expect(document.body.textContent).toContain(t.failed('port in use')));
  expect(panel.root.textContent).not.toContain('port in use');

  document.body.replaceChildren();
  let broken = true;
  const unread = mount(() => { if (broken) throw new Error('no reply'); return idle; }, new Map());
  const card = () => unread.root.querySelector('.extension-list-problem');
  await vi.waitFor(() => expect(card()?.textContent).toContain('no reply'));
  expect(unread.root.querySelector('.coo-account').hidden).toBe(true);
  broken = false;
  card().querySelector('button').click();
  await vi.waitFor(() => expect(card()).toBeNull());
  expect(unread.root.querySelector('.coo-account').hidden).toBe(false);
});

it('saves a draft first, and the panel of the saved editor starts the sign-in', async () => {
  const memo = new Map();
  const save = vi.fn(async () => true);
  const draft = mount((method) => method === 'state' ? { saved: false, editing: true, signedIn: false, email: null, phase: 'idle' } : null, memo, save);
  await vi.waitFor(() => expect(draft.line()).toBe(''));
  draft.button(t.go).click();
  await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(memo.get('pending')).toEqual(expect.any(Number));

  // the saved editor mounts the panel again; the sign-in finishes and gives the endpoint a model
  document.body.replaceChildren();
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  let polls = 0;
  const saveAgain = vi.fn(async () => true);
  const saved = mount((method) => {
    if (method === 'signIn') return { url: 'https://auth.test/authorize' };
    if (polls++ < 2) return { saved: true, editing: false, signedIn: false, email: null, phase: polls === 1 ? 'idle' : 'waiting' };
    return { saved: true, editing: false, signedIn: true, email: 'p@example.test', phase: 'done', chosen: 'm1' };
  }, memo, saveAgain);
  await vi.waitFor(() => expect(saved.account()).toBe('p@example.test'));
  expect(open).toHaveBeenCalledWith('https://auth.test/authorize', '_blank');
  expect(memo.get('pending')).toBe(0);
  expect(saveAgain).toHaveBeenCalledOnce();
});

it('a sign-in on a form with other unsaved changes leaves the chosen model in the form unsaved', async () => {
  vi.spyOn(window, 'open').mockReturnValue(null);
  const save = vi.fn(async () => true);
  let polls = 0;
  const panel = mount((method) => {
    if (method === 'signIn') return { url: 'https://auth.test/authorize' };
    return polls++ < 1 ? { saved: true, editing: true, signedIn: false, email: null, phase: 'idle' }
      : { saved: true, editing: true, signedIn: true, email: 'p@example.test', phase: 'done', chosen: 'm1' };
  }, new Map(), save);
  await vi.waitFor(() => expect(polls).toBe(1));
  panel.button(t.go).click();
  await vi.waitFor(() => expect(panel.account()).toBe('p@example.test'));
  expect(save).not.toHaveBeenCalled();
});

it('shows the name over the address and the picture when the sign-in carried them, and the initial when the picture fails', async () => {
  const panel = mount(() => ({ saved: true, editing: false, signedIn: true, email: 'p@example.test', name: 'Pat Example', picture: 'https://pictures.example/p.png', phase: 'idle' }), new Map());
  await vi.waitFor(() => expect(panel.account()).toBe('Pat Example'));
  expect(panel.root.querySelector('.coo-account-email').textContent).toBe('p@example.test');
  expect(panel.line()).toBe(t.quota);
  const img = panel.root.querySelector('.coo-account-avatar img');
  expect(img.getAttribute('src')).toBe('https://pictures.example/p.png');
  img.dispatchEvent(new Event('error'));
  expect(panel.root.querySelector('.coo-account-avatar').textContent).toBe('P');
});

it('signed out shows no note, only the wait or a failure', async () => {
  const panel = mount(() => ({ saved: true, editing: false, signedIn: false, email: 'p@example.test', phase: 'idle' }), new Map());
  await vi.waitFor(() => expect(panel.root.querySelector('.coo-account-name').textContent).toBe(t.signedOut));
  expect(panel.line()).toBe('');
  expect(panel.root.querySelector('.coo-account-avatar svg')).not.toBeNull();
});
