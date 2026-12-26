import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { PetServer } from '../packages/cortico-world-desktop-pet/src/server.ts';
import { createDraft } from '../packages/cortico-world-desktop-pet/web/dress-draft.js';
import { createFavourites } from '../packages/cortico-world-desktop-pet/web/dress-looks.js';
import { normalizeSkin } from '../packages/cortico-world-desktop-pet/web/coo/coo.js';
import { lookPicture } from '../packages/cortico-world-desktop-pet/web/looks.js';
import { t } from '../packages/cortico-world-desktop-pet/web/i18n.js';

const PKG = new URL('../packages/cortico-world-desktop-pet/', import.meta.url);
const look = (id, palette) => ({ id, name: id, skin: { figure: 'coo', palette } });
const cleanup = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });

describe('the picture of a look', () => {
  it('carries the look\'s own colours, its accessories\' included, for the light or dark it is drawn in', () => {
    const drawn = (raw, dark) => new JSDOM(lookPicture(raw, [], dark)).window.document.querySelector('svg').style;
    const plain = drawn({ figure: 'coo', palette: 'mint', head: 'cat' }, false);
    expect(plain.getPropertyValue('--c-head-main')).toBe('var(--skin-ink)');
    const coloured = { figure: 'coo', palette: 'mint', head: 'cat', colors: { head: { main: 'eye', acc: 'eye' } } };
    expect(drawn(coloured, false).getPropertyValue('--c-head-main')).toBe('var(--skin-eye)');
    expect(drawn(coloured, true).getPropertyValue('--skin-ink')).not.toBe(plain.getPropertyValue('--skin-ink'));
  });
});

/** The dressing page's favourites against a real pet server; `failReads` makes that many reads of the list fail. */
async function page(stored) {
  let kept = stored;
  const server = new PetServer({
    port: () => 0, webDir: fileURLToPath(new URL('web/', PKG)), snapshot: () => ({}),
    onPetMessage() {}, onAudio() {}, onPetConnect() {}, onPetDisconnect() {}, onSkin() {}, onPrefs() {},
    looks: () => kept, onLooks: (next) => { kept = next; },
  });
  cleanup.push(() => server.stop());
  await server.start();
  const dom = new JSDOM('<div id="panel"></div>', { url: `${server.origin}/dress` }), win = dom.window;
  const state = { failReads: 0 }, real = globalThis.fetch;
  globalThis.document = win.document;
  globalThis.localStorage = win.localStorage;
  globalThis.fetch = (path, options = {}) => {
    if (!options.method && path === '/api/looks' && state.failReads > 0) { state.failReads--; return Promise.resolve(new Response('', { status: 500 })); }
    return real(new URL(path, server.origin), { ...options, headers: { ...options.headers, origin: server.origin } });
  };
  cleanup.push(() => { globalThis.fetch = real; delete globalThis.document; delete globalThis.localStorage; win.close(); });
  const box = win.document.querySelector('#panel'), worn = [];
  const draft = createDraft({ skin: normalizeSkin({ figure: 'coo', palette: 'purple' }), scale: 1 }, () => {});
  let said = '';
  const favourites = createFavourites({
    box, scroller: box, packs: () => [], dark: () => true, draft: () => draft, nameLook: (skin) => skin.palette,
    say: (text) => { said = text; }, wear: (l) => { worn.push(l.id); draft.edit({ skin: normalizeSkin(l.skin), scale: l.scale ?? draft.now.scale, from: l.id }); draft.wore(draft.now); },
    resume: (l) => draft.edit({ from: undefined, ...l }), confirm: (_view, yes) => yes(), changed: () => box.replaceChildren(...favourites.view()),
  });
  return {
    state, draft, favourites, box, worn, stored: () => kept, notice: () => said,
    tiles: () => box.querySelectorAll('.look-tile').length,
    /** Clicks what `label` names on the favourite `id`. */
    click: (id, label) => box.querySelector(`[data-id="${id}"] [aria-label="${label}"]`).click(),
  };
}

describe('saved looks on the dressing page', () => {
  it('keeps the stored list when a save comes after a failed read', async () => {
    const stored = [look('a', 'mint'), look('b', 'fox')];
    const p = await page(stored);
    p.state.failReads = 2;
    await p.favourites.load();
    await p.favourites.add();
    expect(p.stored()).toBe(stored);
    expect(p.notice()).toBe(t('dress.notSaved'));
  });

  it('adds to the stored list when the save finds the list readable again', async () => {
    const p = await page([look('a', 'mint'), look('b', 'fox')]);
    p.state.failReads = 1;
    await p.favourites.load();
    await p.favourites.add();
    expect(p.stored().map((l) => l.id).slice(0, 2)).toEqual(['a', 'b']);
    expect(p.stored()).toHaveLength(3);
    expect(p.tiles()).toBe(3);
  });

  it('keeps the list it has when a later read fails', async () => {
    const p = await page([look('a', 'mint'), look('b', 'fox')]);
    await p.favourites.load();
    p.state.failReads = 1;
    await p.favourites.load();
    expect(p.tiles()).toBe(2);
    await p.favourites.add();
    expect(p.stored()).toHaveLength(3);
  });

  it('says there are none when the list reads as empty', async () => {
    const p = await page([]);
    await p.favourites.load();
    expect(p.box.textContent).toContain(t('looks.empty'));
  });

  it('puts a favourite on, updates it with the edited look, and takes it off the list', async () => {
    const p = await page([look('a', 'mint'), look('b', 'fox')]);
    await p.favourites.load();
    p.click('b', 'b');
    expect(p.worn).toEqual(['b']);
    p.draft.edit({ skin: normalizeSkin({ figure: 'coo', palette: 'mono' }), scale: 1.5 });
    expect(p.favourites.edited().id).toBe('b');
    await p.favourites.update();
    await expect.poll(() => p.stored()[1]).toMatchObject({ id: 'b', name: 'b', scale: 1.5, skin: { palette: 'mono' } });
    expect(p.stored()[0]).toMatchObject({ id: 'a', skin: { palette: 'mint' } });
    await expect.poll(() => p.favourites.saved()?.id).toBe('b');
    p.favourites.drop(p.favourites.saved());
    await expect.poll(() => p.stored().map((l) => l.id)).toEqual(['a']);
  });

  it('takes back the one of two alike that was put on', async () => {
    const p = await page([look('a', 'mint'), look('b', 'mint')]);
    await p.favourites.load();
    p.click('b', 'b');
    expect(p.favourites.saved().id).toBe('b');
  });

  it('renames with a double click on the name, without putting the look on', async () => {
    const p = await page([look('a', 'mint'), look('b', 'fox')]);
    await p.favourites.load();
    const name = p.box.querySelector('[data-id="b"] .tile-name'), win = name.ownerDocument.defaultView;
    for (const type of ['click', 'click', 'dblclick']) name.dispatchEvent(new win.MouseEvent(type, { bubbles: true }));
    const input = p.box.querySelector('.look-name');
    input.value = 'fox at night';
    input.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter' }));
    await expect.poll(() => p.stored()[1].name).toBe('fox at night');
    expect(p.worn).toEqual([]);
  });

  it('keeps a look that is no favourite in front of the row while a favourite is on, until it is one or another takes its place', async () => {
    const p = await page([look('a', 'mint'), look('b', 'fox')]);
    await p.favourites.load();
    const draw = () => p.box.replaceChildren(...p.favourites.view()), aside = () => p.box.querySelector('.is-stash .look');
    const mono = normalizeSkin({ figure: 'coo', palette: 'mono' });
    p.draft.edit({ skin: mono, scale: 1.5 });
    draw();
    p.click('a', 'a');
    draw();
    expect(p.box.querySelectorAll('.look-tile [title]')).toHaveLength(0);
    expect(aside().getAttribute('aria-pressed')).toBe('false');
    aside().click();
    expect(p.draft.now).toMatchObject({ scale: 1.5, skin: { palette: 'mono' } });
    expect(p.draft.dirty).toBe(true);
    expect(p.favourites.edited()).toBeNull();
    await p.favourites.add();
    expect(aside()).toBeNull();
    p.draft.edit({ skin: normalizeSkin({ figure: 'coo', palette: 'lemon' }) });
    draw();
    p.click('a', 'a');
    p.draft.edit({ skin: mono, scale: 1 });
    draw();
    p.click('a', 'a');
    draw();
    expect(p.box.querySelectorAll('.is-stash')).toHaveLength(1);
    expect(p.box.querySelectorAll('.is-stash button')).toHaveLength(1);
    aside().click();
    expect(p.draft.now).toMatchObject({ scale: 1, skin: { palette: 'mono' } });
  });
});
