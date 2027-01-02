/**
 * A page of the settings window: its route (the first segment of the hash), its name and icon in
 * the rail, and how it mounts. `mount` gets a fresh root and a lifecycle each time the page opens;
 * leaving the page aborts the signal and disposes what the lifecycle owns. A throw shows an error
 * card in place of the page.
 */
import type { WebUi, Disposable } from 'cortico/web/shared/client-panel.ts';
import type { Route } from './router.ts';
import type { ConsoleIconName } from './ui/icons.ts';

/** What a page registers its timers, observers and cleanups with. */
export interface PageLifecycle {
  readonly signal: AbortSignal;
  own<T extends Disposable>(d: T): T;
  add(cleanup: () => void): Disposable;
  interval(fn: () => void, ms: number): Disposable;
  timeout(fn: () => void, ms: number): Disposable;
}

export interface PageContext {
  readonly root: HTMLElement;
  readonly lifecycle: PageLifecycle;
  /** `lifecycle.signal`. */
  readonly signal: AbortSignal;
  readonly ui: WebUi;
  readonly router: {
    /** Where the window is now; a page is not mounted anew when only what follows its first segment changes. */
    readonly route: Route;
    onChange(cb: (route: Route) => void): Disposable;
    navigate(segments: readonly string[], query?: Record<string, string>): void;
    /** `navigate` without a history entry of its own. */
    replace(segments: readonly string[], query?: Record<string, string>): void;
    /** While `guard` returns a sentence, leaving the page asks first; disposed with the page. */
    addLeaveGuard(guard: () => string | null): Disposable;
  };
  /** `/api/capabilities`: which surfaces Core has. */
  readonly capabilities: Record<string, boolean>;
  onError(err: unknown): void;
  /** Reads the manifest again and redraws the rail's pages, after a World came or went. */
  refreshNav?(): Promise<void>;
  /** Mounts panel `panelId` of page `pageId` (a World's panel) into `box`. */
  mountPanel(pageId: string, panelId: string, box: HTMLElement): Promise<Disposable>;
}

export interface Page {
  readonly route: string;
  readonly label: string;
  readonly icon: ConsoleIconName;
  mount(ctx: PageContext): void | Disposable | Promise<void | Disposable>;
}
