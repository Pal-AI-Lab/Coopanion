/**
 * Wake-ups Coo sets for itself (`alarm_set`, `alarm_list`, `alarm_cancel`), run by `AppNotices` (`companion/notice.ts`).
 * When one is due Coo gets an internal event and is woken, as if it had remembered on its own. The
 * World's `alarms` panel lists them, and an alarm the person cancels there is
 * told to Coo. They are kept in a file of their own (`NoticeSource.alarmsFile`), so they
 * outlive a restart; one that fell due while the app was closed is delivered at the next start,
 * saying when it was meant for. Daily alarms keep their local clock time across daylight-saving
 * changes. A skipped clock time moves forward by the gap for that occurrence only.
 *
 * Tool descriptions are English; receipts and the due event are in the model-text language.
 */
import type { ToolDef } from 'cortico/core/types.ts';
import type { ModelLanguage } from './model-text.ts';
import { asRecord, field, isRecord, readState, writeState } from './state-file.ts';

export interface Alarm {
  id: string;
  /** When it is due, epoch ms. */
  at: number;
  note: string;
  daily: boolean;
  /** Daily local HH:MM; older records derive it from `at` when loaded. */
  clock?: string;
  /** When it was set, epoch ms. */
  setAt: number;
}

interface Saved { next: number; alarms: Alarm[] }

function validAlarm(a: unknown): a is Alarm {
  return isRecord(a) && typeof a.id === 'string' && typeof a.note === 'string' && typeof a.daily === 'boolean'
    && typeof a.at === 'number' && Number.isFinite(a.at) && typeof a.setAt === 'number' && Number.isFinite(a.setAt);
}

/** The saved alarms; a record that is not an alarm is dropped and the others are kept. */
function restoreSaved(value: unknown): Saved {
  const saved = asRecord(value);
  const records = field(saved, 'alarms', Array.isArray, []);
  const alarms = records.filter(validAlarm);
  if (alarms.length < records.length) console.warn('[alarms] dropped invalid records', records.length - alarms.length);
  return { next: field(saved, 'next', (n): n is number => Number.isSafeInteger(n) && (n as number) >= 1), alarms };
}

/** A due alarm this much past its time was missed while the app was closed (the World looks every second). */
const MISSED_AFTER_MS = 60_000;

const zh = {
  minutesTooFew: 'in_minutes 至少是 1',
  noTime: '要给 at 或 in_minutes',
  past: (at: string) => `${at} 已经过去了`,
  badAt: (got: string) => `at 应为 HH:MM 或 YYYY-MM-DD HH:MM,收到 ${got}`,
  due: (setAt: string, id: string, daily: boolean, note: string) => `[唤醒器] 你在 ${setAt} 设的唤醒到了(${id}${daily ? ',每天' : ''}):${note}`,
  missed: (when: string) => `原定 ${when},那时应用没开着,现在才送到。`,
  listLine: (id: string, when: string, clock: string | undefined, note: string) => `- ${id}:${when}${clock ? `(每天 ${clock})` : ''} ${note}`,
  noteEmpty: '[alarm_set 没执行] note 不能为空。',
  setFailed: (why: string) => `[alarm_set 没执行] ${why}。`,
  set: (id: string, when: string, clock: string | undefined) => `已设 ${id}:${when}${clock ? `,之后每天 ${clock}` : ''}。`,
  none: '没有设着的唤醒器。',
  missing: (id: string) => `[alarm_cancel 没执行] 没有 ${id} 这个唤醒器。`,
  cancelled: (id: string) => `已取消 ${id}。`,
  cancelledByPerson: (id: string, when: string, daily: boolean, note: string) => `[唤醒器] 使用者在设置窗口取消了你设的唤醒 ${id}(${when}${daily ? ',每天' : ''}):${note}`,
};

const en: typeof zh = {
  minutesTooFew: 'in_minutes must be at least 1',
  noTime: 'give at or in_minutes',
  past: (at) => `${at} has already passed`,
  badAt: (got) => `at must be HH:MM or YYYY-MM-DD HH:MM; got ${got}`,
  due: (setAt, id, daily, note) => `[alarm] The alarm you set at ${setAt} is due (${id}${daily ? ', daily' : ''}): ${note}`,
  missed: (when) => `It was due at ${when}; the app was not running then, so it arrives only now.`,
  listLine: (id, when, clock, note) => `- ${id}: ${when}${clock ? ` (daily at ${clock})` : ''} ${note}`,
  noteEmpty: '[alarm_set not run] note must not be empty.',
  setFailed: (why) => `[alarm_set not run] ${why}.`,
  set: (id, when, clock) => `Set ${id}: ${when}${clock ? `, then at ${clock} every day` : ''}.`,
  none: 'No alarms set.',
  missing: (id) => `[alarm_cancel not run] There is no alarm ${id}.`,
  cancelled: (id) => `Cancelled ${id}.`,
  cancelledByPerson: (id, when, daily, note) => `[alarm] The person cancelled your alarm ${id} in the settings window (${when}${daily ? ', daily' : ''}): ${note}`,
};

const ALARM_TEXT: Record<ModelLanguage, typeof zh> = { zh, en };

/** UTC minus local, in minutes, for `timezone` at `d`. */
function offsetMinutes(timezone: string, d: Date): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(d).map((x) => [x.type, x.value]));
  const local = Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!);
  return (d.getTime() - d.getMilliseconds() - local) / 60_000;
}

/** Epoch ms of a wall-clock time in `timezone`; skipped times move forward by the gap. */
export function localToEpoch(timezone: string, y: number, mo: number, d: number, h: number, mi: number): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const first = guess + offsetMinutes(timezone, new Date(guess)) * 60_000;
  const second = guess + offsetMinutes(timezone, new Date(first)) * 60_000;
  const wall = second - offsetMinutes(timezone, new Date(second)) * 60_000;
  return wall === guess ? second : Math.max(first, second);
}

function localDate(timezone: string, ms: number): { year: number; month: number; day: number } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { year: +p.year!, month: +p.month!, day: +p.day! };
}

function nextClock(timezone: string, now: number, hour: number, minute: number, withinMinute = 0): number {
  const { year, month, day } = localDate(timezone, now);
  const at = localToEpoch(timezone, year, month, day, hour, minute) + withinMinute;
  return at > now ? at : localToEpoch(timezone, year, month, day + 1, hour, minute) + withinMinute;
}

/** `MM-DD HH:MM` in `timezone`. */
export function localLabel(timezone: string, ms: number): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: timezone, hourCycle: 'h23', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

/**
 * When an alarm asked for as `at` (`HH:MM`, the next such time; or `YYYY-MM-DD HH:MM`) or
 * `inMinutes` is due, or why it cannot be set (in `language`).
 */
export function dueTime(timezone: string, now: number, at: unknown, inMinutes: unknown, language: ModelLanguage = 'zh'): number | string {
  const t = ALARM_TEXT[language];
  if (typeof inMinutes === 'number') {
    if (!(inMinutes >= 1)) return t.minutesTooFew;
    return now + Math.round(inMinutes * 60_000);
  }
  if (typeof at !== 'string') return t.noTime;
  const full = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})$/.exec(at.trim());
  if (full) {
    const [, y, mo, d, h, mi] = full.map(Number);
    if (mo! < 1 || mo! > 12 || d! < 1 || d! > new Date(Date.UTC(y!, mo!, 0)).getUTCDate() || h! > 23 || mi! > 59) return t.badAt(JSON.stringify(at));
    const ms = localToEpoch(timezone, y!, mo!, d!, h!, mi!);
    return ms > now ? ms : t.past(at);
  }
  const clock = /^(\d{1,2}):(\d{2})$/.exec(at.trim());
  if (!clock || +clock[1]! > 23 || +clock[2]! > 59) return t.badAt(JSON.stringify(at));
  return nextClock(timezone, now, +clock[1]!, +clock[2]!);
}

/** The tools' declarations; `Alarms.tools()` binds the handlers. */
export const ALARM_TOOL_DECLS: ReadonlyArray<Omit<ToolDef, 'handler'>> = [
  {
    name: 'alarm_set',
    tags: ['write'],
    description: 'Set an alarm for yourself: when it is due you are woken by an event carrying the note as you wrote it. The person sees them in the settings window and can cancel one there; you are told when they do. Use one to remind the person on time, to do something at a set time, or to come back and check after a while. One that falls due while the app is closed arrives at the next start, with the time it was meant for.',
    parameters: {
      type: 'object',
      properties: {
        at: { type: 'string', description: 'The person\'s local time: HH:MM (tomorrow if today\'s has passed), or YYYY-MM-DD HH:MM. A clock time skipped by daylight saving moves forward by the gap. Give this or in_minutes.' },
        in_minutes: { type: 'number', minimum: 1, description: 'Minutes from now.' },
        note: { type: 'string', description: 'What to do when it is due and why you set it, written for yourself at that time.' },
        daily: { type: 'boolean', description: 'true wakes you at this local clock time every day until alarm_cancel, including after daylight-saving changes.' },
      },
      required: ['note'],
    },
  },
  {
    name: 'alarm_list',
    tags: ['read'],
    description: 'List the alarms you have set: id, time (the person\'s local time) and note.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'alarm_cancel',
    tags: ['write'],
    description: 'Cancel an alarm; a daily one stops altogether.',
    parameters: { type: 'object', properties: { id: { type: 'string', description: 'The id from the alarm_set receipt or alarm_list, such as a3.' } }, required: ['id'] },
  },
];

export class Alarms {
  private saved: Saved;

  /** `zone`: the person's timezone, and `language`: the model-text language, read at each use. */
  constructor(private readonly file: string, private readonly zone: () => string, private readonly language: () => ModelLanguage = () => 'zh') {
    this.saved = readState(file, restoreSaved) ?? { next: 1, alarms: [] };
    for (const alarm of this.saved.alarms) {
      if (alarm.daily && (typeof alarm.clock !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(alarm.clock))) {
        alarm.clock = localLabel(this.timezone, alarm.at).slice(-5);
      }
    }
    this.rezone();
  }

  private get timezone(): string {
    return this.zone();
  }

  /** Sets each daily alarm still to come for its clock time in the timezone as it is now; one with a date keeps its moment. */
  rezone(now = Date.now()): void {
    let moved = false;
    for (const alarm of this.saved.alarms) {
      if (!alarm.daily || alarm.at <= now) continue;
      const [hour, minute] = alarm.clock!.split(':').map(Number);
      const at = nextClock(this.timezone, now, hour!, minute!, alarm.at % 60_000);
      if (at === alarm.at) continue;
      alarm.at = at;
      moved = true;
    }
    if (!moved) return;
    try { this.save(); }
    catch (error) { console.warn('[alarms] could not save alarms moved to another timezone', error); }
  }

  private get t(): typeof zh {
    return ALARM_TEXT[this.language()];
  }

  private save(): void {
    writeState(this.file, `${JSON.stringify(this.saved, null, 2)}\n`);
  }

  /** Takes the alarms due at `now` off the list (a daily one is set again for its next day), each with whether it was missed. */
  takeDue(now: number): Array<{ alarm: Alarm; missed: boolean }> {
    const due = this.saved.alarms.filter((a) => a.at <= now);
    if (!due.length) return [];
    this.saved.alarms = this.saved.alarms.filter((a) => a.at > now);
    for (const a of due) {
      if (!a.daily) continue;
      const [hour, minute] = a.clock!.split(':').map(Number);
      const at = nextClock(this.timezone, now, hour!, minute!, a.at % 60_000);
      this.saved.alarms.push({ ...a, at });
    }
    try { this.save(); }
    catch (error) { console.warn('[alarms] could not save due alarms', error); }
    return due.map((alarm) => ({ alarm, missed: now - alarm.at > MISSED_AFTER_MS }));
  }

  /** The alarms set, soonest first. */
  list(): Alarm[] {
    return this.saved.alarms.slice().sort((a, b) => a.at - b.at);
  }

  /** Takes the alarm `id` off the list; null when there is none. */
  cancel(id: unknown): Alarm | null {
    const alarm = this.saved.alarms.find((a) => a.id === id);
    if (!alarm) return null;
    this.saved.alarms = this.saved.alarms.filter((a) => a !== alarm);
    this.save();
    return alarm;
  }

  cancelledText(alarm: Alarm): string {
    return this.t.cancelledByPerson(alarm.id, localLabel(this.timezone, alarm.at), alarm.daily, alarm.note);
  }

  dueText(alarm: Alarm, missed: boolean): string {
    const t = this.t;
    return [
      t.due(localLabel(this.timezone, alarm.setAt), alarm.id, alarm.daily, alarm.note),
      ...(missed ? [t.missed(localLabel(this.timezone, alarm.at))] : []),
    ].join('\n');
  }

  tools(now: () => number = Date.now): ToolDef[] {
    const list = () => this.list().map((a) => this.t.listLine(a.id, localLabel(this.timezone, a.at), a.daily ? a.clock : undefined, a.note)).join('\n');
    const handlers: Record<string, ToolDef['handler']> = {
      alarm_set: async (args) => {
        const t = this.t;
        const note = typeof args.note === 'string' ? args.note.trim() : '';
        if (!note) return { text: t.noteEmpty, failed: true };
        const time = now();
        const at = dueTime(this.timezone, time, args.at, args.in_minutes, this.language());
        if (typeof at === 'string') return { text: t.setFailed(at), failed: true };
        const alarm: Alarm = { id: `a${this.saved.next++}`, at, note, daily: args.daily === true, setAt: time };
        if (alarm.daily) {
          alarm.clock = typeof args.in_minutes !== 'number' && typeof args.at === 'string'
            ? args.at.trim().match(/\d{1,2}:\d{2}$/)![0].padStart(5, '0')
            : localLabel(this.timezone, at).slice(-5);
        }
        this.saved.alarms.push(alarm);
        this.save();
        return { text: t.set(alarm.id, localLabel(this.timezone, at), alarm.clock) };
      },
      alarm_list: async () => ({ text: this.saved.alarms.length ? list() : this.t.none }),
      alarm_cancel: async (args) => {
        if (!this.cancel(args.id)) return { text: this.t.missing(JSON.stringify(args.id)), failed: true };
        return { text: this.t.cancelled(String(args.id)) };
      },
    };
    return ALARM_TOOL_DECLS.map((decl) => ({ ...decl, handler: handlers[decl.name]! }));
  }
}
