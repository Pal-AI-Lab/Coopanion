/**
 * The local browser channel as Core reports it in `/api/status` (core/companion.ts): whether it listens for
 * the Coopanion Edge extension, and how many extensions are connected (core/browser-channel.ts).
 *
 * One reader for both places that show it: the 「习惯」 page's channel card and the guide line over the
 * settings window's pages.
 */
import { get, type RequestOptions } from './api.ts';

/** The browser channel fields of `/api/status`. */
export interface BrowserChannelState { listening?: boolean; clients?: number }

/** What `/api/status` says of the channel; null when it could not be read. */
export async function readBrowserChannel(opts?: RequestOptions): Promise<BrowserChannelState | null> {
  return (await get<{ browserChannel?: BrowserChannelState }>('/api/status', opts).catch(() => null))?.browserChannel ?? null;
}

/** True while the channel listens and no extension has connected yet: the state the guide line stands for. */
export function waitingForExtension(state: BrowserChannelState | null | undefined): boolean {
  return state?.listening === true && !((state.clients ?? 0) > 0);
}
