/**
 * The marks that put pieces of text on one line, in each app language: `joined` a comma between things that stand side by
 * side, `listed` the mark between the items of a list, `named` a colon between a name and what is said of it, `noted`
 * brackets round an addition. Text with no Chinese or Japanese in it takes half-width marks in every language. `GAP` parts
 * bare values that need no mark.
 */
const CHINESE = new Set(['zh', 'zh-Hant']);
export const GAP = '\u2003';

/** Whether this text takes full-width marks. */
const full = (language, ...parts) =>
  (CHINESE.has(language) || language === 'ja') && parts.some((part) => /[\u3040-\u30ff\u3400-\u9fff]/.test(part));

const between = (language, parts, mark) => {
  const shown = parts.filter(Boolean);
  return shown.join(full(language, ...shown) ? mark : ', ');
};

export const joined = (language, parts) => between(language, parts, CHINESE.has(language) ? '，' : '、');

export const listed = (language, parts) => between(language, parts, '、');

export const named = (language, name, value) =>
  name + (full(language, name, value) ? '：' : language === 'fr' ? '\u00a0: ' : ': ') + value;

export const noted = (language, text, note) =>
  !note ? text : !text ? note : full(language, text, note) ? `${text}（${note}）` : `${text}${language === 'ko' ? '' : ' '}(${note})`;
