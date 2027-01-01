/** Telling colours apart as the eye does, so that what would melt into its ground can be set off from it. */

/** `#rgb` or `#rrggbb` as [r, g, b]; null for anything else. */
export function rgbOf(css) {
  let h = css.trim().replace('#', '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return /^[0-9a-f]{6}$/i.test(h) ? [n >> 16, (n >> 8) & 255, n & 255] : null;
}

const lin = (c) => (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
/** [r, g, b] as [lightness, a, b] in OKLab. */
export function oklab([r, g, b]) {
  r = lin(r / 255); g = lin(g / 255); b = lin(b / 255);
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b);
  const m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b);
  const s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s];
}

/** OKLab distance under which a colour melts into the one behind it. */
const SAME_COLOR = .15;
/** Whether two colours, each as `oklab` gives it, are close enough to melt into each other. */
export const melts = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < SAME_COLOR;
