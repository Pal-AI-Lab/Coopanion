import './page-step.css';

/** Makes `button` a page-turning button: its words with a chevron on the side it turns to. The page number between the two takes the class `page-of`. */
export function pageStep(button: HTMLButtonElement, side: 'prev' | 'next'): HTMLButtonElement {
  const doc = button.ownerDocument;
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [key, value] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(key, value);
  const path = doc.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', side === 'prev' ? 'm15 18-6-6 6-6' : 'm9 18 6-6-6-6');
  svg.append(path);
  button.classList.add('page-step');
  if (side === 'prev') button.prepend(svg); else button.append(svg);
  return button;
}
