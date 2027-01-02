/**
 * Times on the 「对话」 page, always on this computer's clock as it is now: a time recorded in another
 * timezone is converted, and no zone is named. A divider's label: `14:32`, “昨天 14:32”,
 * `12-03 14:32`, `2025-12-03 14:32`; the full time beside an item on hover: `2026-12-31 14:32:05`.
 * Only “yesterday” is a word, as the language says it (Intl).
 */
import { LANGUAGE } from '../../base/language.ts';

/** Two items this far apart or more have a divider between them. */
export const GAP_MS = 5 * 60_000;

const pad = (n: number): string => String(n).padStart(2, '0');
/** This computer's date at `d`, `YYYY-MM-DD`. */
export const dayOf = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const clock = (d: Date): string => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

let yesterdayWord: string | null = null;
const yesterday = (): string => {
  if (yesterdayWord === null) {
    const word = new Intl.RelativeTimeFormat(LANGUAGE, { numeric: 'auto' }).format(-1, 'day');
    yesterdayWord = word.charAt(0).toLocaleUpperCase(LANGUAGE) + word.slice(1);
  }
  return yesterdayWord;
};

/** This computer's date at `ms` and its timezone's offset then: shown times change when either does. */
export function clockKey(ms: number): string {
  const d = new Date(ms);
  return `${dayOf(d)}|${d.getTimezoneOffset()}`;
}

/** A divider's label for `ms`, against `now`. */
export function dividerLabel(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const today = new Date(now);
  if (dayOf(d) === dayOf(today)) return clock(d);
  const before = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (dayOf(d) === dayOf(before)) return `${yesterday()} ${clock(d)}`;
  if (d.getFullYear() === today.getFullYear()) return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${clock(d)}`;
  return `${dayOf(d)} ${clock(d)}`;
}

/** The full time of `ms`, to the second. */
export function fullTime(ms: number): string {
  const d = new Date(ms);
  return `${dayOf(d)} ${clock(d)}:${pad(d.getSeconds())}`;
}
