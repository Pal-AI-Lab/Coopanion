// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createTitlebar } from '../console/titlebar.ts';
import { Router } from '../console/base/router.ts';
import { getThemeStudio, disposeThemeStudio, applyStoredTheme } from '../console/base/theme/studio.ts';
import { S as THEME } from '../console/base/theme/strings.ts';
import { L } from '../console/strings.ts';
let life;
const tick = () => new Promise(resolve => setTimeout(resolve, 20));
beforeEach(() => {
  life = new AbortController();
  window.coopanionUpdate = { step: () => null, onStep: () => () => {} };
  document.body.replaceChildren();
  history.replaceState(null, '', '/#/home');
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  applyStoredTheme(document, { injected: { defaultScheme: 'mint', theme: null }, save: async () => {} });
});
afterEach(() => { life.abort(); disposeThemeStudio(); delete window.coopanionWindow; delete window.coopanionUpdate; vi.unstubAllGlobals(); });

it('uses the current theme studio after server theme replacement and persists appearance changes', async () => {
  let nativeTheme, storedTheme;
  window.coopanionWindow = { platform: 'win32', setTheme: theme => { nativeTheme = theme; } };
  const bar = createTitlebar(document, document.createElement('button'), life.signal);
  document.body.append(bar);
  disposeThemeStudio();
  applyStoredTheme(document, { injected: { defaultScheme: 'navigator', theme: null }, save: async theme => { storedTheme = structuredClone(theme); } });
  await tick();
  const button = bar.querySelector('button:nth-of-type(5)');
  expect(button.title).toBe(THEME.appearanceDark);
  button.click();
  await tick();
  const snapshot = getThemeStudio().snapshot();
  expect(storedTheme.mode).toBe('dark');
  expect(nativeTheme).toEqual({ color: snapshot.palette['paper-2'], symbolColor: snapshot.palette['ink-soft'] });
  expect(button.title).toBe(THEME.appearanceLight);
  life.abort();
  const previous = nativeTheme;
  getThemeStudio().setMode('light');
  await tick();
  expect(nativeTheme).toBe(previous);
});

it('goes back and forward in the window history', async () => {
  const router = new Router({ win: window, confirmLeave: async () => true });
  const stop = router.start();
  const bar = createTitlebar(document, document.createElement('button'), life.signal);
  document.body.append(bar);
  router.navigate(['chat']);
  await tick();
  bar.querySelector('[aria-label="' + L.goBack + '"]').click();
  await expect.poll(() => router.route.segments[0]).toBe('home');
  bar.querySelector('[aria-label="' + L.goForward + '"]').click();
  await expect.poll(() => router.route.segments[0]).toBe('chat');
  stop.dispose();
});


it('reports a failed appearance save at the appearance button after focus moves', async () => {
  disposeThemeStudio();
  let rejectSave;
  applyStoredTheme(document, { injected: { defaultScheme: 'mint', theme: null }, save: () => new Promise((_, reject) => { rejectSave = reject; }) });
  Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 800 });
  Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 600 });
  const bar = createTitlebar(document, document.createElement('button'), life.signal);
  document.body.append(bar);
  const appearance = bar.querySelector('button:nth-of-type(5)');
  const rect = { left: 120, right: 150, top: 0, bottom: 30, width: 30, height: 30 };
  vi.spyOn(appearance, 'getBoundingClientRect').mockReturnValue(rect);
  appearance.click();
  bar.querySelector('button').focus();
  rejectSave(new Error('Theme save unavailable'));
  await vi.waitFor(() => expect(document.querySelector('.extension-problem:not(.hidden)')?.textContent).toContain('Theme save unavailable'));
  // placed against the appearance button's rect, not the focused button's
  expect(parseFloat(document.querySelector('.extension-problem').style.top)).toBeGreaterThan(rect.bottom);
});

it('lists the documents in its menu and opens the about dialog from there', async () => {
  const bar = createTitlebar(document, document.createElement('button'), life.signal);
  document.body.append(bar);
  const button = bar.querySelector('[aria-haspopup="menu"]');
  const menu = document.querySelector('[role="menu"]');
  button.click();
  expect(menu.hidden).toBe(false);
  // the licence agreement is the Steam build's alone
  expect([...menu.querySelectorAll('a')].some(a => a.href.includes('steampowered'))).toBe(false);
  expect(document.activeElement).toBe(menu.querySelector('a'));
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
  expect(document.activeElement.tagName).toBe('BUTTON');
  document.activeElement.click();
  expect(menu.hidden).toBe(true);
  expect(document.querySelector('.modal').textContent).toContain('v0.0.0');
});
