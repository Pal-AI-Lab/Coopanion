/**
 * Best-effort text log of the side panel's chat, one Markdown file per local day under
 * `<rootDir>/browser-chat/YYYY-MM-DD.md`.
 *
 * It is a parallel copy only: the panel still owns its sessions in chrome.storage. Frames arrive
 * one message at a time and are de-duplicated by id (persisted beside the logs) so a reconnect
 * cannot write the same message twice. Files older than the retention window are moved into
 * `archive/`, never deleted. Every filesystem failure becomes a problem result instead of a throw.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isRecord } from './state-file.ts';

export type ChatRole = 'user' | 'assistant' | 'system';

export interface ChatLogEntry {
  id: string;
  at: string;
  role: ChatRole;
  text: string;
  sessionId: string;
  pageUrl?: string;
}

export interface ChatLogProblem {
  code: string;
  message: string;
}

export interface ChatLogResult {
  ok: boolean;
  /** True only when this call appended a new line. */
  written: boolean;
  /** The id had already been written, so nothing changed. */
  duplicate?: boolean;
  file?: string;
  problem?: ChatLogProblem;
}

export interface ChatLogOptions {
  /** Injected clock (ms since epoch) for tests. */
  now?: () => number;
  /** Files older than this many days move to archive/; default 30. */
  retentionDays?: number;
}

/** A wake-up audit line in the same day file. */
export interface WakeLogRecord {
  at: string;
  why: string;
  count: number;
  truncated: boolean;
}

export const CHAT_LOG_RETENTION_DAYS = 30;
const SEEN_FILE = '.seen.json';
const MAX_SEEN_IDS = 5_000;
const ROLE_LABELS: Record<ChatRole, string> = { user: '我', assistant: 'Coo', system: '系统' };
const DAY_FILE = /^(\d{4}-\d{2}-\d{2})\.md$/;
const ISO_PREFIX = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/;

export function browserChatDir(rootDir: string): string {
  return join(rootDir, 'browser-chat');
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Local ISO timestamp with an explicit offset, so the embedded day/time is the sender's wall clock. */
export function localIso(ms: number): string {
  const date = new Date(ms);
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const absolute = Math.abs(offsetMinutes);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
    + `T${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
    + `${sign}${pad2(Math.floor(absolute / 60))}:${pad2(absolute % 60)}`;
}

function localDayKey(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function normaliseAt(raw: unknown, nowMs: number): string {
  if (typeof raw === 'string' && raw.trim() && !Number.isNaN(Date.parse(raw.trim()))) return raw.trim();
  if (typeof raw === 'number' && Number.isFinite(raw)) return localIso(raw);
  return localIso(nowMs);
}

function dayAndTime(at: string, nowMs: number): { day: string; time: string } {
  const match = ISO_PREFIX.exec(at);
  if (match) return { day: match[1]!, time: match[2]! };
  const date = new Date(nowMs);
  return {
    day: `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`,
    time: `${pad2(date.getHours())}:${pad2(date.getMinutes())}`,
  };
}

function flattenLine(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').replace(/[ \t]+/g, ' ').trim();
}

/** Validates one chat frame; a malformed frame is a problem, not a throw. */
export function parseChatLogFrame(raw: unknown, nowMs: number): ChatLogEntry | ChatLogProblem {
  if (!isRecord(raw)) return { code: 'bad_chat_log', message: 'chat_log must be an object' };
  const id = typeof raw.id === 'string' ? raw.id.trim().slice(0, 200) : '';
  if (!id) return { code: 'bad_chat_log', message: 'chat_log needs an id' };
  const role = raw.role;
  if (role !== 'user' && role !== 'assistant' && role !== 'system') {
    return { code: 'bad_chat_log', message: 'chat_log role must be user, assistant or system' };
  }
  if (typeof raw.text !== 'string') return { code: 'bad_chat_log', message: 'chat_log needs text' };
  const sessionId = typeof raw.sessionId === 'string' ? raw.sessionId.trim().slice(0, 200) : '';
  if (!sessionId) return { code: 'bad_chat_log', message: 'chat_log needs a sessionId' };
  return {
    id,
    at: normaliseAt(raw.at, nowMs),
    role,
    text: raw.text,
    sessionId,
    ...(typeof raw.pageUrl === 'string' && raw.pageUrl.trim()
      ? { pageUrl: raw.pageUrl.trim().slice(0, 2_000) }
      : {}),
  };
}

function isProblem(value: ChatLogEntry | ChatLogProblem): value is ChatLogProblem {
  return 'code' in value;
}

/** One line for one message: `- 16:49 [我] …`. Newlines never split the line. */
export function formatChatLine(entry: ChatLogEntry, nowMs = Date.parse(entry.at)): string {
  const { time } = dayAndTime(entry.at, Number.isFinite(nowMs) ? nowMs : Date.now());
  return `- ${time} [${ROLE_LABELS[entry.role]}] ${flattenLine(entry.text)}`;
}

/** One wake audit line: time, why, how many items and whether the batch was truncated. */
export function formatWakeLine(record: WakeLogRecord): string {
  const { time } = dayAndTime(record.at, Date.parse(record.at));
  const why = flattenLine(record.why) || '(没有说明)';
  return `- ${time} [唤醒] ${why} · ${record.count} 条${record.truncated ? ' · 已截断' : ''}`;
}

function readSeenIds(dir: string): string[] {
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(dir, SEEN_FILE), 'utf8'));
    const list = isRecord(parsed) && Array.isArray(parsed.ids) ? parsed.ids : parsed;
    if (!Array.isArray(list)) return [];
    return list.filter((id): id is string => typeof id === 'string');
  } catch {
    return [];
  }
}

function writeSeenIds(dir: string, ids: string[]): void {
  // Best-effort; a failed bookkeeping write must not undo a line already appended.
  try {
    const kept = ids.slice(-MAX_SEEN_IDS);
    const target = join(dir, SEEN_FILE);
    const text = `${JSON.stringify({ schema: 1, ids: kept }, null, 2)}\n`;
    const temp = `${target}.${process.pid}.tmp`;
    writeFileSync(temp, text, 'utf8');
    renameSync(temp, target);
  } catch {
    // Ignore; dedupe is a convenience and the log line is the source of truth.
  }
}

/** Moves day files older than retentionDays into archive/ (move, never delete). */
export function rotateChatLogs(rootDir: string, nowMs: number, retentionDays = CHAT_LOG_RETENTION_DAYS): string[] {
  const dir = browserChatDir(rootDir);
  const today = localDayKey(nowMs);
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  const moved: string[] = [];
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return moved;
  }
  for (const name of names) {
    const match = DAY_FILE.exec(name);
    if (!match) continue;
    const fileDay = match[1]!;
    const fileMs = Date.parse(`${fileDay}T00:00:00Z`);
    if (!Number.isFinite(fileMs) || fileMs >= todayMs) continue;
    const ageDays = Math.floor((todayMs - fileMs) / 86_400_000);
    if (ageDays <= retentionDays) continue;
    try {
      const archive = join(dir, 'archive');
      mkdirSync(archive, { recursive: true });
      let target = join(archive, name);
      if (existsSync(target)) {
        // Never overwrite a moved file: pick a free name and still move, never delete.
        const stamp = Date.now().toString(36);
        target = join(archive, `${fileDay}-${stamp}.md`);
      }
      renameSync(join(dir, name), target);
      moved.push(name);
    } catch {
      // Rotation is best-effort; the chat write below must still be attempted.
    }
  }
  return moved;
}

function failure(err: unknown, code: string): ChatLogResult {
  return {
    ok: false, written: false,
    problem: { code, message: err instanceof Error ? err.message : String(err) },
  };
}

function appendLine(rootDir: string, day: string, line: string): string {
  const dir = browserChatDir(rootDir);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${day}.md`);
  appendFileSync(file, `${line}\n`, 'utf8');
  return file;
}

/**
 * Appends one chat message to its day file. Returns a result; never throws.
 * The same message id is written once even if a reconnect resends the frame.
 */
export function appendChatLog(rootDir: string, raw: unknown, options: ChatLogOptions = {}): ChatLogResult {
  const nowMs = options.now ? options.now() : Date.now();
  const parsed = parseChatLogFrame(raw, nowMs);
  if (isProblem(parsed)) return { ok: false, written: false, problem: parsed };
  const entry = parsed;
  let dir: string;
  try {
    dir = browserChatDir(rootDir);
    mkdirSync(dir, { recursive: true });
    const seen = readSeenIds(dir);
    if (seen.includes(entry.id)) return { ok: true, written: false, duplicate: true };
    rotateChatLogs(rootDir, nowMs, options.retentionDays ?? CHAT_LOG_RETENTION_DAYS);
    const { day } = dayAndTime(entry.at, nowMs);
    const line = formatChatLine(entry, nowMs);
    let file: string;
    try {
      file = appendLine(rootDir, day, line);
    } catch (err) {
      return failure(err, 'chat_log_write_failed');
    }
    seen.push(entry.id);
    writeSeenIds(dir, seen);
    return { ok: true, written: true, file };
  } catch (err) {
    return failure(err, 'chat_log_write_failed');
  }
}

/** Appends the wake-up audit line to the day file of `record.at`; best-effort, never throws. */
export function appendWakeRecord(rootDir: string, record: WakeLogRecord): ChatLogResult {
  try {
    const day = /^(\d{4}-\d{2}-\d{2})/.exec(record.at)?.[1] ?? localDayKey(Date.now());
    const file = appendLine(rootDir, day, formatWakeLine(record));
    return { ok: true, written: true, file };
  } catch (err) {
    return failure(err, 'wake_log_write_failed');
  }
}
