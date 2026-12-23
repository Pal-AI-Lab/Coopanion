/** Other devices connected to this Core (Cortico Link): what `GET /api/link` answers, reading it every few seconds, and what a device is called. */
import type { LinkedWorldInfo } from 'cortico/link/host.ts';
import type { WebAppLinkHub } from 'cortico/web/server.ts';
import { get } from './api.ts';
import type { PageLifecycle } from './page.ts';
import { PET_WORLD } from '../../core/builtin-list.ts';
import { S } from './strings.ts';

/** A paired device. */
export type LinkHubView = WebAppLinkHub;
/** A World whose code runs in another process or on another device; `hub` is the device, absent for one on this computer. */
export type LinkWorldView = LinkedWorldInfo;
/** A World another device brings in: it is not in the extension directory. */
export type RemoteWorldView = LinkWorldView & { hub: NonNullable<LinkWorldView['hub']> };

export interface LinkStateView {
  enabled: boolean;
  port: number;
  /** Whether the port for other devices is open; false with `enabled` on when it could not be. */
  listening: boolean;
  /** `host:port` addresses to enter on the other device. */
  addresses: string[];
  /** Whether a pairing code is valid now. */
  pairing: boolean;
  hubs: LinkHubView[];
  worlds: LinkWorldView[];
}

/** The desktop pet's World is left out: the app runs it beside Core on this computer, and it comes with the app. */
export const remoteWorlds = (state: LinkStateView): RemoteWorldView[] =>
  state.worlds.filter((world): world is RemoteWorldView => world.hub !== undefined && world.id !== PET_WORLD);

/** A device's name in the window. An app connected through the local port, without pairing, is on this computer; its id is `local`. */
export function deviceName(hub: { id: string; device: string; app: string }): string {
  return hub.id === 'local' ? S.thisComputer : hub.device || hub.app || S.unnamedDevice;
}

const POLL_MS = 3000;

export interface LinkWatch {
  refresh(): Promise<void>;
  /** The server's state was just changed from here: a read still on its way is dropped, and the next one is handed over whether it differs or not. */
  invalidate(): void;
}

/**
 * Reads the state every few seconds and hands it to `onState` when it differs from the last one. Nothing is read while the
 * page is hidden or `wanted` is false, and one read runs at a time. The caller starts the first read with `refresh()`.
 */
export function watchLink(doc: Document, lifecycle: Pick<PageLifecycle, 'signal' | 'interval'>, opts: {
  onState(state: LinkStateView): void;
  onError(err: unknown): void;
  wanted?(): boolean;
}): LinkWatch {
  const { signal } = lifecycle;
  let round = 0;
  let last = '';
  let pending: Promise<void> | null = null;
  const read = async (): Promise<void> => {
    const own = round;
    try {
      const state = await get<LinkStateView>('/api/link', { signal });
      const text = JSON.stringify(state);
      if (signal.aborted || own !== round || text === last) return;
      last = text;
      opts.onState(state);
    } catch (err) {
      if (signal.aborted || own !== round) return;
      last = '';
      opts.onError(err);
    }
  };
  const refresh = (): Promise<void> => {
    if (pending) return pending;
    const own = read().finally(() => { if (pending === own) pending = null; });
    return pending = own;
  };
  lifecycle.interval(() => { if (!doc.hidden && (opts.wanted?.() ?? true)) void refresh(); }, POLL_MS);
  return { refresh, invalidate: () => { round++; last = ''; pending = null; } };
}
