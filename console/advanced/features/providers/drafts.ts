import { freeName } from 'cortico-provider-coo/src/connect.ts';
import { chatgptEntry } from 'cortico-provider-coo/src/vendors.ts';
import type { Editing } from './types.ts';

/** The first new card's id; more take `/new-2`, `/new-3`. No connection's name holds a slash. */
const NEW_DRAFT_ID = '/new';
export const isNewDraft = (id: string): boolean => id.startsWith(NEW_DRAFT_ID);
export const newDraftId = (used: readonly string[]): string => freeName(NEW_DRAFT_ID, used);

/** An entry of the `chatgpt` module, which was Coo Pet Provider's second one up to 0.2.28, as core/seed.ts rewrites the saved ones. */
const current = (entry: Editing['entry']): Editing['entry'] => {
  const { kind, baseUrl } = chatgptEntry();
  return entry.kind === 'chatgpt' ? { ...entry, kind, baseUrl } : entry;
};

/** Drafts by card: a connection's under its name, a new card's under its id. They are scoped to the deployment and never retain API Key input. */
export function providerDrafts(storage: Storage, scope: string) {
  const key = `cortico:provider-drafts:v2:${scope}`;
  let values: Record<string, Editing> = Object.create(null);
  try { values = JSON.parse(storage.getItem(key) ?? '{}'); } catch { /* A corrupt draft does not block saved connections. */ }
  if (!values || typeof values !== 'object' || Array.isArray(values)) values = Object.create(null);
  else values = Object.assign(Object.create(null), values);
  const persist = () => storage.setItem(key, JSON.stringify(values));
  return {
    /** The new cards' ids, oldest first. */
    newIds: (): string[] => Object.keys(values).filter(isNewDraft),
    get(name: string): Editing | null {
      const value = values[name];
      return value && typeof value.name === 'string' && value.entry && typeof value.entry.kind === 'string' && value.raw
        ? structuredClone({ ...value, entry: current(value.entry), ...(value.base ? { base: current(value.base) } : {}), secretValue: '' }) : null;
    },
    set(id: string, value: Editing): void { values[id] = structuredClone({ ...value, secretValue: '' }); persist(); },
    remove(name: string): void { delete values[name]; persist(); },
    has(name: string): boolean { return !!values[name]; },
  };
}
