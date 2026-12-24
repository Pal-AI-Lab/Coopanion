/** Pictures over the whole window: the arrow buttons and keys page through them; Esc, the close button or a click beside the picture closes it, and a click on the only picture too. */
import type { Disposable } from 'cortico/web/shared/client-panel.ts';
import { icon, type ConsoleIconName } from './icons.ts';
import { S } from './strings.ts';

export interface LightboxImage { src: string; alt: string }

/** A round button with an icon, named for the keyboard and screen readers. */
export function roundButton(doc: Document, cls: string, name: ConsoleIconName, label: string, onClick: () => void, signal: AbortSignal): HTMLButtonElement {
  const button = doc.createElement('button');
  button.type = 'button'; button.className = cls;
  button.setAttribute('aria-label', label);
  button.append(icon(doc, name));
  button.addEventListener('click', onClick, { signal });
  return button;
}

/** Opens `images` at `start`; it closes with `signal`. */
export function openLightbox(doc: Document, images: readonly LightboxImage[], start: number, signal: AbortSignal): Disposable {
  if (signal.aborted || !images.length) return { dispose() {} };
  const open = new AbortController();
  const dialog = doc.createElement('dialog');
  dialog.className = 'lightbox';
  dialog.setAttribute('aria-label', S.imageFallback);
  const figure = doc.createElement('figure');
  figure.className = 'lightbox-figure';
  const img = doc.createElement('img');
  img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
  const count = doc.createElement('figcaption');
  count.className = 'lightbox-count';
  figure.append(img, count);
  let index = start;
  const show = (to: number) => {
    index = (to + images.length) % images.length;
    img.src = images[index].src; img.alt = images[index].alt;
    count.textContent = images.length > 1 ? `${index + 1} / ${images.length}` : '';
  };
  const close = roundButton(doc, 'lightbox-button lightbox-close', 'close', S.closeImage, () => dialog.close(), open.signal);
  dialog.append(figure, close);
  if (images.length > 1) dialog.append(
    roundButton(doc, 'lightbox-button lightbox-nav is-prev', 'chevron-left', S.prevImage, () => show(index - 1), open.signal),
    roundButton(doc, 'lightbox-button lightbox-nav is-next', 'chevron-right', S.nextImage, () => show(index + 1), open.signal),
  );
  dialog.addEventListener('keydown', (event) => {
    // Esc closes the pictures only, not the window they opened over.
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); dialog.close(); return; }
    if (images.length < 2 || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault(); event.stopPropagation();
    show(index + (event.key === 'ArrowLeft' ? -1 : 1));
  });
  dialog.addEventListener('click', (event) => { if (event.target === dialog || event.target === figure || (images.length === 1 && event.target === img)) dialog.close(); });
  dialog.addEventListener('close', () => { open.abort(); dialog.remove(); }, { once: true });
  signal.addEventListener('abort', () => dialog.close(), { once: true, signal: open.signal });
  doc.body.append(dialog);
  show(start);
  dialog.showModal();
  close.focus();
  return { dispose: () => dialog.close() };
}
