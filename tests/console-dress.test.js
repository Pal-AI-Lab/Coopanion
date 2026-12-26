// @vitest-environment jsdom
/** The dress page against a faked desktop-pet World. The window language is set before the modules load. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

localStorage.setItem('cortico.console.language', 'zh');
const { createConsoleUi } = await import('../console/base/ui/index.ts');
const { Lifecycle } = await import('../console/base/lifecycle.ts');
const { Router } = await import('../console/base/router.ts');
const { dressPage } = await import('../console/features/dress/index.ts');
const { disposeThemeStudio, getThemeStudio } = await import('../console/base/theme/studio.ts');
const { S } = await import('../console/features/dress/strings.ts');

let lives, calls, world;

/** Opens the dress page at `address`; `world` answers the World's methods, and may be changed as the test goes. */
async function open(address, over = {}) {
  calls = [];
  world = {
    state: () => ({ dressUrl: 'http://127.0.0.1:7797/dress' }),
    ...over,
  };
  vi.stubGlobal('fetch', async (url, init) => {
    const method = Object.keys(world).find((m) => decodeURIComponent(String(url)).endsWith(`/${m}`));
    if (!method) return new Response('null');
    const [arg] = JSON.parse(init.body ?? '{"args":[]}').args;
    calls.push([method, arg]);
    try { return new Response(JSON.stringify(await world[method](arg) ?? null)); }
    catch (err) { return new Response(JSON.stringify({ error: String(err) }), { status: 500 }); }
  });
  window.history.replaceState(null, '', address);
  const root = document.createElement('div');
  document.body.append(root);
  const lifecycle = new Lifecycle(() => {});
  lives.push(lifecycle);
  const ui = createConsoleUi({ memo: { get: () => null, set() {} }, overlayHost: document.body, signal: lifecycle.signal, doc: document });
  const router = new Router({ win: window, confirmLeave: async () => false, onError: (err) => { throw err; } });
  lifecycle.own(router.start());
  await dressPage.mount({ ui, root, lifecycle, signal: lifecycle.signal, router, route: router.route, capabilities: {}, onError() {} });
  return { root, router };
}
beforeEach(() => {
  lives = [];
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  HTMLElement.prototype.scrollIntoView = vi.fn();
  HTMLElement.prototype.scrollTo = vi.fn();
});
afterEach(() => { lives.forEach((l) => l.dispose()); vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe('the dress page', () => {
  it('says that the Workshop is to come, in a tab of its own', async () => {
    const p = await open('#/dress');
    const mine = p.root.querySelector('.dress-mine'), shop = p.root.querySelector('.dress-workshop');
    expect([mine.hidden, shop.hidden]).toEqual([false, true]);
    [...p.root.querySelectorAll('.featureintro button')].find((b) => b.textContent === S.workshop).click();
    await vi.waitFor(() => expect([mine.hidden, shop.hidden]).toEqual([true, false]));
    expect(shop.textContent).toBe(S.workshopSoon);
    expect(shop.querySelector('.coo-figure')).toBeTruthy();
  });

  it('opens the Workshop tab from its address before the World answers', async () => {
    const p = await open('#/dress/workshop', { state: () => { throw new Error('not up'); } });
    expect(p.root.querySelector('.dress-workshop').hidden).toBe(false);
  });
});

describe('the window\'s colours on the dress page', () => {
  it('follow the record when it changes, not while a choice made here is still being saved', async () => {
    const record = (mode) => ({ defaultScheme: 'coo', theme: { version: 1, selectedId: 'coo', mode, customThemes: [] } });
    let mode = 'light';
    await open('#/dress', { theme: () => record(mode) });
    const reads = () => calls.filter(([m]) => m === 'theme').length;
    const next = async () => { const n = reads(); await vi.waitFor(() => expect(reads()).toBeGreaterThan(n), { timeout: 3000 }); await new Promise((ok) => setTimeout(ok, 20)); };
    await next();
    disposeThemeStudio();
    getThemeStudio({ save: () => new Promise(() => {}) }).setMode('dark');
    await next();
    expect(getThemeStudio().snapshot().mode).toBe('dark');
    mode = 'dark';
    await next();
    mode = 'light';
    await next();
    expect(getThemeStudio().snapshot().mode).toBe('light');
  }, 15000);
});
