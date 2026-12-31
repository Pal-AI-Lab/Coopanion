/** The pictures a prompt box takes: fitted as the pet's typing box fits them (web/fit-image.js), with what went wrong in words. */

import type { WebUiImageAttachment, WebUiPromptImagesOptions } from 'cortico/web/shared/client-panel.ts';
import { fitImage, IMAGE_BYTES, IMAGE_EDGE, IMAGE_MIMES, ImageProblem } from 'cortico-world-desktop-pet/web/fit-image.js';
import { S } from './strings.ts';

export { IMAGE_MIMES };

export const IMAGE_DEFAULTS: Required<WebUiPromptImagesOptions> = { max: 8, maxEdge: IMAGE_EDGE, maxBytes: IMAGE_BYTES };

export function isImageFile(file: { type: string }): boolean {
  return IMAGE_MIMES.includes(file.type);
}

/** One picture ready to send; the message of what it rejects with is for the person. */
export async function normalizeImage(file: File, opts: WebUiPromptImagesOptions = {}): Promise<WebUiImageAttachment> {
  const { maxEdge, maxBytes } = { ...IMAGE_DEFAULTS, ...opts };
  if (!isImageFile(file)) throw new Error(S.notImage(file.name || S.fileFallback));
  try {
    return await fitImage(file, { maxEdge, maxBytes });
  } catch (err) {
    if (!(err instanceof ImageProblem)) throw err;
    const name = file.name || S.imageFallback;
    throw new Error({
      undecodable: S.undecodable(name), tooLarge: S.stillTooLarge(name, Math.round(maxBytes / 1048576)),
      canvas: S.canvasUnsupported, encode: S.imageEncodeFailed, read: S.imageReadFailed,
    }[err.kind]);
  }
}
