// @vitest-environment jsdom
/** A ChatGPT plan in the connection editor: a type of its own to pick and to read, with its account and model alone, on Coo Pet Provider's module at the plan's base URL. */
import { afterEach, expect, it, vi } from 'vitest';
import { SIGN_IN_PANEL } from 'cortico-provider-coo/src/connect.ts';
import { CHATGPT, COO_MODULE, VENDORS, chatgptEntry, siteOf, vendorEntry, vendorName } from 'cortico-provider-coo/src/vendors.ts';
import { mountDetail } from '../console/advanced/features/providers/detail.ts';
import { S } from '../console/advanced/features/providers/strings.ts';
import { LANGUAGE } from '../console/base/language.ts';
import { createConsoleUi } from '../console/base/ui/index.ts';

const NAME = vendorName(CHATGPT, LANGUAGE);
/** The module as `/api/provider-modules` lists it, with one layout for every connection. */
const MODULE = {
  id: COO_MODULE, title: 'Coo Pet Provider', description: '', defaultBaseUrl: siteOf(VENDORS[0], 'cn').baseUrl,
  reasoningTiers: [{ id: 'off', label: 'off', thinking: false }], effortSuggestions: [], serviceTiers: [],
  sections: [{ id: SIGN_IN_PANEL, title: 'Account' }],
  layout: [
    { id: 'connection', title: 'Connection', items: [{ field: 'baseUrl' }, { option: 'protocol' }, { field: 'key' }, { panel: SIGN_IN_PANEL }] },
    { id: 'model', title: 'Model', items: [{ field: 'model' }, { field: 'reasoning' }, { field: 'multimodal' }] },
    { id: 'advanced', title: 'Advanced', items: [{ caption: 'Key' }, { field: 'secret' }] },
  ],
};

let life;
afterEach(() => { life?.abort(); document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function mount({ saved = null, draft = null }) {
  life = new AbortController();
  const panels = [];
  vi.stubGlobal('fetch', vi.fn(async (path) => {
    if (path !== '/api/provider-modules/config') throw new Error(`Unexpected request: ${path}`);
    return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  const root = document.createElement('div');
  document.body.append(root);
  const ui = createConsoleUi({ doc: document, overlayHost: document.body, signal: life.signal, memo: { get: (_k, fallback) => fallback, set() {} } });
  const consolePageHost = () => ({ load: async () => {}, unmount() {}, mountConnection: async (page, panel) => { panels.push([page, panel]); return { dispose() {} }; } });
  let editing = draft;
  await mountDetail({
    ctx: { ui, signal: life.signal, onError: (error) => { throw error; }, consolePageHost }, root, modules: [MODULE], saved, draft,
    changed(next) { editing = next; }, onSaved: async () => {}, cancelled: async () => {},
  });
  const labelled = (label) => root.querySelector(`[aria-label="${label}"]`);
  const groups = () => [...root.querySelectorAll('.connection-flow h3')].map((title) => title.textContent);
  return { root, panels, labelled, groups, editing: () => editing };
}
const ACCOUNT = [`llm:${COO_MODULE}`, SIGN_IN_PANEL];

it('a new connection picks ChatGPT as a type: its account stands where the module\'s other connections have an address and a key', async () => {
  const page = await mount({ draft: { original: null, name: '', entry: { kind: '', baseUrl: '' }, secretValue: '', raw: {} } });
  const type = page.labelled(S.module);
  expect([...type.options].slice(1).map((option) => option.textContent)).toEqual([MODULE.title, NAME]);

  type.value = [...type.options].find((option) => option.textContent === NAME).value;
  type.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(page.panels).toEqual([ACCOUNT]));
  const { kind, baseUrl } = chatgptEntry();
  expect(page.editing().entry).toMatchObject({ kind, baseUrl });
  expect(page.labelled(S.module).selectedOptions[0].textContent).toBe(NAME);
  expect(page.groups()).toEqual(['Connection', 'Model']);
  expect(page.labelled(S.url)).toBeNull();
  expect(page.labelled(S.key)).toBeNull();

  const again = page.labelled(S.module);
  again.value = MODULE.id;
  again.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(page.labelled(S.key)).not.toBeNull());
  expect(page.labelled(S.url).value).toBe(MODULE.defaultBaseUrl);
  expect(page.groups()).toEqual(['Connection', 'Model', 'Advanced']);
  expect(page.panels).toEqual([ACCOUNT]);
});

it('a saved ChatGPT connection reads ChatGPT as its type and mounts its account; one with a key reads the module and mounts none', async () => {
  const detail = (entry) => ({ name: 'a', entry, revision: 'r', secretConfigured: 'none', readiness: { state: 'ready' }, references: [], config: [], quotes: [] });
  const plan = await mount({ saved: detail(chatgptEntry()) });
  expect(plan.labelled(S.module).value).toBe(NAME);
  expect(plan.panels).toEqual([ACCOUNT]);

  document.body.replaceChildren();
  const keyed = await mount({ saved: detail(vendorEntry(VENDORS[0])) });
  expect(keyed.labelled(S.module).value).toBe(MODULE.title);
  expect(keyed.panels).toEqual([]);
});
