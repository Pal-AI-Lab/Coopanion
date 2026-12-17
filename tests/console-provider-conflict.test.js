// @vitest-environment jsdom
/** A connection's editor saving after its revision moved: it retries when only the key or account moved, and asks when the saved fields did. */
import { afterEach, expect, it, vi } from 'vitest';
import { mountDetail } from '../console/advanced/features/providers/detail.ts';
import { S } from '../console/advanced/features/providers/strings.ts';
import { createConsoleUi } from '../console/base/ui/index.ts';

const MODULE = {
  id: 'chatgpt', title: 'ChatGPT', description: '', defaultBaseUrl: 'https://api.openai.com/v1',
  reasoningTiers: [{ id: 'off', label: 'off', thinking: false }], effortSuggestions: [], serviceTiers: [],
  sections: [{ id: 'model', title: 'Model', builtin: 'connection-model', defaultOpen: true }],
  layout: [{ id: 'model', title: 'Model', items: [{ field: 'model' }] }],
};
const entry = (model) => ({ kind: 'chatgpt', baseUrl: 'https://api.openai.com/v1', multimodal: false, spec: { model, thinking: false } });

let life;
afterEach(() => { life?.abort(); document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** Mounts endpoint `a` as the page last read it, over a server that now holds `server`; returns what the saves sent. */
async function mount({ saved, draft, server }) {
  life = new AbortController();
  const sent = [];
  vi.stubGlobal('fetch', vi.fn(async (path, init) => {
    const json = (status, value) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
    if (path === '/api/providers/a') return json(200, { name: 'a', ...server });
    if (path === '/api/providers/a/save') {
      const body = JSON.parse(init.body);
      sent.push(body);
      return body.expectedRevision === server.revision ? json(200, { name: 'a', entry: body.entry, revision: 'r-next' }) : json(409, { error: 'changed elsewhere' });
    }
    if (path === '/api/provider-modules/config') return json(200, []);
    return json(404, {});
  }));
  const root = document.createElement('div');
  document.body.append(root);
  const ui = createConsoleUi({ doc: document, overlayHost: document.body, signal: life.signal, memo: { get: (_k, fallback) => fallback, set() {} } });
  const confirm = vi.spyOn(ui, 'confirm').mockResolvedValue(true);
  const onSaved = vi.fn(async () => {});
  await mountDetail({
    ctx: { ui, signal: life.signal, onError: (error) => { throw error; } }, root, modules: [MODULE], saved: { name: 'a', ...saved }, draft,
    changed() {}, onSaved, cancelled: async () => {}, deleted: async () => {}, duplicate: async () => {},
  });
  const save = () => [...root.querySelectorAll('button')].find((b) => b.textContent === S.save).click();
  return { sent, confirm, onSaved, save };
}

it('a kept draft whose saved fields did not change takes the new revision as it opens', async () => {
  const draft = { original: 'a', name: 'a', entry: entry('b'), revision: 'r-old', base: entry('a'), secretValue: '', raw: {} };
  const page = await mount({ saved: { entry: entry('a'), revision: 'r-now' }, draft, server: { entry: entry('a'), revision: 'r-now' } });
  page.save();
  await vi.waitFor(() => expect(page.onSaved).toHaveBeenCalled());
  expect(page.sent.map((body) => body.expectedRevision)).toEqual(['r-now']);
  expect(page.confirm).not.toHaveBeenCalled();
});

it('a save refused after only the key or account moved retries with the new revision', async () => {
  const page = await mount({ saved: { entry: entry('a'), revision: 'r-old' }, draft: null, server: { entry: entry('a'), revision: 'r-now' } });
  page.save();
  await vi.waitFor(() => expect(page.onSaved).toHaveBeenCalled());
  expect(page.sent.map((body) => body.expectedRevision)).toEqual(['r-old', 'r-now']);
  expect(page.confirm).not.toHaveBeenCalled();
});

it('asks before replacing fields saved elsewhere, also for a draft kept before drafts knew where they began, and leaves them on cancel', async () => {
  const old = { original: 'a', name: 'a', entry: entry('b'), revision: 'r-old', secretValue: '', raw: {} };
  const page = await mount({ saved: { entry: entry('c'), revision: 'r-now' }, draft: old, server: { entry: entry('c'), revision: 'r-now' } });
  page.save();
  await vi.waitFor(() => expect(page.onSaved).toHaveBeenCalled());
  expect(page.confirm).toHaveBeenCalledWith({ title: S.changedElsewhere, body: S.overwrite });
  expect(page.sent.map((body) => [body.expectedRevision, body.entry.spec.model])).toEqual([['r-old', 'b'], ['r-now', 'b']]);

  document.body.replaceChildren();
  const kept = await mount({ saved: { entry: entry('c'), revision: 'r-now' }, draft: old, server: { entry: entry('c'), revision: 'r-now' } });
  kept.confirm.mockResolvedValue(false);
  kept.save();
  await vi.waitFor(() => expect(kept.confirm).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 0));
  expect(kept.sent).toHaveLength(1);
  expect(kept.onSaved).not.toHaveBeenCalled();
});
