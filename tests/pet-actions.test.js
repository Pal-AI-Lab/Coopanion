import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createPet, FACES, KIT_EXPRESSIONS, KIT_MOTIONS, STAND } from '../packages/cortico-world-desktop-pet/web/kit/body.js';
import { cooFigure, defaultSkin, figure } from '../packages/cortico-world-desktop-pet/web/coo/coo.js';
import { createKittenBody } from '../packages/cortico-world-desktop-pet/web/kitten/figure.js';
import { createSfx } from '../packages/cortico-world-desktop-pet/web/sound.js';
import { haloRect, readLayout, readTouch, touchGate } from '../packages/cortico-world-desktop-pet/web/body-host.js';

const PKG = new URL('../packages/cortico-world-desktop-pet/', import.meta.url);
const vocabOf = (pack) => JSON.parse(readFileSync(new URL(`web/${pack}/figure.json`, PKG), 'utf8')).vocab;

/** A pet with no page under it: the elements and the sound only take calls. */
function barePet(onEvent, opts = {}) {
  const el = () => ({ setAttribute() {}, innerHTML: '' });
  const sfx = { play() {} };
  const pet = createPet({ petG: el(), shadowEl: el(), fxG: el() }, { sfx, onEvent, figure: cooFigure(), skin: defaultSkin(), roam: 'off', bounds: () => ({ W: 1200, H: 400, floorY: 380, S: .42 }), ...opts });
  pet.resize();
  return pet;
}
const run = (pet, seconds) => { for (let i = 0; i < seconds * 60; i++) { pet.step(1 / 60); pet.render(); } };

describe('the words the model can use', () => {
  it('Coo, the whale and Gemini Chan do every word of their vocabularies on the kit, and the kit does no word they leave out', () => {
    for (const pack of ['coo', 'whale', 'kitten']) {
      const words = (kind) => vocabOf(pack).filter((v) => v.kind === kind).map((v) => v.id).sort();
      expect(words('expression'), pack).toEqual([...KIT_EXPRESSIONS].sort());
      expect(words('motion'), pack).toEqual([...KIT_MOTIONS].sort());
    }
  });

  it('automatic thinking drops the thought trail only while the page shows the thought, and explicit thinking keeps the rings', () => {
    const pet = barePet(), frames = [];
    pet.setFigure({ draw: (g, face, o) => frames.push({ face, name: o.face }) });
    run(pet, 1);
    pet.setThinking(true);
    run(pet, .2);
    expect(frames.at(-1)).toMatchObject({ name: 'thinking', face: { think: true } });
    pet.setThoughtShown(true);
    run(pet, .2);
    expect(frames.at(-1)).toMatchObject({ name: 'thinking', face: { think: false } });
    pet.setThinking(false);
    pet.doWord('thinking');
    run(pet, .2);
    expect(frames.at(-1)).toMatchObject({ name: 'thinking', face: { think: true } });
  });

  it('every expression has a face Coo can draw', () => {
    for (const n of KIT_EXPRESSIONS) {
      const fc = FACES[n].f(.5);
      expect(fc.eyes).toHaveLength(2);
      expect(figure(fc, { look: fc.lookAt || [0, 0], legs: STAND, low: 0, t: .5, blink: 0, acc: defaultSkin() })).toContain('class="eye"');
    }
  });

  it('every motion is one the body takes, and plays out without getting stuck', () => {
    for (const m of KIT_MOTIONS) {
      const pet = barePet();
      run(pet, 1);
      expect(pet.doWord(m), m).toBe(true);
      run(pet, 5);
      // everything but sitting and sleeping ends back on its feet
      if (m !== 'sit' && m !== 'sleep' && m !== 'walk' && m !== 'run') expect(pet.pet.mode, m).toBe('idle');
    }
  });

  it('a frame that took no time leaves the swing a number', () => {
    const pet = barePet();
    run(pet, 1);
    pet.doWord('sleep');
    run(pet, 1);
    pet.step(0);
    run(pet, 1);
    expect(Number.isFinite(pet.pet.swing)).toBe(true);
  });

  it('a walk asked for as a word reports done once it stops, so the next word need not wait out its seconds', () => {
    const events = [];
    const pet = barePet((kind, d) => events.push([kind, d.word]));
    run(pet, 1);
    pet.doWord('walk');
    run(pet, 12);
    expect(events).toContainEqual(['done', 'walk']);
  });

  it('a motion that stops an ordered walk reports the walk as interrupted', () => {
    for (const m of ['bow', 'turn', 'spin']) {
      const events = [];
      const pet = barePet((kind, d) => events.push([kind, d.walkId]));
      run(pet, 1);
      pet.walkTo(100, false, 'w1');
      run(pet, .3);
      pet.act(m);
      expect(events, m).toContainEqual(['interrupted', 'w1']);
    }
  });

  it("a pack's own expression borrows a kit face's marks, and its own motion is a gesture its figure draws", () => {
    const frames = [];
    const pet = barePet(undefined, { words: { facepalm: { expression: { like: 'worried' } }, salute: { motion: { seconds: 1.2 } } } });
    pet.setFigure({ draw: (g, face, o) => frames.push({ face, o }) });
    run(pet, 1);
    expect(pet.doWord('facepalm')).toBe(true);
    run(pet, .2);
    expect(frames.at(-1).o.face).toBe('facepalm');
    expect(frames.at(-1).face.sweat).toBe(true);
    expect(pet.doWord('salute')).toBe(true);
    run(pet, .5);
    expect(frames.at(-1).o.gesture.kind).toBe('salute');
    expect(pet.doWord('fly')).toBe(false);
  });

  it('a figure that draws a gesture itself takes it whole from the frame, and the body leaves it out', () => {
    const pet = barePet(), frames = [];
    pet.setFigure({ gestures: ['nod'], draw: (g, face, o) => frames.push(o) });
    run(pet, 1);
    pet.act('nod');
    run(pet, .35);
    const o = frames.at(-1);
    expect(o.gesture.kind).toBe('nod');
    expect(o.gesture.k).toBeGreaterThan(.3);
    expect(Math.abs(o.lean)).toBeLessThan(.01);
    run(pet, 1);
    expect(frames.at(-1).gesture).toBeNull();
  });
});

/**
 * Runs `fn(made)` over a Web Audio that counts the tones and clips started (`made.rates`: the clips' playback rates,
 * `made.gains`: the gain nodes, the master first, `made.sources`: the clips' sources with the times they start and stop at).
 */
async function withAudio(fn) {
  const made = { tones: 0, clips: 0, rates: [], gains: [], sources: [] };
  const node = () => ({ connect() {}, start() {}, stop() {}, frequency: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} }, gain: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} }, Q: {} });
  class Ctx {
    constructor() { this.currentTime = 0; this.state = 'running'; this.sampleRate = 8; this.destination = {}; }
    createGain() { const g = node(); made.gains.push(g); return g; }
    createDynamicsCompressor() { return node(); }
    createBiquadFilter() { return node(); }
    createOscillator() { made.tones++; return node(); }
    createBufferSource() {
      made.clips++;
      const rate = { set value(v) { made.rates.push(v); } };
      const src = { ...node(), playbackRate: rate, start(t) { src.startsAt = t; }, stop(t) { src.stopsAt = t; } };
      made.sources.push(src);
      return src;
    }
    createBuffer() { return { getChannelData: () => new Float32Array(8) }; }
    decodeAudioData() { return Promise.resolve({}); }
  }
  const saved = { window: globalThis.window, document: globalThis.document, location: globalThis.location, fetch: globalThis.fetch };
  Object.assign(globalThis, { window: { AudioContext: Ctx }, document: { hidden: false }, location: { href: 'http://127.0.0.1/' }, fetch: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }) });
  try {
    await fn(made);
  } finally {
    Object.assign(globalThis, saved);
  }
}

describe('what the page holds a pack to', () => {
  it("a body's sounds are muted with the kind they are filed under, a pack's own with its manifest's kind", () => withAudio(async (made) => {
    const sfx = createSfx({ storageKey: 'test.sfx' });
    sfx.unlock();
    sfx.usePack('/packs/robot/', { boing: { file: 'boing.ogg', kind: 'move', volume: 1 } });
    await new Promise((r) => setTimeout(r, 0));
    sfx.configure({ kinds: { move: false } });
    // looking about borrows the 'hmm' tone, which belongs to no kind; the pack's boing is a move sound whatever the body files it under
    sfx.play('look', 'move'); sfx.play('boing', 'face');
    expect(made).toMatchObject({ tones: 0, clips: 0 });
    sfx.configure({ kinds: { move: true, face: false } });
    // a face that borrows the ui tone 'pop' is a face sound
    sfx.play('pop', 'face');
    expect(made.tones).toBe(0);
    sfx.play('boing', 'face'); sfx.play('look', 'move');
    expect(made.clips).toBe(1);
    expect(made.tones).toBeGreaterThan(0);
    // a hidden window plays nothing, though its page still reads as visible
    const before = { ...made };
    sfx.setShown(false);
    sfx.play('boing', 'move'); sfx.play('look', 'move'); sfx.pop();
    expect(made).toEqual(before);
  }));

  it('the confirmation chime has its own switch: the alert kind silences it, the interface sounds do not', () => withAudio(async (made) => {
    const sfx = createSfx({ storageKey: 'test.sfx' });
    sfx.unlock();
    sfx.configure({ kinds: { alert: false } });
    sfx.alert();
    expect(made.tones).toBe(0);
    sfx.configure({ kinds: { alert: true, ui: false } });
    sfx.alert();
    expect(made.tones).toBeGreaterThan(0);
  }));

  it('the volume setting scales the master gain the page starts from, before and after the audio starts', () => withAudio(async (made) => {
    const sfx = createSfx({ storageKey: 'test.sfx', volume: .4 });
    sfx.configure({ volume: 50 });
    sfx.unlock();
    const master = made.gains[0];
    expect(master.gain.value).toBeCloseTo(.2);
    sfx.configure({ volume: 0 });
    expect(master.gain.value).toBe(0);
    sfx.configure({ volume: 100 });
    expect(master.gain.value).toBeCloseTo(.4);
    sfx.configure({ kinds: { move: false } });
    expect(master.gain.value).toBeCloseTo(.4);
  }));

  it("a pack's voice babbles with its own talk sounds at its pitch, muted with the talk kind; without them the tone babbles", () => withAudio(async (made) => {
    const sfx = createSfx({ storageKey: 'test.sfx' });
    sfx.unlock();
    sfx.usePack('/packs/robot/', { la: { file: 'la.ogg', kind: 'talk', volume: 1 } }, { pitch: 1.5 });
    await new Promise((r) => setTimeout(r, 0));
    sfx.babble('a');
    expect(made).toMatchObject({ tones: 0, clips: 1 });
    expect(made.rates[0]).toBeCloseTo(1.5, 0);
    sfx.configure({ kinds: { talk: false } });
    sfx.babble('a');
    expect(made.clips).toBe(1);
    sfx.configure({ kinds: { talk: true } });
    sfx.usePack('/packs/robot/', {}, { pitch: 1.5 });
    sfx.babble('a');
    expect(made).toMatchObject({ tones: 1, clips: 1 });
  }));

  it("a pack's sound asked for before its last play ends: restart fades that play out and starts after it, finish is not played, overlap plays over it", () => withAudio(async (made) => {
    const sfx = createSfx({ storageKey: 'test.sfx' });
    sfx.unlock();
    sfx.usePack('/packs/robot/', {
      boing: { file: 'boing.ogg', kind: 'move', volume: 1, repeat: 'restart' },
      purr: { file: 'purr.ogg', kind: 'touch', volume: 1, repeat: 'finish' },
      hum: { file: 'hum.ogg', kind: 'face', volume: 1 },
    });
    await new Promise((r) => setTimeout(r, 0));
    sfx.play('boing'); sfx.play('boing');
    const [first, second] = made.sources;
    expect(first.stopsAt).toBeGreaterThan(first.startsAt);
    expect(second.startsAt).toBe(first.stopsAt);
    sfx.play('purr'); sfx.play('purr');
    expect(made.clips).toBe(3);
    made.sources[2].onended();
    sfx.play('purr');
    expect(made.clips).toBe(4);
    sfx.play('hum'); sfx.play('hum');
    expect(made.clips).toBe(6);
    expect(made.sources.slice(4).map((s) => s.stopsAt)).toEqual([undefined, undefined]);
  }));

  it("a body's box is kept to the stage and to the most the kit stretches a body", () => {
    const size = { W: 1000, H: 600, S: .5 };
    const l = readLayout({ box: { x: -5000, y: -5000, w: 1e6, h: 1e6 }, hit: [{ x: 500, y: 300, r: 1e6 }], bubble: { x: -50, y: 9e9 } }, size, 1);
    // a 256-unit square at S .5 is 128 pixels: no box past 1.5 × √2 of that
    expect(l.box.w).toBeLessThanOrEqual(128 * 1.5 * Math.SQRT2);
    expect(l.box.h).toBeLessThanOrEqual(128 * 1.5 * Math.SQRT2);
    expect(l.bubble).toEqual({ x: 0, y: 600 });
  });

  it("a pack drawn larger than the kit's square gets a box that much larger, and a box still too large keeps its middle", () => {
    const size = { W: 2000, H: 1000, S: .5 }, side = 128 * 1.5 * Math.SQRT2;
    const box = { x: 400, y: 100, w: 600, h: 300 };
    expect(readLayout({ box }, size, 4).box).toEqual(box);
    const cut = readLayout({ box }, size, 1).box;
    expect(cut.w).toBeCloseTo(side);
    expect(cut.h).toBeCloseTo(side);
    expect(cut.x + cut.w / 2).toBeCloseTo(700);
    expect(cut.y + cut.h / 2).toBeCloseTo(250);
  });

  it('a cancelled press lets go of the body and is no tap', () => {
    const touches = [];
    const pet = barePet((kind, d) => { if (kind === 'touch') touches.push(d.kind); });
    run(pet, .2);
    const { x, y } = pet.layout().hit[0];
    pet.pointerDown({ x, y, t: 0 });
    pet.pointerUp({ x, y, t: 80 }, true);
    pet.pointerDown({ x, y, t: 200 });
    pet.pointerUp({ x, y, t: 280 });
    expect(touches).toEqual(['poke']);
  });

  it("a figure's drawing that leaves the stage is moved back onto it, the body staying where it stands, and its box holds the drawing", () => {
    const size = { W: 800, H: 600, floorY: 580, S: 1 };
    let outline = [48, 54, 208, 256];
    const figure = { drawsPose: true, draw() {}, extent: [48, 54, 208, 256], get outline() { return outline; }, anchors: { head: [112, 62] } };
    const pet = barePet(undefined, { figure, ground: 'free', bounds: () => size });
    pet.walkTo(-500, true, 1, 0);
    run(pet, 7);
    expect(pet.layout().x).toBeCloseTo(80 + 8);
    // a tail swung past the left edge and a wing past the top
    outline = [-16, 29, 211, 245];
    run(pet, 1 / 60);
    const l = readLayout(pet.layout(), size, 1);
    expect([l.x, l.box.x, l.box.y]).toEqual([88, 8, 8].map((v) => expect.closeTo(v, 5)));
    expect(l.head.x - l.box.x).toBeCloseTo(128);
  });

  it('hands a short press to the figure at its logo point and reports the part it names; a cancelled press is no tap', () => {
    const touches = [], points = [];
    const pet = barePet((kind, d) => { if (kind === 'touch') touches.push(d); });
    pet.setFigure({ draw() {}, poke(p) { points.push(p); return { part: 'ear', said: 'anything else it returns is dropped' }; } });
    run(pet, .2);
    const on = pet.toStage(100, 60);
    for (const cancelled of [true, false]) {
      pet.pointerDown({ ...on, t: 0 });
      pet.pointerUp({ ...on, t: 80 }, cancelled);
    }
    expect(points).toEqual([{ x: expect.closeTo(100, 5), y: expect.closeTo(60, 5) }]);
    expect(touches).toEqual([{ kind: 'poke', part: 'ear' }]);
    expect(pet.pet.mode).toBe('idle');
  });

  it("leaves out the kit's particles for a figure that draws without them", () => {
    const drawn = (figure) => {
      const fxG = { setAttribute() {}, innerHTML: '' };
      const pet = createPet({ petG: { setAttribute() {}, innerHTML: '' }, shadowEl: { setAttribute() {} }, fxG }, { sfx: { play() {} }, figure, roam: 'off', bounds: () => ({ W: 1200, H: 400, floorY: 380, S: .42 }) });
      pet.resize();
      pet.setExpr('love');
      run(pet, 1);
      return fxG.innerHTML;
    };
    expect(drawn({ draw() {} })).not.toBe('');
    expect(drawn({ draw() {}, particles: false })).toBe('');
  });

  it('a figure without particles still snores in its sleep', () => {
    const played = [];
    const pet = barePet(undefined, { sfx: { play: (name) => played.push(name) }, figure: { draw() {}, particles: false } });
    pet.doWord('sleep');
    run(pet, 6);
    expect(played).toContain('snore');
  });

  it("a figure draws inside this frame's transform: one that reads where it is on the screen is not a frame behind", () => {
    const petG = { transform: '', setAttribute(name, v) { if (name === 'transform') this.transform = v; }, innerHTML: '' };
    const seen = [];
    const pet = createPet({ petG, shadowEl: { setAttribute() {} }, fxG: { setAttribute() {}, innerHTML: '' } }, {
      sfx: { play() {} }, roam: 'off', bounds: () => ({ W: 1200, H: 400, floorY: 380, S: .42 }),
      figure: { draw(g) { seen.push(g.transform); } },
    });
    pet.resize();
    pet.walkTo(900, true);
    for (let i = 0; i < 30; i++) { pet.step(1 / 60); pet.render(); expect(seen.at(-1)).toBe(petG.transform); }
    expect(new Set(seen).size).toBeGreaterThan(10);
  });

  it("the halo blurs only the body's surroundings, not the whole stage", () => {
    const size = { W: 1470, H: 859, S: .42 };
    const l = readLayout({ box: { x: 970, y: 745, w: 120, h: 114 } }, size, 1);
    // 40% of the box each side, cut off at the floor
    expect(haloRect(l, size)).toEqual({ x: 922, y: 699, w: 216, h: 160 });
    // a small body still gets the drop shadows' full reach, and the rect never leaves the stage
    expect(haloRect(readLayout({ box: { x: 2, y: 10, w: 20, h: 20 } }, size, 1), size)).toEqual({ x: 0, y: 0, w: 46, h: 54 });
    expect(haloRect(readLayout({ box: { x: 10, y: 10, w: 0, h: 0 } }, size, 1), size)).toBe(null);
    expect(haloRect(null, size)).toBe(null);
    // a wider glow (the 外发光 setting) needs a wider window: three times its reach, at least the default's
    const small = readLayout({ box: { x: 100, y: 100, w: 20, h: 20 } }, size, 1);
    expect(haloRect(small, size)).toEqual({ x: 76, y: 76, w: 68, h: 68 });
    expect(haloRect(small, size, 16)).toEqual({ x: 52, y: 52, w: 116, h: 116 });
    // a pack whose effects reach one 256-unit square past its box (107.52 px at this scale) gets that much room
    const mid = readLayout({ box: { x: 300, y: 300, w: 20, h: 20 } }, size, 1);
    expect(haloRect(mid, size, 7, 1)).toEqual({ x: 192, y: 192, w: 236, h: 236 });
  });

  it("the halo's window holds the shadow and what is in the air until it is gone, and does not move with each heart", () => {
    const lift = (pet, i) => {
      const from = pet.held ??= pet.toStage(128, 128), y = from.y - Math.min(300, i * 6);
      if (i === 0) pet.pointerDown({ ...from, t: 0 });
      pet.pointerMove({ x: from.x, y, t: (i + 1) * 16 });
    };
    const love = (pet, i) => { if (i === 0) pet.setExpr('love'); };
    for (const { S = .42, each, most = 6 } of [
      { S: .21, each: love }, { each: love }, { S: 1.2, each: love }, { each: (pet, i) => { if (i === 0) pet.doWord('sleep'); } },
      { each: (pet, i) => { if (i === 0) pet.doWord('dance'); } }, { each: lift, most: Infinity },
      { each: (pet, i) => { love(pet, i); if (i === 40) pet.walkTo(1100, true); }, most: Infinity },
    ]) {
      const el = () => ({ setAttribute() {}, innerHTML: '' }), size = { W: 1200, H: 900, S }, fxG = el(), shadow = {};
      const shadowEl = { setAttribute: (name, v) => { shadow[name] = Number(v); } };
      const pet = createPet({ petG: el(), shadowEl, fxG }, { sfx: { play() {} }, onEvent() {}, figure: cooFigure(), skin: defaultSkin(), roam: 'off', startX: 500, bounds: () => ({ ...size, floorY: 880 }) });
      pet.step(1 / 60); pet.render();
      let held = null, moves = 0;
      for (let i = 0; i < 240; i++) {
        each(pet, i); pet.step(1 / 60); pet.render();
        const r = haloRect(readLayout(pet.layout(), size, 1), size, 7, 0, held);
        if (held && (r.x !== held.x || r.y !== held.y || r.w !== held.w || r.h !== held.h)) moves++;
        held = r;
        const drawn = [[shadow.cx, shadow.cy, shadow.rx, shadow.ry]];
        // a heart's lines reach 20.5 of its own units from its spot, a z's and a note's 12
        for (const [, x, y, k, d] of fxG.innerHTML.matchAll(/translate\(([-\d.]+) ([-\d.]+)\) scale\(([\d.]+)\)"(?: d="(M[^"]*))?/g)) drawn.push([+x, +y, (d?.includes('C') ? 20.5 : 12) * k]);
        for (const [, x, y, reach] of fxG.innerHTML.matchAll(/cx="([-\d.]+)" cy="([-\d.]+)" r="([\d.]+)" opacity/g)) drawn.push([+x, +y, +reach]);
        for (const [x, y, across, down = across] of drawn) {
          // the attributes are rounded to a tenth
          expect(x - across).toBeGreaterThanOrEqual(r.x - .2); expect(x + across).toBeLessThanOrEqual(r.x + r.w + .2);
          expect(y - down).toBeGreaterThanOrEqual(r.y - .2); expect(y + down).toBeLessThanOrEqual(r.y + r.h + .2);
        }
      }
      expect(moves).toBeLessThan(most);
    }
  });

  it("each floater's room holds the farthest one of its kind may go", () => {
    const random = Math.random;
    try {
      for (const share of [0, 1 - 1e-9]) {
        Math.random = () => share;
        const pet = barePet(() => {}, { bounds: () => ({ W: 1200, H: 900, floorY: 880, S: .42 }) });
        pet.step(1 / 60); pet.render();
        pet.emitHeart();
        const { extras } = pet.layout(), p = pet.toStage(share < .5 ? 90 : 175, 34);
        const end = p.x + (share < .5 ? -20 : 20) * 1.6;
        expect(end - 12).toBeGreaterThanOrEqual(extras.x); expect(end + 12).toBeLessThanOrEqual(extras.x + extras.w);
      }
    } finally { Math.random = random; }
  });

  it("a body's `extras` is cut to the stage, and left out when none of it is there", () => {
    const size = { W: 1470, H: 859, S: .42 }, box = { x: 700, y: 400, w: 100, h: 100 };
    const extras = (e) => readLayout({ box, extras: e }, size, 1).extras;
    expect(extras({ x: 650, y: 300, w: 200, h: 90 })).toEqual({ x: 650, y: 300, w: 200, h: 90 });
    expect(extras({ x: -1e6, y: -1e6, w: 2e6, h: 2e6 })).toEqual({ x: 0, y: 0, w: 1470, h: 859 });
    for (const e of [undefined, {}, { x: NaN, y: 0, w: 5, h: 'a' }, { x: 5000, y: 0, w: 10, h: 10 }]) expect(extras(e)).toBeUndefined();
  });

  it("the halo's window stays put while the body's outline changes a little in it, and moves once the body nears its edge", () => {
    const size = { W: 1470, H: 859, S: .42 };
    const at = (held, x, y, w = 120, h = 114) => haloRect(readLayout({ box: { x, y, w, h } }, size, 1), size, 7, 0, held);
    const first = at(null, 600, 400);
    expect(at(first, 601, 398, 119, 117)).toEqual(first);
    expect(at(first, 640, 400)).toEqual(at(null, 640, 400));
    // a body that shrank is not left in a window made for the larger one
    expect(at(first, 630, 430, 60, 54)).toEqual(at(null, 630, 430, 60, 54));
  });

  it("the halo's window also stays put where the stage cuts it: under a body on the floor, beside one at a side edge", () => {
    const size = { W: 1470, H: 859, S: .42 };
    const at = (held, x, y, w = 120, h = 114) => haloRect(readLayout({ box: { x, y, w, h } }, size, 1), size, 7, 0, held);
    for (const [x, y] of [[970, 745], [8, 400], [1342, 400]]) {
      const first = at(null, x, y);
      expect(at(first, x + 1, y - 3, 118, 117)).toEqual(first);
    }
    // a body that leaves the edge takes its window along once it has gone half the room
    const floor = at(null, 970, 745);
    expect(at(floor, 970, 700)).toEqual(at(null, 970, 700));
  });

  it("a body's height is kept only when it gives one", () => {
    const size = { W: 1000, H: 600, S: .5 };
    expect(readLayout({ x: 10, y: 9e9, box: {} }, size, 1).y).toBe(600);
    expect(readLayout({ x: 10, box: {} }, size, 1)).not.toHaveProperty('y');
    // a side reach not given is the wider one
    expect(readLayout({ x: 10, box: {}, side: { reach: 30, reachRight: 20 } }, size, 1).side).toMatchObject({ reachLeft: 30, reachRight: 20 });
  });

  it("a touch goes on with a touch's own fields: a pack cannot make it another of the page's messages to the World", () => {
    expect(readTouch({ kind: 'poke', part: 'ear', woke: true, x: 'left', t: 'text', text: 'typed by the pack' })).toEqual({ kind: 'poke', part: 'ear', woke: true });
    expect(readTouch({ kind: 'drop', x: 300, y: 120, asleep: 1 })).toEqual({ kind: 'drop', x: 300, y: 120 });
    expect(readTouch({ kind: 'drop', x: 300, y: 'top' })).toEqual({ kind: 'drop', x: 300 });
  });

  it('a touch counts only right after pointer input, a crash only after a throw', () => {
    const gate = touchGate();
    expect(gate.take('pet', 0)).toBe(false);
    gate.input(100);
    expect(gate.take('poke', 300)).toBe(true);
    expect(gate.take('pet', 5000)).toBe(false);
    expect(gate.take('crash', 5000)).toBe(false);
    gate.input(6000);
    expect(gate.take('throw', 6100)).toBe(true);
    expect(gate.take('crash', 7500)).toBe(true);
    expect(gate.take('crash', 7600)).toBe(false);
  });
});

describe('how tall a built-in figure stands', () => {
  it("Gemini Chan's box lies in the kit's 256-unit square, soles on its bottom edge: one size setting draws her no taller than that square, as it does Coo and the whale", async () => {
    const model = JSON.parse(readFileSync(new URL('web/kitten/model.json', PKG), 'utf8'));
    const kitten = await createKittenBody(null, { model, kit: { createBody: (_host, o) => o.figure }, asset: (p) => p, loadImage: async () => {} });
    const [x0, y0, x1, y1] = kitten.extent;
    expect(Math.min(x0, y0)).toBeGreaterThanOrEqual(0);
    expect(x1).toBeLessThanOrEqual(256);
    expect(y1).toBe(256);
    // her hit circles keep to her box across and at the top; the lowest is about her feet
    for (const [x, y, r] of kitten.hits) expect([x - r >= x0, x + r <= x1, y - r >= y0, y <= y1], String([x, y, r])).toEqual([true, true, true, true]);
  });
});

describe('how near the screen edges the body goes', () => {
  const W = 1200, S = .42;
  /** Where the body stops when sent to stage x; a walk ends within a couple of pixels of its target. */
  /** Where the body stops when sent to stage x: a walk ends a pixel or two short of its target, hence the 5-pixel checks. */
  const walkFar = (pet, x) => { pet.walkTo(x); run(pet, 20); return pet.pet.x; };

  // facing right it reaches 30 units ahead of the middle line and 40 behind
  const lopsided = () => ({ draw() {}, extent: [88, 0, 158, 256] });

  it('leaves a figure that draws its own pose unmirrored, unsquashed and untilted as it turns and jumps', () => {
    const pet = barePet(undefined, { figure: { ...lopsided(), drawsPose: true } });
    pet.act('turn');
    for (let i = 0; i < 50; i++) {
      run(pet, 1 / 60);
      expect(pet.toStage(148, 128).x - pet.toStage(108, 128).x).toBeCloseTo(40 * S);
    }
    pet.act('jump');
    for (let i = 0; i < 40; i++) {
      run(pet, 1 / 60);
      expect(pet.toStage(128, 0).x).toBeCloseTo(pet.toStage(128, 256).x);
      expect(pet.toStage(128, 256).y - pet.toStage(128, 0).y).toBeCloseTo(256 * S);
    }
    run(pet, 2);
    expect(walkFar(pet, -500)).toBeCloseTo(40 * S + 8, -1);
  });

  it('walks at the speed the pack sets, which hears how far there is still to go', () => {
    const asked = [];
    const pet = barePet(undefined, { travelSpeed: (step) => { asked.push(step); return 60; } });
    const x0 = pet.pet.x;
    pet.walkTo(x0 - 600);
    run(pet, 3);
    const gone = x0 - pet.pet.x;
    expect(gone).toBeGreaterThan(150);
    expect(gone).toBeLessThanOrEqual(180);
    expect(asked[0]).toMatchObject({ run: false, remaining: expect.closeTo(600, 0) });
    expect(asked.at(-1).remaining).toBeCloseTo(600 - gone, -1);
  });

  it('a figure narrower than the square walks up to its own extent from either edge, and its layout says how far it reaches on each side', () => {
    const pet = barePet(undefined, { figure: lopsided() });
    expect(walkFar(pet, W + 500)).toBeCloseTo(W - 30 * S - 8, -1);
    expect(walkFar(pet, -500)).toBeCloseTo(30 * S + 8, -1);
    // it walked left last and faces left: ahead of it, to the left, it reaches 30
    expect(pet.layout().side).toMatchObject({ reach: expect.closeTo(40 * S), reachLeft: expect.closeTo(30 * S), reachRight: expect.closeTo(40 * S) });
  });

  it('a lopsided figure that turns round at an edge moves in by the difference of its two sides', () => {
    const pet = barePet(undefined, { figure: lopsided() });
    walkFar(pet, W + 500);
    expect(pet.pet.facing).toBe(1);
    pet.act('turn');
    run(pet, 2);
    expect(pet.pet.facing).toBe(-1);
    expect(pet.pet.x).toBeCloseTo(W - 40 * S - 8, 0);
    const { box } = pet.layout();
    expect(box.x + box.w).toBeLessThanOrEqual(W - 8 + .01);
  });

  it('a lopsided figure put back at an edge facing away from it stands as near as its facing allows', () => {
    const pet = barePet(undefined, { figure: lopsided(), startX: 0, startFacing: -1 });
    expect(pet.pet.x).toBeCloseTo(30 * S + 8);
    expect(pet.pet.facing).toBe(-1);
  });

  it('a free body walking up the stage at an edge, too little sideways to turn round, arrives', () => {
    const events = [];
    const pet = barePet((kind, d) => events.push([kind, d.walkId]), {
      figure: lopsided(), ground: 'free', bounds: () => ({ W, H: 800, floorY: 780, S }),
    });
    walkFar(pet, W + 500);
    pet.act('turn');
    run(pet, 2);
    const { x, gy } = pet.pet;
    expect(pet.walkTo(x + 1.8, false, 7, gy - 200)).toBe(true);
    run(pet, 10);
    expect(events).toContainEqual(['arrived', 7]);
    expect(pet.pet.facing).toBe(-1);
  });

  it('a figure that widens where it stands is moved back onto the screen, and one wider than the stage stands in its middle', () => {
    const fig = { draw() {}, extent: [98, 0, 168, 256] };
    const pet = barePet();
    pet.setFigure(fig);
    pet.resize();
    walkFar(pet, W + 500);
    fig.extent = [0, 0, 256, 256];
    run(pet, .1);
    expect(pet.pet.x).toBeCloseTo(W - 128 * S - 8);
    fig.extent = [-5000, 0, 5000, 256];
    run(pet, .1);
    expect(pet.pet.x).toBe(W / 2);
  });

  it.each([
    { target: 0, pose: 'listening' },
    { target: W, pose: 'sleep' },
  ])('a narrow figure stays visible at stage x=$target while $pose', ({ target, pose }) => {
    const pet = barePet(undefined, {
      figure: { draw() {}, extent: [108, 0, 148, 256] },
      bounds: () => ({ W, H: 980, floorY: 930, S: 2.2 }),
    });
    const standingX = walkFar(pet, target);
    if (pose === 'listening') pet.setListening(true);
    else pet.act(pose);
    run(pet, 3);
    const { x, box, side } = pet.layout();
    expect(x).toBe(standingX);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.w).toBeLessThanOrEqual(W);
    expect(x - side.reach).toBeLessThanOrEqual(box.x + .01);
    expect(x + side.reach).toBeGreaterThanOrEqual(box.x + box.w - .01);
  });

  it('a narrow figure stays visible while thrown toward an edge', () => {
    const pet = barePet(undefined, {
      figure: { draw() {}, extent: [108, 0, 148, 256], hits: [[128, 110, 18]] },
      startX: 350,
      bounds: () => ({ W, H: 1000, floorY: 970, S: 2.2 }),
    });
    run(pet, 1.5);
    const point = pet.layout().hit[0];
    expect(pet.pointerDown({ ...point, t: 1500 })).toBe(true);
    for (let i = 1; i <= 8; i++) {
      pet.pointerMove({ x: point.x - 40 * i, y: point.y - 25, t: 1500 + 20 * i });
      run(pet, 1 / 60);
    }
    expect(pet.layout().mode).toBe('drag');
    pet.pointerUp({ x: point.x - 320, y: point.y - 25, t: 1670 });
    expect(pet.layout().mode).toBe('air');
    for (let i = 0; i < 120; i++) {
      run(pet, 1 / 60);
      const { box } = pet.layout();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.w).toBeLessThanOrEqual(W);
    }
    expect(pet.layout().mode).not.toBe('air');
  });

  it('a figure wider while it sets off still ends its walk at the edge it was sent to', () => {
    let pet = null;
    const wide = () => pet?.pet.mode === 'run' && pet.pet.modeT < 1;
    pet = barePet(undefined, { figure: { draw() {}, get extent() { return wide() ? [0, 0, 256, 256] : [98, 0, 158, 256]; } } });
    pet.walkTo(W + 500, true);
    run(pet, 10);
    expect(pet.pet.x).toBeCloseTo(W - 30 * S - 8, 0);
  });

  it('a figure that names no extent keeps the margin it had', () => {
    const pet = barePet();
    pet.setFigure({ draw() {} });
    pet.resize();
    expect(walkFar(pet, W + 500)).toBeCloseTo(W - 104 * S - 8, -1);
    expect(pet.layout().side.reach).toBeCloseTo(104 * S);
  });
});

describe('a body that stands anywhere on the stage (ground: free)', () => {
  it('walks to a point above the floor, says how far down it got, and stays there through a jump', () => {
    const events = [];
    const pet = barePet((kind, d) => events.push({ kind, d }), { ground: 'free' });
    expect(pet.layout().y).toBe(380);
    pet.walkTo(300, false, 7, 200);
    run(pet, 10);
    // a walk ends within 1.5 px of its target
    const got = events.find((e) => e.kind === 'arrived')?.d;
    expect(got).toMatchObject({ walkId: 7 });
    expect(Math.hypot(got.x - 300, got.y - 200)).toBeLessThan(2);
    pet.act('jump');
    run(pet, 2);
    expect(pet.pet.fy).toBeCloseTo(200, 0);
    expect(pet.layout().y).toBeCloseTo(200, 0);
  });

  it('says how far down it was put, by hand and from another display; a body on the floor says only how far across', () => {
    /** Picks the body up, carries it slowly up and to the right, and lets go: with `to`, as a drop from another display there. */
    const drop = (opts, to) => {
      const touches = [];
      const pet = barePet((kind, d) => { if (kind === 'touch') touches.push(d); }, opts);
      run(pet, .5);
      const on = pet.layout().hit[0];
      pet.pointerDown({ x: on.x, y: on.y, t: 0 });
      for (let t = 20; t <= 600; t += 20) { pet.pointerMove({ x: on.x + 60 * Math.min(1, t / 300), y: on.y - 150 * Math.min(1, t / 300), t }); pet.step(1 / 50); pet.render(); }
      if (to) pet.dropAt(to); else pet.pointerUp({ x: on.x + 60, y: on.y - 150, t: 620 });
      return { pet, dropped: touches.find((d) => d.kind === 'drop') };
    };
    for (const to of [undefined, { x: 300, y: 120 }]) {
      const free = drop({ ground: 'free' }, to);
      expect(free.dropped).toEqual({ kind: 'drop', x: Math.round(free.pet.pet.x), y: Math.round(free.pet.pet.gy) });
      expect(free.dropped.y).toBeLessThan(380 - 50);
      const floor = drop({}, to);
      expect(floor.dropped).toEqual({ kind: 'drop', x: Math.round(floor.pet.pet.x) });
    }
  });

  it('is set down where it is let go of, not dropped to the floor', () => {
    const pet = barePet(undefined, { ground: 'free' });
    run(pet, .5);
    const { W, H } = pet.bounds;
    let on = null;
    for (let y = 0; y < H && !on; y += 4) for (let x = 0; x < W && !on; x += 4) if (pet.hitPet({ x, y })) on = { x, y };
    pet.pointerDown({ ...on, t: 0 });
    const up = { x: on.x + 60, y: on.y - 150 };
    // a slow carry, held still before letting go: no throw
    for (let t = 20; t <= 600; t += 20) { pet.pointerMove({ x: on.x + 60 * Math.min(1, t / 300), y: on.y - 150 * Math.min(1, t / 300), t }); pet.step(1 / 50); pet.render(); }
    pet.pointerUp({ ...up, t: 620 });
    run(pet, 2);
    expect(['idle', 'land', 'look']).toContain(pet.pet.mode);
    expect(pet.pet.gy).toBeLessThan(380 - 50);
    expect(pet.pet.fy).toBeCloseTo(pet.pet.gy, 0);
  });

  /** Picks a free body up by its first hit circle, carries it slowly to stage point `to`, holds it still and lets go. */
  const carry = (pet, to) => {
    const on = pet.layout().hit[0];
    pet.pointerDown({ x: on.x, y: on.y, t: 0 });
    for (let t = 20; t <= 600; t += 20) {
      const k = Math.min(1, t / 300);
      pet.pointerMove({ x: on.x + (to.x - on.x) * k, y: on.y + (to.y - on.y) * k, t });
      pet.step(1 / 50); pet.render();
    }
    const held = pet.layout().box;
    pet.pointerUp({ ...to, t: 620 });
    run(pet, 2);
    return held;
  };

  it('a shaken body is thrown only when let go of mid-shake, and drops straight down once the pointer held still', () => {
    /** Shakes the body side to side for 320 ms, then lets go `hold` ms after the last move, where the pointer stopped. */
    const release = (hold) => {
      const pet = barePet(undefined, { ground: 'free' });
      run(pet, .5);
      const on = pet.layout().hit[0];
      pet.pointerDown({ ...on, t: 0 });
      let last = on;
      for (let t = 16; t <= 320; t += 16) {
        last = { x: on.x + (t % 64 < 32 ? 80 : -80) * (t / 320), y: on.y - 80 };
        pet.pointerMove({ ...last, t });
        pet.step(1 / 60); pet.render();
      }
      pet.pointerUp({ ...last, t: 320 + hold });
      return pet.pet.vx;
    };
    expect(Math.abs(release(0))).toBeGreaterThan(300);
    expect(release(500)).toBe(0);
  });

  it('a body let go of while it swings behind the pointer stays where it was drawn', () => {
    const pet = barePet(undefined, { ground: 'free' });
    run(pet, .5);
    const on = pet.layout().hit[0];
    pet.pointerDown({ x: on.x, y: on.y, t: 0 });
    for (let i = 1; i <= 40; i++) { pet.pointerMove({ x: on.x - i * 12, y: on.y - 100, t: i * 16 }); pet.step(1 / 60); pet.render(); }
    expect(Math.abs(pet.pet.tilt)).toBeGreaterThan(10);
    const held = pet.layout().hit[0];
    pet.pointerUp({ x: on.x - 480, y: on.y - 100, t: 645 });
    pet.render();
    const free = pet.layout().hit[0];
    expect(Math.hypot(free.x - held.x, free.y - held.y)).toBeLessThan(1);
  });

  it('a tall figure let go of at the top edge stands with its whole box on the stage', () => {
    const pet = barePet(undefined, { ground: 'free', figure: { draw() {}, extent: [40, -100, 216, 256], hits: [[128, 100, 60]] } });
    run(pet, .5);
    carry(pet, { x: 600, y: 0 });
    expect(pet.layout().box.y).toBeCloseTo(8, -1);
  });

  it('a figure that reaches below its feet is carried and set down with its box on the floor', () => {
    const pet = barePet(undefined, { ground: 'free', figure: { draw() {}, extent: [40, 0, 216, 320], hits: [[128, 100, 60]] } });
    run(pet, .5);
    const held = carry(pet, { x: 600, y: 2000 });
    expect(held.y + held.h).toBeCloseTo(380, 0);
    const { box } = pet.layout();
    expect(box.y + box.h).toBeCloseTo(380, 0);
  });

  it('a figure whose box ends above its feet is set down with that bottom on the floor', () => {
    const pet = barePet(undefined, { ground: 'free', figure: { draw() {}, extent: [40, 20, 216, 217], hits: [[128, 100, 60]] } });
    run(pet, .5);
    carry(pet, { x: 600, y: 2000 });
    const { box } = pet.layout();
    expect(box.y + box.h).toBeCloseTo(380, 0);
  });

  it('a body on the floor walks along it whatever height it is asked for, and says none', () => {
    const events = [];
    const pet = barePet((kind, d) => events.push({ kind, d }));
    pet.walkTo(300, false, 8, 200);
    run(pet, 10);
    const got = events.find((e) => e.kind === 'arrived')?.d;
    expect(got).toMatchObject({ walkId: 8 });
    expect(got).not.toHaveProperty('y');
    expect(pet.pet.fy).toBe(380);
    expect(pet.layout()).not.toHaveProperty('y');
  });

  it("the figure hears what the bot is busy with from its frame", () => {
    const pet = barePet(), seen = [];
    pet.setFigure({ draw: (g, face, o) => seen.push(o.status) });
    pet.setStatus('read');
    run(pet, .1);
    expect(seen.at(-1)).toBe('read');
    pet.setStatus(null);
    run(pet, .1);
    expect(seen.at(-1)).toBe(null);
  });
});

describe('picking the body up', () => {
  it('a free body that holds its altitude is set down where it is dropped from another display, without a fall', () => {
    const pet = barePet(undefined, { ground: 'free', figure: { draw() {}, holdsAltitude: true } });
    run(pet, .5);
    const on = pet.layout().hit[0];
    pet.pointerDown({ x: on.x, y: on.y, t: 0 });
    pet.pointerMove({ x: on.x + 40, y: on.y - 100, t: 100 });
    run(pet, .2);
    expect(pet.pet.mode).toBe('drag');
    pet.dropAt({ x: 300, y: 120 });
    expect(pet.pet.mode).toBe('idle');
    expect(pet.pet.gy).toBeCloseTo(120 + (256 - 36) * .42, 0);
  });

  it('a body falling through the air is held as soon as a press lands on it, and falls on when let go of', () => {
    const pet = barePet(undefined, { enter: 'drop' });
    run(pet, .25);
    expect(pet.pet.mode).toBe('air');
    const { W, H } = pet.bounds;
    let on = null;
    for (let y = 0; y < H && !on; y += 4) for (let x = 0; x < W && !on; x += 4) if (pet.hitPet({ x, y })) on = { x, y };
    expect(pet.pointerDown({ ...on, t: 0 })).toBe(true);
    expect(pet.pet.mode).toBe('drag');
    run(pet, 1);
    expect(pet.pet.mode).toBe('drag');
    pet.pointerUp({ ...on, t: 1000 });
    expect(pet.pet.mode).toBe('air');
    run(pet, 3);
    expect(['idle', 'look', 'dizzy']).toContain(pet.pet.mode);
  });

  it("a press on the crown of Coo's top hat lands on the body while Coo wears it", () => {
    const pet = barePet();
    run(pet, .1);
    // the crown's middle, 121 units out from the middle of Coo at 104° (coo.js): past the body circle's 108
    const crown = { ...pet.toStage(98.7, 10.6), t: 0 };
    expect(pet.pointerDown(crown)).toBe(false);
    pet.setSkin({ ...defaultSkin(), head: 'tophat' });
    expect(pet.pointerDown(crown)).toBe(true);
  });
});
