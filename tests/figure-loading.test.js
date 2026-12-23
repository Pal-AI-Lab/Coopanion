// A figure being loaded: the page's side (web/body-host.js) and the sandbox (web/figure-frame.js) as they run, joined by
// their messages. jsdom loads no images, so the test ends each one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import { loadBody } from '../packages/cortico-world-desktop-pet/web/body-host.js';

const FRAME = new URL('../packages/cortico-world-desktop-pet/web/figure-frame.js', import.meta.url).href;
const PACK = { id: 'late', base: '/packs/late/', entry: 'figure.js', export: 'createBody', model: null, axes: [], presets: [], vocab: [], intrinsicScale: 1 };

let layer, frameRoot, images;
/** Starts loading the fixture pack; the frame's module is run anew. Messages between the two arrive as tasks of their own, as postMessage's do. */
async function load({ fixture = 'figure-late-images.js', ...options } = {}) {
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
  inner.postMessage = (data) => void setImmediate(() => sandbox.dispatchEvent(new sandbox.MessageEvent('message', { data: data.t === 'init' ? { ...data, entry: new URL(`./fixtures/${fixture}`, import.meta.url).href } : data, source: toFrame })));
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

  it('shows a body that is still loading textures when the time to load is up, and does not take its pack as broken', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { loaded, errors, el } = await load();
    await vi.waitFor(() => expect(images.length).toBe(1));
    vi.runOnlyPendingTimers();
    expect((await loaded).pack).toBe('late');
    expect(errors).toEqual([]);
    expect(el.style.opacity).toBe('');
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

describe('a figure that goes to another display', () => {
  const DISPLAYS = [
    { id: 'a', x0: 0, y0: 0, x1: 800, y1: 400, floorY: 380, current: true },
    { id: 'b', x0: 800, y0: 0, x1: 1800, y1: 600, floorY: 580, current: false },
  ];
  const move = async (needs) => {
    const asked = vi.fn(async () => { body.set({ bounds: { W: 1000, H: 600, floorY: 580, S: .42 } }); return { dx: -800, dy: 0, w: 1000, h: 600 }; });
    const { loaded } = await load({ fixture: 'figure-displays.js', pack: { ...PACK, needs }, onDisplay: asked });
    const body = await loaded;
    body.setDisplays(DISPLAYS);
    body.do('go');
    await expect.poll(() => frameRoot.dataset.moved).toBeDefined();
    return { body, asked };
  };

  it('is given the displays, is answered when the page has moved it, and counts as settled once drawn in its new place', async () => {
    const { body, asked } = await move(['displays']);
    expect(asked.mock.calls).toEqual([['b']]);
    expect(JSON.parse(frameRoot.dataset.moved)).toEqual({ dx: -800, dy: 0 });
    let settled = false;
    void body.settled().then(() => { settled = true; });
    // a frame the window does not draw leaves the old picture on the stage
    body.tick(1 / 60, false);
    await new Promise((done) => setTimeout(done, 20));
    expect(settled).toBe(false);
    body.tick(1 / 60, true);
    await expect.poll(() => settled).toBe(true);
    expect(frameRoot.dataset.drawnAt).toBe('40');
    expect(body.layout.x).toBe(40);
  });

  it('gets neither the displays nor a move when its manifest does not ask', async () => {
    const { asked } = await move([]);
    expect(asked).not.toHaveBeenCalled();
    expect(frameRoot.dataset.moved).toBe('null');
  });
});
