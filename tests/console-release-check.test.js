// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); document.body.replaceChildren(); });

/** The title bar of a build of `current` while GitHub's latest release is `latest`. */
async function hint(current, latest, channel = 'github') {
  vi.resetModules();
  vi.doMock('../console/app-version.ts', () => ({ APP_VERSION: current, APP_CHANNEL: channel }));
  const asked = vi.fn();
  vi.stubGlobal('fetch', async (url) => { asked(url); return new Response(JSON.stringify({ tag_name: latest, html_url: `https://github.com/Pal-AI-Lab/Coopanion/releases/tag/${latest}` })); });
  const { mountRelease } = await import('../console/features/release.ts');
  const brand = document.createElement('div');
  const life = new AbortController();
  mountRelease(document, brand, life.signal);
  await new Promise((done) => setTimeout(done));
  const link = brand.querySelector('a.release-hint')?.href ?? null;
  life.abort();
  if (channel !== 'github') expect(asked).not.toHaveBeenCalled();
  return link;
}

it('a pre-release build is told of the plain release of its number, and not of an earlier one', async () => {
  expect(await hint('0.3.0-beta.1', 'v0.3.0')).toMatch(/\/tag\/v0\.3\.0$/);
  expect(await hint('0.3.0-beta.1', 'v0.2.30')).toBeNull();
  expect(await hint('0.3.0', 'v0.3.0')).toBeNull();
});

it('the window the pet\'s package carries asks GitHub for no release: the extension market updates it', async () => {
  expect(await hint('0.2.0', 'v0.3.0', 'market')).toBeNull();
});
