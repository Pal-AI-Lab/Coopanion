import { describe, expect, it } from 'vitest';
import { createDraft } from '../packages/cortico-world-desktop-pet/web/dress-draft.js';
import { NOTHING, picksOf, randomSkin, slotsOf, wearPack } from '../packages/cortico-world-desktop-pet/web/picks.js';
import { normalizeSkin } from '../packages/cortico-world-desktop-pet/web/coo/coo.js';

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
    expect(d.heard({ skin: coo('fox'), scale: 1 })).toBe(false);
    expect(d.now.skin.palette).toBe('fox');
    d.edit({ skin: coo('mono') });
    expect(d.heard({ skin: coo('lemon'), scale: 1 })).toBe(true);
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
