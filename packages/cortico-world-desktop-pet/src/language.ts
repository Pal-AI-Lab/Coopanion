/**
 * The language of what the bot reads, from the app language (`config.language` of the deployment, which
 * `WorldHost.language()` gives). Model text comes in two versions: Chinese for `zh` and `zh-Hant`, English
 * for every other app language. For an app language that is neither `zh` nor `en`, one line of the
 * environment prompt tells the bot to talk to the person in it (`replyLanguage`).
 */
import type { Language, OptionalLanguage } from 'cortico/core/language.ts';
import type { ModelLanguage } from './model-text.ts';

/** Each app language other than `zh` and `en`, named in its model-text language. */
const REPLY_NAMES: Record<OptionalLanguage, string> = {
  'zh-Hant': '繁体中文',
  ja: 'Japanese',
  ko: 'Korean',
  fr: 'French',
  de: 'German',
  'es-419': 'Latin American Spanish',
  'pt-BR': 'Brazilian Portuguese',
  it: 'Italian',
  ru: 'Russian',
};

/** The language the bot is to talk to the person in, named in the model-text language; null for `zh` and `en`. */
export function replyLanguage(language: Language): string | null {
  return language === 'zh' || language === 'en' ? null : REPLY_NAMES[language];
}

export function modelLanguage(language: Language): ModelLanguage {
  return language === 'zh' || language === 'zh-Hant' ? 'zh' : 'en';
}
