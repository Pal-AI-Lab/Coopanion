// Switching figures: what the pet window (web/pet-app.js) and the dressing page (web/dress.js) load, show and say while one
// is on its way. Each page's own section runs around bodies the test finishes loading, or fails, itself.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import { createLoadNote } from '../packages/cortico-world-desktop-pet/web/load-note.js';

const read = (file) => readFileSync(new URL(`../packages/cortico-world-desktop-pet/web/${file}`, import.meta.url), 'utf8');
const between = (text, from, to) => {
  const a = text.indexOf(from), b = text.indexOf(to, a);
  if (a < 0 || b < 0) throw new Error(`section not found: ${from}`);
  return text.slice(a, b);
};
const pet = read('pet-app.js'), dress = read('dress.js');
const PACKS = ['coo', 'kero', 'whale'].map((id) => ({ id, name: { zh: id }, base: `/packs/${id}/`, vocab: [], intrinsicScale: 1 }));

/** `loadBody` as the test drives it: `loads` holds every load asked for, each with `done()`, `fail()` and whether it was cancelled. */
function loader() {
  const loads = [];
  const loadBody = (o) => new Promise((resolve, reject) => {
    const calls = [];
    const say = (name) => (...args) => { calls.push([name, ...args]); };
    const body = {
      pack: o.pack.id, calls, layout: { x: o.start.x, facing: 1, box: { h: 80 } }, words: null, needsWindows: false,
      set: say('set'), place: say('place'), setHalo() {}, setScheme: async (id) => { calls.push(['scheme', id]); },
    };
    const load = { figure: o.pack.id, o, body, cancelled: false, done: async () => { resolve(body); await settle(); }, fail: async () => { reject(new Error('broken')); await settle(); } };
    o.signal.addEventListener('abort', () => { load.cancelled = true; resolve(null); });
    loads.push(load);
  });
  return { loads, loadBody };
}
const settle = () => new Promise((r) => setImmediate(r));
const noteEl = () => new JSDOM('<div id="note" hidden></div>').window.document.getElementById('note');
const text = (key, { name }) => `${key} ${name}`;
const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

function petPage() {
  const { loads, loadBody } = loader(), sent = [], el = noteEl();
  const stage = { W: 1200, H: 800 };
  const page = new Function('deps', `
    const { loadBody, createLoadNote, $, t, send, fetch, stage, host, drawnScale } = deps;
    const nameIn = (n) => n?.zh, normalizeSkin = (s) => s ?? { figure: 'coo' }, innerWidth = stage.W, BASE_S = 1, SWAP_MS = 1, RESTYLE_MS = 1;
    const prefs = { scale: 1, roam: 'free', theme: 'dark' }, bodyState = {}, sfx = { play() {}, usePack() {} };
    const bounds = () => ({ H: stage.H }), swapOut = () => {}, swapIn = () => {}, restyle = () => {}, lightFor = () => {}, lowMotion = () => true;
    let body = null, words, shownPack, pressing = false, tabPack, tabS;
    const at = () => body?.layout ?? null, tabFit = () => 1;
    ${between(pet, 'const walkTargets = new Map();', "  } else if (kind === 'touch')")} } }
    ${between(pet, 'function endWalks()', '/** A walk to a default target')}
    ${between(pet, 'let skin = normalizeSkin(null), wanted', '/** Draws the body at `v`')}
    const toSize = () => {};
    return { pick(s) { skin = s; void applyFigure(s); return deps.settle(); }, walk: (id) => walkTargets.set(id, true), press: (on) => { pressing = on; }, get body() { return body; } };
  `)({
    loadBody, createLoadNote, $: (s) => (s === '#note' ? el : null), t: text, send: (m) => sent.push(m), settle, stage, host: {},
    fetch: async () => ({ json: async () => PACKS }), drawnScale: { value: 1, target: 1, jump() {} },
  });
  return { page, loads, sent, el, stage };
}

describe('switching the figure in the pet window', () => {
  it('keeps the figure on screen when the next one does not load, says so and tells the World', async () => {
    quiet();
    const { page, loads, sent, el } = petPage();
    await page.pick({ figure: 'coo' });
    await loads[0].done();
    await page.pick({ figure: 'kero' });
    await loads[1].fail();
    expect(page.body.pack).toBe('coo');
    expect(loads).toHaveLength(2);
    expect(sent.at(-1)).toMatchObject({ t: 'figure', id: 'kero', ok: false, kept: true });
    expect(el.textContent).toBe('figure.failed kero');
    // the World puts the old one back in the setting, which leaves the note; picking the figure again tries it again
    await page.pick({ figure: 'coo' });
    expect(el.hidden).toBe(false);
    await page.pick({ figure: 'kero' });
    expect(el.hidden).toBe(true);
    expect(loads).toHaveLength(3);
  });

  it('shows Coo when the first figure does not load, and when the one on screen breaks', async () => {
    quiet();
    const { page, loads, sent, el } = petPage();
    await page.pick({ figure: 'kero' });
    await loads[0].fail();
    expect(sent.at(-1)).not.toHaveProperty('kept');
    await loads[1].done();
    expect(page.body.pack).toBe('coo');
    expect(el.textContent).toBe('figure.failed kero');
    await page.pick({ figure: 'whale' });
    await loads[2].done();
    expect(el.hidden).toBe(true);
    loads[2].o.onError(new Error('late'));
    await settle();
    expect(loads[3].figure).toBe('coo');
    expect(el.textContent).toBe('figure.failed whale');
  });

  it('says that a figure takes long and still puts it on once it has loaded', async () => {
    const { page, loads, el } = petPage();
    await page.pick({ figure: 'kero' });
    loads[0].o.onSlow();
    expect(el.textContent).toBe('figure.slow kero');
    await loads[0].done();
    expect(page.body.pack).toBe('kero');
    expect(el.hidden).toBe(true);
  });

  it('cancels a figure when another is picked, and hears nothing more of it', async () => {
    quiet();
    const { page, loads, sent, el } = petPage();
    await page.pick({ figure: 'kero' });
    await page.pick({ figure: 'whale' });
    expect(loads.map((l) => l.cancelled)).toEqual([true, false]);
    await loads[1].done();
    expect(page.body.pack).toBe('whale');
    expect(sent.filter((m) => m.ok === false)).toEqual([]);
    expect(el.hidden).toBe(true);
  });

  it('brings a figure in as things are now: the window, the dress and the place of the one before it', async () => {
    const { page, loads, stage } = petPage();
    await page.pick({ figure: 'coo' });
    await loads[0].done();
    await page.pick({ figure: 'kero', scheme: 'plain' });
    stage.H = 600;
    page.body.layout.x = 77;
    await page.pick({ figure: 'kero', scheme: 'glasses' });
    await loads[1].done();
    const { calls } = loads[1].body;
    expect(calls.filter(([what]) => what === 'scheme')).toEqual([['scheme', 'glasses']]);
    expect(calls.findLast(([what]) => what === 'set')[1]).toMatchObject({ bounds: { H: 600 } });
    expect(calls.at(-1)).toEqual(['place', 77, 1, undefined]);
  });

  it('ends the walk of the figure that goes, and waits until it is let go of', async () => {
    const { page, loads, sent } = petPage();
    await page.pick({ figure: 'coo' });
    await loads[0].done();
    page.walk('w1');
    await page.pick({ figure: 'kero' });
    page.press(true);
    await loads[1].done();
    expect(page.body.pack).toBe('coo');
    page.press(false);
    await expect.poll(() => page.body.pack).toBe('kero');
    expect(sent).toContainEqual(expect.objectContaining({ t: 'interrupted', walkId: 'w1' }));
  });
});

function dressPage() {
  const { loads, loadBody } = loader(), el = noteEl();
  const draft = { now: { skin: { figure: 'coo' }, scale: 1 } };
  const page = new Function('deps', `
    const { loadBody, createLoadNote, $, t, packs, draft, SLOW_MS } = deps;
    const nameIn = (n) => n?.zh, bounds = () => ({}), fitFor = () => 1, refit = () => {}, restyle = () => {}, endCarry = () => {}, showPodium = () => {};
    const swapOut = () => {}, swapIn = () => {}, sfx = { play() {}, usePack() {} }, spot = {}, RESTING_FPS = 1, SWAP_MS = 1, RESTYLE_MS = 1;
    const onPodium = true, side = 100, adjusting = false, theme = 'dark', motionChoice = 'system', fitSize = 1;
    let body = null, shownLook = null, fitPack = null, haloAfter = 0;
    ${between(dress, '/** The body being loaded, `{ figure, stop }`', '/** Puts the note over the head of the body')}
    onDesktop = true;
    return {
      pick(figure) { draft.now = { skin: { figure }, scale: 1 }; void showFigure(); return deps.settle(); },
      wear(figure) { draft.now = { skin: { figure }, scale: 1 }; void showFigure(); holdFor(figure); return deps.settle(); },
      cameOut(m) { cameOut(m); return deps.settle(); }, get body() { return body; },
    };
  `)({ loadBody, createLoadNote, $: () => el, t: text, packs: PACKS, draft, settle, SLOW_MS: 20_000 });
  return { page, loads, el };
}
const running = (loads) => loads.filter((l) => !l.cancelled).map((l) => l.figure);

describe('loading the preview of the dressing page', () => {
  it('loads a figure picked at once, and one put on after the pet window has it', async () => {
    const { page, loads } = dressPage();
    await page.pick('kero');
    expect(running(loads)).toEqual(['kero']);
    await page.wear('kero');
    expect(running(loads)).toEqual([]);
    await page.cameOut({ id: 'kero', ok: true });
    expect(running(loads)).toEqual(['kero']);
  });

  it('previews another figure at once while the one put on is still loading in the pet window', async () => {
    const { page, loads } = dressPage();
    await page.wear('kero');
    await page.pick('whale');
    expect(running(loads)).toEqual(['whale']);
    await page.cameOut({ id: 'kero', ok: true });
    expect(running(loads)).toEqual(['whale']);
  });

  it('goes on by itself when the pet window takes long, and says so', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { page, loads, el } = dressPage();
    await page.wear('kero');
    vi.advanceTimersByTime(20_000);
    expect(running(loads)).toEqual(['kero']);
    expect(el.textContent).toBe('figure.slow kero');
    await loads.at(-1).done();
    expect(el.hidden).toBe(true);
  });

  it('keeps the figure shown when the one picked does not load, and says so; with none shown Coo comes', async () => {
    quiet();
    const { page, loads, el } = dressPage();
    await page.pick('kero');
    await loads[0].fail();
    await loads[1].done();
    expect(page.body.pack).toBe('coo');
    await page.pick('whale');
    await loads[2].fail();
    expect(page.body.pack).toBe('coo');
    expect(loads).toHaveLength(3);
    expect(el.textContent).toBe('figure.failed whale');
  });
});
