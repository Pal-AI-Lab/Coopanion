import { drawFace } from './face.js';

const NS = 'http://www.w3.org/2000/svg';
const ACCENT = '#7b6cf6';
// master px (the 1086x1448 drawing) to logo units: the soles' midpoint goes to (128, 256). The scale is the built-in
// whale's (her model.json `units.S`): the top of her hair (master y 275) is then 205 logo units over her soles, level
// with the whale's, and her ear tips and her ahoge stand over it.
const FOOT = [622, 1352];
const SCALE = .19;
const toLogo = (x, y) => [128 + (x - FOOT[0]) * SCALE, 256 + (y - FOOT[1]) * SCALE];
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const rot = (angle, x, y) => `rotate(${angle.toFixed(2)} ${x} ${y})`;
const translate = (x, y) => `translate(${x.toFixed(2)} ${y.toFixed(2)})`;
// pivots (master px)
const NECK = [650, 845], WAIST = [630, 1030], SKIRT_TOP = [620, 1005], HAIR = [650, 600];
// the near arm turns about a point a little way down its bare stub, not the stub's tip: raised, the stub then lies
// over the shoulder of the upper body instead of ending at its outline
const SHOULDER_NEAR = [535, 917], SHOULDER_FAR = [720, 905];
const TAIL_BASE = [480, 1165], HIP_Y = 1180;
// the legs as peeled stand 151 px apart about x=601, wide of the waist (x=627): each moves in to stand under it, 124 px apart about x=622
const LEG_DX = [34, 7];
// the cat ears and the ahoge: where each is rooted on the head, and how much each gives to a turn of the head
const SPRINGY = { 'ear-near': { pivot: [440, 470], gain: .5 }, 'ear-far': { pivot: [730, 400], gain: .4 }, ahoge: { pivot: [605, 330], gain: 1 } };
// sitting lowers her this far, onto the seated drawing (skirt and both legs in one), which takes the place of the
// standing skirt and legs half way down, as the whale's does
const SIT_DROP = 119;
const GESTURES = ['nod', 'shake', 'wave', 'bow'];
const smooth = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
const lerp = (a, b, k) => a + (b - a) * k;
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
function spring(k, c, lim = Infinity) {
  return {
    x: 0, v: 0,
    step(target, dt) {
      if (!Number.isFinite(target) || !Number.isFinite(dt)) return this.x;
      this.v += ((target - this.x) * k - this.v * c) * dt;
      this.x += this.v * dt;
      if (Math.abs(this.x) > lim) { this.x = Math.sign(this.x) * lim; this.v = 0; }
      return this.x;
    },
  };
}
// as the built-in whale does them: the head by face (degrees, forward +), how far the face looks down, the arms by face
const HEAD_TILT = { shy: 7, thinking: -8, smug: -6, pout: -4, confused: -7, worried: 3, cry: 4 };
const HEAD_PITCH = { sad: .35, cry: .45, worried: .15 };
// the ears by face (degrees, + lays them back): droop when sad or scared, prick up when surprised
const EAR_POSE = { sad: 14, cry: 16, worried: 9, scared: 12, shy: 6, sleepy: 8, sleep: 12, surprised: -6, excited: -5, angry: 5 };
// the tail's wag by face, as the whale's: its size and its rate; a face not listed has the calm one
const WAG = { happy: 1, love: 1, excited: 1, flustered: .8, wink: .7, smug: .6, dragged: .6, run: .4, shy: .3, determined: .3, surprised: .2, listening: .2, bowing: .2,
  angry: .15, thinking: .15, worried: .1, confused: .1, sad: 0, cry: 0, scared: 0, pout: 0, sleepy: 0, sleep: 0, waking: 0, dizzy: 0, squeeze: 0 };
const WAG_CALM = .25;
// as the whale's: the running time (s) at which the tail's whip on a change of face stops growing
const WAG_WHIP_T = 60;
function armPose(face, mode, t, { sit, held, active, run, shiver, modeT }) {
  let aN = 0, aF = 0, swing = active ? 1 : 0;
  if (mode === 'air') { aN = 40; aF = -30; }
  if (held) { aN = (70 + 16 * Math.sin(t * 13)) * .55; aF = (-45 - 12 * Math.sin(t * 13 + 1.3)) * .55; }
  if (sit > .5 && !active) { aN = lerp(aN, -4, sit); aF = lerp(aF, -6, sit); }
  if (face === 'happy' || face === 'love') { aN += 12 + 5 * Math.sin(t * 8); aF -= 8 + 4 * Math.sin(t * 8); }
  if (face === 'angry') { aN = 20 + 3 * Math.sin(t * 30); aF = -18 - 3 * Math.sin(t * 30); swing = 0; }
  if (face === 'determined') { aN = 14; aF = -10; swing = 0; }
  if (face === 'excited') { aN += 18; aF -= 12; }
  if (mode === 'dance') { const b = Math.sin((modeT || 0) * Math.PI * 2 * 1.1); aN = 16 + 24 * Math.max(0, b); aF = -8 - 22 * Math.max(0, -b); }
  if (run > .001) { aN = lerp(aN, 38, run); aF = lerp(aF, 32, run); }
  if (shiver) { aN = lerp(aN, -10, shiver); aF = lerp(aF, 8, shiver); }
  return [aN, aF, swing];
}
const f1 = v => v.toFixed(1);
const INK = '#2a2346';
// where the marks round her head are (master px): what the stars circle and how far out, the sound waves by her far
// ear, the lowest thought bubble, the sweat drop, the anger sign, the ! and the ?
const MARK = { orbit: toLogo(672, 315), orbitR: [284 * SCALE, 46 * SCALE], listen: toLogo(1053, 655), think: toLogo(1026, 380), sweat: toLogo(971, 536), anger: toLogo(952, 416), sign: toLogo(1044, 288) };
/** The whale's marks round the head, at the whale's sizes, in logo units; the head carries them. */
function drawMarks(fc, t, facing) {
  let s = '';
  const upright = (x, y) => `translate(${f1(x)} ${f1(y)}) scale(${facing < 0 ? -1 : 1} 1)`;
  if (fc.orbit) {
    for (let i = 0; i < 3; i++) {
      const a = t * 3.2 + i * 2.094, sn = Math.sin(a);
      s += `<path fill="#ffd23f" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round" opacity="${sn < 0 ? .55 : 1}" transform="translate(${f1(MARK.orbit[0] + MARK.orbitR[0] * Math.cos(a))} ${f1(MARK.orbit[1] + MARK.orbitR[1] * sn)}) scale(${sn < 0 ? .7 : 1})" d="M0 -7L2 -2L7 -2L3 1L4.5 6.5L0 3.3L-4.5 6.5L-3 1L-7 -2L-2 -2Z"/>`;
    }
  }
  if (fc.listen) {
    for (let i = 0; i < 3; i++) {
      const p = (t * .9 + i / 3) % 1, r = 36 - 24 * p, [cx, cy] = MARK.listen;
      s += `<path fill="none" stroke="${ACCENT}" stroke-width="5" stroke-linecap="round" opacity="${f1(Math.sin(Math.PI * p))}" d="M${f1(cx + r * Math.cos(-.55))} ${f1(cy + r * Math.sin(-.55))}A${f1(r)} ${f1(r)} 0 0 1 ${f1(cx + r * Math.cos(.55))} ${f1(cy + r * Math.sin(.55))}"/>`;
    }
  }
  if (fc.think) {
    for (let i = 0; i < 3; i++) {
      const k = (t * .8 + i / 3) % 1;
      s += `<circle fill="#f3f0ff" stroke="${ACCENT}" stroke-width="3" cx="${f1(MARK.think[0] + 10 * i)}" cy="${f1(MARK.think[1] - 20 * i - 6 * k)}" r="${4 + 3 * i}" opacity="${f1(.4 + .6 * Math.sin(Math.PI * k))}"/>`;
    }
  }
  if (fc.sweat) {
    s += `<path fill="#8fd0ff" stroke="#2f5fae" stroke-width="1.4" transform="translate(${f1(MARK.sweat[0])} ${f1(MARK.sweat[1] + 3 * Math.sin(t * 7))}) scale(1.4)" d="M0 -9C4 -3 6 0 6 3.5A6 6 0 0 1 -6 3.5C-6 0 -4 -3 0 -9Z"/>`;
  }
  if (fc.anger) {
    s += `<g transform="translate(${f1(MARK.anger[0])} ${f1(MARK.anger[1])}) scale(${f1(1 + .12 * Math.sin(t * 10))})" fill="none" stroke="#e5484d" stroke-width="5" stroke-linecap="round"><path d="M-11 -3Q-3 -3 -3 -11M3 -11Q3 -3 11 -3M11 3Q3 3 3 11M-3 11Q-3 3 -11 3"/></g>`;
  }
  if (fc.bang) {
    s += `<g transform="${upright(...MARK.sign)}"><path fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round" d="M0 -16V3"/><circle fill="${INK}" cx="0" cy="14" r="4.5"/></g>`;
  }
  if (fc.question) {
    s += `<g transform="${upright(...MARK.sign)} scale(${f1(1 + .06 * Math.sin(t * 3))})"><path fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" d="M-8 -9Q-8 -19 0 -19Q9 -19 9 -11Q9 -4 0 -1V4"/><circle fill="${INK}" cx="0" cy="14" r="4.5"/></g>`;
  }
  return s;
}
function node(parent, tag, attrs = {}) {
  const n = parent.ownerDocument.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent.append(n);
  return n;
}

export async function createKittenBody(_base, { model, scheme, kit, host, asset, loadImage }) {
  const textures = await Promise.all(Object.entries({ ...model.parts, ...model.features }).map(async ([id, rect]) => {
    const href = asset(`tex/${id}.png`);
    await loadImage(href);
    return [id, { rect, href }];
  }));
  const byId = Object.fromEntries(textures);
  for (const [id, pivot] of Object.entries(model.pivots ?? {})) byId[id].pivot = pivot;
  byId.eyes = model.eyes;
  byId.ink = model.mouthInk;
  const legPivots = [byId['leg-near'].rect[0] + 59 + LEG_DX[0], byId['leg-far'].rect[0] + 60 + LEG_DX[1]];
  let drawing;
  // a colour scheme is another set of the textures that carry colour (model.json `schemes`), over the same geometry:
  // the original's are in tex/, another scheme's in schemes/<id>/tex/, as the built-in whale keeps hers
  const schemes = model.schemes ?? [{ id: 'original' }];
  const schemeOf = id => schemes.find(sc => sc.id === String(id ?? '').split('-')[0]) ?? schemes[0];
  let current = schemes[0], asked = 0, stale = false, covered = 0;
  const covers = [];
  async function setScheme(id) {
    const turn = ++asked;
    const next = schemeOf(id), own = new Set(next.tex ?? []);
    const hrefs = Object.fromEntries(Object.keys(byId).filter(k => byId[k]?.rect).map(k => [k, asset(own.has(k) ? `schemes/${next.id}/tex/${k}.png` : `tex/${k}.png`)]));
    await Promise.all([...own].map(k => loadImage(hrefs[k])));
    // a scheme asked for after this one has the say, whichever finishes loading first
    if (turn !== asked) return;
    for (const [k, href] of Object.entries(hrefs)) byId[k].href = href;
    current = next;
    // the next frame builds the rig again from the new textures; the old one stays on screen until then
    stale = true;
  }
  const ease_ = { pitch: 0, run: 0, swing: 0, ears: 0, lastT: null, root: {}, twitchAt: 3, twitchSide: 0, wag: 0, wagPhase: 0 };
  const springs = {
    head: spring(70, 10, 16), skirt: spring(100, 9, 1.6), flare: spring(90, 10, 1.1), hair: spring(55, 7, 1.8),
    armN: spring(60, 9, 125), armF: spring(60, 9, 95), tail: spring(30, 3.2, 40),
    ...Object.fromEntries(Object.keys(SPRINGY).map(id => [id, spring(80, 6, 25)])),
  };
  function mount(pet) {
    const rig = node(pet, 'g', { 'data-gemini-rig': '1' });
    function sprite(parent, id) {
      const { rect: [x, y, width, height], href } = byId[id];
      return node(parent, 'image', { x, y, width, height, href, 'data-part': id });
    }
    const hair = sprite(rig, 'hair-back');
    const tail = sprite(rig, 'tail');
    // as the whale's: the far arm is behind all of her, legs, skirt and upper body
    const far = sprite(rig, 'arm-far');
    const legs = [sprite(rig, 'leg-near'), sprite(rig, 'leg-far')];
    rig.insertBefore(legs[1], legs[0]);
    const skirt = sprite(rig, 'skirt');
    const torso = sprite(rig, 'torso');
    const seat = sprite(rig, 'skirt-sit');
    const near = sprite(rig, 'arm-near');
    const head = node(rig, 'g');
    sprite(head, 'face');
    const face = drawFace(head, byId);
    const springy = Object.fromEntries(Object.keys(SPRINGY).map(id => [id, sprite(head, id)]));
    // the near bun again, over the near ear: the back hair it belongs to is behind the ears, the bun is in front of them
    const bun = sprite(head, 'bun-near');
    sprite(head, 'bangs');
    face.finish(head);
    sprite(head, 'star');
    const fx = node(head, 'g', { transform: `translate(${FOOT[0]} ${FOOT[1]}) scale(${(1 / SCALE).toFixed(4)}) translate(-128 -256)` });
    // waving, the near arm comes up in front of her hair: the same drawing, over the head
    const nearUp = sprite(rig, 'arm-near');
    drawing = { pet, rig, hair, tail, legs, skirt, seat, far, torso, near, nearUp, head, face, springy, bun, fx, fxWas: '' };
  }
  const [hx0, hy0] = toLogo(130, 88), [hx1] = toLogo(978, 0), [tx0] = toLogo(48, 0);
  const eye = id => { const [x, y, w, h] = byId[id].rect; return toLogo(x + w / 2, y + h * .55); };
  const [gn, gf] = [eye('neutral-near'), eye('neutral-far')];
  // crying, the host's falling drops start under her chin: on her face only the streams run (the operator, 11-30)
  const chin = toLogo(0, byId.face.rect[1] + byId.face.rect[3] + 8)[1];
  const figure = {
    get colors() { return { z: current.accent ?? ACCENT }; },
    setScheme,
    extent: [Math.min(hx0, tx0), hy0, hx1, 256],
    // head, body and feet: middles and radii in master px
    hits: [[...toLogo(650, 590), 303 * SCALE], [...toLogo(625, 1010), 202 * SCALE], [...toLogo(600, 1260), 119 * SCALE]],
    anchors: {
      gaze: [(gn[0] + gf[0]) / 2, (gn[1] + gf[1]) / 2], tear: [gn[0] + 28 * SCALE, gn[1] + 64 * SCALE], tears: [[gn[0], chin], [gf[0], chin]],
      z: toLogo(971, 315), hearts: [...[toLogo(470, 0)[0], toLogo(790, 0)[0]], toLogo(0, 1000)[1]], bubble: [toLogo(640, 0)[0], toLogo(0, 300)[1]],
    },
    gestures: GESTURES,
    groupTilt(mode, tilt, lean) {
      if (['air', 'drag', 'land', 'crouch', 'dance'].includes(mode)) return tilt + lean;
      return mode === 'run' ? lean * .67 : lean * .22;
    },
    draw(pet, fc, frame) {
      if (stale && drawing?.pet === pet) {
        // the new rig is drawn under the old one for a few frames: its images are not painted the frame they are
        // added, and alone it would show her without some parts
        const old = drawing.rig;
        mount(pet);
        pet.insertBefore(drawing.rig, old);
        covers.push(old);
        covered = 3;
      } else if (covers.length && !--covered) {
        for (const old of covers.splice(0)) old.remove();
      }
      stale = false;
      if (drawing?.pet !== pet) mount(pet);
      const { t, sit, look, mode, swing, gesture } = frame;
      const face = frame.face || 'neutral';
      const dt = ease_.lastT == null ? 1 / 60 : clamp(t - ease_.lastT, 0, .05);
      ease_.lastT = t;
      const held = mode === 'drag', active = mode === 'walk' || mode === 'run';
      const type = gesture?.kind, k = gesture?.k ?? 0;
      const pulse = kit.envelope(k, .18, .79);
      const wave = type === 'wave' ? pulse : 0;
      const bow = type === 'bow' ? pulse : 0;
      const flap = type === 'flap' ? kit.envelope(k, .05, .75) : 0;
      const shiverK = type === 'shiver' ? kit.envelope(k, .08, .85) : 0;
      const nod = type === 'nod' ? 8 * Math.sin(k * Math.PI * 2) ** 2 * (1 - k) : 0;
      const shake = type === 'shake' ? 5 * Math.sin(k * 21) * pulse : 0;
      const down = sit * SIT_DROP + (active ? clamp(frame.low, -5, 7) * 2 : 0);
      ease_.pitch = lerp(ease_.pitch, (HEAD_PITCH[face] || 0) + (mode === 'sleep' ? .5 : 0), ease(5, dt));
      ease_.run = lerp(ease_.run, mode === 'run' ? 1 : 0, ease(6, dt));
      const [aN, aF, armSwing] = armPose(face, mode, t, { sit, held, active, run: ease_.run, shiver: shiverK, modeT: frame.modeT });
      const headTilt = springs.head.step(look[0] * .46 + look[1] * .35 + Math.sin(t * 1.55) * .9 + (HEAD_TILT[face] || 0)
        + (mode === 'sleep' ? 9 : 0) + (face === 'dizzy' ? 3 * Math.sin(t * 4.5) : 0) + (held ? swing * .23 : 0), dt);
      const headAngle = headTilt + nod + shake + bow * 9 + wave * 4;
      const vel = (key, x) => { const was = ease_.root[key] ?? x; ease_.root[key] = x; return (x - was) / Math.max(dt, 1e-3); };
      const sway = clamp(swing / 26, -1.6, 1.6);
      const root = (frame.groupRot || 0) * (frame.facing || 1) + headAngle + bow * 20;
      const tiltVel = vel('tilt', root);
      const hairLag = springs.hair.step(sway * 1.1 - tiltVel * .004 + (active ? -.25 : 0) - (mode === 'run' ? .5 : 0), dt);
      const legA = frame.legs.map(l => -Math.atan2(l[2] - l[0], Math.max(4, l[3] - l[1])) * 180 / Math.PI);
      ease_.swing = lerp(ease_.swing, armSwing, ease(8, dt));
      const gait = ease_.swing * (1 - ease_.run) * (1 - wave) * (1 - shiverK) * .5;
      // waving: the hanging arm swings out and up, and over the head it waves about the shoulder
      const lift = smooth(0, .3, wave), raised = smooth(.25, .38, wave);
      const nearAngle = springs.armN.step(lerp(aN, 112, lift), dt) - legA[0] * gait
        + shiverK * 1.4 * Math.sin(t * 47) + flap * 9 * Math.sin(t * 24) - bow * 9 + 11 * Math.sin(k * 29) * wave;
      const farAngle = springs.armF.step(aF, dt) - legA[1] * gait
        - shiverK * 1.2 * Math.sin(t * 43 + 1) - flap * 9 * Math.sin(t * 24 + 1);
      const upper = `${translate(0, down)} ${rot(bow * 20, ...WAIST)}`;
      // the rig: master px into logo units, the soles at (128, 256)
      const plop = Math.sin(Math.PI * smooth(.3, .8, sit));
      const squash = `translate(${FOOT[0]} ${FOOT[1]}) scale(${(1 + .04 * plop).toFixed(4)} ${(1 - .05 * plop).toFixed(4)}) translate(${-FOOT[0]} ${-FOOT[1]})`;
      drawing.rig.setAttribute('transform', `translate(128 256) scale(${SCALE}) translate(${-FOOT[0]} ${-FOOT[1]}) ${squash}`);
      drawing.head.setAttribute('transform', `${upper} ${rot(headAngle, ...NECK)}`);
      // the back hair (with the buns) turns with the head about the neck; on top only a slight lag, under a degree,
      // so the buns stay on her head
      drawing.hair.setAttribute('transform', `${upper} ${rot(headAngle, ...NECK)} ${rot(hairLag * .5 + Math.sin(t * 2.2) * .35, ...HAIR)}`);
      drawing.bun.setAttribute('transform', rot(hairLag * .5 + Math.sin(t * 2.2) * .35, ...HAIR));
      drawing.torso.setAttribute('transform', upper);
      // the cat ears: laid back or pricked up by face, a little lag on a turn of the head, now and then a twitch
      ease_.ears = lerp(ease_.ears, (EAR_POSE[face] || 0) + (held ? 8 : 0), ease(6, dt));
      if (t > ease_.twitchAt) { ease_.twitchAt = t + 2.5 + Math.random() * 4; ease_.twitchSide = Math.random() < .5 ? 0 : 1; ease_.twitchT = t; }
      const tw = ease_.twitchT == null ? 0 : Math.max(0, 1 - (t - ease_.twitchT) / .25);
      const twitch = 9 * Math.sin(Math.PI * (1 - tw)) * (tw > 0 ? 1 : 0);
      for (const [id, el] of Object.entries(drawing.springy)) {
        const { pivot: [px, py], gain } = SPRINGY[id];
        const lag = springs[id].step((-tiltVel * .05 - sway * 6) * gain, dt);
        let a = lag;
        if (id === 'ahoge') a += Math.sin(t * 2.1) * 4 + (active ? 5 * Math.sin(t * 9) : 0);
        else {
          const side = id === 'ear-near' ? -1 : 1;   // the near ear lays back turning left, the far one right
          a += side * (ease_.ears + (ease_.twitchSide === (id === 'ear-near' ? 0 : 1) ? twitch : 0));
        }
        // an ear turns no further than its drawing reaches under the hair
        if (id !== 'ahoge') a = clamp(a, -28, 28);
        // the near ear rests a touch to the left of where it was drawn and never turns right of that drawn place:
        // turned right, its lower edge would show past the hair by the bun
        if (id === 'ear-near') a = clamp(a - 4, -28, 0);
        el.setAttribute('transform', rot(a, px, py));
      }
      const lowV = vel('low', frame.low || 0);
      const skirtSway = springs.skirt.step(sway * .8 + (active ? -.2 : 0), dt);
      const flare = springs.flare.step((mode === 'air' || held ? .8 : 0) + clamp(-lowV * .01, -.3, .6), dt);
      const spread = 1 + .06 * flare;
      const seated = smooth(.44, .54, sit), standing = 1 - smooth(.42, .52, sit);
      drawing.skirt.setAttribute('opacity', (1 - seated).toFixed(3));
      drawing.seat.setAttribute('opacity', seated.toFixed(3));
      drawing.seat.setAttribute('transform', translate(0, down));
      drawing.skirt.setAttribute('transform', `${translate(0, down)} ${rot(swing * .11 + skirtSway * 3, ...SKIRT_TOP)} translate(${SKIRT_TOP[0]} ${SKIRT_TOP[1]}) scale(${spread.toFixed(4)} ${(1 - .03 * flare).toFixed(4)}) translate(${-SKIRT_TOP[0]} ${-SKIRT_TOP[1]})`);
      // the tail (degrees, + lifts it): a slow idle sway and the wag, whipped by a change of face, swinging behind a
      // walk and the body's swing, lifted when happy, low when sad
      const mood = { happy: 10, love: 10, excited: 14, sad: -12, cry: -14, scared: -16, worried: -8 }[face] || 0;
      const wagWas = ease_.wag;
      ease_.wag = lerp(ease_.wag, WAG[face] ?? WAG_CALM, ease(3, dt));
      ease_.wagPhase += dt * (4 + 5 * ease_.wag) + 5 * Math.min(t, WAG_WHIP_T) * (ease_.wag - wagWas);
      const tailA = springs.tail.step(sway * 12 + (active ? 6 * Math.sin(t * 7) : 0) + mood, dt) + 6 * Math.sin(t * 1.3) + 2.5 * Math.sin(t * 2.7)
        + 13 * ease_.wag * Math.sin(ease_.wagPhase);
      drawing.tail.setAttribute('transform', `${translate(0, down)} ${rot(tailA - 8 * sit, ...TAIL_BASE)}`);
      drawing.far.setAttribute('transform', `${upper} ${rot(farAngle, ...SHOULDER_FAR)}`);
      // raised, the arm also comes up and in onto the shoulder: turned about the stub alone its root hangs beside the chest
      const armUp = `${upper} ${translate(16 * lift, -22 * lift)} ${rot(nearAngle, ...SHOULDER_NEAR)}`;
      drawing.near.setAttribute('transform', armUp);
      drawing.nearUp.setAttribute('transform', armUp);
      drawing.near.setAttribute('opacity', 1 - raised);
      drawing.nearUp.setAttribute('opacity', raised);
      drawing.legs.forEach((leg, i) => {
        leg.setAttribute('opacity', standing.toFixed(3));
        const [lx, ly, fx, fy] = frame.legs[i];
        const a = clamp(-Math.atan2(fx - lx, Math.max(24, fy - ly)) * 180 / Math.PI, -23, 23);
        const lift = clamp((fy - kit.STAND[i][3]) * 2.2, -53, 18);
        // until the seated drawing takes over, the legs give under the hips (squashed from the soles up) as the body goes down
        const [, top, , h] = byId[i ? 'leg-far' : 'leg-near'].rect, sole = top + h;
        const give = clamp(1 - sit * SIT_DROP / h, .5, 1);
        leg.setAttribute('transform', `${translate(LEG_DX[i], lift)} ${rot(a, legPivots[i] - LEG_DX[i], HIP_Y)} translate(0 ${sole}) scale(1 ${give.toFixed(4)}) translate(0 ${-sole})`);
      });
      drawing.face(fc, { ...frame, pitch: ease_.pitch + nod / 8 * .6 });
      const marks = drawMarks(fc, t, frame.facing || 1);
      if (marks !== drawing.fxWas) { drawing.fx.innerHTML = marks; drawing.fxWas = marks; }
    },
  };
  if (scheme) await setScheme(scheme);
  return kit.createBody(host, { figure });
}
