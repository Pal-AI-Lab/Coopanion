/**
 * Anonymous usage statistics, sent to the project's own server (Coopanion's `telemetry-server/`). Every field
 * is listed in docs/TELEMETRY.md; nothing the person says, types, sees or names leaves the machine,
 * and neither do keys, error messages, the person's file names or paths (a crash names program files,
 * relative to the program directory), endpoint addresses or the names of models on custom endpoints.
 *
 * An install is a random id made on the first start (`telemetry.json` in `TelemetryOptions.dir`),
 * tied to nothing else. The day's counts and a snapshot of the settings go out as one record per
 * local date, sent again every `SEND_MS` while the app runs (the server keeps the latest);
 * one-off events (first start, onboarding steps, the source answer, extensions added or removed, a
 * crash) queue in the same file until a send gets through, so a start without network loses
 * nothing. During the run that made the install, each event goes out a few seconds after it
 * happens (`FIRST_RUN_SEND_MS`): a first start that ends without a clean exit would otherwise take
 * its onboarding steps with it. Switched off (`worlds.desktop-pet.telemetry`, on the 「习惯」 page): one last `telemetry_disabled`
 * is sent, the queue is dropped, and nothing is counted until it is switched on again.
 *
 * `telemetry-id` next to the state file holds the id while statistics are on: the Windows
 * uninstaller reads it to report the uninstall (installer/nsis.nsh).
 */
import { randomUUID } from 'node:crypto';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, release, totalmem } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTextFile } from 'cortico/core/util.ts';
import { asRecord, field, isRecord, readState, writeState } from '../state-file.ts';
import type { ReportedExtension } from './app.ts';

const TELEMETRY_URL = 'https://survey.palailab.org/v1/report';
/** How often the day's record goes out while the app runs. */
const SEND_MS = 30 * 60_000;
/** Running time is counted in whole minutes. */
const TICK_MS = 60_000;
/** A tick longer than this (the machine slept) counts as one minute. */
const TICK_GAP_MS = 3 * TICK_MS;
/** One-off events kept while sends fail; the oldest go first past it. */
const QUEUE_MAX = 300;
const SEND_TIMEOUT_MS = 15_000;
const STOP_TIMEOUT_MS = 5000;
/** During the first run, how long after an event the send goes out; later events in that wait share it. */
const FIRST_RUN_SEND_MS = 5000;
const STATE_FILE = 'telemetry.json';
const ID_FILE = 'telemetry-id';

export const COUNTERS = [
  'sessions', 'messagesText', 'messagesVoice', 'touches', 'answers', 'petReplies',
  'cuaActions', 'cuaAsked', 'cuaGranted', 'providerErrors',
] as const;
export type Counter = typeof COUNTERS[number];

/** A day's requests to one endpoint, as Core counts them for its usage page. */
export interface ModelUse {
  vendor: string;
  /** For a built-in service the model the endpoint is set to when the day is sent; `custom` on any other endpoint. */
  model: string;
  endpointKind: 'builtin' | 'custom-remote' | 'custom-local';
  /** HTTP requests, retries included. */
  calls: number;
  tokensIn: number;
  tokensOut: number;
  tokensCached: number;
}

/** How an endpoint is reported (`describeEndpoint`). */
export type ReportedEndpoint = Pick<ModelUse, 'vendor' | 'model' | 'endpointKind'>;

interface TelemetryEvent { type: string; ts: string; [field: string]: unknown }

interface Day {
  date: string;
  runningMinutes: number;
  /** Minutes of the day (0–1439) with something the person did. */
  minutes: number[];
  counts: Record<Counter, number>;
  /** Filled in when the day is closed or sent. */
  snapshot?: Record<string, unknown>;
}

interface State {
  installId: string;
  firstDate: string;
  /** Local dates with at least one message to Coo, counted once each. */
  chatDays: number;
  lastChatDate: string | null;
  enabled: boolean;
  extensions: string[];
  day: Day;
  /** Closed days not sent yet. */
  days: Day[];
  queue: TelemetryEvent[];
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isString = (value: unknown): value is string => typeof value === 'string';
function restoreDay(value: unknown): Day {
  const d = asRecord(value);
  const counts = field(d, 'counts', isRecord, {});
  const day: Day = {
    date: field(d, 'date', isString),
    runningMinutes: field(d, 'runningMinutes', finite, 0),
    minutes: field(d, 'minutes', (v): v is number[] => Array.isArray(v) && v.every(finite), []),
    counts: Object.fromEntries(COUNTERS.map((c) => [c, field(counts, c, finite, 0)])) as Record<Counter, number>,
  };
  if (d.snapshot !== undefined) day.snapshot = field(d, 'snapshot', isRecord);
  return day;
}

/**
 * The state as read from the state file. A field the file lacks is taken from `fresh` or starts at 0
 * or empty; fields this version does not know are dropped. A field of the wrong
 * type makes the content invalid.
 */
function restoreState(value: unknown, fresh: State): State {
  const s = asRecord(value);
  return {
    installId: field(s, 'installId', isString, fresh.installId),
    firstDate: field(s, 'firstDate', isString, fresh.firstDate),
    chatDays: field(s, 'chatDays', finite, fresh.chatDays),
    lastChatDate: field(s, 'lastChatDate', (v): v is string | null => v === null || isString(v), fresh.lastChatDate),
    enabled: field(s, 'enabled', (v): v is boolean => typeof v === 'boolean', fresh.enabled),
    extensions: field(s, 'extensions', (v): v is string[] => Array.isArray(v) && v.every(isString), fresh.extensions),
    day: s.day === undefined ? fresh.day : restoreDay(s.day),
    days: field(s, 'days', Array.isArray, fresh.days).map(restoreDay),
    queue: field(s, 'queue', (v): v is TelemetryEvent[] => Array.isArray(v) && v.every((e) => isRecord(e) && isString(e.type) && isString(e.ts)), fresh.queue),
  };
}

export interface TelemetryOptions {
  /** Where the state and the id are kept. */
  dir: string;
  version: string;
  enabled: () => boolean;
  /** Settings and other state, read before each send (docs/TELEMETRY.md, the day record). */
  snapshot: () => Promise<Record<string, unknown>>;
  /** The model requests of a local date by endpoint, read when that day is sent. */
  models: (date: string) => Promise<ModelUse[]>;
  /** The installed extensions as they should be reported, `name` or `private`, once per package. */
  extensions: () => ReportedExtension[];
  url?: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const emptyCounts = () => Object.fromEntries(COUNTERS.map((c) => [c, 0])) as Record<Counter, number>;
const newDay = (date: string): Day => ({ date, runningMinutes: 0, minutes: [], counts: emptyCounts() });

export class Telemetry {
  private state: State;
  private readonly url: string;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => Date;
  private timers: NodeJS.Timeout[] = [];
  private lastTick: number;
  private sending: Promise<void> | null = null;
  private sendAbort: AbortController | null = null;
  /** This run made the install: events are sent soon after they happen. */
  private readonly firstRun: boolean;
  private firstRunSend: NodeJS.Timeout | null = null;
  /** What `opts.snapshot` last gave. */
  private fields: Record<string, unknown> = {};

  constructor(private readonly opts: TelemetryOptions) {
    this.url = opts.url ?? TELEMETRY_URL;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.now = opts.now ?? (() => new Date());
    this.lastTick = this.now().getTime();
    const file = join(opts.dir, STATE_FILE);
    const today = localDate(this.now());
    this.firstRun = !existsSync(file);
    let installId: string = randomUUID();
    if (!this.firstRun) {
      try { installId = readTextFile(join(opts.dir, ID_FILE)).trim() || installId; }
      catch { /* the id is absent when statistics are disabled */ }
    }
    const fresh: State = {
      installId, firstDate: today, chatDays: 0, lastChatDate: null, enabled: opts.enabled(),
      extensions: [], day: newDay(today), days: [], queue: [],
    };
    this.state = readState(file, (value) => restoreState(value, fresh)) ?? fresh;
    if (this.firstRun) this.event('first_launch', {});
  }

  /** Counts this start, notes extension changes, then sends now and every `SEND_MS`. */
  start(): void {
    this.syncEnabled();
    if (this.state.enabled) {
      this.count('sessions');
      this.diffExtensions();
    }
    this.save();
    this.timers.push(setInterval(() => this.tick(), TICK_MS), setInterval(() => void this.send(), SEND_MS));
    for (const t of this.timers) t.unref();
    void this.send();
  }

  /** Stops the timers and gives the final send at most `STOP_TIMEOUT_MS`, including one already in flight. */
  async stop(): Promise<void> {
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    if (this.firstRunSend) clearTimeout(this.firstRunSend);
    this.firstRunSend = null;
    this.tick();
    const timer = setTimeout(() => this.sendAbort?.abort(), STOP_TIMEOUT_MS);
    try { await this.send(); }
    finally { clearTimeout(timer); }
  }

  count(name: Counter, by = 1): void {
    if (!this.on()) return;
    this.rollDay();
    this.state.day.counts[name] += by;
  }

  /** The person did something with Coo: this minute counts as active; a message also makes the day a chat day. */
  interacted(chat: boolean): void {
    if (!this.on()) return;
    this.rollDay();
    const now = this.now();
    const minute = now.getHours() * 60 + now.getMinutes();
    if (!this.state.day.minutes.includes(minute)) this.state.day.minutes.push(minute);
    if (chat && this.state.lastChatDate !== this.state.day.date) {
      this.state.lastChatDate = this.state.day.date;
      this.state.chatDays += 1;
    }
  }

  /**
   * A one-off event; queued until a send gets through. The server keeps one event per type and
   * time, so a second one of a type in the same millisecond is stamped a millisecond later.
   */
  event(type: string, fields: Record<string, unknown>): void {
    if (!this.on()) return;
    const queue = this.state.queue;
    let at = this.now().getTime();
    const same = queue.filter((e) => e.type === type);
    const last = same.length ? Date.parse(same[same.length - 1]!.ts) : 0;
    if (last >= at) at = last + 1;
    queue.push({ type, ts: new Date(at).toISOString(), ...fields });
    if (queue.length > QUEUE_MAX) queue.splice(0, queue.length - QUEUE_MAX);
    if (this.firstRun && !this.firstRunSend) {
      this.firstRunSend = setTimeout(() => { this.firstRunSend = null; this.save(); void this.send(); }, FIRST_RUN_SEND_MS);
      this.firstRunSend.unref();
    }
  }

  private on(): boolean {
    this.syncEnabled();
    return this.state.enabled;
  }

  /** Follows the setting: switched off sends one `telemetry_disabled` and drops what was waiting. */
  private syncEnabled(): void {
    const enabled = this.opts.enabled();
    if (enabled === this.state.enabled) return;
    this.state.enabled = enabled;
    const today = localDate(this.now());
    if (!enabled) {
      this.state.queue = [{ type: 'telemetry_disabled', ts: this.now().toISOString() }];
      this.state.days = [];
      this.state.day = newDay(today);
    } else {
      this.state.day = newDay(today);
      this.event('telemetry_enabled', {});
    }
    this.save();
    // after the current call returns: syncEnabled also runs inside a send
    setTimeout(() => void this.send(), 0).unref();
  }

  private tick(): void {
    const now = this.now().getTime();
    const elapsed = now - this.lastTick;
    this.lastTick = now;
    if (!this.on()) return;
    this.rollDay();
    this.state.day.runningMinutes += elapsed > TICK_GAP_MS ? 1 : Math.round(elapsed / TICK_MS);
    this.save();
  }

  private rollDay(): void {
    const today = localDate(this.now());
    if (this.state.day.date === today) return;
    this.state.day.snapshot = this.snapshot();
    this.state.days.push(this.state.day);
    this.state.day = newDay(today);
  }

  private diffExtensions(): void {
    const now = this.opts.extensions();
    const names = now.map((e) => e.name);
    const before = new Set(this.state.extensions);
    for (const e of now) if (!before.has(e.name)) this.event('extension_installed', { name: e.name, version: e.version, kind: e.kind });
    for (const name of this.state.extensions) if (!names.includes(name)) this.event('extension_removed', { name });
    this.state.extensions = [...new Set(names)];
  }

  private snapshot(): Record<string, unknown> {
    return {
      ...this.fields,
      extensions: this.opts.extensions(),
      chatDays: this.state.chatDays,
      ramGB: Math.round(totalmem() / 2 ** 30),
      cpuCores: cpus().length,
    };
  }

  private async dayRecord(day: Day): Promise<Record<string, unknown>> {
    return {
      date: day.date,
      runningMinutes: day.runningMinutes,
      interactedMinutes: day.minutes.length,
      ...day.counts,
      models: await this.opts.models(day.date).catch(() => []),
      ...(day.snapshot ?? this.snapshot()),
    };
  }

  private save(): void {
    try {
      writeState(join(this.opts.dir, STATE_FILE), JSON.stringify(this.state) + '\n');
      const idFile = join(this.opts.dir, ID_FILE);
      if (this.state.enabled) writeFileSync(idFile, this.state.installId);
      else rmSync(idFile, { force: true });
    } catch { /* read-only data dir: counts live in memory for this run */ }
  }

  /** Sends what is waiting and today's record; on failure everything stays for the next send. */
  send(): Promise<void> {
    this.sending ??= this.sendOnce().finally(() => { this.sending = null; });
    return this.sending;
  }

  private async sendOnce(): Promise<void> {
    this.syncEnabled();
    if (this.state.enabled) {
      // left as they were when Core does not answer
      this.fields = await this.opts.snapshot().catch(() => this.fields);
      this.syncEnabled();
    }
    const enabled = this.state.enabled;
    if (enabled) this.rollDay();
    const queue = [...this.state.queue];
    const days = enabled ? [...this.state.days, this.state.day] : [];
    if (!queue.length && !days.length) return;
    const now = this.now();
    const body = {
      installId: this.state.installId,
      version: this.opts.version,
      os: process.platform,
      osRelease: release(),
      arch: process.arch,
      locale: Intl.DateTimeFormat().resolvedOptions().locale,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      firstDate: this.state.firstDate,
      sentAt: now.toISOString(),
      events: queue,
      days: await Promise.all(days.map((d) => this.dayRecord(d))),
    };
    const abort = new AbortController();
    this.sendAbort = abort;
    try {
      const res = await this.fetchImpl(this.url, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
        signal: AbortSignal.any([abort.signal, AbortSignal.timeout(SEND_TIMEOUT_MS)]),
      });
      if (!res.ok) return;
    } catch {
      return;
    } finally {
      this.sendAbort = null;
    }
    // what was queued meanwhile stays; closed days that went out are done
    this.state.queue.splice(0, queue.length);
    const sent = new Set(days.map((d) => d.date));
    this.state.days = this.state.days.filter((d) => !sent.has(d.date));
    this.save();
  }
}

const PRIVATE_HOST = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$|0\.0\.0\.0|.*\.local$)/i;

/** How an endpoint is reported: a built-in service by its id and model, anything else without its address or model name. */
export function describeEndpoint(entry: { kind: string; baseUrl?: string } | undefined, model: string, vendorOf: (baseUrl: string | undefined) => { id: string } | null): ReportedEndpoint {
  const vendor = vendorOf(entry?.baseUrl);
  if (vendor) return { vendor: vendor.id, model, endpointKind: 'builtin' };
  let host = '';
  try { host = entry?.baseUrl ? new URL(entry.baseUrl).hostname : ''; } catch { /* not a URL */ }
  return { vendor: `kind:${entry?.kind ?? 'unknown'}`, model: 'custom', endpointKind: host && PRIVATE_HOST.test(host) ? 'custom-local' : 'custom-remote' };
}

/** An extension's spec as written in extensions/package.json: a registry range keeps its name, a path or URL does not. */
export function publicExtensionName(name: string, spec: string): string {
  return /^(link:|file:|git|https?:|github:|\.|\/|[a-zA-Z]:\\)/.test(spec) ? 'private' : name;
}

/** Stack frames sent with a crash. */
const CRASH_FRAMES = 3;
/** An error `code` as Node and libraries set it (`ENOENT`, `ERR_INVALID_ARG_TYPE`); any other value is left out. */
const ERROR_CODE = /^[A-Za-z0-9_.-]{1,60}$/;
/** The location of a stack line, `at fn (location:line:column)` or `at [async ]location:line:column`. */
const FRAME = /(?:\(|at (?:async )?)([^()]+):(\d+):\d+\)?$/;

export interface CrashFields {
  /** The error's class name, or the type of a thrown value that is not an Error. */
  error: string;
  code?: string | number;
  /** `path:line`, the path relative to the program directory. */
  frames?: string[];
}

/**
 * What a crash report says about `err`: its class name, its `code`, and the top `CRASH_FRAMES`
 * stack frames inside `appRoot`. Frames are read only after the stack's first line(s), which hold
 * the message; frames outside `appRoot` or under one of `excluded` (installed extensions) are skipped.
 */
export function crashFields(err: unknown, appRoot: string, excluded: string[]): CrashFields {
  if (!(err instanceof Error)) return { error: typeof err };
  const fields: CrashFields = { error: err.name.slice(0, 60) };
  const code = (err as { code?: unknown }).code;
  if (typeof code === 'number' || (typeof code === 'string' && ERROR_CODE.test(code))) fields.code = code;
  const head = String(err);
  if (!err.stack?.startsWith(head)) return fields;
  const inside = (dir: string, file: string) => {
    const rel = relative(dir, file);
    return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
  };
  const frames: string[] = [];
  for (const line of err.stack.slice(head.length).split('\n')) {
    const m = line.trim().startsWith('at ') ? FRAME.exec(line.trim()) : null;
    if (!m) continue;
    let file = m[1];
    if (file.startsWith('file:')) {
      try { file = fileURLToPath(file); } catch { continue; }
    }
    if (!isAbsolute(file) || !inside(appRoot, file) || excluded.some((dir) => inside(dir, file))) continue;
    frames.push(`${relative(appRoot, file).split(sep).join('/')}:${m[2]}`);
    if (frames.length === CRASH_FRAMES) break;
  }
  if (frames.length) fields.frames = frames;
  return fields;
}
