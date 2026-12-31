/**
 * The marks that put pieces of text on one line, in each app language: `joined` a comma between things that stand side by
 * side, `named` a colon between a name and what is said of it, `noted` brackets round an addition. `GAP` parts bare values
 * that need no mark.
 */
const CHINESE = new Set(['zh', 'zh-Hant']);
export const GAP = '\u2003';

export const joined = (language, parts) =>
  parts.filter(Boolean).join(CHINESE.has(language) ? '，' : language === 'ja' ? '、' : ', ');

export const named = (language, name, value) =>
  name + (CHINESE.has(language) || language === 'ja' ? '：' : language === 'fr' ? '\u00a0: ' : ': ') + value;

export const noted = (language, text, note) =>
  !note ? text : !text ? note : CHINESE.has(language) || language === 'ja' ? `${text}（${note}）` : `${text}${language === 'ko' ? '' : ' '}(${note})`;
