import { afterEach, describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { createDraft } from '../packages/cortico-world-desktop-pet/web/dress-draft.js';
import { NOTHING, picksOf, randomSkin, slotsOf, wearPack } from '../packages/cortico-world-desktop-pet/web/picks.js';
import { hslToHsv, hsvToHsl, hsvToRgb, parseHex, rgbToHsv } from '../packages/cortico-world-desktop-pet/web/colour.js';
import { colourPicker } from '../packages/cortico-world-desktop-pet/web/colour-picker.js';
import { cooFigure, headTop, mini, normalizeSkin, skinVars, wear } from '../packages/cortico-world-desktop-pet/web/coo/coo.js';

const coo = (palette) => normalizeSkin({ figure: 'coo', palette });
const names = (...ids) => ids.map((id) => ({ id, name: { zh: id } }));
const PACK = {
  id: 'p', presets: [{ id: 'night', pick: { outfit: 'coat', hat: 'cap' } }],
  axes: [{ id: 'outfit', options: names('dress', 'coat') }, { id: 'hat', options: names(NOTHING, 'cap', 'bow') }],
};

describe('the look being put together', () => {
  it('undoes edit by edit, a drag as one, and an edit after undoing drops what was undone', () => {
    const d = createDraft({ skin: coo('mint'), scale: 1 }, () => {});
    d.edit({ skin: coo('fox') });
    d.edit({ scale: 1.1 }, 'size'); d.edit({ scale: 1.2 }, 'size'); d.edit({ scale: 1.3 }, 'size');
    d.undo();
    expect(d.now).toMatchObject({ scale: 1, skin: { palette: 'fox' } });
    d.redo();
    expect(d.now.scale).toBe(1.3);
    d.undo(); d.undo();
    expect([d.dirty, d.canUndo, d.canRedo]).toEqual([false, false, true]);
    d.edit({ skin: coo('mono') });
    expect(d.canRedo).toBe(false);
  });

  it('follows a look changed elsewhere, but keeps edits not saved yet', () => {
    const d = createDraft({ skin: coo('mint'), scale: 1 }, () => {});
    d.heard({ skin: coo('fox'), scale: 1 });
    expect(d.now.skin.palette).toBe('fox');
    d.edit({ skin: coo('mono') });
    d.heard({ skin: coo('lemon'), scale: 1 });
    expect([d.now.skin.palette, d.worn.skin.palette, d.dirty]).toEqual(['mono', 'lemon', true]);
    d.wore(d.now);
    expect(d.dirty).toBe(false);
  });
});

describe('the parts of a figure', () => {
  it('names a preset when the picks make one, and takes the first option for what a pack no longer has', () => {
    const skin = { ...coo('mint'), figure: 'p', scheme: 'coat-bow' };
    const [, hat] = slotsOf(PACK, skin);
    expect(hat.picked).toBe('bow');
    expect(hat.pick('cap').scheme).toBe('night');
    expect(picksOf(PACK, 'gone-cap')).toEqual({ outfit: 'dress', hat: 'cap' });
    expect(wearPack(PACK, coo('fox'))).toMatchObject({ figure: 'p', scheme: 'dress-none', palette: 'fox' });
  });

  it('draws every part at random, leaving one that can be empty empty at times', () => {
    const skin = { ...coo('mint'), figure: 'p', scheme: 'dress-none' };
    expect(picksOf(PACK, randomSkin(PACK, skin, () => .99).scheme)).toEqual({ outfit: 'coat', hat: 'bow' });
    expect(picksOf(PACK, randomSkin(PACK, skin, () => 0).scheme)).toEqual({ outfit: 'dress', hat: NOTHING });
  });
});

describe("Coo's own colours and the size of its head piece", () => {
  it('keeps any colour and a size in range, and defaults what is neither', () => {
    const kept = normalizeSkin({ body: '#12ab9F', headScale: 1.4, colors: { head: { main: '#ff8800', acc: 'rose' } } });
    expect(kept).toMatchObject({ body: '#12ab9F', headScale: 1.4, colors: { head: { main: '#ff8800', acc: 'rose' } } });
    expect(normalizeSkin({ body: 'red;}', headScale: 'big', colors: { head: { main: '#12' } } })).toEqual(normalizeSkin({}));
    expect([normalizeSkin({ headScale: 9 }).headScale, normalizeSkin({ headScale: 0 }).headScale, normalizeSkin({ headScale: NaN }).headScale]).toEqual([2, .5, 1]);
    expect(wear(kept, 'head', 'tophat')).toMatchObject({ body: '#12ab9F', headScale: 1.4 });
  });

  it("colours the body, over a palette's fixed one, and what follows it, but not the pages' lines", () => {
    const skin = normalizeSkin({ palette: 'naicoo', head: 'cat', body: '#336699' });
    expect(skinVars(skin, true)).toContain('--skin-ink:#FFFFFF;');
    expect(skinVars(skin, true)).toContain('--c-body:#336699;');
    expect(skinVars(normalizeSkin({ body: 'rose' }), true)).toContain('--c-body:#FF85AE;');
    expect(mini('neutral', skin)).toContain('--skin-ink:var(--c-body);--c-head-main:var(--c-body)');
    expect(skinVars(coo('mint'), true)).not.toContain('--c-body');
  });

  it('sets off a piece lying on the body from a body of its colour, and leaves any other colour as it is', () => {
    const scarf = (raw, dark = false) => /--c-neck-main:([^;]+)/.exec(skinVars(normalizeSkin({ neck: 'scarf', ...raw }), dark))[1];
    expect(scarf({})).toBe('var(--skin-eye)');
    expect(scarf({ body: 'mint' })).toBe('color-mix(in srgb, var(--skin-eye) 66%, #000)');
    expect(scarf({ palette: 'mono' })).toBe('color-mix(in srgb, var(--skin-eye) 66%, #fff)');
    expect(scarf({ palette: 'mono' }, true)).toBe('color-mix(in srgb, var(--skin-eye) 66%, #000)');
    expect(scarf({ body: 'mint', colors: { neck: { main: '#ffffff', acc: 'eye' } } })).toBe('#ffffff');
  });

  it('makes room above for a larger head piece, and none for a size with nothing worn', () => {
    const top = (head, headScale) => headTop(normalizeSkin({ head, headScale }));
    for (const head of ['cat', 'bear', 'bunny', 'antenna', 'halo', 'tophat', 'party', 'sailor']) {
      expect(top(head, 2)).toBeLessThan(top(head, 1));
      expect(top(head, .5)).toBeGreaterThan(top(head, 1));
      expect(top(head, .5)).toBeLessThanOrEqual(12);
    }
    expect(top('none', 2)).toBe(top('none', 1));
    const figure = cooFigure();
    figure.setSkin(normalizeSkin({ head: 'tophat', headScale: 2 }));
    const [x, y, r] = figure.hits.at(-1);
    expect(y - r).toBeLessThan(-40);
    expect(x).toBeGreaterThan(50);
  });

  it('is a change to the draft, a size only with a head piece on', () => {
    const d = createDraft({ skin: coo('mint'), scale: 1 }, () => {});
    d.edit({ skin: { ...d.now.skin, headScale: 1.5 } });
    expect(d.dirty).toBe(false);
    d.edit({ skin: { ...d.now.skin, body: '#336699' } });
    expect(d.dirty).toBe(true);
    d.undo();
    d.edit({ skin: normalizeSkin({ head: 'cat', headScale: 1.5 }) });
    d.wore(d.now);
    d.edit({ skin: { ...d.now.skin, headScale: 1 } });
    expect(d.dirty).toBe(true);
  });
});

describe('the colour picker', () => {
  afterEach(() => { delete globalThis.document; delete globalThis.Event; });

  it('converts between RGB, HSV and HSL', () => {
    for (const rgb of [[0, 0, 0], [255, 255, 255], [128, 128, 128], [255, 0, 0], [18, 171, 159], [54, 57, 225], [200, 40, 120]]) {
      const hsv = rgbToHsv(rgb);
      hsvToRgb(hsv).forEach((v, i) => expect(v).toBeCloseTo(rgb[i], 6));
      hsvToRgb(hslToHsv(hsvToHsl(hsv))).forEach((v, i) => expect(v).toBeCloseTo(rgb[i], 6));
    }
    expect(rgbToHsv([0, 0, 255])).toEqual([240, 1, 1]);
    expect(hsvToHsl([240, 1, 1])).toEqual([240, 1, .5]);
    expect([parseHex('F80'), parseHex(' #12ab9f '), parseHex('#12345')]).toEqual(['#ff8800', '#12ab9f', null]);
  });

  it('takes numbers once they make a colour, and keeps the hue through black', () => {
    const { window } = new JSDOM('');
    globalThis.document = window.document;
    globalThis.Event = window.Event;
    const seen = [], el = colourPicker({ hex: '#3366cc', label: 'x', shadeLabel: 's', hueLabel: 'h', onInput: (hex) => seen.push(hex), reshape: (change) => change() });
    const type = (i, value) => { const input = el.querySelectorAll('input')[i]; input.value = value; input.dispatchEvent(new window.Event('input')); };
    type(0, '#ff');
    expect(seen).toEqual([]);
    type(0, '#ff0000');
    [...el.querySelectorAll('.picker-format')].find((b) => b.textContent === 'RGB').click();
    type(1, '');
    type(1, '300');
    expect(seen).toEqual(['#ff0000', '#ffff00']);
    [...el.querySelectorAll('.picker-format')].find((b) => b.textContent === 'HSV').click();
    type(2, '0');
    type(2, '100');
    expect(seen.slice(2)).toEqual(['#000000', '#ffff00']);
    [...el.querySelectorAll('.picker-format')].find((b) => b.textContent === 'HEX').click();
    type(0, '#808080');
    expect(el.querySelector('.picker-hue').getAttribute('aria-valuenow')).toBe('60');
  });
});
