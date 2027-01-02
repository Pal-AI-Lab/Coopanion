// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi, onTestFinished } from 'vitest';
import { mountHoverHints } from '../console/base/ui/hover-hint.ts';
import { createRail } from '../console/rail/index.ts';
import { createConsoleUi } from '../console/base/ui/index.ts';
import { Router } from '../console/base/router.ts';
import { L } from '../console/strings.ts';
import { inNavOrder, NAV_HIDDEN_EVENT, setNavOrder } from '../console/base/world-nav.ts';

class MediaQuery extends EventTarget {
  constructor(media, matches) { super(); this.media = media; this.matches = matches; }
  set(matches) {
    this.matches = matches;
    this.dispatchEvent(new Event('change'));
  }
}

const nav = [
  { kind: 'primary', label: '', items: [
    { label: 'Home', icon: 'play', segments: ['home'], basic: true },
    { label: 'Chat', icon: 'bot', segments: ['chat'], basic: true },
  ] },
  { kind: 'framework', label: 'Diagnostics', items: [{ label: 'Core', icon: 'cpu', segments: ['core'], basic: false }] },
];
let queries;
let disposals;
let saved;

function mount() {
  const life = new AbortController();
  const memo = {
    get: (key, fallback) => saved.has(key) ? saved.get(key) : fallback,
    set: (key, value) => saved.set(key, value),
  };
  const ui = createConsoleUi({ doc: document, overlayHost: document.body, memo, signal: life.signal });
  const router = new Router({ win: window, onError: (err) => { throw err; } });
  const content = document.getElementById('kernel-root');
  const rail = createRail({ doc: document, ui, router, mode: 'normal', memo, signal: life.signal, content, onModeToggle() {}, onError: (err) => { throw err; } });
  rail.setNav(nav);
  document.body.prepend(rail.el);
  rail.el.after(rail.backdrop);
  document.body.prepend(rail.toggle);
  const offRoute = router.onChange((route) => rail.setRoute(route));
  const stopRouter = router.start();
  const dispose = () => { life.abort(); offRoute.dispose(); stopRouter.dispose(); rail.el.remove(); };
  disposals.push(dispose);
  return {
    rail, dispose,
    toggle: rail.toggle,
  };
}

beforeEach(() => {
  saved = new Map();
  disposals = [];
  sessionStorage.clear();
  document.body.replaceChildren();
  const content = document.createElement('main');
  content.id = 'kernel-root';
  document.body.append(content);
  history.replaceState(null, '', '/');
  queries = new Map([
    ['(max-width: 1060px)', new MediaQuery('(max-width: 1060px)', false)],
    ['(max-width: 720px)', new MediaQuery('(max-width: 720px)', false)],
  ]);
  vi.stubGlobal('matchMedia', (query) => queries.get(query) ?? new MediaQuery(query, false));
  vi.stubGlobal('fetch', async () => new Response('{}', { headers: { 'Content-Type': 'application/json' } }));
});
afterEach(() => {
  disposals.forEach((dispose) => dispose());
  vi.unstubAllGlobals();
});

describe('settings window rail', () => {
  it('folds away a World page leaving the sidebar before redrawing, and animates one that joins', () => {
    vi.useFakeTimers();
    try {
      const { rail } = mount();
      rail.setMode('advanced', false);
      const world = (pageIds) => [...nav, { kind: 'world-tree', label: 'World', items: [], modules: pageIds.map((pageId) => ({ label: pageId, segments: ['provider', pageId], basic: false, pageId, lamps: [] })) }];
      rail.setNav(world(['world:a', 'world:b']));
      rail.setNav(world(['world:a']));
      const leaving = rail.el.querySelector('a.navitem[href*="world:b"], a.navitem[href*="world%3Ab"]');
      expect(leaving.classList.contains('companion-depart')).toBe(true);
      vi.advanceTimersByTime(400);
      expect(rail.el.querySelector('a.navitem[href*="world:b"], a.navitem[href*="world%3Ab"]')).toBeNull();
      rail.setNav(world(['world:a', 'world:b']));
      expect(rail.el.querySelector('a.navitem[href*="world:b"], a.navitem[href*="world%3Ab"]').classList.contains('companion-arrive')).toBe(true);
    } finally { vi.useRealTimers(); }
  });
  it('follows the World page order, pages it does not know first, and is told only of a change', () => {
    window.localStorage.removeItem('coopanion.world-nav-order.v1');
    let told = 0; const count = () => told++;
    window.addEventListener(NAV_HIDDEN_EVENT, count);
    try {
      expect(inNavOrder(window, ['world:b', 'world:a'], (id) => id)).toEqual(['world:b', 'world:a']);
      setNavOrder(window, ['world:a', 'world:b']);
      setNavOrder(window, ['world:a', 'world:b']);
      expect(told).toBe(1);
      expect(inNavOrder(window, ['world:b', 'world:new', 'world:a'], (id) => id)).toEqual(['world:new', 'world:a', 'world:b']);
    } finally { window.removeEventListener(NAV_HIDDEN_EVENT, count); window.localStorage.removeItem('coopanion.world-nav-order.v1'); }
  });
  it('slides World pages that change places, the moved one over the rest', () => {
    const { rail } = mount();
    rail.setMode('advanced', false);
    const world = (pageIds) => [...nav, { kind: 'world-tree', label: 'World', items: [], modules: pageIds.map((pageId) => ({ label: pageId, segments: ['provider', pageId], basic: false, pageId, lamps: [] })) }];
    rail.setNav(world(['world:a', 'world:b', 'world:c']));
    const slides = new Map();
    const box = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
      const top = this.matches('.navmodule-list > a') ? [...this.parentElement.children].indexOf(this) * 40 : 0;
      return { top, bottom: top + 36, left: 0, right: 200, width: 200, height: 36, x: 0, y: top, toJSON() {} };
    });
    HTMLElement.prototype.animate = function (frames) { slides.set(this.textContent, frames[0].transform); return { finished: new Promise(() => {}) }; };
    try {
      rail.setNav(world(['world:c', 'world:a', 'world:b']));
      expect(Object.fromEntries(slides)).toEqual({ 'world:c': 'translateY(80px)', 'world:a': 'translateY(-40px)', 'world:b': 'translateY(-40px)' });
      const moved = [...rail.el.querySelectorAll('.companion-reorder')].map((item) => item.textContent);
      expect(moved).toEqual(['world:c']);
    } finally { box.mockRestore(); delete HTMLElement.prototype.animate; }
  });
  it('retains the C and both eyes while toggling and restores the choice after remount', () => {
    const { rail, toggle, dispose } = mount();
    const eyes = [...rail.el.querySelectorAll('.companion-brand .accent')];
    const c = rail.el.querySelector('.companion-brand-c');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    toggle.click();
    expect(toggle.getAttribute('aria-label')).toBe(L.expandSidebar);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect([...rail.el.querySelectorAll('.companion-brand .accent')]).toEqual(eyes);
    expect(rail.el.querySelector('.companion-brand-c')).toBe(c);
    expect(eyes).toHaveLength(2);
    dispose();
    const restored = mount();
    expect(restored.toggle.getAttribute('aria-expanded')).toBe('false');
    restored.toggle.click();
    expect(restored.toggle.getAttribute('aria-label')).toBe(L.collapseSidebar);
  });

  it('folds at the compact breakpoint after a person expands it', () => {
    const { toggle } = mount();
    queries.get('(max-width: 1060px)').set(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    queries.get('(max-width: 1060px)').set(false);
    queries.get('(max-width: 1060px)').set(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('starts compact even when the saved choice was expanded', () => {
    saved.set('companion.sidebar.collapsed', false);
    queries.get('(max-width: 1060px)').set(true);
    expect(mount().toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('closes the small-screen overlay on Escape, backdrop and navigation without replacing the desktop choice', () => {
    const { rail, toggle } = mount();
    queries.get('(max-width: 1060px)').set(true);
    queries.get('(max-width: 720px)').set(true);
    const backdrop = document.querySelector('.companion-sidebar-backdrop');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.click();
    expect(backdrop.hidden).toBe(false);
    expect(document.getElementById('kernel-root').inert).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(backdrop.hidden).toBe(true);
    expect(document.getElementById('kernel-root').inert).toBe(false);
    expect(document.activeElement).toBe(toggle);
    toggle.click();
    backdrop.click();
    expect(backdrop.hidden).toBe(true);
    toggle.click();
    rail.el.querySelector('a.navitem').click();
    expect(backdrop.hidden).toBe(true);
    queries.get('(max-width: 720px)').set(false);
    queries.get('(max-width: 1060px)').set(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });

  it('keeps its entries and avatar from being dragged out of the window', () => {
    const { rail } = mount();
    for (const target of [rail.el.querySelector('a[href="#/chat"]'), rail.el.querySelector('.rail-avatar-image')]) {
      const drag = new Event('dragstart', { bubbles: true, cancelable: true });
      target.dispatchEvent(drag);
      expect(drag.defaultPrevented).toBe(true);
    }
  });

  it('names its entries in the folded rail and marks the current page', async () => {
    const hints = new AbortController();
    onTestFinished(() => hints.abort());
    mountHoverHints(document, hints.signal);
    const { rail, toggle } = mount();
    toggle.click();
    const item = rail.el.querySelector('a[href="#/chat"]');
    expect(item.getAttribute('aria-label')).toBe('Chat');
    item.focus();
    const hint = document.querySelector('.hover-hint');
    expect(hint.classList.contains('hidden')).toBe(false);
    expect(hint.textContent).toBe('Chat');
    item.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(item.getAttribute('aria-current')).toBe('page');
    expect(rail.el.querySelector('a[href="#/home"]').getAttribute('aria-current')).toBeNull();
  });

  it("brings the current page's entry into view once per change of page", async () => {
    const brought = [];
    window.HTMLElement.prototype.scrollIntoView = function () { brought.push(this.getAttribute('href')); };
    onTestFinished(() => { delete window.HTMLElement.prototype.scrollIntoView; });
    mount();
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    location.hash = '#/home'; await tick();
    brought.length = 0;
    location.hash = '#/chat'; await tick();
    location.hash = '#/chat/history'; await tick();
    expect(brought).toHaveLength(1);
  });

  it('takes each entry back to the sub-tab its page was left on, and points its link there', async () => {
    const { rail } = mount();
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    location.hash = '#/chat/history?session=a'; await tick();
    location.hash = '#/home'; await tick();
    const chat = rail.el.querySelector('a[aria-label="Chat"]');
    expect(chat.getAttribute('href')).toBe('#/chat/history?session=a');
    chat.click(); await tick();
    expect(location.hash).toBe('#/chat/history?session=a');
    expect(chat.getAttribute('aria-current')).toBe('page');
  });
  it('lists only the basic entries in the normal mode and every entry in the advanced mode', () => {
    const { rail } = mount();
    const core = rail.el.querySelector('a[href="#/core"]');
    expect(core.closest('.navgroup').hidden).toBe(true);
    expect(document.body.classList.contains('companion-normal')).toBe(true);
    rail.setMode('advanced', false);
    expect(core.closest('.navgroup').hidden).toBe(false);
    expect(core.hidden).toBe(false);
    expect(document.body.classList.contains('companion-normal')).toBe(false);
  });

  it('releases media listeners and overlays when the rail stops', () => {
    const { toggle, dispose } = mount();
    dispose();
    queries.get('(max-width: 1060px)').set(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('.companion-sidebar-backdrop')).toBeNull();
  });
});


it('enables the upper fade only while navigation has scrolled away from the top', () => {
  const { rail } = mount();
  const nav = rail.el.querySelector('nav');
  expect(nav.classList.contains('is-scrolled')).toBe(false);
  nav.scrollTop = 30; nav.dispatchEvent(new Event('scroll'));
  expect(nav.classList.contains('is-scrolled')).toBe(true);
  nav.scrollTop = 0; nav.dispatchEvent(new Event('scroll'));
  expect(nav.classList.contains('is-scrolled')).toBe(false);
});
