// A figure being loaded: the page's side (web/body-host.js) and the sandbox (web/figure-frame.js) as they run, joined by
// their messages. jsdom loads no images, so the test ends each one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import { loadBody } from '../packages/cortico-world-desktop-pet/web/body-host.js';

const FRAME = new URL('../packages/cortico-world-desktop-pet/web/figure-frame.js', import.meta.url).href;
const PACK = { id: 'late', base: '/packs/late/', entry: 'figure.js', export: 'createBody', model: null, axes: [], presets: [], vocab: [], intrinsicScale: 1 };

let layer, frameRoot, images;
/** Starts loading the fixture pack; the frame's module is run anew. Messages between the two arrive as tasks of their own, as postMessage's do. */
async function load(options = {}) {
  const stop = new AbortController();
  const errors = [];
  const settled = vi.fn();
  const loaded = loadBody({ layer, pack: PACK, signal: stop.signal, start: { x: 120 }, theme: 'dark', bounds: { W: 800, H: 400, floorY: 380, S: .42 }, onError: (e) => errors.push(e), ...options });
  void loaded.then(settled, settled);
  const el = layer.lastElementChild, inner = el.querySelector('iframe').contentWindow;
  const page = document.defaultView;
  const sandbox = new JSDOM('<div id="root"></div>', { url: 'http://127.0.0.1/figure-frame' }).window;
  frameRoot = sandbox.document.getElementById('root');
  const toFrame = { postMessage: (data) => void setImmediate(() => page.dispatchEvent(new page.MessageEvent('message', { data, source: inner }))) };
  inner.postMessage = (data) => void setImmediate(() => sandbox.dispatchEvent(new sandbox.MessageEvent('message', { data: data.t === 'init' ? { ...data, entry: new URL('./fixtures/figure-late-images.js', import.meta.url).href } : data, source: toFrame })));
  vi.stubGlobal('document', sandbox.document);
  vi.stubGlobal('addEventListener', sandbox.addEventListener.bind(sandbox));
  vi.stubGlobal('parent', toFrame);
  vi.stubGlobal('Image', class { constructor() { images.push(this); } });
  vi.resetModules();
  await import(FRAME);
  return { loaded, settled, stop, errors, el };
}

beforeEach(() => {
  images = [];
  const page = new JSDOM('<div id="layer"></div>', { url: 'http://127.0.0.1/pet' }).window;
  layer = page.document.getElementById('layer');
  vi.stubGlobal('document', page.document);
  vi.stubGlobal('location', page.location);
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
  vi.stubGlobal('removeEventListener', page.removeEventListener.bind(page));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('loading a figure', () => {
  it('shows a body whose textures load one after another once it has drawn with all of them', async () => {
    const { loaded, settled, el } = await load();
    for (const n of [1, 2]) {
      await expect.poll(() => images.length).toBe(n);
      expect(settled).not.toHaveBeenCalled();
      expect(el.style.opacity).toBe('0');
      images[n - 1].onload();
    }
    const body = await loaded;
    expect(frameRoot.dataset.drawnWith).toBe('2');
    expect(body.layout).toMatchObject({ x: 120, box: { w: 60, h: 80 } });
    expect(el.style.opacity).toBe('');
  });

  it('says once that a figure takes long, and still shows it only when its textures are there', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const onSlow = vi.fn();
    const { loaded, errors, el } = await load({ onSlow });
    await vi.waitFor(() => expect(images.length).toBe(1));
    vi.runOnlyPendingTimers();
    expect(onSlow).toHaveBeenCalledOnce();
    expect(el.style.opacity).toBe('0');
    images[0].onload();
    await vi.waitFor(() => expect(images.length).toBe(2));
    images[1].onload();
    expect((await loaded).pack).toBe('late');
    expect(errors).toEqual([]);
  });

  it('a cancelled load takes its frame away and gives no body', async () => {
    const { loaded, stop, errors } = await load();
    await expect.poll(() => images.length).toBe(1);
    stop.abort();
    expect(await loaded).toBeNull();
    expect(layer.childElementCount).toBe(0);
    expect(errors).toEqual([]);
  });
});
