import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BUILTIN_PACKS, figurePacks, INTRINSIC_SCALE, lookOf, lookPatch, readManifest, scanPacks } from '../src/packs.ts';

function pack(manifest: Record<string, unknown>, files: string[] = []): string {
  const dir = mkdtempSync(join(tmpdir(), 'pack-'));
  writeFileSync(join(dir, 'figure.json'), JSON.stringify(manifest));
  for (const f of files) writeFileSync(join(dir, f), '');
  return dir;
}
const word = { id: 'beep', kind: 'motion', names: { zh: ['哔'] }, about: { zh: '亮一下灯' }, seconds: 1 };
const base = { manifest: 2, api: 2, id: 'robot', name: { zh: '机器人' }, about: { zh: '一个机器人' }, entry: 'figure.js', export: 'createBody', axes: [], presets: [], vocab: [word] };

describe('figure packs', () => {
  it('reads the built-in Coo, whale and Gemini Chan', () => {
    const { packs, problems } = figurePacks([]);
    expect(problems).toEqual([]);
    expect(packs.map((p) => p.id)).toEqual(['coo', 'whale', 'kitten']);
  });

  it('the whale ships every texture its outfits draw, in every scheme', () => {
    const whale = figurePacks([]).packs.find((p) => p.id === 'whale')!;
    type Outfit = { id: string; extends?: string; parts?: Array<{ tex: string; src?: string }>; colours?: Record<string, string> };
    const model = JSON.parse(readFileSync(join(whale.dir, 'model.json'), 'utf8')) as { schemes: Array<{ id: string }>; outfits: Outfit[]; parts: Outfit['parts'] };
    const options = (id: string) => whale.manifest.axes.find((a) => a.id === id)!.options.map((o) => o.id);
    expect(model.outfits.map((o) => o.id)).toEqual(options('outfit'));
    const missing = options('scheme').flatMap((scheme) => model.outfits.flatMap((own) => {
      const from = model.outfits.find((o) => o.id === own.extends);
      const colours = own.colours ?? from?.colours;
      return [...(from?.parts ?? []), ...(own.parts ?? model.parts!)]
        .map((p) => p.src?.replace('*', String(colours?.[scheme])) ?? `${scheme === model.schemes[0]!.id ? '' : `schemes/${scheme}/`}tex/${p.tex}.png`)
        .filter((file) => !existsSync(join(whale.dir, file)));
    }));
    expect(missing).toEqual([]);
  });

  it('refuses a pack whose files lie outside it', () => {
    expect(readManifest(pack({ ...base, entry: '../../web/pet-app.js' }))).toMatch(/entry/);
    expect(readManifest(pack({ ...base, model: 'C:/secrets.json' }))).toMatch(/model/);
    expect(readManifest(pack({ ...base, sounds: { boing: { file: '../boing.ogg', kind: 'move' } } }))).toMatch(/sounds/);
  });

  it('refuses a file path holding markup characters', () => {
    const markup = 't.png"><iframe src="x.html"></iframe>';
    expect(readManifest(pack({ ...base, thumb: markup }))).toMatch(/thumb/);
    const axis = { id: 'tone', name: { zh: '色调' }, options: [{ id: 'day', name: { zh: '白天' }, thumb: markup }] };
    expect(readManifest(pack({ ...base, axes: [axis] }))).toMatch(/day/);
  });

  it('a built-in id is not taken over by an installed pack, Coo\'s included', () => {
    const root = mkdtempSync(join(tmpdir(), 'packs-'));
    for (const id of ['whale', 'coo']) {
      mkdirSync(join(root, id));
      writeFileSync(join(root, id, 'figure.json'), JSON.stringify({ ...base, id }));
    }
    const { packs, problems } = figurePacks([root]);
    expect(packs.filter((p) => p.id === 'whale' || p.id === 'coo').map((p) => p.builtin)).toEqual([true, true]);
    expect(problems).toHaveLength(2);
  });

  it('with a built-in pack\'s directory left out of the app, an installed pack with its id loads in its place', () => {
    const root = mkdtempSync(join(tmpdir(), 'packs-'));
    mkdirSync(join(root, '3401'));
    writeFileSync(join(root, '3401', 'figure.json'), JSON.stringify({ ...base, id: 'whale' }));
    const builtin = BUILTIN_PACKS.map((b) => (b.base === '/web/whale/' ? { ...b, dir: join(root, 'not-shipped') } : b));
    const { packs, problems } = scanPacks(builtin, [root]);
    expect(problems).toEqual([]);
    expect(packs.map((p) => [p.id, p.builtin, p.base])).toEqual([['coo', true, '/web/coo/'], ['kitten', true, '/web/kitten/'], ['whale', false, '/packs/whale/']]);
  });

  it('refuses a word name a script could never write: a marker\'s separator in it, longer than an inline marker, or naming two words', () => {
    expect(readManifest(pack({ ...base, vocab: [{ ...word, names: { zh: ['哔 哔'] } }] }))).toMatch(/名字/);
    expect(readManifest(pack({ ...base, vocab: [{ ...word, names: { zh: ['哔'.repeat(33)] } }] }))).toMatch(/名字/);
    expect(readManifest(pack({ ...base, vocab: [word, { ...word, id: 'boop' }] }))).toMatch(/不止一个词/);
  });

  it('loads a pack without what this version does not know (a sound\'s kind or file type, a word\'s kind) and without a sound file that is not there', () => {
    const skipped: string[] = [];
    const m = readManifest(pack({
      ...base,
      vocab: [word, { ...word, id: 'pose', kind: 'pose', names: { zh: ['摆姿势'] } }],
      sounds: {
        boing: { file: 'boing.ogg', kind: 'move' }, chime: { file: 'chime.ogg', kind: 'ui' },
        hum: { file: 'hum.flac', kind: 'move' }, clunk: { file: 'clunk.wav', kind: 'touch' },
      },
    }, ['boing.ogg', 'chime.ogg', 'hum.flac']), false, skipped);
    if (typeof m === 'string') throw new Error(m);
    expect(Object.keys(m.sounds)).toEqual(['boing']);
    expect(m.vocab.map((w) => w.id)).toEqual(['beep']);
    expect(skipped).toHaveLength(4);
  });

  it("reads a sound's repeat, not a talk sound's, and takes one this version does not know as overlap, naming it", () => {
    const skipped: string[] = [];
    const m = readManifest(pack({
      ...base,
      sounds: {
        boing: { file: 'boing.ogg', kind: 'move', repeat: 'restart' }, purr: { file: 'boing.ogg', kind: 'touch', repeat: 'finish' },
        hum: { file: 'boing.ogg', kind: 'face', repeat: 'overlap' }, clunk: { file: 'boing.ogg', kind: 'touch', repeat: 'queue' },
        la: { file: 'boing.ogg', kind: 'talk', repeat: 'restart' },
      },
    }, ['boing.ogg']), false, skipped);
    if (typeof m === 'string') throw new Error(m);
    expect(Object.fromEntries(Object.entries(m.sounds).map(([n, s]) => [n, s.repeat]))).toEqual({ boing: 'restart', purr: 'finish', hum: undefined, clunk: undefined, la: undefined });
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toMatch(/clunk/);
  });

  it('reads the frozen api 2 pack as it was published (tests/fixtures/api2-pack)', () => {
    const skipped: string[] = [];
    const m = readManifest(fileURLToPath(new URL('./fixtures/api2-pack/', import.meta.url)), false, skipped);
    if (typeof m === 'string') throw new Error(m);
    expect(skipped).toEqual([]);
    expect(m).toMatchObject({ id: 'fixture-api2', api: 2, entry: 'figure.js', export: 'createFixtureBody', model: 'model.json', thumb: 'thumb.png', can: { walk: true }, moves: [], needs: [] });
    expect(m.vocab.map((w) => [w.id, w.kind, w.lasting ?? false])).toEqual([['happy', 'expression', false], ['sit', 'motion', true], ['salute', 'motion', false]]);
    expect(m.sounds).toEqual({ beep: { file: 'beep.wav', kind: 'touch', volume: .5 } });
    expect(m.axes.map((a) => [a.id, a.options.map((o) => o.id)])).toEqual([['tone', ['day', 'night']]]);
    expect(m.presets).toMatchObject([{ id: 'dusk', pick: { tone: 'night' }, accent: '#996633' }]);
  });

  it("reads a pack's own move targets and the desktop data it asks for, leaving out data this version does not provide", () => {
    const skipped: string[] = [];
    const shelf = { id: 'shelf', name: { zh: '书架顶' }, about: { zh: '跳上书架' }, params: [{ id: 'height', about: { zh: '跳多高' }, min: 0, max: 1 }] };
    const m = readManifest(pack({ ...base, needs: ['windows', 'weather'], moves: [shelf] }), false, skipped);
    if (typeof m === 'string') throw new Error(m);
    expect(m.needs).toEqual(['windows']);
    expect(m.moves).toEqual([shelf]);
    expect(skipped).toHaveLength(1);
    // a default target's name or a number would never reach the pack; a number without bounds is not a parameter
    for (const id of ['left', 'cursor', '0.5']) expect(readManifest(pack({ ...base, moves: [{ ...shelf, id }] }))).toMatch(/moves/);
    expect(readManifest(pack({ ...base, moves: [{ ...shelf, params: [{ id: 'height', about: { zh: '跳多高' }, min: 1, max: 1 }] }] }))).toMatch(/params/);
    expect(readManifest(pack({ ...base, moves: [{ ...shelf, params: [1, 2, 3].map((i) => ({ id: `p${i}`, about: { zh: '量' }, min: 0, max: 1 })) }] }))).toMatch(/params/);
  });

  it('reads the parts a touch may name, and refuses a pack whose part has no name or repeats an id', () => {
    const m = readManifest(pack({ ...base, parts: [{ id: 'ear_near', name: { zh: '右耳' } }, { id: 'tailBase', name: { en: 'tail base' } }] }));
    if (typeof m === 'string') throw new Error(m);
    expect(m.parts).toEqual([{ id: 'ear_near', name: { zh: '右耳' } }, { id: 'tailBase', name: { en: 'tail base' } }]);
    expect(readManifest(pack({ ...base }))).toMatchObject({ parts: [] });
    expect(typeof readManifest(pack({ ...base, parts: [{ id: 'ear' }] }))).toBe('string');
    expect(typeof readManifest(pack({ ...base, parts: [{ id: 'ear', name: { zh: '耳' } }, { id: 'ear', name: { zh: '耳' } }] }))).toBe('string');
  });

  it("reads a pack's voice, how far its effects reach, the scale it draws at and its bubbles' colours, leaving out values out of range or incomplete", () => {
    const colours = { light: { fill: '#ffffff', text: '#111111', line: '#222222' }, dark: { fill: '#000000', text: '#eeeeee', line: '#dddddd' } };
    const m = readManifest(pack({
      ...base, voice: { pitch: 1.5 }, effects: { reach: .5 }, intrinsicScale: 3.2, bubble: colours,
      presets: [{ id: 'dusk', pick: {}, bubble: colours }, { id: 'dawn', pick: {}, bubble: { ...colours, dark: { fill: '#000' } } }],
      sounds: { la: { file: 'la.ogg', kind: 'talk' } },
    }, ['la.ogg']));
    if (typeof m === 'string') throw new Error(m);
    expect(m).toMatchObject({ voice: { pitch: 1.5 }, effects: { reach: .5 }, intrinsicScale: 3.2, bubble: colours, sounds: { la: { kind: 'talk' } } });
    expect(m.presets.map((p) => p.bubble)).toEqual([colours, undefined]);
    const off = readManifest(pack({ ...base, voice: { pitch: 9 }, effects: { reach: 5 }, intrinsicScale: INTRINSIC_SCALE.max * 2, bubble: { light: colours.light } }));
    if (typeof off === 'string') throw new Error(off);
    expect(off).toMatchObject({ voice: { pitch: 1 }, effects: { reach: 0 }, intrinsicScale: 1 });
    expect(off.bubble).toBeUndefined();
  });

  it('says a pack made for a newer manifest or contract needs the app updated', () => {
    expect(readManifest(pack({ ...base, manifest: 3 }))).toMatch(/更新应用/);
    expect(readManifest(pack({ ...base, api: 3 }))).toMatch(/更新应用/);
  });

  it('Coo\'s pick is its skin\'s own fields, a pack\'s is the scheme', () => {
    const { packs } = figurePacks([]);
    const coo = packs.find((p) => p.id === 'coo')!, whale = packs.find((p) => p.id === 'whale')!;
    const skin = { scheme: 'deepseek', palette: 'fox', head: 'cat', side: 'none', glasses: 'round', neck: 'none' };
    expect(lookOf(coo, skin)).toBe('fox-cat-none-round-none');
    expect(lookPatch(coo, 'mint-none-bow-none-bell')).toEqual({ palette: 'mint', head: 'none', side: 'bow', glasses: 'none', neck: 'bell' });
    expect(lookOf(whale, skin)).toBe('deepseek');
    expect(lookPatch(whale, 'claude')).toEqual({ scheme: 'claude' });
  });
});
