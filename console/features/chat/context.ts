/**
 * The ring in the chat composer: the conversation's context against the point where the earlier
 * conversation is tidied up (Core's context handoff), read from `/api/status`. Hovering or focusing
 * it shows the reading; during a handoff it spins.
 */
import { joined } from '../../base/ui/punctuation.ts';
import { consoleFormat, dateTime } from '../../base/ui/format.ts';
import type { WebUi } from 'cortico/web/shared/client-panel.ts';
import { S } from './strings.ts';

/** The fields of `/api/status` the ring reads: Core's loop, and the Persona's context config at the top level. */
export interface ContextStatus {
  loop?: {
    estTokens?: number | null;
    lastTruncateAt?: string | null;
    context?: { hardTokens?: number | null } | null;
  } | null;
  context?: { maxTokens?: number; softRatio?: number } | null;
}

export interface ContextGauge {
  /** The next request's input in tokens. */
  tokens: number;
  /** The token count at which the earlier conversation is tidied up; null when no limit is reported. */
  handoffAt: number | null;
  /** When it was last tidied up, as Core's ISO time; null before the first time. */
  lastAt: string | null;
}

const count = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * The reading, or null before Core reports a count. Cormini's Persona reminds Coo to take notes at
 * the first batch end past `maxTokens × softRatio` and asks for the handoff at the next one still
 * past it; Core forces one at a batch end past the model's input limit. The lower of the two is
 * where the ring is full.
 */
export function contextGauge(st: ContextStatus | null): ContextGauge | null {
  const tokens = count(st?.loop?.estTokens);
  if (tokens === null) return null;
  const max = count(st?.context?.maxTokens);
  const ratio = count(st?.context?.softRatio);
  const limits = [max !== null && ratio !== null ? max * ratio : null, count(st?.loop?.context?.hardTokens)]
    .filter((n): n is number => n !== null && n > 0);
  const lastAt = st?.loop?.lastTruncateAt;
  return { tokens, handoffAt: limits.length ? Math.min(...limits) : null, lastAt: typeof lastAt === 'string' ? lastAt : null };
}

export interface ContextRing {
  readonly el: HTMLElement;
  /** Draws a reading; `busy` while a handoff runs. Hidden until there is something to show. */
  paint(gauge: ContextGauge | null, busy: boolean): void;
}

export function contextRing(ui: WebUi): ContextRing {
  const el = ui.h('span', 'chat-ctx');
  el.tabIndex = 0;
  el.setAttribute('role', 'img');
  el.append(ui.h('i'));
  // its hint, above it, at once and for the keyboard too (base/ui/hover-hint.ts)
  el.dataset.tipSide = 'above';
  el.dataset.tipNow = '';

  return {
    el,
    paint(gauge, busy) {
      el.hidden = !gauge && !busy;
      el.dataset.state = busy ? 'busy' : 'idle';
      const limit = gauge?.handoffAt ?? null;
      const share = gauge && limit ? Math.min(1, gauge.tokens / limit) : 0;
      el.style.setProperty('--fill', `${(share * 100).toFixed(1)}%`);
      const lines = busy ? [S.handoff]
        : !gauge ? []
          : limit ? [S.contextUsed(consoleFormat.count(gauge.tokens), consoleFormat.count(limit)), S.contextLimit(consoleFormat.count(limit))]
            : [S.contextTokens(consoleFormat.count(gauge.tokens))];
      if (gauge?.lastAt) lines.push(S.contextLast(dateTime(gauge.lastAt)));
      el.dataset.tip = lines.join('\n');
      el.setAttribute('aria-label', joined(...lines));
    },
  };
}
