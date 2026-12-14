/**
 * Browser-side escalations (wake-ups for Coo): validation, the sensitivity gate, the hard limits
 * and the held queue. The sub-agent decides whether to escalate; this module enforces the desk's
 * limits regardless of the sensitivity dial and never drops a valid item silently.
 */
import { isRecord } from './state-file.ts';
import { localIso } from './browser-chat.ts';

export const ESCALATION_MAX_CHARS = 1_600;
export const ESCALATION_MAX_ITEMS = 6;
export const ESCALATION_MAX_PER_HOUR = 6;
export const ESCALATION_MAX_PER_DAY = 40;
export const ESCALATION_DEFAULT_SENSITIVITY = 0.5;

export interface EscalationLimits {
  maxChars: number;
  maxItems: number;
  maxPerHour: number;
  maxPerDay: number;
}

export interface EscalationItem {
  /** Category the sub-agent chose: user_asked, stuck/failed/contradiction, debug/other. */
  reason: string;
  why: string;
  excerpt: string;
  at: string;
  sessionId: string;
}

export interface EscalationWake {
  items: EscalationItem[];
  /** One-line rendered text for Coo. */
  text: string;
  /** Anything cut by the single-delivery limits. */
  truncated: boolean;
  /** Items still held after this wake-up (not carried this time). */
  omitted: number;
  /** Items in this wake-up that had been held for a later window. */
  held: number;
  why: string;
  at: string;
}

export interface EscalationResult {
  ok: boolean;
  code?: 'missing_why' | 'bad_input' | 'filtered' | 'no_host';
  message?: string;
  wake: EscalationWake | null;
  /** Items waiting for a later window or delivery. */
  held: number;
}

export interface EscalationDeps {
  push: (wake: EscalationWake) => void;
  /** Called for every delivered wake-up so the day file keeps an audit line. */
  logWake?: (wake: EscalationWake) => void;
  now?: () => number;
  sensitivity?: () => unknown;
  limits?: Partial<EscalationLimits>;
}

const DEFAULT_LIMITS: EscalationLimits = {
  maxChars: ESCALATION_MAX_CHARS,
  maxItems: ESCALATION_MAX_ITEMS,
  maxPerHour: ESCALATION_MAX_PER_HOUR,
  maxPerDay: ESCALATION_MAX_PER_DAY,
};

export function clampSensitivity(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return ESCALATION_DEFAULT_SENSITIVITY;
  return Math.min(1, Math.max(0, value));
}

/** The minimum sensitivity that lets this reason through: 0 asked, 0.5 stuck/contradiction, 1 everything else. */
export function escalationThreshold(reason: unknown): number {
  const key = typeof reason === 'string'
    ? reason.trim().toLowerCase().replace(/[\s-]+/g, '_')
    : '';
  if (!key) return 0.5;
  if (key === 'user_asked' || key === 'asked' || key === 'user' || key === 'user_request'
    || key === 'user_requested' || key === 'user_asked_coo' || (key.includes('user') && (key.includes('ask') || key.includes('request')))) {
    return 0;
  }
  if (key === 'stuck' || key === 'failed' || key === 'failure' || key === 'contradiction'
    || key === 'mismatch' || key === 'inconsistent' || key === 'blocked' || key === 'conflict') {
    return 0.5;
  }
  return 1;
}

/** True when the dial lets this escalation category through. Limits are separate and always apply. */
export function allowsEscalation(sensitivity: unknown, reason: unknown): boolean {
  return clampSensitivity(sensitivity) >= escalationThreshold(reason);
}

export function validateEscalation(
  raw: unknown,
  nowMs: number,
): { ok: true; item: EscalationItem } | { ok: false; code: 'missing_why' | 'bad_input'; message: string } {
  if (!isRecord(raw)) return { ok: false, code: 'bad_input', message: 'escalation must be an object' };
  const why = typeof raw.why === 'string' ? raw.why.trim() : '';
  if (!why) return { ok: false, code: 'missing_why', message: 'escalation needs a why' };
  const excerpt = typeof raw.excerpt === 'string' ? raw.excerpt : '';
  const rawAt = typeof raw.at === 'string' ? raw.at.trim() : '';
  const at = rawAt && !Number.isNaN(Date.parse(rawAt)) ? rawAt : localIso(nowMs);
  const sessionId = typeof raw.sessionId === 'string' ? raw.sessionId.trim().slice(0, 200) : '';
  const reason = typeof raw.reason === 'string' && raw.reason.trim() ? raw.reason.trim().slice(0, 100) : 'stuck';
  return { ok: true, item: { reason, why, excerpt, at, sessionId } };
}

function oneLine(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').replace(/[ \t]+/g, ' ').trim();
}

/** Renders one wake-up as one line: quoted excerpt(s), the sub-agent's why, and any limit notes. */
export function renderEscalationText(
  items: readonly EscalationItem[],
  notes: { omitted: number; excerptCut: boolean; held: number },
): string {
  const body = items
    .map((item) => `侧边栏这段想让你看看：「${oneLine(item.excerpt)}」（它说：${oneLine(item.why)}）`)
    .join('；');
  const tail: string[] = [];
  if (notes.excerptCut) tail.push('原文过长已截断');
  if (notes.omitted > 0) tail.push(`还有 ${notes.omitted} 条没带`);
  else if (notes.excerptCut) tail.push('还有 0 条没带');
  if (notes.held > 0) tail.push(`攒了 ${notes.held} 条一起带来`);
  return tail.length ? `${body}（${tail.join('，')}）` : body;
}

function hourKey(ms: number): string {
  return String(Math.floor(ms / 3_600_000));
}

function dayKey(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** Queue + limits + sensitivity gate for browser escalations. */
export class BrowserEscalationQueue {
  private readonly limits: EscalationLimits;
  private readonly queue: Array<{ item: EscalationItem; held: boolean }> = [];
  private currentHour = '';
  private currentDay = '';
  private hourCount = 0;
  private dayCount = 0;

  constructor(private readonly deps: EscalationDeps) {
    this.limits = { ...DEFAULT_LIMITS, ...deps.limits };
  }

  get heldCount(): number {
    return this.queue.length;
  }

  private nowMs(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  private syncWindow(nowMs: number): void {
    const hour = hourKey(nowMs);
    const day = dayKey(nowMs);
    if (day !== this.currentDay) {
      this.currentDay = day;
      this.dayCount = 0;
    }
    if (hour !== this.currentHour) {
      this.currentHour = hour;
      this.hourCount = 0;
    }
  }

  /**
   * Accepts one escalation. Missing why is refused; the sensitivity dial may filter it; hard limits
   * queue it for a later window. At most one wake-up is released per call.
   */
  submit(raw: unknown): EscalationResult {
    const now = this.nowMs();
    const validated = validateEscalation(raw, now);
    if (!validated.ok) {
      return { ok: false, code: validated.code, message: validated.message, wake: null, held: this.queue.length };
    }
    const item = validated.item;
    const sensitivity = clampSensitivity(this.deps.sensitivity ? this.deps.sensitivity() : ESCALATION_DEFAULT_SENSITIVITY);
    if (!allowsEscalation(sensitivity, item.reason)) {
      return {
        ok: false, code: 'filtered',
        message: `sensitivity ${sensitivity} does not pass ${item.reason}`,
        wake: null, held: this.queue.length,
      };
    }
    this.queue.push({ item, held: false });
    const wake = this.deliver(now);
    return { ok: true, wake, held: this.queue.length };
  }

  /** Releases held items once a later hour/day window allows; safe to call often (tick). */
  flush(): EscalationWake | null {
    return this.deliver(this.nowMs());
  }

  private deliver(nowMs: number): EscalationWake | null {
    this.syncWindow(nowMs);
    if (!this.queue.length) return null;
    if (this.hourCount >= this.limits.maxPerHour || this.dayCount >= this.limits.maxPerDay) {
      for (const entry of this.queue) entry.held = true;
      return null;
    }
    const entries: Array<{ item: EscalationItem; held: boolean }> = [];
    let chars = 0;
    let excerptCut = false;
    while (this.queue.length > 0 && entries.length < this.limits.maxItems) {
      const next = this.queue[0]!;
      const cost = next.item.excerpt.length + next.item.why.length;
      if (entries.length > 0 && chars + cost > this.limits.maxChars) break;
      this.queue.shift();
      if (entries.length === 0 && cost > this.limits.maxChars) {
        const available = Math.max(0, this.limits.maxChars - next.item.why.length);
        entries.push({
          item: { ...next.item, excerpt: next.item.excerpt.slice(0, available) },
          held: next.held,
        });
        chars = this.limits.maxChars;
        excerptCut = true;
        break;
      }
      entries.push(next);
      chars += cost;
    }
    if (!entries.length) return null;
    const omitted = this.queue.length;
    // Whatever stayed behind is held, not lost.
    for (const entry of this.queue) entry.held = true;
    const heldInBatch = entries.filter((entry) => entry.held).length;
    const truncated = excerptCut || omitted > 0;
    const items = entries.map((entry) => entry.item);
    const text = renderEscalationText(items, { omitted, excerptCut, held: heldInBatch });
    const wake: EscalationWake = {
      items,
      text,
      truncated,
      omitted,
      held: heldInBatch,
      why: items[0]?.why ?? '',
      at: localIso(nowMs),
    };
    this.hourCount += 1;
    this.dayCount += 1;
    this.deps.push(wake);
    this.deps.logWake?.(wake);
    return wake;
  }
}
