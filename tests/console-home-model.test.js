// @vitest-environment jsdom
/** The Start page's model card: which endpoint a pick would write, and the ChatGPT account it would use. */
import { afterEach, expect, it, vi } from 'vitest';
import { CHATGPT, VENDORS, chatgptEntry, editedEntry, vendorEntry, vendorName } from 'cortico-provider-coo/src/vendors.ts';
import { SIGN_IN_PANEL } from 'cortico-provider-coo/src/connect.ts';
import { homePage } from '../console/features/home/index.ts';
import { CHATGPT_TEXT } from '../console/features/chatgpt/index.ts';
import { S } from '../console/features/home/strings.ts';
import { LANGUAGE } from '../console/base/language.ts';
import { Lifecycle } from '../console/base/lifecycle.ts';
import { createConsoleUi } from '../console/base/ui/index.ts';

let life;
afterEach(() => { life?.dispose(); document.body.replaceChildren(); vi.unstubAllGlobals(); });

const kimi = VENDORS.find((v) => v.id === 'kimi');
const region = LANGUAGE === 'zh' ? 'cn' : 'intl';

/** The page over a Core with `entries`, `active` in use, every endpoint ready while `signedIn` holds for a ChatGPT one. */
async function mount(entries, active) {
  life = new Lifecycle((error) => { throw error; });
  let signedIn = true, waiting = false;
  const ready = (entry) => entry.secret ? true : signedIn;
  const reply = (path, body) => {
    const own = entries[active];
    if (path === '/api/webui/manifest') return { providers: [{ id: 'llm:coo' }] };
    if (path === '/api/status') return { modelConnection: { name: active, ready: ready(own), model: own.spec.model, module: own.kind, moduleTitle: 'Coo', baseUrl: own.baseUrl } };
    if (path === '/api/providers') return { providers: Object.entries(entries).map(([name, e]) => ({ name, module: e.kind, model: e.spec.model, baseUrl: e.baseUrl, readiness: { state: ready(e) ? 'ready' : 'runtime-unavailable' } })) };
    if (path.includes(`/panels/${SIGN_IN_PANEL}/`)) { if (path.endsWith('/signOut')) signedIn = false; if (path.endsWith('/signIn')) waiting = true; return { url: 'https://auth.example', phase: waiting ? 'waiting' : 'idle', signedIn, name: 'Ann', email: 'ann@example.com' }; }
    const name = path.match(/^\/api\/providers\/([^/]+)$/)?.[1];
    return name ? { name, entry: entries[name], revision: 'r' } : {};
  };
  vi.stubGlobal('open', vi.fn());
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(async (path, init) => new Response(JSON.stringify(reply(String(path), init?.body)), { status: 200, headers: { 'content-type': 'application/json' } })));
  const root = document.createElement('div'); document.body.append(root);
  const ui = createConsoleUi({ doc: document, overlayHost: document.body, signal: life.signal, memo: { get: (_k, fallback) => fallback, set() {} } });
  await homePage.mount({ ui, root, signal: life.signal, lifecycle: life, router: { navigate() {} } });
  const button = (label) => [...root.querySelectorAll('button')].find((b) => b.textContent === label);
  return { root, use: (name) => { active = name; }, key: root.querySelector('input[type=password]'), button, shown: (el) => !!el && !el.closest('[hidden]') };
}

it('keeps the saved key of its own endpoint, in use or not', async () => {
  const page = await mount({ kimi: vendorEntry(kimi, 'kimi-x', region), work: editedEntry(vendorEntry(VENDORS[0], 'm', region)) }, 'work');
  page.button(vendorName(kimi, LANGUAGE)).click();
  expect(page.key.placeholder).toBe(S.keepKey);
  expect(page.root.querySelector('.home-modelfield input').value).toBe('kimi-x');
});

it('asks for a key when the endpoint in use is the editor\'s', async () => {
  const page = await mount({ kimi1: editedEntry(vendorEntry(kimi, 'kimi-x', region)) }, 'kimi1');
  expect(page.key.placeholder).not.toBe(S.keepKey);
});

it('shows the ChatGPT account in use without the sign-in button, which comes back once signed out', async () => {
  const page = await mount({ ChatGPT: chatgptEntry() }, 'ChatGPT');
  expect(page.root.querySelector('.coo-account').textContent).toContain('ann@example.com');
  expect(page.shown(page.button(CHATGPT_TEXT.go))).toBe(false);
  page.button(CHATGPT_TEXT.signOut).click();
  await vi.waitFor(() => expect(page.shown(page.button(CHATGPT_TEXT.go))).toBe(true));
  expect(page.root.querySelector('.coo-account').textContent).toContain(CHATGPT_TEXT.signedOut);
  expect(page.shown(page.button(CHATGPT_TEXT.signOut))).toBe(false);
  expect(page.root.textContent).toContain(vendorName(CHATGPT, LANGUAGE));
});

it('shows an account signed in on an endpoint of the editor that is not in use', async () => {
  const page = await mount({ kimi: vendorEntry(kimi, 'kimi-x', region), plan: editedEntry(chatgptEntry()) }, 'kimi');
  page.button(vendorName(CHATGPT, LANGUAGE)).click();
  expect(page.root.querySelector('.coo-account').textContent).toContain('ann@example.com');
  expect(page.shown(page.button(CHATGPT_TEXT.go))).toBe(true);
});

it('reads the endpoints again when another one is made active elsewhere, as the guide does', async () => {
  const entries = { work: editedEntry(vendorEntry(VENDORS[0], 'm', region)) };
  const page = await mount(entries, 'work');
  entries.kimi = vendorEntry(kimi, 'kimi-x', region); page.use('kimi');
  const inUse = () => [...page.root.querySelectorAll('.home-vendor')].find((b) => b.textContent.includes('kimi-x'));
  await vi.waitFor(() => expect(inUse()).toBeTruthy(), 4000);
  inUse().click();
  expect(page.key.placeholder).toBe(S.keepKey);
});

it('frees the button when another service is picked during a sign-in', async () => {
  const page = await mount({ ChatGPT: chatgptEntry() }, 'ChatGPT');
  page.button(CHATGPT_TEXT.signOut).click();
  const go = page.button(CHATGPT_TEXT.go);
  await vi.waitFor(() => expect(page.shown(go)).toBe(true));
  go.click();
  await vi.waitFor(() => expect(window.open).toHaveBeenCalled());
  expect(go.disabled).toBe(true);
  page.button(vendorName(kimi, LANGUAGE)).click();
  await vi.waitFor(() => expect(go.disabled).toBe(false));
  expect(document.querySelector('.toast')).toBeNull();
});

it('reading the status again leaves the buttons where they are, and clears the key when another service is picked', async () => {
  const page = await mount({ kimi: vendorEntry(kimi, 'kimi-x', region) }, 'kimi');
  const other = page.button(vendorName(VENDORS.find((v) => v.id === 'deepseek'), LANGUAGE));
  other.focus();
  const reads = () => fetch.mock.calls.filter(([path]) => path === '/api/status').length, before = reads();
  await vi.waitFor(() => expect(reads()).toBeGreaterThan(before + 1), { timeout: 8000 });
  expect(document.activeElement).toBe(other);
  page.key.value = 'sk-kimi';
  other.click();
  expect(page.key.value).toBe('');
}, 10_000);
