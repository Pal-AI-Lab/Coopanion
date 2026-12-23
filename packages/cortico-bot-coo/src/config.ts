/** Coo's own config group in the WebUI, beside Cormini's context group. */
import type { ConfigGroup } from 'cortico/core/types.ts';
import type { Language } from 'cortico/core/language.ts';
import { roundsText } from './strings.ts';

/** The round caps of one wake-up. The Persona copies `rounds` when the bot is built, so a change applies from the next start. */
export function roundsConfigGroup(language: Language): ConfigGroup {
  const t = roundsText(language);
  const cap = ({ title, suffix, description }: typeof t.soft) => ({ type: 'integer' as const, title, minimum: 1, 'x-suffix': suffix, 'x-hot': false, description });
  return {
    id: 'coo-rounds',
    owner: 'persona',
    schema: { type: 'object', title: t.title, properties: { 'rounds.soft': cap(t.soft), 'rounds.hard': cap(t.hard) } },
  };
}
