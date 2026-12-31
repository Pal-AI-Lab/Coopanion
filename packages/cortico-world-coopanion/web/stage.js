/**
 * The stage the pet stands on outside the desktop: the pet page in a browser tab (the settings window's
 * preview) and the dressing page's preview. The dotted wall answers the pointer (a soft light follows it,
 * the dots under it grow and take the pet's eye color; pet.css `.wall`), the floor carries a row of
 * taskbar-like icons, and a round button at the top left switches the pet between night and day
 * (`POST /api/prefs`, as the dressing page saves it).
 */
import { colorOf } from './coo/coo.js';
import { rgbOf } from './colour.js';
import { melts, oklab } from './near-colour.js';
import { applyTheme } from './ui.js';
import { motionLevel } from './motion-level.js';
import { approachShare } from './motion-frames.js';

const line = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
/** Decoration only: what a taskbar usually holds. */
const DOCK = [
  '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  '<path d="M3.5 7.5a2 2 0 0 1 2-2h3.8l2 2h7.2a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.3 3.5 5.2 3.5 8.5s-1.1 6.2-3.5 8.5c-2.4-2.3-3.5-5.2-3.5-8.5s1.1-6.2 3.5-8.5z"/>',
  '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="m4 7 8 6 8-6"/>',
  '<path d="M9 17.5V6.5l10-2v11"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/>',
  '<rect x="3.5" y="4.5" width="17" height="12" rx="2"/><path d="M8.5 20h7M12 16.5V20"/>',
];

/** Radii of the light and of the lens that shows the grown dots, in pixels (pet.css sizes them the same). */
const GLOW = 280, LENS = 150;
/** How fast the light closes on the pointer, per second: .18 of the way each frame at 60 frames a second, on any display. */
const EASE_RATE = 12;

/**
 * Lights the wall `wall` under the pointer: a soft light and a round lens of bigger dots in the body's color (setGlow) follow it
 * (pet.css `.wall-glow`, `.wall-lens`). Both are layers of their own moved by `transform` only, eased frame by
 * frame, so the browser composites them instead of repainting the wall (and the pet on it) as the pointer moves.
 * The lens holds a dot grid moved the other way, so its dots stay on the wall's own dots. `area` takes the pointer
 * (the stage, which lies over the wall).
 */
export function lightWall(wall, area = wall) {
  wall.classList.add('wall');
  const layer = (cls) => { const e = document.createElement('div'); e.className = cls; e.setAttribute('aria-hidden', 'true'); return e; };
  const glow = layer('wall-glow'), lens = layer('wall-lens'), grid = layer('wall-lens-grid');
  lens.append(grid);
  wall.prepend(glow, lens);
  let x = 0, y = 0, tx = 0, ty = 0, lit = false, frame = 0, last = 0;
  const place = () => {
    glow.style.transform = `translate3d(${x - GLOW}px, ${y - GLOW}px, 0)`;
    lens.style.transform = `translate3d(${x - LENS}px, ${y - LENS}px, 0)`;
    grid.style.transform = `translate3d(${LENS - x}px, ${LENS - y}px, 0)`;
  };
  const step = (now) => {
    const k = approachShare(EASE_RATE, (now - last) / 1000);
    last = now;
    x += (tx - x) * k; y += (ty - y) * k;
    if (Math.abs(tx - x) + Math.abs(ty - y) < .3) { x = tx; y = ty; frame = 0; } else frame = requestAnimationFrame(step);
    place();
  };
  area.addEventListener('pointermove', (e) => {
    // the light that follows the pointer is decoration: full motion only
    if (motionLevel(window) !== 'high') { if (lit) { lit = false; wall.classList.remove('wall-lit'); } return; }
    const r = wall.getBoundingClientRect();
    tx = e.clientX - r.left; ty = e.clientY - r.top;
    // coming in, the light starts where the pointer is instead of sliding over from where it left
    if (!lit) { x = tx; y = ty; place(); lit = true; wall.classList.add('wall-lit'); }
    if (!frame) { last = performance.now(); frame = requestAnimationFrame(step); }
  });
  area.addEventListener('pointerleave', () => { lit = false; wall.classList.remove('wall-lit'); });
}

/**
 * The light's color for the body on the stage (`pack` as /api/figures lists it, `skin` the pet's skin): Coo's eye
 * color; another pack's accent for the picked colors (its preset's, else the first picked option's that names one);
 * null when the pack names none, and the light takes the settings window's theme color (pet.css `--glow`).
 */
export function glowColor(pack, skin) {
  if (!pack || pack.id === 'coo') return 'var(--skin-eye)';
  const scheme = skin?.scheme || pack.presets?.[0]?.id || '';
  const hex = (c) => (typeof c === 'string' && /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(c) ? c : null);
  const preset = (pack.presets ?? []).find((p) => p.id === scheme);
  if (hex(preset?.accent)) return preset.accent;
  // the scheme names one option per axis, in the axes' order
  const parts = scheme.split('-');
  for (const [i, axis] of (pack.axes ?? []).entries()) {
    const option = (axis.options ?? []).find((o) => o.id === parts[i]);
    if (hex(option?.accent)) return option.accent;
  }
  return null;
}

/**
 * The page's theme color (`--skin-eye`: the bubble's picked cards, step dots and marks) for another pack's body: its
 * preset's settings-window color, light and dark, else its accent for both; null for Coo, whose palette sets it.
 */
export function accentColors(pack, skin) {
  if (!pack || pack.id === 'coo') return null;
  const preset = (pack.presets ?? []).find((p) => p.id === (skin?.scheme || pack.presets?.[0]?.id));
  const light = preset?.console?.light?.a, dark = preset?.console?.dark?.a;
  if (light && dark) return { light, dark };
  const one = glowColor(pack, skin);
  return one ? { light: one, dark: one } : null;
}

/**
 * The style that colours the bot's bubbles for the body on the stage: its preset's `bubble` colours, else its pack's
 * (src/packs.ts); '' for a pack that names none. The person's own lines (`.heard`) keep the page's colours.
 */
export function bubbleCss(pack, skin) {
  if (!pack) return '';
  const preset = (pack.presets ?? []).find((p) => p.id === (skin?.scheme || pack.presets?.[0]?.id));
  const b = preset?.bubble ?? pack.bubble;
  if (!b?.light || !b?.dark) return '';
  const vars = (c) => `--surface:${c.fill};--text:${c.text};--skin-ink:${c.line}`;
  const sel = 'html:root .bubble:not(.heard)';
  return `${sel}{${vars(b.light)}}@media (prefers-color-scheme: dark){html:root:not([data-theme="light"]) .bubble:not(.heard){${vars(b.dark)}}}html:root[data-theme="dark"] .bubble:not(.heard){${vars(b.dark)}}`;
}

/** The opacity of a body's halo when fully on. */
export const HALO_STRENGTH = .5;
/** Whether Coo in `skin` would melt into the page's wall: the body then has the halo it has over a screen of its colour. */
export function hiddenOnWall(skin, dark) {
  const wall = rgbOf(getComputedStyle(document.documentElement).getPropertyValue('--wall'));
  return !!wall && skin.figure === 'coo' && melts(oklab(rgbOf(colorOf(skin, 'body', dark))), oklab(wall));
}

/** Colors the light on `wall` (glowColor's answer). */
export function setGlow(wall, color) {
  if (color) wall.style.setProperty('--glow', color);
  else wall.style.removeProperty('--glow');
}

/** Fills `floor` with the row of icons, centred. */
export function dressFloor(floor) {
  const row = document.createElement('div');
  row.className = 'floor-icons';
  row.setAttribute('aria-hidden', 'true');
  row.innerHTML = DOCK.map(line).join('');
  floor.append(row);
}

/**
 * The night/day button, top left of `parent`. `getTheme` gives the pet's theme now; `onSwitch` hears the
 * new one at once. The switch is saved through the pet's server (or by `save`, when given), whose answer
 * comes back as prefs: `show(theme)` redraws the button then, and puts the theme on the page (ui.js applyTheme).
 */
export function modeButton(parent, getTheme, onSwitch, save = (theme) => fetch('/api/prefs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ theme }) }).catch(() => {})) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'stage-mode';
  b.addEventListener('pointerdown', (e) => e.stopPropagation());
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    const theme = getTheme() === 'dark' ? 'light' : 'dark';
    show(theme);
    onSwitch?.(theme);
    save(theme);
  });
  const show = (theme) => applyTheme(theme, b);
  show(getTheme());
  parent.append(b);
  return { el: b, show };
}

/**
 * Tells the settings window embedding this page that it has drawn itself in its own colors (`companion:painted`),
 * two frames after the call: the window keeps the frame hidden until then, so it does not flash the browser's
 * default white or the page's starting theme. The message carries nothing, so any origin may read it.
 */
export function announcePainted() {
  if (window.parent === window) return;
  requestAnimationFrame(() => requestAnimationFrame(() => window.parent.postMessage({ type: 'companion:painted' }, '*')));
}
