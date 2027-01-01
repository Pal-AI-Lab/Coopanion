import { chatgptEntry } from 'cortico-provider-coo/src/vendors.ts';
import type { Editing } from './types.ts';

export const NEW_DRAFT_ID = '/new';

/** An entry of the `chatgpt` module, which was Coo Pet Provider's second one up to 0.2.28, as core/seed.ts rewrites the saved ones. */
const current = (entry: Editing['entry']): Editing['entry'] => {
  const { kind, baseUrl } = chatgptEntry();
  return entry.kind === 'chatgpt' ? { ...entry, kind, baseUrl } : entry;
};

/** Drafts are scoped to the deployment and never retain API Key input. */
export function providerDrafts(storage: Storage, scope: string) {
  const key = `cortico:provider-drafts:v2:${scope}`;
  let values: Record<string, Editing> = Object.create(null);
  try { values = JSON.parse(storage.getItem(key) ?? '{}'); } catch { /* A corrupt draft does not block saved connections. */ }
  if (!values || typeof values !== 'object' || Array.isArray(values)) values = Object.create(null);
  else values = Object.assign(Object.create(null), values);
  const persist = () => storage.setItem(key, JSON.stringify(values));
  return {
    get(name: string): Editing | null {
      const value = values[name];
      return value && typeof value.name === 'string' && value.entry && typeof value.entry.kind === 'string' && value.raw
        ? structuredClone({ ...value, entry: current(value.entry), ...(value.base ? { base: current(value.base) } : {}), secretValue: '' }) : null;
    },
    set(value: Editing): void { values[value.original ?? NEW_DRAFT_ID] = structuredClone({ ...value, secretValue: '' }); persist(); },
    remove(name: string): void { delete values[name]; persist(); },
    has(name: string): boolean { return !!values[name]; },
  };
}
