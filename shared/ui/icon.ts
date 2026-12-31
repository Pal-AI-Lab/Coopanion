/** One of the app's icons (desktop-pet web/icons.js) as an SVG, for the parts the panels share. */
import { SHAPES } from 'cortico-world-desktop-pet/web/icons.js';

const NS = 'http://www.w3.org/2000/svg';

export function drawIcon(doc: Document, name: string, strokeWidth: number, cls = ''): SVGSVGElement {
  const svg = doc.createElementNS(NS, 'svg');
  if (cls) svg.setAttribute('class', cls);
  const attrs = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': String(strokeWidth), 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
  for (const [key, value] of Object.entries(attrs)) svg.setAttribute(key, value);
  for (const [tag, own] of SHAPES[name]!) {
    const part = doc.createElementNS(NS, tag);
    for (const [key, value] of Object.entries(own)) part.setAttribute(key, value);
    svg.append(part);
  }
  return svg;
}
