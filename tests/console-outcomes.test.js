// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
const { createConsoleUi } = await import('../console/base/ui/index.ts');
const { connectionTest } = await import('../console/base/ui/connection-test.ts');
const { S: COMMON } = await import('../console/base/ui/strings.ts');
const { createStorageView } = await import('../console/advanced/features/storage/view.ts');
const { S: STORAGE } = await import('../console/advanced/features/storage/strings.ts');
const { schemesCard } = await import('../console/features/schemes/index.ts');
const { S: SCHEMES } = await import('../console/features/schemes/strings.ts');
const { disposeThemeStudio, getThemeStudio } = await import('../console/base/theme/studio.ts');

let life, ui, root;
beforeEach(() => {
  life = new AbortController();
  root = document.createElement('main');
  document.body.replaceChildren(root);
  ui = createConsoleUi({ doc: document, overlayHost: document.body, signal: life.signal, memo: { get: (_k, fallback) => fallback, set() {} } });
  Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 600 });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 10, top: 10, right: 90, bottom: 40, width: 80, height: 30 });
});
afterEach(() => { life.abort(); disposeThemeStudio(); vi.restoreAllMocks(); });

/** What the popover says, with its tone; null while there is none. */
const said = () => {
  const box = document.querySelector('.extension-problem:not(.hidden)');
  return box && { text: box.querySelector('.extension-problem-text').textContent, ok: box.classList.contains('is-done') };
};
const button = (text) => [...document.querySelectorAll('button')].find((el) => el.textContent === text);

it('a test with nothing to show beside it says that it passed in a popover, and one without says it beside the button', async () => {
  const at = document.createElement('button');
  const test = connectionTest(ui, document, life.signal);
  root.append(at, test.status);
  const passed = async () => ({ ok: true, ms: 12, why: null });
  await test.run(at, passed, { done: 'Running now' });
  expect(said()).toEqual({ text: 'Running now', ok: true });
  expect(test.status.textContent).toBe('');
  await test.run(at, passed);
  expect(test.status.textContent).toBe(COMMON.testOk(12));
});

it('clearing a stored part says what came of it at that part once the list is read again', async () => {
  const part = { key: 'log', owner: 'core', label: 'Log', kind: 'disk', stat: '3' };
  vi.stubGlobal('fetch', async (url) => {
    const cleared = String(url).startsWith('/api/storage/clear');
    if (cleared) part.stat = '0';
    return new Response(JSON.stringify(cleared ? { result: 'Log emptied' } : { parts: [part] }));
  });
  const view = createStorageView({ ui, signal: life.signal });
  root.append(view.el);
  await view.load();
  const text = view.el.textContent.replace('3', '0');
  button(STORAGE.clear).click();
  await vi.waitFor(() => expect(document.querySelector('.modalcard')).not.toBeNull());
  [...document.querySelectorAll('.modalcard .btn')].at(-1).click();
  await vi.waitFor(() => expect(said()).toEqual({ text: 'Log emptied', ok: true }));
  expect(view.el.textContent).toBe(text);
});

it('saving a colour scheme says that it was saved only once it is, and otherwise only why not', async () => {
  let settle;
  getThemeStudio({ doc: document, save: () => new Promise((resolve, reject) => { settle = { resolve, reject }; }) });
  const lifecycle = { signal: life.signal, add() {}, own() {} };
  root.append(schemesCard({ ui, root, signal: life.signal, lifecycle }, 'Colours'));
  for (const fold of root.querySelectorAll('details')) fold.open = true;
  button(SCHEMES.copyAsNew).click();
  await Promise.resolve();
  expect(said()).toBeNull();
  settle.reject(new Error('disk full'));
  await vi.waitFor(() => expect(said()).toEqual({ text: SCHEMES.saveFailed('disk full'), ok: false }));
  button(SCHEMES.copyAsNew).click();
  settle.resolve();
  await vi.waitFor(() => expect(said()).toEqual({ text: SCHEMES.copied, ok: true }));
});
