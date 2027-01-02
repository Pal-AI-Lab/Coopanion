/**
 * The app's one connection to Steam. It is made when Steam is running, at the start or later, and made again after
 * Steam was closed and opened: the app may start at login, before Steam does. `disconnect` ends it until `connect`.
 * While it lasts, Steam's answers are fetched, often while someone waits for one.
 */
import type { CompanionText } from 'cortico-world-coopanion';
import type { SteamApi, SteamEvent } from './api.ts';

export type SteamText = CompanionText['steam'];
type Answer = Extract<SteamEvent, { kind: 'answer' }>;

/** How often Steam is asked for news: with a call to answer, a name or a download on its way, neither, and for a Steam that is not there. */
const BUSY_MS = 50, WATCHED_MS = 250, IDLE_MS = 1000, AWAY_MS = 15_000;
/** How long an answer may take. */
const ANSWER_MS = 30_000;

/** The EResult values that have words of their own; `refused` says the rest with their number. */
const OK = 1;
const REASONS: Partial<Record<number, Exclude<keyof SteamText, 'refused'>>> = {
  3: 'offline', 16: 'offline', 20: 'offline', 21: 'offline', 35: 'offline', 38: 'offline', 55: 'offline',
  9: 'gone', 86: 'gone', 10: 'busy', 84: 'busy', 108: 'busy', 131: 'busy',
  15: 'denied', 17: 'denied', 24: 'denied', 112: 'denied', 25: 'full', 54: 'disk',
};

interface Waiting { settle(answer: Answer): void; fail(why: Error): void }

interface ConnectionOptions {
  api: SteamApi;
  text(): SteamText;
  log(line: string): void;
  /** Whether to connect without being told to. */
  wanted: boolean;
  /** Called each time Steam is reached. */
  onConnect?(): void;
}

export class SteamConnection {
  private live = false;
  private wanted: boolean;
  private timer: NodeJS.Timeout | undefined;
  private readonly calls = new Map<string, Waiting>();
  private readonly watchers = new Set<{ hear(event: SteamEvent): void; fail(why: Error): void }>();
  private said = '';

  constructor(private readonly opts: ConnectionOptions) { this.wanted = opts.wanted; }

  get connected(): boolean { return this.live; }

  start(): void { this.turn(); }

  connect(): void {
    this.wanted = true;
    this.turn();
  }

  disconnect(): void {
    this.wanted = false;
    clearTimeout(this.timer);
    if (this.live) this.drop('disconnected as asked', this.opts.text().disconnected);
  }

  /** Steam, connected to now if it was not; throws why it cannot be reached. */
  reach(): SteamApi {
    const { api, text } = this.opts;
    if (!this.wanted) throw new Error(text().disconnected);
    if (this.live && !api.running()) this.drop('Steam closed');
    if (this.live) return api;
    if (!api.running()) { this.say('Steam is not running'); throw new Error(text().notRunning); }
    const why = api.init();
    if (why !== null) { this.say(`Steam refused the connection: ${why}`); throw new Error(text().notLetIn); }
    this.live = true;
    this.say('connected to Steam');
    this.schedule();
    this.opts.onConnect?.();
    return api;
  }

  /** The answer to the call `start` makes; rejects with a sentence for the person when Steam says no. `patient`: however long it takes. */
  async call(start: (api: SteamApi) => string, patient = false): Promise<Answer> {
    const id = start(this.reach());
    if (id === '0') throw this.refusal(0);
    const answer = await new Promise<Answer>((resolve, reject) => {
      const timer = patient ? undefined : setTimeout(() => this.calls.get(id)?.fail(new Error(this.opts.text().offline)), ANSWER_MS);
      const over = () => { clearTimeout(timer); this.calls.delete(id); };
      this.calls.set(id, { settle: (a) => { over(); resolve(a); }, fail: (why) => { over(); reject(why); } });
      this.schedule();
    });
    if (answer.result !== OK) throw this.refusal(answer.result);
    return answer;
  }

  /** Hears what `poll` brings until the returned function is called or, with `fail`, the connection ends. */
  watch(hear: (event: SteamEvent) => void, fail: (why: Error) => void = () => {}): () => void {
    const watcher = { hear, fail };
    this.watchers.add(watcher);
    this.schedule();
    return () => { this.watchers.delete(watcher); };
  }

  /** What an EResult means for the person. */
  refusal(result: number): Error {
    const text = this.opts.text(), known = REASONS[result];
    return new Error(known ? text[known] : text.refused(result));
  }

  private schedule(): void {
    clearTimeout(this.timer);
    if (!this.wanted) return;
    this.timer = setTimeout(() => this.turn(), !this.live ? AWAY_MS : this.calls.size ? BUSY_MS : this.watchers.size ? WATCHED_MS : IDLE_MS);
    this.timer.unref();
  }

  private turn(): void {
    if (!this.wanted) return;
    try {
      if (!this.live || !this.opts.api.running()) this.reach();
      else for (const event of this.opts.api.poll()) this.hear(event);
    } catch (err) {
      // `reach` has logged why; anything else is a fault of the connection, which is then made anew
      if (this.live) this.drop(`Steam failed: ${(err as Error).message}`);
    }
    this.schedule();
  }

  private hear(event: SteamEvent): void {
    if (event.kind === 'closing') { this.drop('Steam closed'); return; }
    if (event.kind === 'answer') this.calls.get(event.call)?.settle(event);
    else if (event.kind === 'lost') this.calls.get(event.call)?.fail(new Error(this.opts.text().offline));
    else for (const watcher of [...this.watchers]) watcher.hear(event);
  }

  private drop(line: string, said = this.opts.text().notRunning): void {
    this.live = false;
    this.say(line);
    this.opts.api.shutdown();
    const why = new Error(said);
    for (const waiting of [...this.calls.values(), ...this.watchers]) waiting.fail(why);
    this.watchers.clear();
  }

  /** Logs `line` once until something else happened. */
  private say(line: string): void {
    if (line !== this.said) this.opts.log(line);
    this.said = line;
  }
}
