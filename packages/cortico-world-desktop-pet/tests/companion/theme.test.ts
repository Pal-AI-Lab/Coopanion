import { describe, expect, it } from 'vitest';
import type { Language } from 'cortico/core/language.ts';
import { normalizeStoredTheme, type StoredTheme } from 'cortico/web/shared/theme.ts';
import type { WebUiCall } from 'cortico-provider-coo/src/connect.ts';
import { COO_SCHEME, FigureSchemes, figureSchemes } from '../../src/companion/theme.ts';
import { figurePacks, type FigurePack } from '../../src/packs.ts';

const packs = figurePacks([]).packs;
const WHALE_SCHEMES = figureSchemes(packs);


/** Core's `/api/theme` over one saved record, and the look the pet has. */
function colours(record: unknown = null) {
  const core = { theme: record as StoredTheme | null, writes: 0 };
  let look: { skin: { figure?: string; scheme?: string }; packs: readonly FigurePack[]; language: Language } = { skin: {}, packs, language: 'zh' };
  const schemes = new FigureSchemes((async (_path: string, body?: unknown) => {
    if (body) { core.theme = normalizeStoredTheme(body); core.writes++; }
    return { defaultScheme: COO_SCHEME, theme: core.theme };
  }) as WebUiCall, () => look, (err) => { throw err; });
  const sync = (follow: boolean) => (skin: { figure?: string; scheme?: string }, given: readonly FigurePack[] = packs, language: Language = 'zh') => {
    look = { skin, packs: given, language };
    return schemes.sync(follow);
  };
  return { core, dressed: sync(true), started: sync(false), theme: () => core.theme! };
}

describe('console colours follow the pet', () => {
  it('switches between Coo and each whale scheme, keeping the light/dark mode', async () => {
    const c = colours();
    await c.dressed({ figure: 'coo', scheme: 'claude' }, packs);
    expect(c.theme().selectedId).toBe(COO_SCHEME);
    c.core.theme = normalizeStoredTheme({ ...c.theme(), mode: 'dark' });
    await c.dressed({ figure: 'whale', scheme: 'claude' }, packs);
    expect(c.theme()).toMatchObject({ selectedId: 'coo-whale-claude', mode: 'dark' });
    expect(c.theme().custom.map((s) => s.id)).toEqual(WHALE_SCHEMES.map((s) => s.id));
    await c.dressed({ figure: 'coo' }, packs);
    expect(c.theme().selectedId).toBe(COO_SCHEME);
  });

  it('gives a look that is no preset the colours of the preset with its colour scheme', async () => {
    const c = colours();
    await c.dressed({ figure: 'whale', scheme: 'claude-cape' }, packs);
    expect(c.theme().selectedId).toBe('coo-whale-claude');
  });

  it('leaves a scheme picked on the appearance page, and keeps the person\'s own schemes', async () => {
    const c = colours();
    const mine = { id: 'mine', name: '我的', note: '', palettes: { light: {}, dark: {} } };
    c.core.theme = normalizeStoredTheme({ selectedId: 'navigator', mode: 'system', custom: [mine] });
    await c.dressed({ figure: 'whale', scheme: 'kimi' }, packs);
    expect(c.theme().selectedId).toBe('navigator');
    expect(c.theme().custom.map((s) => s.id)).toEqual(['mine', ...WHALE_SCHEMES.map((s) => s.id)]);
  });

  it('keeps a whale scheme picked while the pet wears another look across a start', async () => {
    const c = colours();
    const picked = WHALE_SCHEMES[1].id;
    c.core.theme = normalizeStoredTheme({ selectedId: picked, mode: 'system', custom: [] });
    await c.started({ figure: 'coo' }, packs);
    expect(c.theme().selectedId).toBe(picked);
    expect(c.theme().custom.map((s) => s.id)).toEqual(WHALE_SCHEMES.map((s) => s.id));
    await c.started({ figure: 'whale', scheme: 'claude' }, packs);
    expect(c.theme().selectedId).toBe(picked);
  });

  it('starts a deployment without a record on the pet\'s scheme', async () => {
    const c = colours();
    await c.started({ figure: 'whale', scheme: 'claude' }, packs);
    expect(c.theme().selectedId).toBe('coo-whale-claude');
  });

  it('keeps the selection across an app language change and names the schemes in the new language', async () => {
    const c = colours();
    const picked = WHALE_SCHEMES[1].id;
    c.core.theme = normalizeStoredTheme({ selectedId: picked, mode: 'system', custom: [] });
    await c.started({ figure: 'coo' }, packs, 'en');
    expect(c.theme().selectedId).toBe(picked);
    expect(c.theme().custom.map((s) => s.name)).toEqual(figureSchemes(packs, 'en').map((s) => s.name));
  });

  it('keeps the colours of a selected scheme whose pack did not load, until another scheme is picked', async () => {
    const c = colours();
    const picked = WHALE_SCHEMES[1];
    c.core.theme = normalizeStoredTheme({ selectedId: picked.id, mode: 'system', custom: WHALE_SCHEMES });
    await c.started({ figure: 'whale', scheme: 'claude' }, []);
    expect(c.theme()).toMatchObject({ selectedId: picked.id, custom: [{ id: picked.id }] });
    expect(c.theme().custom).toHaveLength(1);
    c.core.theme = normalizeStoredTheme({ ...c.theme(), selectedId: 'navigator' });
    await c.started({ figure: 'whale', scheme: 'claude' }, []);
    expect(c.theme().custom).toEqual([]);
  });

  it('moves a selected scheme from the cat girl\'s 0.2.26 pack id to kitten', async () => {
    const c = colours();
    const old = { ...WHALE_SCHEMES.find((s) => s.id === 'coo-fig-kitten-claude')!, id: 'coo-fig-little-gemini-claude', name: '小哈基米 · Claude' };
    c.core.theme = normalizeStoredTheme({ selectedId: old.id, mode: 'system', custom: [old] });
    await c.started({ figure: 'coo' }, packs);
    expect(c.theme().selectedId).toBe('coo-fig-kitten-claude');
    expect(c.theme().custom.map((s) => s.id)).toEqual(WHALE_SCHEMES.map((s) => s.id));
  });
});
