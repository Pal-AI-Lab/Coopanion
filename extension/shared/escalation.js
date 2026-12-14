/**
 * Plain helpers for the browser side's escalation dial and deterministic triggers.
 * No DOM, no chrome API: the panel passes its own storage object, so tests can import this directly.
 */

export const ESCALATION_DEFAULT_SENSITIVITY = 0.5;
export const ESCALATION_DEDUP_MS = 60 * 1000;
export const ESCALATION_QUEUE_LIMIT = 20;

/** Clamp the operator's dial to 0–1; a missing or malformed value reads as 0.5. */
export function sanitizeEscalationSensitivity(value) {
  if (value === null || value === undefined || value === '') return ESCALATION_DEFAULT_SENSITIVITY;
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number)) return ESCALATION_DEFAULT_SENSITIVITY;
  return Math.min(1, Math.max(0, number));
}

/**
 * The deterministic trigger categories:
 * - user_asked: the small composer button; passes at 0.
 * - failed / refused: a final failed step or a guard refusal; passes at 0.5.
 * - recovered: only a debug wake-up after a retry recovered; passes at 1.
 */
export const ESCALATION_KINDS = Object.freeze({
  userAsked: 'user_asked',
  failed: 'failed',
  refused: 'refused',
  recovered: 'recovered',
});

/** Whether the dial lets this failure kind produce an escalation. */
export function shouldEscalateFailure(sensitivity, failure) {
  const kind = typeof failure === 'string' ? failure : failure && failure.kind;
  const level = sanitizeEscalationSensitivity(sensitivity);
  if (kind === 'user_asked' || kind === 'operator_asked' || kind === 'asked') return true;
  if (kind === 'failed' || kind === 'failure' || kind === 'refused') return level >= 0.5;
  if (kind === 'recovered' || kind === 'retry_recovered') return level >= 1;
  return false;
}

/** The category the desktop uses to apply the same dial; safer than letting it default to "stuck". */
export function escalationReasonForKind(kind) {
  if (kind === 'user_asked' || kind === 'operator_asked' || kind === 'asked') return 'user_asked';
  if (kind === 'recovered' || kind === 'retry_recovered') return 'debug';
  return 'failed';
}

/** Stable key for the 60-second duplicate suppression. */
export function escalationDedupeKey(sessionId, why) {
  return `${String(sessionId || '')}\n${String(why || '').trim()}`;
}

/** Reads the persisted dial from the extension's settings object. */
export async function loadEscalationSensitivity(storage, storageKey) {
  try {
    const data = await storage.get(storageKey);
    const settings = data && data[storageKey];
    return sanitizeEscalationSensitivity(settings && settings.escalationSensitivity);
  } catch {
    return ESCALATION_DEFAULT_SENSITIVITY;
  }
}

/** Merges the dial into the saved settings (keeping every other field) and returns the sanitized value. */
export async function persistEscalationSensitivity(storage, storageKey, value) {
  const sensitivity = sanitizeEscalationSensitivity(value);
  let settings = {};
  try {
    const data = await storage.get(storageKey);
    const current = data && data[storageKey];
    if (current && typeof current === 'object' && !Array.isArray(current)) settings = current;
  } catch {
    // A failed read still lets us write the dial; the other settings stay as they were.
  }
  await storage.set({ [storageKey]: Object.assign({}, settings, { escalationSensitivity: sensitivity }) });
  return sensitivity;
}
