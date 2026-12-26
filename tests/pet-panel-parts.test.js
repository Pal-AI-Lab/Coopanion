// @vitest-environment jsdom
/** Parts of the desktop pet's panels in the settings window: a note cut short, and the frame of the pet's own pages. */
import { afterEach, expect, it, vi } from 'vitest';
import { sideNote } from '../packages/cortico-world-desktop-pet/src/webui/rows.ts';
import { petFrame } from '../packages/cortico-world-desktop-pet/src/webui/pet-frame.ts';
import { DELAY_MS, mountHints } from '../packages/cortico-world-desktop-pet/web/hints.js';
import { createConsoleUi } from '../console/base/ui/index.ts';

const life = new AbortController();
afterEach(() => { document.body.replaceChildren(); document.documentElement.removeAttribute('style'); vi.useRealTimers(); });

it('a note cut short shows what it says now, and has no hint once it fits', () => {
  vi.useFakeTimers();
  const ui = createConsoleUi({ doc: document, overlayHost: document.body, signal: life.signal, memo: { get: (_, f) => f, set() {} } });
  mountHints(document, { signal: life.signal });
  const note = sideNote(ui), box = document.querySelector('.hint');
  document.body.append(note.el);
  Object.defineProperties(note.el, { clientWidth: { value: 50 }, scrollWidth: { get: () => note.el.textContent.length * 10 } });
  const hint = () => {
    note.el.dispatchEvent(new MouseEvent('pointerover', { bubbles: true })); vi.advanceTimersByTime(DELAY_MS);
    const said = box.hidden ? null : box.textContent;
    note.el.dispatchEvent(new MouseEvent('pointerout', { bubbles: true })); vi.advanceTimersByTime(1000);
    return said;
  };
  note.set('first long words'); expect(hint()).toBe('first long words');
  note.set('second long words'); expect(hint()).toBe('second long words');
  note.set('ok'); expect(hint()).toBeNull();
});

it('lends the pet\'s page the accent of a settings window that has only one', () => {
  const frame = document.createElement('iframe'); document.body.append(frame);
  for (const [name, value] of [['--accent', '#00a870'], ['--on-accent', '#082a1e']]) document.documentElement.style.setProperty(name, value);
  petFrame({ doc: document, host: document.body, signal: life.signal }, frame).open('http://127.0.0.1:9/dress');
  const sent = vi.spyOn(frame.contentWindow, 'postMessage').mockImplementation(() => {});
  frame.dispatchEvent(new Event('load'));
  expect(sent.mock.calls[0][0]).toMatchObject({ accent: { light: '#00a870', dark: '#00a870' }, colours: { 'on-accent': '#082a1e' } });
});
