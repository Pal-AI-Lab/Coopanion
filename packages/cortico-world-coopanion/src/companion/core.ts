/** Reaching Core over its public HTTP API (Cortico's docs/webui.md), as the settings window does. */
import type { Language } from 'cortico/core/language.ts';
import type { WorldHost } from 'cortico/core/types.ts';
import type { WebUiCall } from 'cortico-provider-coo/src/connect.ts';
import { isChatGPT } from 'cortico-provider-coo/src/vendors.ts';

/** Core cannot be reached: it is restarting, or its WebUI is off. */
export class CoreAway extends Error {}

/** The WebUI routes; receipts and errors come back in `language`. Throws `CoreAway` when no answer comes, and the reply's own error otherwise. */
export function coreCall(host: () => WorldHost | null, language: () => Language): WebUiCall {
  return async <T>(path: string, body?: unknown): Promise<T> => {
    const api = host()?.coreApi?.();
    if (!api) throw new CoreAway('Core is not reachable');
    let res: Response;
    try {
      res = await fetch(api.url + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { ...api.headers, 'content-type': 'application/json', 'x-cortico-language': language() },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch (err) {
      throw new CoreAway(err instanceof Error ? err.message : String(err));
    }
    const data = await res.json().catch(() => null) as T & { error?: string } | null;
    if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
    return data as T;
  };
}

interface ProviderList { active: string; providers: Array<{ name: string; module: string; baseUrl?: string; model: string | null }> }
interface ProviderDetail { entry: { kind: string; baseUrl: string; secret?: string }; secretConfigured: string; readiness: { state: string } }

export const providerList = (call: WebUiCall): Promise<ProviderList> => call<ProviderList>('/api/providers');

/** The active endpoint's key is set; a ChatGPT plan's endpoint is signed in. Null when Core did not answer. */
export async function keySet(call: WebUiCall): Promise<boolean | null> {
  try {
    const { active, providers } = await providerList(call);
    if (!providers.some((p) => p.name === active)) return false;
    const { entry, secretConfigured, readiness } = await call<ProviderDetail>(`/api/providers/${encodeURIComponent(active)}`);
    if (isChatGPT(entry.kind, entry.baseUrl)) return readiness.state === 'ready';
    return !entry.secret || secretConfigured !== 'none';
  } catch {
    return null;
  }
}

/** A self-description the bot offers, and the ones there are (`SelfDescriptions` of cortico-bot-coo, the bot that has them). */
export interface SelfDescriptions { current: string | null; options: Array<{ id: string; label: string; line: string }> }
/** The panel whose `list` and `apply` read and choose the bot's self-description (`SELF_PANEL` of cortico-bot-coo). */
const SELF_PANEL = 'self-description';

export interface SelfDescriptionPanel { list(): Promise<SelfDescriptions>; apply(id: string): Promise<void> }

/** The bot's self-descriptions, or null when its Persona page has no such panel. */
export async function selfDescriptions(call: WebUiCall): Promise<SelfDescriptionPanel | null> {
  const { providers } = await call<{ providers: Array<{ id: string; panels?: Array<{ id: string }> }> }>('/api/webui/manifest');
  const page = providers.find((p) => p.id.startsWith('persona:') && p.panels?.some((panel) => panel.id === SELF_PANEL));
  if (!page) return null;
  const method = (name: string) => `/api/webui/providers/${encodeURIComponent(page.id)}/panels/${SELF_PANEL}/${name}`;
  return {
    list: () => call<SelfDescriptions>(method('list'), { args: [] }),
    apply: async (id) => { await call(method('apply'), { args: [id] }); },
  };
}
