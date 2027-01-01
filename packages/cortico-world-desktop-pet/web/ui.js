/** The pages' round buttons: icons (24 units, currentColor) and the theme switch. */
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

const icon = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
// eight flat teeth around a hub
const gear = icon(`<path d="${Array.from({ length: 32 }, (_, i) => {
  const a = (i - .5) * Math.PI / 16, r = i % 4 < 2 ? 9.6 : 7.2;
  return `${i ? 'L' : 'M'}${f(12 + r * Math.cos(a))} ${f(12 + r * Math.sin(a))}`;
}).join('')}Z"/><circle cx="12" cy="12" r="3"/>`);
export const ICONS = {
  chat: icon('<path d="M6 4.5h12a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-6l-4.5 3.5v-3.5H6a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3z"/>'),
  moon: icon('<path d="M20 14.6A8.2 8.2 0 1 1 9.4 4a6.6 6.6 0 0 0 10.6 10.6z"/>'),
  sun: icon('<circle cx="12" cy="12" r="4"/><path d="M12 2.8v1.6M12 19.6v1.6M2.8 12h1.6M19.6 12h1.6M5.5 5.5l1.1 1.1M17.4 17.4l1.1 1.1M5.5 18.5l1.1-1.1M17.4 6.6l1.1-1.1"/>'),
  play: icon('<path d="M8 5.5v13l10.5-6.5z"/>'),
  pause: icon('<path d="M9 5.5v13M15 5.5v13"/>'),
  settings: gear,
  power: icon('<path d="M12 3.5v8M7.2 6.3a8 8 0 1 0 9.6 0"/>'),
  mic: icon('<rect x="8.5" y="3" width="7" height="11.5" rx="3.5"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'),
  // the same microphone struck through
  micOff: icon('<rect x="8.5" y="3" width="7" height="11.5" rx="3.5"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M4 4l16 16"/>'),
  sound: icon('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>'),
  soundOff: icon('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>'),
  // a frame open at its top right corner, a smaller corner inside it and an arrow out to the open corner: the size on screen
  resize: icon('<path d="M11 3.5H5.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2V13"/><path d="M13.5 15H9v-4.5"/><path d="M20.5 3.5 10 14M15 3.5h5.5V9"/>'),
  // a circle half filled: the transparency slider
  fade: icon('<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 0 0 17z" fill="currentColor"/>'),
  // a screen with a pointer on it: computer use, and struck through while it is off
  computer: icon('<rect x="3" y="4" width="18" height="12.5" rx="2"/><path d="M8.5 20.5h7M12 16.5v4"/><path d="m10 7.5 1.6 5.2 1.1-2 2.1-1.1z"/>'),
  computerOff: icon('<rect x="3" y="4" width="18" height="12.5" rx="2"/><path d="M8.5 20.5h7M12 16.5v4"/><path d="m10 7.5 1.6 5.2 1.1-2 2.1-1.1z"/><path d="M4 3l16 16"/>'),
  // a T-shirt: the dressing page
  shirt: icon('<path d="M8.5 3.5 4 6l-1.5 4.5L6 12v8.5h12V12l3.5-1.5L20 6l-4.5-2.5a3.5 3.5 0 0 1-7 0z"/>'),
  eye: icon('<path d="M3 12s3.2-6 9-6 9 6 9 6-3.2 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="3"/>'),
  // the chat page: the typing box's button that carries the draft there, and the mark on what was sent from it
  expand: icon('<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>'),
  // an arrow up: the typing box's send button, drawn on a round button
  send: icon('<path d="M12 18.5v-13M6.5 11 12 5.5l5.5 5.5"/>'),
  // a page that opens in the browser
  external: icon('<path d="M14 4h6v6M20 4l-8.5 8.5M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>'),
  // three stacked layers: the list of Worlds
  boxes: icon('<path d="m12 4 7 4-7 4-7-4 7-4Z"/><path d="m5 12 7 4 7-4"/><path d="m5 16 7 4 7-4"/>'),
  // a pointer over a dashed window: clicks pass through to what lies below
  through: icon('<path d="m4 4 5.2 13 1.9-5.4 5.4-1.9z"/><path d="M14 14h6.5v6.5H14z" stroke-dasharray="2 2.2"/>'),
  eyeOff: icon('<path d="M3 12s3.2-6 9-6c1.6 0 3 .4 4.2 1M21 12s-3.2 6-9 6c-1.6 0-3-.4-4.2-1"/><path d="M9.9 14.1a3 3 0 0 1 4.2-4.2M4 4l16 16"/>'),
  // how much the pet walks on its own, as a gauge: low, middle, high
  roam_off: icon('<path d="M4 16a8 8 0 0 1 16 0"/><path d="M12 16 7 13.2"/><circle cx="12" cy="16" r="1.2" fill="currentColor"/>'),
  roam_calm: icon('<path d="M4 16a8 8 0 0 1 16 0"/><path d="M12 16V10"/><circle cx="12" cy="16" r="1.2" fill="currentColor"/>'),
  roam_free: icon('<path d="M4 16a8 8 0 0 1 16 0"/><path d="M12 16l5-2.8"/><circle cx="12" cy="16" r="1.2" fill="currentColor"/><path d="M19.5 6.5l1.5-1.5M21 10h1.5"/>'),
  // the personas the introduction offers (pet.css gives each its move when picked): a magnifier, a goblet, a hammer,
  // a heart, a snowflake, the whale with its spout
  persona_coo: icon('<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>'),
  persona_grail: icon('<path d="M6.5 4h11v3.5a5.5 5.5 0 0 1-11 0z"/><path d="M12 13v6M8 20h8"/>'),
  persona_forge: icon('<path d="M12.5 5.5l3-3 5 5-3 3z"/><path d="M14 9l-9.5 9.5"/>'),
  persona_heart: icon('<path d="M12 19.5s-7-4.3-7-9.6a3.9 3.9 0 0 1 7-2.4 3.9 3.9 0 0 1 7 2.4c0 5.3-7 9.6-7 9.6z"/>'),
  persona_winter: icon('<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/><path d="M9.5 4.5L12 6l2.5-1.5M9.5 19.5L12 18l2.5 1.5"/>'),
  persona_whale: icon('<path d="M3 13c0-3 2.6-5 6.5-5 3.3 0 5.4 1.6 7 3.3.8.8 1.6 1.2 2.5 1.2"/><path d="M3 13c0 3.1 3 5 7.5 5 4.4 0 7.5-2.2 8.5-5.5"/><path d="M19 12.5c.2-1.8 1-3.2 2.5-4-1.6-.2-2.8.3-3.6 1.4-.4-1.4-1.4-2.2-3-2.4"/><path class="spout" d="M8 5.5V3.5M6.3 4.3 8 5.5l1.7-1.2"/><circle cx="7" cy="12" r=".6" fill="currentColor"/>'),
  // activity above the pet; separate parts let each small icon move in its own way
  status_think: icon('<circle cx="4" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="20" cy="12" r="1.5"/>'),
  status_read: icon('<path d="M6 3h9l4 4v14H6zM14 3v5h5"/><path class="scan" d="M9 11h7"/>'),
  status_browse: icon('<path d="M3 19V5h7l2 3h9v11"/><path class="flap" d="M3 19 5 10h17l-3 9z"/>'),
  status_search: icon('<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>'),
  status_write: icon('<path d="m5 15 11-11 4 4L9 19l-5 1zM13 7l4 4M5 15l4 4"/>'),
  status_delete: icon('<path d="m6 8 1 13h10l1-13M10 11v6M14 11v6"/><path class="lid" d="M4 6h16M9 6V3h6v3"/>'),
  status_save: icon('<path d="M4 15v6h16v-6"/><path class="arrow" d="M12 3v12m-4-4 4 4 4-4"/>'),
  status_look: icon('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle class="pupil" cx="12" cy="12" r="2.5"/>'),
  status_click: icon('<path d="m5 3 3 17 4-6 7-2z"/><path class="ripple" d="M3 7H1M8 2V1M2 2l1 1"/>'),
  status_scroll: icon('<rect x="5" y="2" width="14" height="20" rx="7"/><path class="wheel" d="M12 6v5m-2-3 2-2 2 2"/>'),
  status_type: icon('<path d="M3 20h18"/><g class="keycap"><rect x="5" y="4" width="14" height="12" rx="3"/><path d="M9 8h6m-3 0v5"/></g>'),
  status_wait: icon('<path d="M5 3h14M5 21h14M7 3v4l10 10v4M17 3v4L7 17v4M9 6h6M9 19h6"/>'),
  status_alarm: icon('<circle cx="12" cy="13" r="7"/><path d="M12 9v4l3 2M3 5l3-3M18 2l3 3M7 20l-2 2M17 20l2 2"/>'),
  status_work: gear,
  pencil: icon('<path d="M4 20l1-4.5L15.5 5a2.1 2.1 0 0 1 3 3L8 18.5zM13.5 7l3 3"/>'),
  /** A five-pointed star: save the look worn as a new one. */
  addLook: icon('<path d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9z"/>'),
  /** A floppy disk: save the changes to the look picked. */
  saveLook: icon('<path d="M6 4h9.6L20 8.4V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/><path d="M8 4v4.6h6.6V4M7.4 20v-6.6h9.2V20"/>'),
  undo: icon('<path d="M9 14.5 4 9.5l5-5"/><path d="M4 9.5h9.5a6 6 0 0 1 0 12H11"/>'),
  redo: icon('<path d="m15 14.5 5-5-5-5"/><path d="M20 9.5h-9.5a6 6 0 0 0 0 12H13"/>'),
  // two arrows crossing over
  shuffle: icon('<path d="M3 7h2.6c1.3 0 2.5.6 3.2 1.7l4.4 6.6c.7 1.1 1.9 1.7 3.2 1.7H20.5M3 17h2.6c1.3 0 2.5-.6 3.2-1.7l.5-.8M12.7 9.5l.5-.8c.7-1.1 1.9-1.7 3.2-1.7h4.1"/><path d="m17.8 4.2 2.8 2.8-2.8 2.8M17.8 14.2l2.8 2.8-2.8 2.8"/>'),
  close: icon('<path d="M18 6 6 18M6 6l12 12"/>'),
  // a part left empty
  nothing: icon('<circle cx="12" cy="12" r="8.5"/><path d="m6 18 12-12"/>'),
  back: icon('<path d="m15 18-6-6 6-6"/>'),
  forward: icon('<path d="m9 18 6-6-6-6"/>'),
  check: icon('<path d="m5.5 12.5 4.3 4.3 8.7-9.3"/>'),
  info: icon('<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 7.8h.01"/>'),
  trash: icon('<path d="M4 6.5h16M9.5 6.5V4.5h5v2M6.5 6.5l1 13.5h9l1-13.5M10 10.5v6M14 10.5v6"/>'),
};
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
