// @vitest-environment jsdom
/** A ChatGPT plan in the connection editor: a type of its own to pick and to read, on Coo Pet Provider's module at the plan's base URL. */
import { afterEach, expect, it, vi } from 'vitest';
import { SIGN_IN_PANEL } from 'cortico-provider-coo/src/connect.ts';
import { CHATGPT, COO_MODULE, VENDORS, chatgptEntry, siteOf, vendorEntry, vendorName } from 'cortico-provider-coo/src/vendors.ts';
import { mountDetail } from '../console/advanced/features/providers/detail.ts';
import { S } from '../console/advanced/features/providers/strings.ts';
import { CHATGPT_TEXT } from '../console/features/chatgpt/index.ts';
import { LANGUAGE } from '../console/base/language.ts';
import { createConsoleUi } from '../console/base/ui/index.ts';

const NAME = vendorName(CHATGPT, LANGUAGE);
/** The module as `/api/provider-modules` lists it: Cortico's blocks with the sign-in panel between them. */
const MODULE = {
  id: COO_MODULE, title: 'Coo Pet Provider', description: '', defaultBaseUrl: siteOf(VENDORS[0], 'cn').baseUrl,
  reasoningTiers: [{ id: 'off', label: 'off', thinking: false }], effortSuggestions: [], serviceTiers: [],
  sections: [
    { id: 'endpoint', title: 'Endpoint', builtin: 'connection-endpoint', defaultOpen: true },
    { id: 'model', title: 'Model', builtin: 'connection-model', defaultOpen: true },
    { id: SIGN_IN_PANEL, title: 'Account' },
  ],
};

let life;
afterEach(() => { life?.abort(); document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function mount({ saved = null, draft = null }) {
  life = new AbortController();
  const requested = [];
  vi.stubGlobal('fetch', vi.fn(async (path) => {
    requested.push(String(path));
    const json = (value) => new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } });
    if (path === '/api/provider-modules/config') return json([]);
    if (String(path).endsWith(`/panels/${SIGN_IN_PANEL}/state`)) return json({ signedIn: true, email: 'person@example.com', phase: 'idle', reason: null });
    throw new Error(`Unexpected request: ${path}`);
  }));
  const root = document.createElement('div');
  document.body.append(root);
  const ui = createConsoleUi({ doc: document, overlayHost: document.body, signal: life.signal, memo: { get: (_k, fallback) => fallback, set() {} } });
  let editing = draft;
  await mountDetail({
    ctx: { ui, signal: life.signal, onError: (error) => { throw error; } }, root, modules: [MODULE], saved, draft,
    changed(next) { editing = next; }, onSaved: async () => {}, cancelled: async () => {}, deleted: async () => {}, duplicate: async () => {},
  });
  const labelled = (label) => root.querySelector(`[aria-label="${label}"]`);
  return { root, requested, labelled, editing: () => editing };
}

it('a new connection picks ChatGPT as a type: it is signed in after saving and has no address or key, which the module\'s other connections have', async () => {
  const page = await mount({ draft: { original: null, name: '', entry: { kind: '', baseUrl: '' }, secretValue: '', raw: {} } });
  const type = page.labelled(S.module);
  expect([...type.options].map((option) => option.textContent)).toEqual(['—', MODULE.title, NAME]);

  type.value = [...type.options].find((option) => option.textContent === NAME).value;
  type.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(page.root.textContent).toContain(CHATGPT_TEXT.saveFirst));
  const { kind, baseUrl } = chatgptEntry();
  expect(page.editing().entry).toMatchObject({ kind, baseUrl });
  expect(page.labelled(S.module).selectedOptions[0].textContent).toBe(NAME);
  expect(page.labelled(S.url)).toBeNull();
  expect(page.labelled(S.key)).toBeNull();

  const again = page.labelled(S.module);
  again.value = MODULE.id;
  again.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(page.labelled(S.key)).not.toBeNull());
  expect(page.labelled(S.url).value).toBe(MODULE.defaultBaseUrl);
  expect(page.root.textContent).not.toContain(CHATGPT_TEXT.saveFirst);
});

it('a saved ChatGPT connection reads ChatGPT as its type, shows its account and cannot be copied; one with a key reads the module and can', async () => {
  const detail = (entry) => ({ name: 'a', entry, revision: 'r', secretConfigured: 'none', readiness: { state: 'ready' }, references: [], config: [], quotes: [] });
  const plan = await mount({ saved: detail(chatgptEntry()) });
  expect(plan.labelled(S.module).value).toBe(NAME);
  await vi.waitFor(() => expect(plan.root.textContent).toContain(CHATGPT_TEXT.signedIn('person@example.com')));
  expect(plan.requested).toContain(`/api/webui/providers/${encodeURIComponent(`llm:${COO_MODULE}`)}/panels/${SIGN_IN_PANEL}/state`);
  const buttons = (root) => [...root.querySelectorAll('button')].map((button) => button.textContent);
  expect(buttons(plan.root)).not.toContain(S.duplicate);

  document.body.replaceChildren();
  const keyed = await mount({ saved: detail(vendorEntry(VENDORS[0])) });
  expect(keyed.labelled(S.module).value).toBe(MODULE.title);
  expect(buttons(keyed.root)).toContain(S.duplicate);
  expect(keyed.requested.some((path) => path.includes(`/panels/${SIGN_IN_PANEL}/`))).toBe(false);
});
