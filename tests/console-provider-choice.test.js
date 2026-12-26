// @vitest-environment jsdom
/** A module's own choice the person never set shows the module's default for the address, and follows the address until it is set. */
import { afterEach, expect, it, vi } from 'vitest';
import { mountDetail } from '../console/advanced/features/providers/detail.ts';
import { S } from '../console/advanced/features/providers/strings.ts';
import { createConsoleUi } from '../console/base/ui/index.ts';

const MODULE = {
  id: 'coo', title: 'Coo', description: '', defaultBaseUrl: 'https://api.example.com',
  reasoningTiers: [{ id: 'off', label: 'off', thinking: false }], effortSuggestions: [], serviceTiers: [], sections: [],
  layout: [{ id: 'link', title: 'Link', items: [{ field: 'baseUrl' }, { option: 'protocol' }] }],
};
/** The module's rule: an Anthropic address speaks its protocol, any other responses. */
let withDefault = true;
const protocolGroup = (entry) => [{ id: 'llm.coo.a', owner: 'provider:coo', schema: { properties: {
  'providers.a.options.protocol': { type: 'string', title: 'Protocol', enum: ['responses', 'chat', 'anthropic'], ...withDefault ? { default: entry.baseUrl.includes('anthropic') ? 'anthropic' : 'responses' } : {} },
} } }];

let life;
afterEach(() => { withDefault = true; life?.abort(); document.body.replaceChildren(); vi.unstubAllGlobals(); vi.useRealTimers(); });

async function mount(options) {
  life = new AbortController();
  vi.stubGlobal('fetch', vi.fn(async (path, init) => {
    const json = (value) => new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } });
    if (path === '/api/provider-modules/config') return json(protocolGroup(JSON.parse(init.body).entry));
    return new Response('{}', { status: 404 });
  }));
  const root = document.createElement('div');
  document.body.append(root);
  const ui = createConsoleUi({ doc: document, overlayHost: document.body, signal: life.signal, memo: { get: (_k, fallback) => fallback, set() {} } });
  const changed = vi.fn();
  await mountDetail({
    ctx: { ui, signal: life.signal, onError: (error) => { throw error; } }, root, modules: [MODULE], draft: null, changed, onSaved: async () => {}, cancelled: async () => {},
    saved: { name: 'a', entry: { kind: 'coo', baseUrl: 'https://api.example.com', spec: { model: 'm', thinking: false }, ...options }, revision: 'r', references: [], secretConfigured: 'none', readiness: { state: 'ready' } },
  });
  const select = root.querySelector('select[aria-label="Protocol"]');
  const address = root.querySelector(`input[aria-label="${S.url}"]`);
  // the default is read again a moment after the address changes
  const type = async (value, reads = 1) => {
    const before = fetch.mock.calls.length;
    address.value = value; address.dispatchEvent(new Event('input'));
    await new Promise((resolve) => setTimeout(resolve, 400));
    await vi.waitFor(() => expect(fetch.mock.calls.length).toBe(before + reads));
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return { select, type, changed };
}

it('shows the default the address picks, with no automatic choice, and follows the address while unset', async () => {
  const page = await mount({});
  expect([...page.select.options].map((option) => option.value)).toEqual(['responses', 'chat', 'anthropic']);
  expect(page.select.value).toBe('responses');
  await page.type('https://api.anthropic.com');
  expect(page.select.value).toBe('anthropic');
  // what is shown is not written: the entry still has no protocol of its own
  expect(page.changed.mock.calls.at(-1)[0].entry.options?.protocol).toBeUndefined();
});

it('keeps a protocol the endpoint has set whatever the address', async () => {
  const page = await mount({ options: { protocol: 'chat' } });
  expect(page.select.value).toBe('chat');
  // nothing unset, so nothing is read again
  await page.type('https://api.anthropic.com', 0);
  expect(page.select.value).toBe('chat');
});

it('keeps an empty entry for a choice whose module states no default, so an unset one is not shown as the first value', async () => {
  withDefault = false;
  const page = await mount({});
  expect([...page.select.options].map((option) => option.value)).toEqual(['', 'responses', 'chat', 'anthropic']);
  expect(page.select.value).toBe('');
});
