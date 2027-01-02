import type { ProviderHubApi } from 'cortico/providers/hub-api.ts';
export type { ListedModel } from 'cortico/providers/base.ts';
export type HubState = ReturnType<ProviderHubApi['list']>;
export type Connection = HubState['providers'][number];
export type Detail = ReturnType<ProviderHubApi['detail']>;
export type Module = ReturnType<ProviderHubApi['moduleList']>[number];
export interface Editing {
  original: string | null;
  /** The connection a copy takes its key from; `keyed` when that has one, `keyAddress` its address when the key is in its file. */
  copyFrom?: { name: string; revision: string; keyed?: boolean; keyAddress?: string };
  name: string;
  entry: Detail['entry'];
  revision?: string;
  /** The saved entry the edit started from: a save refused because the revision moved retries when the
   * saved entry is still this one (the key changed, not the fields), and asks otherwise. */
  base?: Detail['entry'];
  secretValue: string;
  /** The person chose to send the stored key to the address the form holds, which is on another origin. */
  moveSecret?: boolean;
  raw: Record<string, string>;
}
export const connectionPath = (name: string) => `/api/providers/${encodeURIComponent(name)}`;
