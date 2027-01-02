/** A QR code as SVG: black on white with the four-module white margin in every colour scheme, since some scanners do not read inverted codes. */
import { encode } from 'uqr';

const SVG_NS = 'http://www.w3.org/2000/svg';
const QUIET_ZONE = 4;
/** Whole pixels, so that every module is drawn the same size. */
const MODULE_PX = 5;

export function qrCode(doc: Document, text: string, label: string): SVGSVGElement {
  const { size, data } = encode(text, { ecc: 'M', border: QUIET_ZONE });
  const shape = (tag: 'svg' | 'rect' | 'path', attrs: Record<string, string>): SVGElement => {
    const el = doc.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
    return el;
  };
  const dark = data.flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x} ${y}h1v1h-1z`] : []))).join('');
  const svg = shape('svg', { width: String(size * MODULE_PX), height: String(size * MODULE_PX), viewBox: `0 0 ${size} ${size}`, class: 'qrcode', role: 'img', 'aria-label': label, 'shape-rendering': 'crispEdges' });
  svg.append(shape('rect', { width: String(size), height: String(size), fill: '#fff' }), shape('path', { d: dark, fill: '#000' }));
  return svg as SVGSVGElement;
}
