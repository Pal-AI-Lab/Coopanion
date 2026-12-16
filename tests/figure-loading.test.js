import { afterEach, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import { loadBody } from '../packages/cortico-world-desktop-pet/web/body-host.js';

const WEB = new URL('../packages/cortico-world-desktop-pet/web/', import.meta.url);
const bounds = { W: 800, H: 400, floorY: 380, S: .42 };
const windows = [];
function page(path) {
  const win = new JSDOM('<div id="root"></div>', { url: 'http://127.0.0.1/' + path }).window;
  windows.push(win);
  vi.stubGlobal('document', win.document);
  vi.stubGlobal('addEventListener', win.addEventListener.bind(win));
  vi.stubGlobal('removeEventListener', win.removeEventListener.bind(win));
  return win;
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const win of windows.splice(0)) win.close();
});

it('announces the first draw only after both sequential textures have loaded', async () => {
  const parent = page('pet'), frame = page('figure-frame');
  const root = frame.document.getElementById('root');
  vi.stubGlobal('parent', parent);
  vi.stubGlobal('Image', frame.Image);
  const sources = vi.spyOn(frame.HTMLImageElement.prototype, 'src', 'set');
  const messages = [];
  parent.addEventListener('message', (e) => messages.push({ ...e.data, text: root.textContent }));
  await import(new URL('figure-frame.js', WEB).href);
  const data = { t: 'init', entry: new URL('./fixtures/figure-images.js', import.meta.url).href, export: 'createBody',
    base: 'http://127.0.0.1/packs/sample/', start: { x: 120 }, theme: 'dark', bounds };
  frame.dispatchEvent(new frame.MessageEvent('message', { source: parent, data }));
  for (let i = 0; i < 2; i++) {
    await expect.poll(() => sources.mock.contexts.length).toBe(i + 1);
    expect(messages.map((m) => m.t)).toEqual(['loaded']);
    sources.mock.contexts[i].dispatchEvent(new frame.Event('load'));
  }
  await expect.poll(() => messages.at(-1)).toMatchObject({ t: 'ready', text: 'drawn', layout: { x: 120 } });
});

it('discards a superseded frame without removing the active one or reporting a broken pack', async () => {
  const win = page('pet');
  const layer = win.document.getElementById('root');
  const options = { layer, bounds, start: {}, pack: { id: 'sample', intrinsicScale: 1, vocab: [] }, onError: (e) => { throw e; } };
  const active = loadBody(options);
  const first = layer.querySelector('iframe');
  expect(first.parentElement.style.visibility).toBe('hidden');
  win.dispatchEvent(new win.MessageEvent('message', {
    source: first.contentWindow, data: { t: 'ready', layout: { x: 120, box: { w: 60, h: 80 } } },
  }));
  const body = await active;
  expect(body.layout.x).toBe(120);
  expect(body.el.style.visibility).toBe('');
  const controller = new AbortController();
  const pending = loadBody({ ...options, signal: controller.signal });
  expect(layer.querySelectorAll('iframe')).toHaveLength(2);
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(layer.querySelector('iframe')).toBe(first);
  expect(layer.querySelectorAll('iframe')).toHaveLength(1);
  await expect(loadBody({ ...options, signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
  body.dispose();
  expect(layer.childElementCount).toBe(0);
});
