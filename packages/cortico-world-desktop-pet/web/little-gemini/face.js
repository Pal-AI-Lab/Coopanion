const SVG = 'http://www.w3.org/2000/svg';
// Her face is made as the whale's is (Coopanion's web/whale/figure.js): the open eye is four layers (the ball, the
// iris, its highlights, the upper lash) and every face that keeps its eyes open is that one eye, its lid lowered
// along the lid's own curve and tilted, its iris moved, its highlights changed. Only the eyes no lid can make are
// drawn whole (model.json `features`, `<set>-near` and `<set>-far`), and seven mouths; the other mouths are a stroke.
const SHAPES = { up: 'happy', down: 'closed', gt: 'squeeze', lt: 'squeeze', heart: 'love', spiral: 'dizzy' };
const SIDES = ['near', 'far'];
// faces kept as they were drawn, whole (the operator's choice, 11-30): [the set of their eyes and brows, of their mouth]
const DRAWN = {
  angry: ['stern', 'stern'], determined: ['stern', 'closed'], sad: ['soft', 'soft'], worried: ['soft', 'squeeze'],
  sleepy: ['sleepy', 'sleepy'], thinking: ['away', 'closed'],
};
// the whale's mouths by face: a drawn set, [set, size], or the bend of a stroke (below zero it frowns)
const MOUTH = {
  neutral: 'neutral', happy: 'happy', wink: ['happy', .8], love: 'love', shy: ['squeeze', .7],
  surprised: 'wide', sleepy: 'closed', sleep: 'closed', dizzy: 'dizzy', dragged: 'squeeze',
  content: 'neutral', waking: ['wide', .6], squeeze: 'closed', listening: 'neutral',
  thinking: 'closed', run: ['happy', .7], angry: -1, sad: -1.2,
  smug: .7, pout: ['wide', .45], worried: ['squeeze', .6], determined: .15, flustered: ['squeeze', .8],
  scared: ['squeeze', .8], excited: 'happy', cry: ['wide', .8], confused: -.35, bowing: 'closed',
};
// how each face changes the highlights: welling eyes quiver and shine bigger, a glare narrows them, drowsy eyes dull
const HL_MOOD = {
  sad: { scale: 1.12, quiver: 1 }, worried: { scale: 1.1, quiver: .8 }, shy: { scale: 1.1, quiver: .6 }, pout: { scale: 1.06, quiver: .4 },
  excited: { scale: 1.18 }, listening: { scale: 1.06 }, angry: { scale: .78 }, determined: { scale: .86 },
  sleepy: { scale: .92, alpha: .7 }, content: { alpha: .8 }, waking: { alpha: .75 },
};
// brows by face, per brow [near, far]: [lift of the whole brow, how much higher its inner end (by the nose) sits
// than its outer end (below zero is the frown), its shift toward the nose], in the whale's master px
const both = (y, a = 0, x = 0) => [[y, a, x], [y, a * .6, x * .6]];
const BROW = {
  surprised: both(32, 4), excited: both(20, 2),
  happy: both(9), love: both(9, 4), listening: both(9), waking: both(6, 6),
  wink: [[9, 0, 0], [-5, 0, 0]],
  angry: both(-14, -44, 8), determined: both(-6, -28, 5), pout: both(-6, -22, 5), run: both(2, -12),
  squeeze: both(-12, -14, 6), shy: both(0, 16, 4),
  sad: both(-10, 30, 6), cry: both(-10, 38, 8), worried: both(-6, 24, 5), scared: both(6, 26, 5),
  flustered: both(2, 22, 4), dragged: both(-4, 24, 6),
  sleepy: both(-10, 2), sleep: both(-10, 4), content: both(-3), bowing: both(-3, 3),
  dizzy: [[12, 14, 0], [-6, -10, 0]],
  thinking: [[-6, -14, 4], [14, 4, 0]],
  smug: [[-8, -18, 0], [14, -6, 0]],
  confused: [[-10, -12, 3], [22, 6, 0]],
};
const BROW_RATE = { surprised: 18, scared: 18, excited: 14, angry: 16, dragged: 16, squeeze: 16, sad: 4, cry: 4, worried: 6, sleepy: 3, sleep: 3, content: 4 };
// faces whose brows hold still during talk (as the whale's)
const BROW_STILL = new Set(['angry', 'sad', 'cry', 'sleepy', 'sleep', 'squeeze', 'dizzy']);
// her eyes are this much larger on her master than the whale's on hers: the whale's distances are scaled by it
const K = 1.2;
// the whale's brows are this long (near, far): a brow's tilt is the whale's, whatever its length
const WHALE_BROW = [93, 53];
// faces whose brows are turned over, the arch a dip (as the whale's)
const BROW_OVER = new Set(['sad', 'cry', 'worried', 'scared', 'flustered', 'dragged']);
// her eyes are tall: shutting, the upper lid comes down this share of the way and the lower rim rises the rest,
// so the lids meet where her closed eyes are drawn
const LID_SHARE = .64;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const lerp = (a, b, k) => a + (b - a) * k;
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
const poly2 = (c, x) => c[0] * x * x + c[1] * x + c[2];
const f1 = v => v.toFixed(1);
let nextId = 0;

function svg(parent, tag, attrs = {}) {
  const el = parent.ownerDocument.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  parent.append(el);
  return el;
}

function setSprite(el, texture) {
  if (el.getAttribute('href') === String(texture?.href ?? '')) return;
  if (!texture) { el.setAttribute('href', ''); el.setAttribute('visibility', 'hidden'); return; }
  const [x, y, width, height] = texture.rect;
  for (const [name, value] of Object.entries({ x, y, width, height, href: texture.href, visibility: 'visible' })) {
    el.setAttribute(name, value);
  }
}

/** `art`: the textures by id ({ rect, href }), with `art.eyes` the lid and rim curves and `art.ink` the mouths' ink. */
export function drawFace(head, art) {
  const id = 'gemini-face-' + ++nextId;
  const defs = svg(head, 'defs');
  const image = (parent, texture) => {
    const el = svg(parent, 'image', { preserveAspectRatio: 'none', visibility: 'hidden' });
    if (texture) setSprite(el, texture);
    return el;
  };
  // each eye: where its layers sit, the curve its lid closes along and how far the lid travels to shut it
  const EYE = SIDES.map((side) => {
    const layer = name => art[`eye-${side}-${name}`];
    const [bx, by, bw, bh] = layer('ball').rect, [ix, iy, iw, ih] = layer('iris').rect, [hx, hy, hw, hh] = layer('hl').rect;
    const { lidFit, rimFit } = art.eyes[side];
    let travel = 0;
    for (let x = bx + 4; x < bx + bw - 4; x += 2) travel = Math.max(travel, poly2(rimFit, x) - poly2(lidFit, x));
    const cx = ix + iw / 2;
    // how far the iris may move before the eye's outline cuts into it: where it already sits against the outline
    // (her near iris fills the eye to its inner corner and its lower rim) it does not move that way at all
    const room = [-Math.max(0, ix - bx - 2), Math.max(0, bx + bw - ix - iw - 2), Math.max(0, by + bh - iy - ih - 2)];
    return { side, layer, ball: [bx, by, bx + bw, by + bh], irisMid: [cx, iy + ih / 2], iris: [iw, ih], hl: [hx + hw / 2, hy + hh / 2, hw, hh], lidFit, rimFit, room, travel: travel + 2, cx, cy: poly2(lidFit, cx) };
  });
  const [nb, fb] = EYE.map(e => e.ball);
  const cheeks = [[(nb[0] + nb[2]) / 2, nb[3] + 8, (nb[2] - nb[0]) * .3, 17], [(fb[0] + fb[2]) / 2, fb[3] + 6, (fb[2] - fb[0]) * .34, 13]];
  const [, faceTop, , faceH] = art.face.rect, jaw = faceTop + faceH;
  // tears running from under each shut lid down the cheek, as the whale paints hers
  const tearsAt = [{ at: .55, k: .22, end: jaw - 30 }, { at: .5, k: .3, end: jaw - 36 }];

  const flush = svg(defs, 'radialGradient', { id: id + '-flush' });
  svg(flush, 'stop', { offset: 0, 'stop-color': '#ff788c' });
  svg(flush, 'stop', { offset: 1, 'stop-color': '#ff788c', 'stop-opacity': 0 });
  const blush = cheeks.map(([cx, cy, rx, ry]) => svg(head, 'ellipse', { cx, cy, rx, ry, fill: `url(#${id}-flush)` }));
  // blush drawn with a set (short slanted strokes): on the cheeks, still while the eyes close
  const drawnBlush = image(head);
  const tearInk = svg(defs, 'linearGradient', { id: id + '-tear', x2: '0%', y2: '100%' });
  svg(tearInk, 'stop', { offset: 0, 'stop-color': '#78c3ff', 'stop-opacity': .95 });
  svg(tearInk, 'stop', { offset: 1, 'stop-color': '#78c3ff', 'stop-opacity': .3 });
  const tears = svg(head, 'path', { fill: `url(#${id}-tear)` });
  const lidY = Math.max(...EYE.map(e => e.ball[3])) - 6;
  const streams = t => tearsAt.map(({ at, k, end }, i) => {
    const [x0, , x1] = EYE[i].ball, ew = x1 - x0, w = ew * k, x = x0 + ew * at, y0 = lidY, y1 = Math.min(end, y0 + 110);
    const wob = 4 * Math.sin(t * 6 + i);
    return `M${f1(x - w * .15)} ${f1(y0)}C${f1(x - w * .5 + wob)} ${f1(y0 + 25)} ${f1(x - w * .55 + wob)} ${f1(y1 - 20)} ${f1(x - w * .4)} ${f1(y1)}`
      + `Q${f1(x)} ${f1(y1 + 6)} ${f1(x + w * .4)} ${f1(y1)}C${f1(x + w * .55 + wob)} ${f1(y1 - 20)} ${f1(x + w * .5 + wob)} ${f1(y0 + 25)} ${f1(x + w * .15)} ${f1(y0)}Z`;
  }).join('');

  // the eyes keep to the face: a lash that runs past its far edge would lie over the side hair, which is behind the face
  const [fx, fy, fw, fh] = art.face.rect;
  const onFace = svg(defs, 'mask', { id: id + '-face', maskUnits: 'userSpaceOnUse', x: fx, y: fy, width: fw, height: fh });
  onFace.style.maskType = 'alpha';
  image(onFace, art.face);
  const eyesOn = svg(head, 'g', { mask: `url(#${id}-face)` });
  const eyes = EYE.map((e, i) => {
    const brow = image(head, art[`neutral-brow-${e.side}`]);
    // inside the eye: what the ball's own shape holds, below the lid
    const mask = svg(defs, 'mask', { id: `${id}-ball-${i}`, maskUnits: 'userSpaceOnUse', x: e.ball[0] - 20, y: e.ball[1] - 20, width: e.ball[2] - e.ball[0] + 40, height: e.ball[3] - e.ball[1] + 40 });
    mask.style.maskType = 'alpha';
    image(mask, e.layer('ball'));
    const clip = svg(defs, 'clipPath', { id: `${id}-lid-${i}`, clipPathUnits: 'userSpaceOnUse' });
    const lid = svg(clip, 'path');
    const group = svg(eyesOn, 'g');
    // the fold above the lid: follows the lid down, gone when the eye is drawn whole or shut
    const crease = image(group, e.layer('crease'));
    const open = svg(group, 'g');
    const inner = svg(svg(open, 'g', { mask: `url(#${id}-ball-${i})` }), 'g', { 'clip-path': `url(#${id}-lid-${i})` });
    image(inner, e.layer('ball'));
    const iris = image(inner, e.layer('iris'));
    const hl = image(inner, e.layer('hl'));
    const glint = svg(inner, 'g', { fill: '#fff', opacity: 0 });
    const stars = [[-.16, -.2, 24], [.2, .2, 13]].map(() => svg(glint, 'path', { d: 'M0 -1Q.28 -.28 1 0Q.28 .28 0 1Q-.28 .28 -1 0Q-.28 -.28 0 -1Z' }));
    const lash = image(open, e.layer('lash'));
    const drawn = image(group);
    return { ...e, brow, browOver: null, group, open, lid, crease, irisEl: iris, hlEl: hl, glint, stars, lashEl: lash, drawn };
  });
  const mouth = image(head);
  const line = svg(head, 'path', { fill: 'none', stroke: art.ink, 'stroke-width': 3.6, 'stroke-linecap': 'round', visibility: 'hidden' });
  const [mx, my, mw, mh] = art['neutral-mouth'].rect;
  const mouthAt = [mx + mw / 2, my + mh / 2];

  const hlNow = { scale: 1, alpha: 1, quiver: 0 };
  const browNow = [[0, 0, 0], [0, 0, 0]];
  let browOver = 0, flashAt = -Infinity, talkedAt = -Infinity, lastT = null;

  /** The set an eye is drawn whole from, or nothing for the layered open eye. */
  function wholeEye(face, fc, feature, shut) {
    if ((face === 'surprised' || fc.wide) && feature.shape === 'ring') return 'wide';
    // a drawn open eye blinks by pressing shut, then the closed eye takes its place
    if (DRAWN[face] && (feature.shape === 'ring' || feature.shape === 'lid')) return shut > .55 ? 'closed' : DRAWN[face][0];
    return SHAPES[feature.shape];
  }

  function draw(fc, frame) {
    const t = frame.t, face = frame.face || 'neutral';
    const dt = lastT === null ? 0 : clamp(t - lastT, 0, .1);
    lastT = t;
    const shut = clamp(Math.max(frame.blink || 0, frame.eyeClose || 0), 0, 1);
    const drop = (frame.pitch || 0) * 22;
    const lx = clamp(frame.look[0], -6, 6), ly = clamp(frame.look[1], -5, 5);
    const tilt = fc.brows === 'angry' ? .2 : fc.brows === 'sad' ? -.16 : 0;
    const mood = HL_MOOD[face] || {};
    hlNow.scale = lerp(hlNow.scale, mood.scale ?? 1, ease(6, dt));
    hlNow.alpha = lerp(hlNow.alpha, mood.alpha ?? 1, ease(6, dt));
    hlNow.quiver = lerp(hlNow.quiver, mood.quiver ?? 0, ease(6, dt));
    const sets = fc.eyes.map(feature => wholeEye(face, fc, feature, shut));
    const strokes = sets[0] && sets[0] === sets[1] ? art[`${sets[0]}-blush`] : undefined;
    setSprite(drawnBlush, strokes);
    drawnBlush.setAttribute('transform', `translate(0 ${f1(drop)})`);
    blush.forEach(el => el.setAttribute('opacity', strokes ? 0 : (.55 * (fc.blush || 0)).toFixed(2)));
    tears.setAttribute('d', fc.streams ? streams(t) : '');

    eyes.forEach((eye, i) => {
      const feature = fc.eyes[i], set = sets[i];
      eye.group.setAttribute('transform', `translate(0 ${f1(drop)})`);
      eye.open.style.display = set ? 'none' : '';
      if (set) eye.crease.setAttribute('opacity', 0);
      if (set) {
        const texture = art[`${set}-${eye.side}`];
        setSprite(eye.drawn, texture);
        const [x, y, width, height] = texture.rect, [cx, cy] = texture.pivot ?? [x + width / 2, y + height / 2];
        // as the whale's sprites: > < tremble, the heart beats, the spiral turns, the rest press shut with the lids
        let sx = 1, sy = 1, rot = 0;
        if (set === 'squeeze') sx = sy = 1 + .03 * Math.sin(t * 22 + i);
        else if (set === 'love') sx = sy = .94 + .06 * (feature.s ?? 1) / .8;
        else if (set === 'dizzy') rot = (feature.rot || 0) * .6 * 180 / Math.PI % 360;
        else if (DRAWN[face]?.[0] === set) sy = 1 - shut;
        else sy = 1 - .85 * (frame.eyeClose || 0);
        eye.drawn.setAttribute('transform', `translate(${f1(cx)} ${f1(cy)}) rotate(${f1(rot)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)}) translate(${f1(-cx)} ${f1(-cy)})`);
      } else {
        setSprite(eye.drawn, undefined);
        const side = i ? -1 : 1;  // the near eye's inner corner is to its right
        const open = (feature.shape === 'ring' ? clamp(feature.ry / feature.rx, 0, 1) * (tilt ? .8 : 1) : clamp(feature.ry / 16, 0, 1)) * (1 - shut);
        // the iris fills most of the eye: it only shifts a little, less in the foreshortened far eye
        const gx = i ? .35 : 1;
        const ix = clamp(clamp((lx + (feature.dx || 0)) * gx, -6 * gx, 6 * gx) * K, eye.room[0], eye.room[1]);
        const iy = Math.min((clamp(ly * .7 + (feature.dy || 0) * .7, -3.5, 3.5) + (feature.shape === 'lid' ? 3 : 0)) * K, eye.room[2]);
        const closing = (1 - clamp(open, 0, 1)) * eye.travel, d = closing * LID_SHARE, rise = closing * (1 - LID_SHARE), tn = Math.tan(tilt * side);
        const [x0, y0, x1, y1] = eye.ball;
        const lidAt = x => poly2(eye.lidFit, clamp(x, x0, x1)) + d + tn * (x - eye.cx);
        const rimAt = x => poly2(eye.rimFit, clamp(x, x0, x1)) - rise + tn * (x - eye.cx) + 4 * clamp(open, 0, 1);
        let path = '';
        for (let x = x0 - 20; x <= x1 + 20; x += 4) path += `${path ? 'L' : 'M'}${f1(x)} ${f1(lidAt(x) - 1)}`;
        for (let x = x1 + 20; x >= x0 - 20; x -= 4) path += `L${f1(x)} ${f1(Math.max(rimAt(x), lidAt(x) - 1))}`;
        eye.lid.setAttribute('d', path + 'Z');
        eye.crease.setAttribute('transform', `translate(0 ${f1(d * .75)})`);
        eye.crease.setAttribute('opacity', clamp(open * 4, 0, 1).toFixed(2));
        eye.irisEl.setAttribute('transform', `translate(${ix.toFixed(2)} ${iy.toFixed(2)})`);
        // the highlights ride on the iris, are pushed down by a closing lid as far as the iris's middle (so a
        // half-shut eye still shines) and take the face's size, quiver and strength
        const [hx, hy, hw, hh] = eye.hl, ph = i ? 1.7 : 0, q = hlNow.quiver < .01 ? 0 : hlNow.quiver;
        const cx = hx + ix + q * .8 * Math.sin(t * 29 + ph) * gx, h = hh * hlNow.scale;
        let cy = hy + iy + q * .6 * Math.sin(t * 37 + ph);
        const under = lidAt(cx) + 2;
        if (cy - h / 2 < under) cy = Math.max(cy, Math.min(under + h / 2, eye.irisMid[1] + iy));
        eye.hlEl.setAttribute('transform', `translate(${f1(cx)} ${f1(cy)}) scale(${hlNow.scale.toFixed(3)}) translate(${f1(-hx)} ${f1(-hy)})`);
        eye.hlEl.setAttribute('opacity', hlNow.alpha.toFixed(2));
        // white four-point stars on the iris, the far eye's foreshortened: inside the eye, so the lid covers them
        eye.glint.setAttribute('opacity', fc.sparkle ? 1 : 0);
        if (fc.sparkle) eye.stars.forEach((star, j) => {
          const [fx, fy, r] = [[-.16, -.2, 24], [.2, .2, 13]][j];
          const R = r * K * (.8 + .3 * Math.sin(t * 7 + j * 2 + i));
          star.setAttribute('transform', `translate(${f1(eye.irisMid[0] + ix + fx * eye.iris[0])} ${f1(eye.irisMid[1] + iy + fy * eye.iris[1])}) scale(${f1(R * (i ? .6 : 1))} ${f1(R)})`);
        });
        // the lashes ride down with the lid and flatten as they close
        eye.lashEl.setAttribute('transform', `translate(${f1(eye.cx)} ${f1(eye.cy + d)}) rotate(${f1(tilt * side * 180 / Math.PI)}) scale(1 ${(.55 + .45 * clamp(open, 0, 1)).toFixed(3)}) translate(${f1(-eye.cx)} ${f1(-eye.cy)})`);
      }
    });

    // brows: the start of a line lifts them once, and now and then a while into it
    if ((frame.talk || 0) > .2) {
      if (t - talkedAt > .8 || (t - flashAt > 2.5 && Math.random() < dt * .4)) flashAt = t;
      talkedAt = t;
    }
    const ft = (t - flashAt) / .5, flash = ft >= 0 && ft < 1 && !BROW_STILL.has(face) ? 7 * Math.sin(Math.PI * ft) ** 2 : 0;
    const pose = BROW[face] || both(0), rate = BROW_RATE[face] || 9;
    eyes.forEach((eye, i) => {
      const now = browNow[i];
      now[0] = lerp(now[0], pose[i][0] + flash - 2 * (frame.blink || 0), ease(rate, dt));
      for (let j = 1; j < 3; j++) now[j] = lerp(now[j], pose[i][j], ease(rate * .75, dt));
      if (!i) browOver = lerp(browOver, BROW_OVER.has(face) ? 1 : 0, ease(14, dt));
      const [bx, by, bw, bh] = art[`neutral-brow-${eye.side}`].rect, toNose = i ? -1 : 1;
      // raising the inner end turns the brow about its middle
      const turn = -toNose * Math.atan2(now[1], WHALE_BROW[i]) * 180 / Math.PI;
      const mx = bx + bw / 2, my = by + bh / 2;
      const move = `translate(${f1(now[2] * toNose)} ${f1(drop * .8 - now[0])}) rotate(${f1(turn)} ${f1(mx)} ${f1(my)}) translate(0 ${f1(my)}) scale(1 ${(1 - 2 * browOver).toFixed(3)}) translate(0 ${f1(-my)})`;
      for (const el of [eye.brow, eye.browOver]) if (el) el.setAttribute('transform', move);
    });

    // mouth: talking opens the happy mouth about its middle, which stays on the mouth line; otherwise the face's own
    const talk = (frame.talk || 0) * (.45 + .45 * Math.abs(Math.sin(t * 17)));
    const yawn = face === 'sleepy' || face === 'waking' ? clamp((Math.max(...fc.gap) - 50) / 14, 0, 1) : 0;
    const gape = Math.max(talk, yawn);
    const m = DRAWN[face]?.[1] ?? MOUTH[face] ?? 'neutral';
    let set = null, sx = 1, sy = 1, bend = null;
    if (gape > .12) { set = face === 'surprised' ? 'wide' : 'happy'; sx = .85 + .15 * gape; sy = .35 + .65 * gape; }
    else if (typeof m === 'number') bend = m;
    else if (Array.isArray(m)) { set = m[0]; sx = sy = m[1]; }
    else set = m;
    setSprite(mouth, set ? art[`${set}-mouth`] : undefined);
    if (set) {
      const [x, y, width, height] = art[`${set}-mouth`].rect, cx = x + width / 2, cy = gape > .12 ? mouthAt[1] : y + height / 2;
      mouth.setAttribute('transform', `translate(0 ${f1(drop)}) translate(${f1(cx)} ${f1(cy)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)}) translate(${f1(-cx)} ${f1(-cy)})`);
    }
    line.setAttribute('visibility', bend === null ? 'hidden' : 'visible');
    if (bend !== null) {
      const [cx, cy] = mouthAt, w = 9 * K;
      line.setAttribute('d', `M${f1(cx - w)} ${f1(cy - bend * 3 * K + drop)}Q${f1(cx)} ${f1(cy + bend * 5 * K + drop)} ${f1(cx + w)} ${f1(cy - bend * 3 * K + drop)}`);
    }
  }
  /** Call once the fringe is in place: the brows again, over it. */
  draw.finish = parent => { for (const eye of eyes) { eye.browOver = image(parent, art[`neutral-brow-${eye.side}`]); eye.browOver.setAttribute('opacity', .55); } };
  return draw;
}
