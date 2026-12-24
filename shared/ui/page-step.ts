import { drawIcon } from './icon.ts';
import './page-step.css';

/** Makes `button` a page-turning button: its words with a chevron on the side it turns to. The page number between the two takes the class `page-of`. */
export function pageStep(button: HTMLButtonElement, side: 'prev' | 'next'): HTMLButtonElement {
  const svg = drawIcon(button.ownerDocument, side === 'prev' ? 'chevron-left' : 'chevron-right', 1.6);
  button.classList.add('page-step');
  if (side === 'prev') button.prepend(svg); else button.append(svg);
  return button;
}
