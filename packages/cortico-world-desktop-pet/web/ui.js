/** The pages' round buttons: icons (24 units, currentColor) and the theme switch. */
import { ICONS } from './icons.js';
export { ICONS };
import { t } from './i18n.js';

export const f = n => Math.round(n * 10) / 10;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** A bubble's border in pixels (pet.css `.bubble`). */
export const BUBBLE_BORDER = 2.5;
/**
 * The width a bubble tail's slanted line is drawn at on a display of `dpr` device pixels per pixel (`--tail-line`,
 * pet.css): the width the border is drawn at there, which Chromium rounds down to whole device pixels (2px of the 2.5
 * at 100%), so the tail carries as much ink along its length as the border does.
 */
export const tailLine = (dpr) => Math.max(1, Math.floor(BUBBLE_BORDER * dpr)) / dpr;

/**
 * Bubbles up to TAIL_CENTER wide (empty, or a word or two) point their tail from their middle; wider ones move it over
 * to Coo by TAIL_FOLLOW wide. Between the two it slides, so a bubble growing as the line types out carries its tail
 * along with it.
 */
export const TAIL_CENTER = 70, TAIL_FOLLOW = 130;
/**
 * How far from a bubble's side its tail's tip keeps, at bubble size 1: the tail's base reaches 10.25px either side of
 * the tip (pet.css `.bubble::before`) and the corner rounds over 18px (`.bubble` border-radius), both grown with
 * `--bubble-size`, so the base stays on the border's straight run. The narrowest bubble (`.bubble` min-width, 58px)
 * leaves room for it on both sides.
 */
export const TAIL_EDGE = 29;
/** Where the tail's tip sits along a bubble `bw` wide whose left edge is `x` left of Coo, at bubble size `size`. */
export function tailAt(bw, x, size = 1) {
  const k = clamp((bw - TAIL_CENTER) / (TAIL_FOLLOW - TAIL_CENTER), 0, 1), edge = Math.min(TAIL_EDGE * size, bw / 2);
  return bw / 2 + (clamp(x, edge, bw - edge) - bw / 2) * k;
}

/**
 * The narrowest width `el` can take without its text wrapping into more lines than at its widest: a wrapped line no
 * longer leaves its bubble as wide as the widest it may be with blank space after the shorter lines, and the lines come
 * out about as long as each other (the search react-wrap-balancer runs). `el` is laid out with its whole text and
 * nothing clamping its height, and measured at its widest under its style sheet; its own width and max-width are left
 * as they were. Returns the width to cap it at in pixels, border and padding in.
 */
export function balancedWidth(el) {
  const keep = [el.style.width, el.style.maxWidth];
  el.style.width = el.style.maxWidth = '';
  const widest = el.offsetWidth, height = el.offsetHeight;
  let lo = 0, hi = widest;
  while (hi - lo > 1) {
    const mid = (lo + hi) / 2;
    el.style.width = mid + 'px';
    if (el.offsetHeight > height) lo = mid; else hi = mid;
  }
  // offsetWidth rounds the widest down by under a pixel (172 of 172.4), and a width at the edge wraps the text: the
  // width is checked as the caller will use it, a max-width, and grows a pixel at a time until it holds, at most to
  // the widest plus that pixel.
  el.style.width = '';
  let w = Math.ceil(hi);
  for (el.style.maxWidth = w + 'px'; el.offsetHeight > height && w <= widest; el.style.maxWidth = w + 'px') w++;
  [el.style.width, el.style.maxWidth] = keep;
  return w;
}

/** Pixels between a body's side and the controls beside it. */
export const CONTROL_GAP = 10;

/**
 * Where the controls around the body sit, from `l`, its layout as body-host.js reads it: each side's reach out from
 * where it stands (`left`, `right`; `side.reachLeft`, `side.reachRight`), its side point's height (`y`, followed every
 * frame, so the controls rise and fall with its breath), over its head (`head`) and its box's top (`top`).
 * Taken when `held` is null (the controls were just shown), when another `body` is on screen, when the body is picked
 * up, flies or comes down, when it starts or stops giving a `y`, and when it comes to rest after moving, they
 * otherwise move only as far as the body moves: with where it stands, or with its side point while it is carried or in
 * the air. Breath, a squash, a swinging tail or a sway in place leave them where they are across; a side that comes to
 * reach further (the figure's `extent`) pushes them out at once. `taken` says these were taken anew from controls
 * already shown, which the page glides to their new place.
 */
export function holdControls(held, l, body = null) {
  const { box, side } = l, carried = l.mode === 'drag' || l.mode === 'air';
  const at = carried ? { x: side.x, y: side.y } : { x: l.x, y: l.y ?? null };
  const moving = !!l.moving, left = at.x - side.reachLeft - CONTROL_GAP, right = at.x + side.reachRight + CONTROL_GAP;
  if (!held || held.body !== body || held.carried !== carried || (held.at.y === null) !== (at.y === null) || (held.moving && !moving)) {
    const head = l.head ?? { x: box.x + box.w / 2, y: box.y };
    return { body, carried, moving, taken: !!held, at, left, right, y: side.y, top: box.y, head };
  }
  const dx = at.x - held.at.x, dy = at.y === null ? 0 : at.y - held.at.y;
  return {
    body, carried, moving, taken: false, at, y: side.y, top: held.top + dy, head: { x: held.head.x + dx, y: held.head.y + dy },
    left: Math.min(held.left + dx, left), right: Math.max(held.right + dx, right),
  };
}

/**
 * The most of a preview's room (its width, or its height above the floor) a body fills there. The share has no
 * derivation: the quarter left is the room around the body.
 */
export const PREVIEW_FILL = .75;
/**
 * How far past PREVIEW_FILL a box may come before the body is drawn smaller: the kit's breath stretches a body 1.6%
 * taller, so a box at the limit that only breathes keeps its size.
 */
const PREVIEW_SLACK = 1.03;
/**
 * A body's scale in a preview (the dressing page's, the 开始 page's), apart from the desktop size setting: `base`,
 * or less for a pack drawn `intrinsicScale` times the kit's square that would fill more than PREVIEW_FILL of `room` pixels.
 */
export function previewFit(base, room, intrinsicScale) {
  return Math.min(base, PREVIEW_FILL * room / (256 * intrinsicScale));
}
/**
 * Preview scale `S`, shrunk when the box the body reports (`box`, stage pixels at `S`) fills more than PREVIEW_FILL
 * of `room` pixels, past PREVIEW_SLACK: a body larger than its pack says still fits. The pages only ever shrink a
 * body this way, until the pack or the room changes: one whose box reaches out now and then (a wing, a tall accessory
 * put on and taken off) keeps the smaller size instead of growing and shrinking with it.
 */
export function shrinkToBox(S, room, box) {
  const over = Math.max(box.w, box.h) / (PREVIEW_FILL * room);
  return over > PREVIEW_SLACK ? S / over : S;
}

/** Whether something `w` wide laid from `right` stays on a page `pageWidth` wide (`layBeside` puts it on the right then). */
export const fitsRight = (w, right, pageWidth) => right + w <= pageWidth - 8;

/**
 * Lays a grid of buttons (`grid-auto-flow: column`) at the given left or right edge of the body, on the right unless that
 * runs off a page `pageWidth` wide. On the left its columns run right to left, so the first column is next to the body
 * on either side and a button keeps its place relative to the body whichever side the grid takes. `--dx` points the
 * pop-in back at the body. Returns whether the grid went on the right.
 */
export function layBeside(el, left, right, pageWidth) {
  const w = el.offsetWidth;
  const onRight = fitsRight(w, right, pageWidth);
  el.style.left = f(clamp(onRight ? right : left - w, 8, pageWidth - w - 8)) + 'px';
  el.style.direction = onRight ? '' : 'rtl';
  el.style.setProperty('--dx', onRight ? '-16px' : '16px');
  return onRight;
}

/**
 * The http(s) addresses written out in `text`, as [start, end) pairs. An address runs to the first
 * space or non-ASCII character, so one written straight into Chinese prose ends there; a sentence's
 * closing punctuation is left out. Only written-out addresses become links: the text of a link is
 * where it goes.
 */
export function urlRanges(text) {
  const out = [];
  for (const m of text.matchAll(/https?:\/\/[!-~]+/g)) {
    let url = m[0];
    // a closing bracket stays when the address opened it, as in a wiki title
    while (/[.,;:!?'"]$/.test(url) || (/[)\]}>]$/.test(url) && count(url, OPENERS[url.at(-1)]) < count(url, url.at(-1)))) url = url.slice(0, -1);
    try { new URL(url); } catch { continue; }
    out.push([m.index, m.index + url.length]);
  }
  return out;
}
const OPENERS = { ')': '(', ']': '[', '}': '{', '>': '<' };
const count = (s, c) => s.split(c).length - 1;

/** The first `n` characters of `text` as nodes of `doc`; an address typed out in full is a link that opens outside the window. */
export function linked(text, n = text.length, doc = document) {
  const frag = doc.createDocumentFragment();
  let at = 0;
  for (const [start, end] of urlRanges(text)) {
    if (end > n) break;
    const a = Object.assign(doc.createElement('a'), { href: text.slice(start, end), target: '_blank', rel: 'noopener noreferrer' });
    a.textContent = text.slice(start, end);
    frag.append(text.slice(at, start), a);
    at = end;
  }
  frag.append(text.slice(at, n));
  return frag;
}

/** Sets `theme` ('dark' | 'light') on the page; `button`, when given, shows the mode a click switches to. */
export function applyTheme(theme, button) {
  document.documentElement.dataset.theme = theme;
  if (button) themeButton(theme, button);
}
/** Draws `button` as the switch away from `theme`, without changing the page's theme. */
function themeButton(theme, button) {
  const toLight = theme === 'dark';
  button.innerHTML = toLight ? ICONS.sun : ICONS.moon;
  button.title = t(toLight ? 'theme.toLight' : 'theme.toDark');
  button.setAttribute('aria-label', button.title);
}
