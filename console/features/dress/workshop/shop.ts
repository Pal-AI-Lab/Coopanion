/** The Workshop as this page sees it: the World's `workshop.*` methods, and how the subscribed items stand. */
import type { WorkshopStatus } from '../../../../packages/cortico-world-coopanion/src/workshop/api.ts';
import type { WorkshopAccount } from '../../../../packages/cortico-world-coopanion/src/workshop/source.ts';
import { errText, isAbort } from '../../../../shared/ui/errors.ts';
import { invokePanel } from '../../../base/api.ts';
import type { PageLifecycle } from '../../../base/page.ts';

export const PET_PAGE = 'world:desktop-pet';
/** How often the state is read while something is on its way, while Steam is not connected, and otherwise. */
const BUSY_MS = 700, AWAY_MS = 2000, IDLE_MS = 5000;

export interface Shop {
  readonly status: Omit<WorkshopStatus, 'account'>;
  /** Undefined until the state was first read. */
  readonly account: WorkshopAccount | undefined;
  /** Why the state could not be read, while it never was; it is read again by itself. */
  readonly trouble: string;
  call<T>(method: string, arg?: unknown): Promise<T>;
  /** A call that answers with the new state. */
  act(method: string, arg?: unknown): Promise<void>;
  /** Calls `draw` now and whenever the state changes, for as long as `el` is on the page (or not yet on it). */
  follow(el: HTMLElement, draw: () => void): void;
  /** Reads the state while the page shows, and after that until nothing is on its way: the World tells 我的装扮 of a pack that arrived when it is read. */
  watch(on: boolean): void;
}

export function createShop(lifecycle: PageLifecycle): Shop {
  const { signal } = lifecycle;
  let status: Omit<WorkshopStatus, 'account'> & Partial<WorkshopStatus> = { items: {}, publishing: null, termsWanted: false }, known = false, trouble = '', on = false, timer = 0;
  /** Counts the starts and ends of `act`: a state read across one may be from before it. */
  let acts = 0;
  const followers = new Map<HTMLElement, { draw: () => void; seen: boolean }>();
  async function call<T>(method: string, arg: unknown = {}): Promise<T> {
    try { return await invokePanel<T>(PET_PAGE, 'pet', `workshop.${method}`, [arg], { signal }); }
    // Core puts the error's class before the World's sentence
    catch (err) { throw isAbort(err) ? err : new Error(errText(err).replace(/^Error: /, '')); }
  }
  const take = (next: WorkshopStatus) => {
    const same = known && JSON.stringify(next) === JSON.stringify(status);
    status = next;
    known = true;
    trouble = '';
    if (!same) tell();
  };
  const tell = () => {
    for (const [el, f] of followers) {
      if (el.isConnected) f.seen = true;
      else if (f.seen) { followers.delete(el); continue; }
      f.draw();
    }
  };
  const busy = () => status.publishing?.state === 'uploading' || Object.values(status.items).some((i) => i.state === 'downloading');
  const next = () => { window.clearTimeout(timer); if ((on || busy()) && !signal.aborted) timer = window.setTimeout(() => void read(), busy() ? BUSY_MS : status.account?.state === 'connected' ? IDLE_MS : AWAY_MS); };
  async function read(): Promise<void> {
    const from = acts;
    try {
      const got = await call<WorkshopStatus>('status');
      if (from === acts) take(got);
    } catch (err) {
      // once it was read, the lists say when the Workshop cannot be reached
      if (!known && !signal.aborted) { trouble = errText(err); tell(); }
    }
    next();
  }
  lifecycle.add(() => window.clearTimeout(timer));
  return {
    get status() { return status; },
    get account() { return status.account; },
    get trouble() { return trouble; },
    call,
    async act(method, arg) {
      acts++;
      try { take(await call<WorkshopStatus>(method, arg)); } finally { acts++; }
      next();
    },
    follow(el, draw) { followers.set(el, { draw, seen: el.isConnected }); draw(); },
    watch(value) { if (on === value) return; on = value; if (on) void read(); else next(); },
  };
}
