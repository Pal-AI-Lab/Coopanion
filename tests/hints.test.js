import { readdirSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import { DELAY_MS, LEAVE_MS, SHOW_MS, explain, mountHints, tipOf, tipWithoutNote } from '../packages/cortico-world-coopanion/web/hints.js';

describe('hover hints on the pet pages', () => {
  let win;
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); win?.close(); });

  function page(options = { autoClose: true }) {
    win = new JSDOM('<!doctype html><body><button data-tip="大小"><span class="ic"></span></button><button data-tip="装扮"></button></body>').window;
    // jsdom's timers are the window's: the fake clock drives them through the page's own setTimeout
    win.setTimeout = setTimeout; win.clearTimeout = clearTimeout;
    mountHints(win.document, options);
    const [size, dress] = win.document.querySelectorAll('button');
    const box = win.document.querySelector('.hint');
    const over = (el, from = null) => el.dispatchEvent(new win.MouseEvent('pointerover', { bubbles: true, relatedTarget: from }));
    const out = (el, to = null) => el.dispatchEvent(new win.MouseEvent('pointerout', { bubbles: true, relatedTarget: to }));
    return { size, dress, box, over, out };
  }

  it('shows a moment after the pointer arrives and closes on its own while the pointer stays', () => {
    const { size, box, over } = page();
    over(size);
    vi.advanceTimersByTime(DELAY_MS);
    expect(box.hidden).toBe(false);
    expect(box.textContent).toBe('大小');
    vi.advanceTimersByTime(SHOW_MS - 1);
    expect(box.hidden).toBe(false);
    // fading out, then gone
    vi.advanceTimersByTime(1);
    expect(box.classList.contains('leaving')).toBe(true);
    vi.advanceTimersByTime(LEAVE_MS);
    expect(box.hidden).toBe(true);
    expect(box.classList.contains('leaving')).toBe(false);
    // moving within the button does not bring it back
    over(size.querySelector('.ic'), size);
    vi.advanceTimersByTime(2 * SHOW_MS);
    expect(box.hidden).toBe(true);
  });

  it('tells a screen reader a changed title at once, and nothing once it is gone', async () => {
    const { dress, over } = page();
    dress.removeAttribute('data-tip'); dress.textContent = 'Export'; dress.title = 'Reading';
    over(dress);
    expect(dress.getAttribute('aria-description')).toBe('Reading');
    dress.title = 'Could not read'; await Promise.resolve();
    expect(dress.getAttribute('aria-description')).toBe('Could not read');
    dress.title = ''; await Promise.resolve();
    expect(dress.hasAttribute('aria-description')).toBe(false);
  });

  it('puts a heading over an explanation, and drops both once the element has a plain title', () => {
    const { size, box, over, out } = page();
    explain(size, 'Large', 'Takes more room');
    over(size); vi.advanceTimersByTime(DELAY_MS);
    expect(box.innerHTML).toBe('<b>Large</b><span>Takes more room</span>');
    expect(size.getAttribute('aria-description')).toBe('Takes more room');
    out(size); vi.advanceTimersByTime(LEAVE_MS);
    size.title = 'Size';
    over(size); vi.advanceTimersByTime(DELAY_MS);
    expect(box.innerHTML).toBe('Size');
  });

  it('keeps a hint with links while the pointer is in it, and passes the wheel on', () => {
    const wheel = vi.fn();
    const { size, box, over, out } = page({ wheel });
    explain(size, '', 'See [the page](https://example.com/a) first');
    const link = () => box.querySelector('a');
    over(size); vi.advanceTimersByTime(DELAY_MS);
    expect(link().href).toBe('https://example.com/a');
    expect(box.textContent).toBe('See the page first');
    out(size, win.document.body); over(box, win.document.body);
    vi.advanceTimersByTime(1000);
    expect(box.hidden).toBe(false);
    link().dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
    expect(box.hidden).toBe(false);
    link().dispatchEvent(new win.Event('wheel', { bubbles: true, cancelable: true }));
    expect(wheel).toHaveBeenCalledWith(size, expect.anything());
    expect(box.hidden).toBe(true);
    over(size); vi.advanceTimersByTime(DELAY_MS);
    out(size, win.document.body); vi.advanceTimersByTime(1000);
    expect(box.hidden).toBe(true);
  });

  it('goes when the window shows another page', () => {
    const { size, box, over } = page();
    over(size); vi.advanceTimersByTime(DELAY_MS);
    win.dispatchEvent(new win.Event('hashchange'));
    expect(box.hidden).toBe(true);
  });

  it('shows for the keyboard, not for a focus the pointer gave', () => {
    const { size, dress, box } = page();
    size.matches = () => false; dress.matches = (s) => s === ':focus-visible';
    size.focus(); vi.advanceTimersByTime(DELAY_MS);
    expect(box.hidden).toBe(true);
    dress.focus(); vi.advanceTimersByTime(DELAY_MS);
    expect(box.textContent).toBe('装扮');
    dress.blur(); vi.advanceTimersByTime(LEAVE_MS);
    expect(box.hidden).toBe(true);
  });

  it('shows at once on a tap that does nothing else, and goes with the next touch', () => {
    const { size, box } = page();
    const mark = win.document.createElement('span'); mark.dataset.tip = '在平板上'; win.document.body.append(mark);
    const tap = (el) => {
      el.dispatchEvent(new win.MouseEvent('pointerdown', { bubbles: true })); el.dispatchEvent(new win.MouseEvent('pointerup', { bubbles: true }));
      el.dispatchEvent(Object.assign(new win.MouseEvent('click', { bubbles: true }), { pointerType: 'touch' }));
    };
    tap(size);
    expect(box.hidden).toBe(true);
    tap(mark);
    expect([box.hidden, box.textContent]).toEqual([false, '在平板上']);
    tap(size);
    expect(box.hidden).toBe(true);
  });

  it('shows again once the pointer has left the button and come back', () => {
    const { size, dress, box, over, out } = page();
    over(size);
    vi.advanceTimersByTime(DELAY_MS + SHOW_MS + LEAVE_MS);
    out(size, dress);
    over(size, dress);
    vi.advanceTimersByTime(DELAY_MS);
    expect(box.hidden).toBe(false);
  });

  it('fades out when the pointer leaves, and goes at once on a press', () => {
    const { size, dress, box, over, out } = page();
    over(size);
    vi.advanceTimersByTime(DELAY_MS);
    out(size, null);
    expect(box.classList.contains('leaving')).toBe(true);
    vi.advanceTimersByTime(LEAVE_MS);
    expect(box.hidden).toBe(true);
    over(dress);
    vi.advanceTimersByTime(DELAY_MS);
    dress.dispatchEvent(new win.MouseEvent('pointerdown', { bubbles: true }));
    expect(box.hidden).toBe(true);
  });

  it('stays while the pointer does without autoClose, as in the dress window', () => {
    const { size, box, over } = page({});
    over(size);
    vi.advanceTimersByTime(DELAY_MS + 3 * SHOW_MS);
    expect(box.hidden).toBe(false);
  });

  it('goes at once on a key or a scroll, which moves its element away from under it', () => {
    for (const type of ['keydown', 'wheel', 'scroll']) {
      const { size, box, over } = page({});
      over(size);
      vi.advanceTimersByTime(DELAY_MS);
      expect(box.hidden).toBe(false);
      size.dispatchEvent(new win.Event(type));
      expect(box.hidden, type).toBe(true);
      win.close();
    }
  });

  it('shows text cut short whole with cutText, unless a title stands over it', () => {
    const { size, box, over, out } = page({ cutText: true });
    const name = win.document.createElement('span');
    name.textContent = 'A very long name';
    name.style.textOverflow = 'ellipsis';
    win.document.body.append(name);
    const pointed = () => { over(name); vi.advanceTimersByTime(DELAY_MS); const text = box.hidden ? null : box.textContent; out(name); vi.advanceTimersByTime(LEAVE_MS); return text; };
    expect(pointed()).toBeNull();
    Object.defineProperty(name, 'scrollWidth', { value: 90 });
    expect(pointed()).toBe('A very long name');
    size.append(name);
    expect(pointed()).toBe('大小');
  });

  it('does not show beside a button hidden or fading out before the delay ends', () => {
    const { size, dress, box, over } = page();
    over(size);
    size.hidden = true;
    vi.advanceTimersByTime(DELAY_MS);
    expect(box.hidden).toBe(true);
    over(dress);
    dress.classList.add('leaving');
    vi.advanceTimersByTime(DELAY_MS);
    expect(box.hidden).toBe(true);
  });
});

describe('hint text of the pet buttons in every language', () => {
  const dir = new URL('../packages/cortico-world-coopanion/web/i18n/', import.meta.url);
  const codes = readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => f.slice(0, -3));
  const tables = {};
  beforeAll(async () => {
    const zh = (await import(new URL('zh.js', dir).href)).default, en = (await import(new URL('en.js', dir).href)).default;
    for (const c of codes) tables[c] = { ...(c === 'zh-Hant' ? zh : en), ...(await import(new URL(`${c}.js`, dir).href)).default };
  });
  // the labels whose second line says what a click does; the hint keeps the first
  const SWITCHES = ['action.voiceOff', 'action.voiceNotReady', 'action.voiceOn', 'action.roam', 'action.themeDark', 'action.themeLight', 'action.soundOn', 'action.soundOff'];
  const PLAIN = ['action.chat', 'action.chatDoubleClick', 'action.dress', 'action.worlds'];

  it('covers the eleven app languages', () => { expect(codes).toHaveLength(11); });

  it('cuts a switch label at its one line break, keeping the name and the state', () => {
    for (const c of codes) for (const key of SWITCHES) {
      const label = tables[c][key];
      expect(label.split('\n'), `${c} ${key}`).toHaveLength(2);
      const tip = tipOf(label);
      expect(tip.length, `${c} ${key}`).toBeGreaterThan(0);
      expect(label.startsWith(tip), `${c} ${key}`).toBe(true);
    }
  });

  it('keeps a label of one line whole, and the hide button without its closing note', () => {
    for (const c of codes) {
      for (const key of PLAIN) expect(tipOf(tables[c][key]), `${c} ${key}`).toBe(tables[c][key].trim());
      const hide = tables[c]['action.hide'], tip = tipWithoutNote(hide);
      expect(tip.length, c).toBeGreaterThan(0);
      expect(tip.length, c).toBeLessThan(hide.length);
      expect(tip, c).not.toMatch(/[（()）]/);
    }
  });
});
