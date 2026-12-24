// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dismissable, placeNear } from '../console/base/ui/popover.ts';
import { PLACE_EDGE, PLACE_GAP } from '../packages/cortico-world-desktop-pet/web/place.js';
import { renameIn } from '../packages/cortico-world-desktop-pet/web/rename.js';

let life;
beforeEach(() => { life = new AbortController(); document.body.replaceChildren(); });
afterEach(() => life.abort());
const key = (el, init) => el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
/** An element at a fixed place on screen. */
function at(left, top, width, height, tag = 'div') {
  const el = document.createElement(tag);
  el.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height });
  document.body.append(el);
  return el;
}

it('a box goes to the side asked for, the other when only that has room, and stays inside the window', () => {
  const box = at(0, 0, 200, 100);
  expect(placeNear(box, at(50, 50, 40, 20))).toBe('below');
  expect(parseFloat(box.style.top)).toBe(70 + PLACE_GAP);
  const low = innerHeight - 30;
  expect(placeNear(box, at(innerWidth - 40, low, 40, 20))).toBe('above');
  expect(parseFloat(box.style.top)).toBe(low - PLACE_GAP - 100);
  expect(parseFloat(box.style.left)).toBe(innerWidth - PLACE_EDGE - 200);
});

it('a popup closes on a press outside it and on Escape, which gives the focus back to its control', () => {
  const trigger = at(0, 0, 40, 20, 'button'), box = at(0, 20, 100, 100), inside = document.createElement('button');
  box.append(inside);
  let open = true;
  dismissable(document, life.signal, { box: () => (open ? box : null), trigger: () => trigger, close: () => { open = false; } });
  const press = (el) => el.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  press(inside); press(trigger);
  expect(open).toBe(true);
  press(document.body);
  expect(open).toBe(false);
  open = true;
  inside.focus();
  key(inside, { key: 'Escape' });
  expect(open).toBe(false);
  expect(document.activeElement).toBe(trigger);
});

it('renaming saves a new name once, and neither an empty nor a dropped one, nor the Enter of an input method', () => {
  const names = [];
  const edit = (value, end) => {
    const input = document.createElement('input');
    document.body.append(input);
    renameIn(input, { was: 'old', close: () => input.remove(), save: (name) => names.push(name), signal: life.signal });
    input.value = value;
    end(input);
    return input;
  };
  const enter = (input) => key(input, { key: 'Enter' });
  edit(' new ', enter); edit('  ', enter); edit('old', enter); edit('dropped', (input) => key(input, { key: 'Escape' }));
  edit('left', (input) => input.blur());
  const composing = edit('half', (input) => key(input, { key: 'Enter', isComposing: true }));
  expect(composing.isConnected).toBe(true);
  expect(names).toEqual(['new', 'left']);
});
