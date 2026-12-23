/**
 * Whether someone seems to be at this computer, for a bot that can talk to the person on another device too: the
 * screen is locked, or nobody has touched the keyboard and mouse for `IDLE_MS`. The pet window's process reads both
 * (host/electron-main.cjs), only while the World of an app on another device is connected to Core (`appWorld` and
 * `connected` of `GET /api/link`): otherwise there is nowhere else to talk, and nothing is read or told.
 *
 * The bot is told with the next batch of events, never woken for it, and only when it differs from what it was
 * last told; `pet_say`'s receipt says it too. The words are what was seen: someone watching a film or holding
 * a gamepad touches neither keyboard nor mouse. Input made by computer use is the bot's own and does not count.
 */
import type { WebUiCall } from 'cortico-provider-coo/src/connect.ts';
import { DESKTOP_PET_ID } from '../config.ts';
import type { ModelLanguage } from '../model-text.ts';

export const PRESENCE_EVENT = 'desktop-pet.presence';

const MINUTE_MS = 60_000;
/** Without a key or the mouse for this long counts as a change. */
const IDLE_MS = 5 * MINUTE_MS;
/** How often Core is asked whether another device's app is there. */
const LOOK_EVERY_MS = 30_000;
/** Computer-use calls closer together than this are one run, whose input all counts as the bot's. */
const RUN_GAP_MS = MINUTE_MS;
/** The idle time is in whole seconds and read a moment later than the input it is about. */
const SLACK_MS = 2000;

type Kind = 'here' | 'idle' | 'locked';

const TEXT: Record<ModelLanguage, { tag: string; here: string; idle: (minutes: number) => string; locked: string }> = {
  zh: { tag: '[电脑] ', here: '键盘鼠标又有动静了。', idle: (n) => `键盘鼠标 ${n} 分钟没动过了。`, locked: '电脑锁着屏。' },
  en: { tag: '[computer] ', here: 'The keyboard or mouse is in use again.', idle: (n) => `The keyboard and mouse have not been touched for ${n} minutes.`, locked: 'The screen is locked.' },
};

export interface PresenceOptions {
  call: WebUiCall;
  language(): ModelLanguage;
  /** Queues an event that goes with the next batch; `render` runs at its delivery, and null drops it. */
  tell(render: () => string | null): void;
}

export class Presence {
  /** Another device's app is connected to this Core: the window's process is to report. */
  watching = false;
  private lookedAt = 0;
  private locked = false;
  /** When the person last used the keyboard or mouse; null before the first report. */
  private usedAt: number | null = null;
  private told: Kind = 'here';
  private queued = false;
  private run: { from: number; to: number; calls: number } | null = null;

  constructor(private readonly o: PresenceOptions) {}

  /** Called about once a second. */
  sync(): void {
    const now = Date.now();
    if (now - this.lookedAt < LOOK_EVERY_MS) return;
    this.lookedAt = now;
    this.o.call<{ worlds: Array<{ id: string; appWorld?: boolean; connected: boolean }> }>('/api/link').then(({ worlds }) => {
      this.watching = worlds.some((world) => world.appWorld && world.connected && world.id !== DESKTOP_PET_ID);
      if (!this.watching) this.gone();
    }, () => { /* Core is away or has no Link: as before until it answers */ });
  }

  /** The pet window's process is gone, or no longer asked: nothing is known. */
  gone(): void { this.usedAt = null; this.locked = false; }

  report({ locked, idleSec }: { locked: boolean; idleSec: number }): void {
    if (!this.watching) return;
    const inputAt = Date.now() - idleSec * 1000;
    const own = this.run !== null && inputAt >= this.run.from - SLACK_MS && (this.run.calls > 0 || inputAt <= this.run.to + SLACK_MS);
    if (this.usedAt === null || (inputAt > this.usedAt && !own)) this.usedAt = inputAt;
    this.locked = locked;
    if (this.queued || this.kind() === this.told) return;
    this.queued = true;
    this.o.tell(() => {
      this.queued = false;
      const kind = this.kind();
      if (kind === null || kind === this.told) return null;
      this.told = kind;
      return TEXT[this.o.language()].tag + this.words(kind);
    });
  }

  /** A computer-use call starts; the returned function ends it. */
  acting(): () => void {
    const now = Date.now();
    const run = this.run && (this.run.calls > 0 || now - this.run.to < RUN_GAP_MS) ? this.run : this.run = { from: now, to: now, calls: 0 };
    run.calls++;
    return () => { run.calls--; run.to = Date.now(); };
  }

  /** A sentence for a receipt, or '' while someone is there or nothing is known. */
  note(): string {
    const kind = this.kind();
    return kind === null || kind === 'here' ? '' : this.words(kind);
  }

  private kind(): Kind | null {
    if (this.usedAt === null) return null;
    return this.locked ? 'locked' : Date.now() - this.usedAt >= IDLE_MS ? 'idle' : 'here';
  }

  private words(kind: Kind): string {
    const text = TEXT[this.o.language()];
    return kind === 'idle' ? text.idle(Math.floor((Date.now() - this.usedAt!) / MINUTE_MS)) : text[kind];
  }
}
