// @vitest-environment jsdom
/** A stored key goes only to the origin it was saved for: an address elsewhere asks for the key again, or for leave to use the saved one. */
import { afterEach, expect, it, vi } from 'vitest';
import { mountDetail } from '../console/advanced/features/providers/detail.ts';
import { S } from '../console/advanced/features/providers/strings.ts';
import { createConsoleUi } from '../console/base/ui/index.ts';

const MODULE = {
  id: 'coo', title: 'Coo', description: '', defaultBaseUrl: 'https://api.example.com',
  reasoningTiers: [{ id: 'off', label: 'off', thinking: false }], effortSuggestions: [], serviceTiers: [], sections: [],
  layout: [{ id: 'link', title: 'Link', items: [{ field: 'baseUrl' }, { field: 'key' }] }],
};

let life;
afterEach(() => { life?.abort(); document.body.replaceChildren(); vi.unstubAllGlobals(); });

it('asks once the address leaves the key’s origin, sends moveSecret only when ticked, and forgets the tick when the origin changes again', async () => {
  life = new AbortController();
  const sent = [];
  const saved = { name: 'a', entry: { kind: 'coo', baseUrl: 'https://api.example.com/v1', spec: { model: 'm', thinking: false } }, revision: 'r', references: [], secretConfigured: 'file', readiness: { state: 'ready' } };
  vi.stubGlobal('fetch', vi.fn(async (path, init) => {
    if (/\/(save|test)$/.test(path)) sent.push({ path, body: JSON.parse(init.body) });
    const value = path.endsWith('/save') ? saved : path.endsWith('/test') ? { ok: true, elapsedMs: 1 } : [];
    return new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  const root = document.createElement('div');
  document.body.append(root);
  const ui = createConsoleUi({ doc: document, overlayHost: document.body, signal: life.signal, memo: { get: (_k, fallback) => fallback, set() {} } });
  await mountDetail({
    ctx: { ui, signal: life.signal, onError: (error) => { throw error; } }, root, modules: [MODULE], draft: null, saved,
    changed: () => {}, onSaved: async () => {}, cancelled: async () => {},
  });
  const field = (label) => root.querySelector(`input[aria-label="${label}"]`);
  const type = (label, value) => { field(label).value = value; field(label).dispatchEvent(new Event('input')); };
  const press = async (label) => {
    [...root.querySelectorAll('button')].find((button) => button.textContent.includes(label)).click();
    await new Promise((resolve) => setTimeout(resolve, 20));
  };
  const ask = root.querySelector('.connection-key-moved');
  const keep = ask.querySelector('input');

  type(S.url, 'https://api.example.com/v2');
  expect(ask.hidden).toBe(true);
  type(S.url, 'https://other.example.com');
  expect(ask.hidden).toBe(false);
  await press(S.test);
  expect(sent).toEqual([]);
  expect(field(S.key).getAttribute('aria-invalid')).toBe('true');

  keep.checked = true;
  keep.dispatchEvent(new Event('change'));
  await press(S.test);
  expect(sent.at(-1).body).toMatchObject({ entry: { baseUrl: 'https://other.example.com' }, moveSecret: true });

  type(S.url, 'https://third.example.com');
  expect(keep.checked).toBe(false);
  type(S.key, 'typed');
  expect(ask.hidden).toBe(true);
  await press(S.test);
  expect(sent.at(-1).body).toMatchObject({ secretValue: 'typed' });
  expect(sent.at(-1).body).not.toHaveProperty('moveSecret');
});
