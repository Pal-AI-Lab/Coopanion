/**
 * 扩展信息页的图片区:简介后面一排图片,放不下时两侧有按钮左右翻;点一张在灯箱里看大图,
 * 灯箱里也能左右翻(方向键亦可),Esc、关闭按钮或点空白处关上。
 * 图片来自市场条目的 screenshots,以及简介里的 Markdown 图片(只认 https)。
 */
import { openLightbox, roundButton, type LightboxImage } from '../../../base/ui/lightbox.ts';
import { S as COMMON } from '../../../base/ui/strings.ts';
import { strip } from 'cortico-world-desktop-pet/web/strip.js';
import { S } from './strings.ts';

const MARKDOWN_IMAGE = /!\[([^\]]*)\]\((https:\/\/[^)\s]+)\)/g;

/** Takes the `![说明](https://…)` pictures out of a description: they go to the gallery, the text keeps the rest. */
export function takeImages(text: string): { text: string; images: LightboxImage[] } {
  const images: LightboxImage[] = [];
  const rest = text.replace(MARKDOWN_IMAGE, (_, alt: string, src: string) => { images.push({ src, alt }); return ''; });
  return { text: images.length ? rest.replace(/\n{3,}/g, '\n\n').trim() : text, images };
}

function picture(doc: Document, image: LightboxImage): HTMLImageElement {
  const img = doc.createElement('img');
  img.alt = image.alt; img.decoding = 'async'; img.referrerPolicy = 'no-referrer'; img.src = image.src;
  return img;
}

/**
 * The 图片 section: its heading and the row of pictures, following the page's signal. A picture that
 * fails to load leaves the row (and the lightbox); when none is left the section goes too.
 */
export function gallery(doc: Document, images: readonly LightboxImage[], signal: AbortSignal): HTMLElement {
  const section = doc.createElement('div');
  section.className = 'extension-gallery-section';
  const heading = doc.createElement('h4');
  heading.textContent = S.gallery;
  const el = doc.createElement('div');
  el.className = 'extension-gallery';
  const track = doc.createElement('div');
  track.className = 'extension-gallery-track';
  /** The pictures still in the row, in order. */
  const shown = () => [...track.children].map(shot => images[Number((shot as HTMLElement).dataset.index)]);
  images.forEach((image, index) => {
    const shot = doc.createElement('button');
    shot.type = 'button'; shot.className = 'extension-gallery-shot'; shot.dataset.index = String(index);
    shot.setAttribute('aria-label', image.alt || S.galleryOpen(index + 1, images.length));
    const img = picture(doc, image); img.loading = 'lazy';
    img.addEventListener('error', () => { shot.remove(); if (!track.childElementCount) section.remove(); else update(); }, { signal });
    shot.append(img);
    shot.addEventListener('click', () => { const live = shown(); openLightbox(doc, live, live.indexOf(image), signal); }, { signal });
    track.append(shot);
  });
  const { paint: update, turn } = strip(track, { signal, ends: (back, forward) => { prev.disabled = !back; next.disabled = !forward; } });
  const prev = roundButton(doc, 'extension-gallery-nav is-prev', 'chevron-left', COMMON.prevImage, () => turn(-1), signal);
  const next = roundButton(doc, 'extension-gallery-nav is-next', 'chevron-right', COMMON.nextImage, () => turn(1), signal);
  for (const img of track.querySelectorAll('img')) img.addEventListener('load', update, { signal });
  update();
  el.append(track, prev, next);
  section.append(heading, el);
  return section;
}
