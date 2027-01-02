// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { openModal } from '../shared/ui/modal.ts';
import { problemPopover } from '../shared/ui/problem.ts';

const life = new AbortController();
afterEach(() => { life.abort(); vi.restoreAllMocks(); document.body.replaceChildren(); });

it('Escape closes a problem and leaves the dialog under it, which the next one closes', () => {
  Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 600 });
  Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 800 });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 100, top: 200, right: 300, bottom: 230, width: 200, height: 30 });
  const closed = vi.fn();
  const dialog = openModal({ doc: document, host: document.body, signal: life.signal }, closed);
  const button = document.createElement('button'); dialog.el.append(button);
  const problem = problemPopover(document, life.signal, 'en');
  problem.show(button, 'The save failed.');
  expect(problem.open).toBe(true);
  const escape = () => button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  escape();
  expect(problem.open).toBe(false);
  expect(closed).not.toHaveBeenCalled();
  escape();
  expect(closed).toHaveBeenCalledTimes(1);
});
