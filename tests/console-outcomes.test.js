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

it('says beside the button that a test passed, unless the caller says it', async () => {
  const at = document.createElement('button');
  const test = connectionTest(ui, document, life.signal);
  root.append(at, test.status);
  const passed = async () => ({ ok: true, ms: 12, why: null });
  await test.run(at, passed, { quiet: true });
  expect(said()).toBeNull();
  expect(test.status.textContent).toBe('');
  await test.run(at, passed);
  expect(test.status.textContent).toBe(COMMON.testOk(12));
});

it('clearing a stored part shows in the list, which is read again, and needs no message', async () => {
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
  await vi.waitFor(() => expect(view.el.textContent).toBe(text));
  expect(said()).toBeNull();
});

it('saving a colour scheme speaks up only when it fails', async () => {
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
  await vi.waitFor(() => expect(said()).toBeNull());
});

/** The scheme card over a studio whose saves the test settles, one by one. */
function schemes() {
  const saves = [];
  const studio = getThemeStudio({ doc: document, media: null, save: (state) => new Promise((resolve, reject) => { saves.push({ state: structuredClone(state), resolve, reject }); }) });
  root.append(schemesCard({ ui, root, signal: life.signal, lifecycle: { signal: life.signal, add() {}, own() {} } }, 'Colours'));
  for (const fold of root.querySelectorAll('details')) fold.open = true;
  const name = root.querySelector('input.mono');
  return {
    studio, saves, name,
    rename(value) { name.value = value; name.dispatchEvent(new Event('input')); },
    hex: () => root.querySelector('.theme-color-hex').textContent,
    /** Moves the first colour in its picker; returns what it became. */
    recolour() {
      root.querySelector('.theme-color').click();
      const slider = document.querySelector('.theme-picker [role="slider"]');
      slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      return root.querySelector('.theme-color-hex').textContent;
    },
  };
}

it('a new scheme name stays through light, dark and another scheme until it is saved or reset', () => {
  const { studio, name, rename } = schemes();
  studio.setMode('light');
  const { id } = studio.snapshot().scheme, old = name.value, other = studio.snapshot().schemes.find((s) => s.id !== id).id;
  rename('Mine');
  studio.setMode('dark'); expect(name.value).toBe('Mine');
  studio.select(other); expect(name.value).not.toBe('Mine');
  studio.select(id); expect(name.value).toBe('Mine');
  button(SCHEMES.resetPreview).click(); expect(name.value).toBe(old);
});

it('saving a built-in scheme as a new one takes the colours edited in light and in dark', () => {
  const { studio, recolour } = schemes();
  studio.setMode('light'); const before = root.querySelector('.theme-color-hex').textContent, light = recolour();
  expect(light).not.toBe(before);
  studio.setMode('dark'); const dark = recolour();
  button(SCHEMES.saveAsCustom).click();
  expect(root.querySelector('.theme-color-hex').textContent).toBe(dark);
  studio.setMode('light');
  expect(root.querySelector('.theme-color-hex').textContent).toBe(light);
});

it('colours that could not be saved go back to the light or dark they were made in', async () => {
  const { studio, saves, recolour, hex } = schemes();
  studio.setMode('light'); saves[0].resolve(); await Promise.resolve();
  const light = recolour();
  button(SCHEMES.saveAsCustom).click(); studio.setMode('dark');
  const dark = hex();
  await vi.waitFor(() => expect(saves).toHaveLength(2)); saves[1].reject(new Error('disk full'));
  await vi.waitFor(() => expect(saves).toHaveLength(3)); saves[2].reject(new Error('disk full'));
  await vi.waitFor(() => expect(said()?.text).toBe(SCHEMES.saveFailed('disk full')));
  studio.setMode('dark'); expect(hex()).toBe(dark);
  studio.setMode('light'); expect(hex()).toBe(light);
});
