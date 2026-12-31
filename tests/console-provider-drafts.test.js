// @vitest-environment jsdom
/** Provider drafts this window kept under an earlier version. */
import { beforeEach, expect, it } from 'vitest';
import { chatgptEntry } from 'cortico-provider-coo/src/vendors.ts';
import { providerDrafts } from '../console/advanced/features/providers/drafts.ts';

beforeEach(() => localStorage.clear());

it('a ChatGPT draft of the module up to 0.2.28 opens as the endpoint the app rewrote, its edits kept; other drafts are unchanged', () => {
  const old = (model) => ({ kind: 'chatgpt', baseUrl: 'https://api.openai.com/v1', spec: { model, thinking: true } });
  const keyed = { kind: 'sample', baseUrl: 'https://model.test/v1', spec: { model: 'm', thinking: false } };
  const drafts = providerDrafts(localStorage, 'here');
  drafts.set('plan', { original: 'plan', name: 'plan', entry: old('edited'), base: old('saved'), revision: 'r', secretValue: '', raw: {} });
  drafts.set('keyed', { original: 'keyed', name: 'keyed', entry: keyed, revision: 'r', secretValue: '', raw: {} });
  const kept = providerDrafts(localStorage, 'here');
  const { kind, baseUrl } = chatgptEntry();
  expect(kept.get('plan')).toMatchObject({ entry: { kind, baseUrl, spec: { model: 'edited' } }, base: { kind, baseUrl, spec: { model: 'saved' } } });
  expect(kept.get('keyed').entry).toEqual(keyed);
});
