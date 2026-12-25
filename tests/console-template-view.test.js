// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { EditorView } from '@codemirror/view';
import { createTemplateView } from '../console/advanced/features/prompts/template-view.ts';
import { S } from '../console/advanced/features/prompts/strings.ts';
import { S as COMMON } from '../console/base/ui/strings.ts';
import { createConsoleUi } from '../console/base/ui/index.ts';
import { Lifecycle } from '../console/base/lifecycle.ts';

let life, docs, posts, view, guard, ui;
beforeEach(async () => {
  document.body.replaceChildren(); posts = [];
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
  vi.stubGlobal('matchMedia', (media) => ({ media, matches: true, addEventListener() {}, removeEventListener() {} }));
  Range.prototype.getClientRects = () => []; Range.prototype.getBoundingClientRect = () => new DOMRect();
  docs = [{ key: 'w.a', title: 'A', content: 'text a', revision: '1', origin: 'deployment' }, { key: 'w.b', title: 'B', content: 'text b', revision: '1', origin: 'deployment' }];
  vi.stubGlobal('fetch', async (path, init) => {
    const json = (v, s = 200) => new Response(JSON.stringify(v), { status: s });
    const body = init?.body ? JSON.parse(init.body) : null;
    if (init.method === 'GET') return json({ prompts: docs });
    const doc = docs.find((d) => d.key === body?.key);
    if (path.endsWith('/reset')) { Object.assign(doc, { content: 'own ' + doc.key, revision: 'd', origin: 'module' }); return json({ result: 'x' }); }
    if (path === '/api/session/reload-prefix') return json({ ok: true });
    posts.push(body);
    if (body.baseRevision !== doc.revision) return json({ error: 'conflict' }, 409);
    Object.assign(doc, { content: body.content, revision: doc.revision + '+' });
    return json({ revision: doc.revision });
  });
  life = new Lifecycle((e) => { throw e; });
  ui = createConsoleUi({ doc: document, overlayHost: document.body, signal: life.signal, memo: { get: (_, f) => f, set() {} } });
  view = createTemplateView({ ui, lifecycle: life, signal: life.signal, addLeaveGuard: (f) => { guard = f; return { dispose() {} }; }, onError() {}, keys: ['w.a', 'w.b'], capabilities: { sessionControl: true } });
  document.body.append(view.el); await view.load();
});
afterEach(() => { life.dispose(); vi.unstubAllGlobals(); });
const card = (i) => view.el.querySelectorAll('.template-edit')[i];
const text = (i) => card(i).querySelector('.cm-content').textContent;
const type = (i, insert) => EditorView.findFromDOM(card(i).querySelector('.cm-editor')).dispatch({ changes: { from: 0, insert }, userEvent: 'input.type' });
const press = (i, name) => card(i).querySelector(`button[aria-label="${name}"]`).click();

it('restoring one template keeps the edits in the other, and says the conversation has not taken it yet', async () => {
  vi.spyOn(ui, 'confirm').mockResolvedValue(true);
  type(1, 'MINE ');
  press(0, S.resetToWorld);
  await vi.waitFor(() => expect(text(0)).toBe('own w.a'));
  expect(text(1)).toBe('MINE text b');
  expect(guard()).toContain('B');
  expect(card(0).querySelector('.prompt-status').textContent).toBe(S.pendingApply);
});

it('a template changed elsewhere is saved over only after asking', async () => {
  const confirm = vi.spyOn(ui, 'confirm').mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  docs = docs.map((d) => ({ ...d })); docs[0].revision = '2';
  type(0, 'MINE ');
  press(0, COMMON.save);
  await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  await vi.waitFor(() => expect(card(0).querySelector(`button[aria-label="${COMMON.save}"]`).disabled).toBe(false));
  expect(docs[0].content).toBe('text a'); expect(guard()).toContain('A');
  press(0, COMMON.save);
  await vi.waitFor(() => expect(docs[0].content).toBe('MINE text a'));
  expect(posts.map((p) => p.baseRevision)).toEqual(['1', '1', '2']);
  await vi.waitFor(() => expect(guard()).toBeNull());
});

it('applying the prompt takes every saved template, so none still says it waits', async () => {
  type(0, 'ONE '); press(0, COMMON.save); type(1, 'TWO '); press(1, COMMON.save);
  const says = () => [0, 1].map((i) => card(i).querySelector('.prompt-status').textContent);
  await vi.waitFor(() => expect(says()).toEqual([S.pendingApply, S.pendingApply]));
  [...card(0).querySelectorAll('button')].find((b) => b.textContent === S.reloadSession).click();
  await vi.waitFor(() => expect(says()).toEqual([S.loadedFromDeployment, S.loadedFromDeployment]));
});

it('a template with Windows line ends is unchanged once its edit is undone', async () => {
  docs[0].content = 'one\r\ntwo'; await view.load();
  type(0, 'X'); expect(guard()).toContain('A');
  press(0, S.undo);
  expect(guard()).toBeNull();
});
