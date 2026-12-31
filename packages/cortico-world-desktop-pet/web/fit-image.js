/**
 * Fitting a picture before it is sent, for the pet's typing box and (bundled) the chat page's: only ever shrunk, its
 * long edge to IMAGE_EDGE; one that needs no change keeps its bytes; one still past IMAGE_BYTES is encoded again as JPEG.
 */
export const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
export const IMAGE_EDGE = 2048;
export const IMAGE_BYTES = 6 * 1024 * 1024;

/** Why a picture cannot be sent: `kind` is 'undecodable', 'canvas', 'encode', 'read' or 'tooLarge'. */
export class ImageProblem extends Error {
  constructor(kind) { super(kind); this.name = 'ImageProblem'; this.kind = kind; }
}

/** The size within `edge`, in proportion, at least 1 by 1. */
export function fitWithin(width, height, edge) {
  const long = Math.max(width, height);
  if (!(long > edge) || edge <= 0) return { width, height };
  const scale = edge / long;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function base64Of(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new ImageProblem('read'));
    reader.onload = () => { const url = String(reader.result ?? ''); resolve(url.slice(url.indexOf(',') + 1)); };
    reader.readAsDataURL(blob);
  });
}

function encode(bitmap, width, height, mime, quality) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ImageProblem('canvas');
  ctx.drawImage(bitmap, 0, 0, width, height);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new ImageProblem('encode'))), mime, quality);
  });
}

/** One picture file as `{ name, mime, base64, bytes, width, height }`; rejects with an ImageProblem. */
export async function fitImage(file, { maxEdge = IMAGE_EDGE, maxBytes = IMAGE_BYTES } = {}) {
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new ImageProblem('undecodable'); }
  try {
    const name = file.name || 'image';
    const { width, height } = fitWithin(bitmap.width, bitmap.height, maxEdge);
    if (width === bitmap.width && height === bitmap.height && file.size <= maxBytes) return { name, mime: file.type, base64: await base64Of(file), bytes: file.size, width, height };
    // canvas has no GIF encoder
    let mime = file.type === 'image/gif' ? 'image/png' : file.type;
    let blob = await encode(bitmap, width, height, mime);
    if (blob.size > maxBytes && mime !== 'image/jpeg') { mime = 'image/jpeg'; blob = await encode(bitmap, width, height, mime, .85); }
    if (blob.size > maxBytes) throw new ImageProblem('tooLarge');
    return { name, mime, base64: await base64Of(blob), bytes: blob.size, width, height };
  } finally {
    bitmap.close();
  }
}
