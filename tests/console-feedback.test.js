// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createConsoleUi } from '../console/base/ui/index.ts';
import { actionProblem, listProblem } from '../console/base/ui/problem.ts';
import { DONE_MS } from '../shared/ui/problem.ts';
import { ERROR_TOAST_MS, TOAST_MS } from '../console/base/ui/overlay.ts';

let life;
afterEach(() => { life?.abort(); document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });
function setup() {
  life = new AbortController();
  const ui = createConsoleUi({ doc: document, overlayHost: document.body, signal: life.signal, memo: { get: (_, fallback) => fallback, set() {} } });
  Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 600 });
  Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 800 });
  return { ui, report: actionProblem(ui, document, life.signal) };
}
const bounds = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height, width, height });

it('offers selectable text without a second notification when clipboard access fails', async () => {
  vi.stubGlobal('navigator', { clipboard: { writeText: async () => { throw Error('Clipboard unavailable'); } } });
  const { ui } = setup();
  const button = ui.copyButton('Example diagnostic detail'); document.body.append(button); button.click();
  await vi.waitFor(() => expect(document.querySelector('.modalcard pre')?.textContent).toBe('Example diagnostic detail'));
  expect(document.querySelector('.modalcard .extension-list-problem')).not.toBeNull();
  expect(document.querySelector('.toast')).toBeNull();
});

it('a copy button drawn as a picture has its picture back afterwards, also after a second press', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('navigator', { clipboard: { writeText: async () => {} } });
  const { ui } = setup();
  const button = ui.copyButton('x'), picture = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  button.replaceChildren(picture); document.body.append(button);
  button.click(); await vi.advanceTimersByTimeAsync(100);
  expect(button.contains(picture)).toBe(false);
  button.click(); await vi.advanceTimersByTimeAsync(2000);
  expect([...button.childNodes]).toEqual([picture]);
});

it('does not open manual copy feedback after its page closes while the clipboard request is pending', async () => {
  let reject;
  const pending = new Promise((_, fail) => { reject = fail; });
  vi.stubGlobal('navigator', { clipboard: { writeText: () => pending } });
  const { ui } = setup();
  const button = ui.copyButton('Example diagnostic detail'); document.body.append(button); button.click();
  life.abort(); reject(Error('Clipboard unavailable'));
  await pending.catch(() => {}); await Promise.resolve(); await Promise.resolve();
  expect(document.querySelector('.modalcard')).toBeNull();
});

it('keeps an operation error at its captured control after focus moves and removes it with its page', () => {
  const { report } = setup();
  const content = document.createElement('main'); content.className = 'featureslot';
  const save = document.createElement('button'), other = document.createElement('input');
  content.append(save, other); document.body.append(content);
  vi.spyOn(content, 'getBoundingClientRect').mockReturnValue(bounds(200, 0, 600, 600));
  vi.spyOn(save, 'getBoundingClientRect').mockReturnValue(bounds(650, 200, 100, 30));
  other.focus(); report(save, 'Save failed');
  const popup = document.querySelector('.extension-problem:not(.hidden)');
  expect(popup.textContent).toContain('Save failed');
  expect(parseFloat(popup.style.left)).toBeGreaterThanOrEqual(208);
  expect(content.textContent).not.toContain('Save failed');
  expect(document.activeElement).toBe(other);
  life.abort(); expect(popup.isConnected).toBe(false);
  report(save, 'Late response'); expect(document.querySelector('[role=alert]:not(.hidden)')).toBeNull();
});

it('shows a success at its control for a while, longer under the pointer, and an error that replaces it stays', () => {
  vi.useFakeTimers();
  const { report } = setup();
  const button = document.createElement('button'); document.body.append(button);
  vi.spyOn(button, 'getBoundingClientRect').mockReturnValue(bounds(250, 100, 100, 30));
  const shown = () => document.querySelector('.extension-problem:not(.hidden)');
  report(button, 'Works', 'ok');
  expect(shown().getAttribute('role')).toBe('status');
  vi.advanceTimersByTime(DONE_MS); expect(shown()).toBeNull();
  report(button, 'Works', 'ok');
  const box = shown();
  box.dispatchEvent(new Event('pointerenter'));
  vi.advanceTimersByTime(DONE_MS * 2); expect(shown()).toBe(box);
  box.dispatchEvent(new Event('pointerleave'));
  vi.advanceTimersByTime(DONE_MS); expect(shown()).toBeNull();
  report(button, 'Works', 'ok'); report(button, 'Failed');
  vi.advanceTimersByTime(DONE_MS);
  expect(shown().getAttribute('role')).toBe('alert');
  expect(shown().textContent).toBe('Failed');
});

it('pauses a timed error notification while hovered and expires it after reading', () => {
  vi.useFakeTimers();
  const { ui, report } = setup();
  const button = document.createElement('button'); document.body.append(button);
  vi.spyOn(button, 'getBoundingClientRect').mockReturnValue(bounds(250, -100, 100, 30));
  report(button, 'A long error that must remain readable');
  const toast = document.querySelector('.toast');
  const read = 1000;
  vi.advanceTimersByTime(read);
  toast.dispatchEvent(new Event('pointerenter'));
  vi.advanceTimersByTime(ERROR_TOAST_MS * 2);
  expect(document.querySelector('[role=alert]:not(.hidden)')?.textContent).toContain('remain readable');
  toast.dispatchEvent(new Event('pointerleave'));
  vi.advanceTimersByTime(ERROR_TOAST_MS - read - 1);
  expect(document.querySelector('[role=alert]:not(.hidden)')).not.toBeNull();
  vi.advanceTimersByTime(1);
  expect(document.querySelector('[role=alert]:not(.hidden)')).toBeNull();
  ui.toast('Saved', 'ok'); vi.advanceTimersByTime(TOAST_MS);
  expect(document.querySelector('.toast')).toBeNull();
});

it('lets clicks through an ordinary toast, and Escape inside an error toast leaves the drawer beneath open', () => {
  const { ui } = setup();
  // the toast rules of the settings window's stylesheet
  const style = document.createElement('style');
  style.textContent = readFileSync(join(process.cwd(), 'console', 'styles.css'), 'utf8').match(/^\s*\.toast(\.bad)?\s*\{[^}]*\}/gm).join('\n');
  document.head.append(style);
  ui.toast('Saved', 'ok');
  expect(getComputedStyle(document.querySelector('.toast')).pointerEvents).toBe('none');
  ui.drawer('Details', 'Body');
  ui.toast('Save failed', 'bad');
  const close = document.querySelector('.toast.bad button');
  expect(getComputedStyle(close.closest('.toast')).pointerEvents).toBe('auto');
  close.focus();
  close.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(document.querySelector('.toast')).toBeNull();
  expect(document.querySelector('.modal')).not.toBeNull();
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(document.querySelector('.modal')).toBeNull();
  style.remove();
});

it('keeps a failed read retry available without an unhandled rejection', async () => {
  setup(); let offline = true;
  const node = listProblem(document, 'Read failed', 'Retry', async () => {
    if (offline) throw new Error('Still offline');
    node.remove();
  });
  document.body.append(node);
  node.querySelector('button').click();
  await vi.waitFor(() => expect(node.textContent).toContain('Still offline'));
  expect(node.querySelector('button').disabled).toBe(false);
  offline = false; node.querySelector('button').click();
  await vi.waitFor(() => expect(node.isConnected).toBe(false));
});

it('dismisses a detail panel fallback when the panel closes but its parent page stays mounted', () => {
  const { ui } = setup();
  const detail = new AbortController();
  const report = actionProblem(ui, document, detail.signal);
  report(null, 'Detail save failed');
  expect(document.querySelector('.toast.bad')?.textContent).toContain('Detail save failed');
  detail.abort();
  expect(life.signal.aborted).toBe(false);
  expect(document.querySelector('.toast.bad')).toBeNull();
});

it('keeps an error in a pane within its content padding and scrollbar gutter', () => {
  const { report } = setup();
  const toolbar = document.createElement('div'); toolbar.className = 'world-catalog-scroll';
  toolbar.style.paddingRight = '30px';
  const button = document.createElement('button'); toolbar.append(button); document.body.append(toolbar);
  Object.defineProperty(toolbar, 'clientWidth', { configurable: true, value: 580 });
  vi.spyOn(toolbar, 'getBoundingClientRect').mockReturnValue(bounds(200, 100, 600, 60));
  vi.spyOn(button, 'getBoundingClientRect').mockReturnValue(bounds(650, 110, 100, 30));
  const popup = document.querySelector('.extension-problem');
  vi.spyOn(popup, 'getBoundingClientRect').mockReturnValue(bounds(0, 0, 500, 40));
  report(button, 'Market request failed');
  expect(parseFloat(popup.style.left) + 500).toBeLessThanOrEqual(750);
  expect(parseFloat(popup.style.left)).toBeGreaterThanOrEqual(208);
});

it('moves neither the control nor the popover at low motion', () => {
  const { report } = setup();
  const button = document.createElement('button'); document.body.append(button);
  vi.spyOn(button, 'getBoundingClientRect').mockReturnValue(bounds(250, 100, 100, 30));
  const moved = [];
  Element.prototype.animate = function () { moved.push(this); };
  try {
    report(button, 'Failed');
    expect(moved).toContain(button);
    moved.length = 0;
    document.documentElement.dataset.motion = 'low';
    report(button, 'Failed again');
    expect(moved).toEqual([]);
  } finally { delete Element.prototype.animate; delete document.documentElement.dataset.motion; }
});

it('starts a page the same whether or not the place for a failed read stands empty before its first group', () => {
  setup();
  const css = readFileSync(join(process.cwd(), 'console', 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const style = document.createElement('style');
  style.textContent = css.match(/[^{}]*\.featureintro \+[^{}]*\.sheet[^{}]*\{[^}]*\}/g).join('\n');
  document.head.append(style);
  const first = (between) => {
    document.body.innerHTML = `<div class="featureslot"><header class="featureintro"></header>${between}<div class="sheet" style="border-top-style:solid"></div></div>`;
    const { marginTop, paddingTop, borderTopWidth } = getComputedStyle(document.querySelector('.sheet'));
    return { marginTop, paddingTop, borderTopWidth };
  };
  expect(first('')).toMatchObject({ marginTop: '0px', paddingTop: '0px' });
  expect(first('<div class="read-feedback"></div>')).toEqual(first(''));
  style.remove();
});
