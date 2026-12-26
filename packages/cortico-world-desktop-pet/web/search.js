/**
 * How text typed in a search box is compared, on the pet's pages and (bundled) in the settings window and its panels.
 * Text is folded first: full width to half, one case, Latin letters without their accents, separators such as
 * `- _ . / @` as spaces.
 */
const SEPARATORS = /[\s\-_./\\@:+,;|()[\]{}'"`~!?#&*=<>，。、；：！？（）【】《》「」『』“”‘’·]/u;

/** Folds text code point by code point, noting where in the original each resulting character came from (`[from, to)`). */
export function foldMapped(text) {
  let out = '';
  const from = [], to = [];
  for (let i = 0; i < text.length;) {
    const ch = String.fromCodePoint(text.codePointAt(i)), end = i + ch.length;
    const piece = SEPARATORS.test(ch) ? ' ' : ch.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').normalize('NFKC').toLowerCase();
    for (let k = 0; k < piece.length; k++) { from.push(i); to.push(end); }
    out += piece;
    i = end;
  }
  return { text: out, from, to };
}

export function foldText(text) {
  return foldMapped(text).text;
}

/** The words of a search: folded, split at spaces, each once. */
export function searchTerms(query) {
  return [...new Set(foldText(query).split(' ').filter(Boolean))];
}

/**
 * Whether every word of `query` is somewhere in `texts`, in any order; an empty query matches. A word with separators
 * in it, such as `12-24` or `22:56`, is looked for whole.
 */
export function matchesText(query, ...texts) {
  const words = query.trim().split(/\s+/).map((word) => foldText(word).trim()).filter(Boolean);
  if (!words.length) return true;
  const where = texts.filter(Boolean).map(foldText);
  return words.every((word) => where.some((text) => text.includes(word)));
}
