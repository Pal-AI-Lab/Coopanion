/** The ring in a round `.extension-get` button while its work runs: turning, or filled to `ringShare`. */
const SVG = 'http://www.w3.org/2000/svg';
/** The arc's length in the ring's own units (r = 13), as `stroke-dasharray` in styles.css has it. */
const ROUND = 82;

export function progressRing(doc: Document): SVGSVGElement {
  const ring = doc.createElementNS(SVG, 'svg');
  ring.setAttribute('viewBox', '0 0 32 32'); ring.setAttribute('class', 'extension-get-ring'); ring.setAttribute('aria-hidden', 'true');
  for (const cls of ['track', 'arc']) {
    const circle = doc.createElementNS(SVG, 'circle');
    for (const [key, value] of Object.entries({ cx: '16', cy: '16', r: '13', class: cls })) circle.setAttribute(key, value);
    ring.append(circle);
  }
  return ring;
}

/** Fills the ring to `share` (0 to 1); null lets it turn. */
export function ringShare(ring: SVGSVGElement, share: number | null): void {
  ring.classList.toggle('is-share', share !== null);
  ring.querySelector<SVGElement>('.arc')!.style.strokeDashoffset = share === null ? '' : String(ROUND * (1 - share));
}
