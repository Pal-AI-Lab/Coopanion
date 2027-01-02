/** Reading, writing and converting colours, for the pet's pages and (bundled) the settings window. */
const clamp = (v, max) => Math.min(max, Math.max(0, v));

/** `#rgb` or `#rrggbb`, the `#` left out or not, as `#rrggbb`; null for anything else. */
export function parseHex(text) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim())?.[1].toLowerCase();
  return m ? `#${m.length === 3 ? [...m].map((c) => c + c).join('') : m}` : null;
}

/** `#rgb` or `#rrggbb` as [r, g, b]; null for anything else. */
export function rgbOf(css) {
  let h = css.trim().replace('#', '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return /^[0-9a-f]{6}$/i.test(h) ? [n >> 16, (n >> 8) & 255, n & 255] : null;
}

/** [r, g, b] 0–255 as `#rrggbb`. */
export const hexOf = (rgb) => `#${rgb.map((v) => Math.round(clamp(v, 255)).toString(16).padStart(2, '0')).join('')}`;

/** [r, g, b] 0–255 → [hue 0–360, saturation 0–1, value 0–1]. */
export function rgbToHsv([r, g, b]) {
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, max ? d / max : 0, max / 255];
}
export function hsvToRgb([h, s, v]) {
  const at = (n) => { const k = (n + h / 60) % 6; return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))); };
  return [at(5), at(3), at(1)];
}
/** Between HSV and HSL, whose hue is the same. */
export function hsvToHsl([h, s, v]) {
  const l = v * (1 - s / 2);
  return [h, l > 0 && l < 1 ? (v - l) / Math.min(l, 1 - l) : 0, l];
}
export function hslToHsv([h, s, l]) {
  const v = l + s * Math.min(l, 1 - l);
  return [h, v ? 2 * (1 - l / v) : 0, v];
}
