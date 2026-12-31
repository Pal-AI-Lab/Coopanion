import * as marks from 'cortico-world-coopanion/web/punctuation.js';
import { LANGUAGE } from '../language.ts';

/** The marks of `web/punctuation.js` in the app language. */
export const GAP = marks.GAP;
export const joined = (...parts: readonly (string | false | null | undefined)[]): string => marks.joined(LANGUAGE, parts);
export const listed = (...parts: readonly string[]): string => marks.listed(LANGUAGE, parts);
export const named = (name: string, value: string): string => marks.named(LANGUAGE, name, value);
export const noted = (text: string, note: string | null | undefined): string => marks.noted(LANGUAGE, text, note);

/** A provider's name with its model after it, fainter. */
export function withModel(doc: Document, name: string, model: string | null | undefined): (string | Node)[] {
  if (!model) return [name];
  const el = doc.createElement('span');
  el.className = 'model-note'; el.textContent = model;
  return [name, ' ', el];
}
