import { fileURLToPath } from 'node:url';
import { afterEach, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import { PetServer } from '../packages/cortico-world-desktop-pet/src/server.ts';
import { figurePacks } from '../packages/cortico-world-desktop-pet/src/packs.ts';

const pkg = new URL('../packages/cortico-world-desktop-pet/', import.meta.url);
const fixtures = fileURLToPath(new URL('tests/fixtures/', pkg));
const cleanup = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
  vi.unstubAllGlobals();
  vi.resetModules();
});

/** The dressing page and its socket, with the frozen pack from the desktop pet's tests. */
async function page({ thumb = true, scheme = 'day' } = {}) {
  let skin = { figure: 'fixture-api2', scheme };
  const { packs } = figurePacks([fixtures]);
  if (!thumb) delete packs.find((p) => p.id === skin.figure).manifest.thumb;
  const server = new PetServer({
    port: () => 0, webDir: fileURLToPath(new URL('web/', pkg)), snapshot: () => ({ skin, motion: 'low' }),
    onDesktop: () => true,
    packs: () => packs,
    onSkin(next) { skin = next; server.broadcast({ t: 'prefs', skin }); },
    onPetMessage() {}, onAudio() {}, onPetConnect() {}, onPetDisconnect() {}, onPrefs() {}, looks: () => [], onLooks() {},
  });
  await server.start();
  cleanup.push(() => server.stop());
  const url = server.origin + '/dress';
  const win = new JSDOM(await (await fetch(url)).text(), { url }).window;
  const doc = win.document;
  cleanup.push(() => win.close());
  for (const key of ['window', 'document', 'location', 'localStorage', 'Image', 'WebSocket', 'MutationObserver', 'AbortController', 'HTMLElement']) vi.stubGlobal(key, win[key]);
  for (const key of ['addEventListener', 'removeEventListener', 'getComputedStyle']) vi.stubGlobal(key, win[key].bind(win));
  vi.stubGlobal('ResizeObserver', class { observe() {} });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  const realFetch = fetch;
  vi.stubGlobal('fetch', (path, options) => realFetch(new URL(path, url), options));
  await import('../packages/cortico-world-desktop-pet/web/dress.js');
  const play = doc.querySelector('#previewCover');
  const frames = () => [...doc.querySelectorAll('iframe.figure-frame')].map((f) => new URL(f.src).searchParams.get('pack'));
  await expect.poll(() => !!doc.querySelector('.pack-axis button') && (!play.hidden || frames().includes(skin.figure))).toBe(true);
  const desktop = (onDesktop) => server.tellDressers(onDesktop);
  const ready = () => win.dispatchEvent(new win.MessageEvent('message', {
    source: doc.querySelector('iframe.figure-frame').contentWindow,
    data: { t: 'ready', layout: { x: 100, box: { w: 60, h: 60 } } },
  }));
  return { doc, frames, play, desktop, ready, server, skin: () => skin };
}

it('shows a cover while the desktop is visible and keeps an explicit live preview through visibility changes', async () => {
  const { doc, frames, play, desktop, ready, server } = await page();
  expect(frames()).toEqual([]);
  expect(play.querySelector('img').src).toContain('/packs/fixture-api2/thumb.png');
  desktop(false);
  await expect.poll(frames).toEqual(['fixture-api2']);
  desktop(true);
  await expect.poll(frames).toEqual([]);
  play.click();
  play.click();
  expect(frames()).toEqual(['fixture-api2']);
  expect(play.disabled).toBe(true);
  ready();
  await expect.poll(() => play.hidden).toBe(true);
  desktop(false);
  desktop(true);
  server.broadcast({ t: 'prefs', theme: 'light' });
  await expect.poll(() => doc.querySelector('#preview').dataset.theme).toBe('light');
  expect(play.hidden).toBe(true);
  expect(frames()).toEqual(['fixture-api2']);
});

it('starts the interactive preview on changing the outfit and discards it when switching figures', async () => {
  const { doc, frames, play, skin } = await page();
  const old = play.querySelector('img');
  doc.querySelector('.pack-axis button[aria-pressed="false"]').click();
  await expect.poll(() => skin().scheme).toBe('dusk');
  expect(frames()).toEqual(['fixture-api2']);
  doc.querySelector('#optFigure .figure').click();
  await expect.poll(() => skin().figure).toBe('coo');
  old.dispatchEvent(new window.Event('error'));
  expect(frames()).toEqual(['coo']);
});

it('loads the interactive preview if the cover image fails', async () => {
  const { frames, play } = await page();
  play.querySelector('img').dispatchEvent(new window.Event('error'));
  expect(frames()).toEqual(['fixture-api2']);
});

it.each([{ thumb: false }, { scheme: 'dusk' }])('uses a live preview when the default cover cannot show the look %j', async (options) => {
  const { frames, play } = await page(options);
  expect(play.hidden).toBe(true);
  expect(frames()).toEqual(['fixture-api2']);
});
