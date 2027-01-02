// @vitest-environment jsdom
/** Messages waiting for the bot on the 「对话」 page: where they stand, their buttons, and what a delivery, a failed withdrawal and a cleared queue do to them. */
import { once } from 'node:events';
import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { Lifecycle } from '../console/base/lifecycle.ts';
import { createConsoleUi } from '../console/base/ui/index.ts';
import { chatPage } from '../console/features/chat/index.ts';
import { GAP } from '../console/base/ui/punctuation.ts';
import { S as COMMON } from '../console/base/ui/strings.ts';
import { S } from '../console/features/chat/strings.ts';
import { dividerLabel } from '../console/base/ui/item-times.ts';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ts = (min) => new Date(Date.UTC(2026, 5, 1, 2, min)).toISOString();
const user = (cursor, text, via = 'chat') => ({ kind: 'user', cursor, ts: ts(1), via, text });
const say = (cursor, text, min = 1) => ({ kind: 'say', cursor, ts: ts(min), beats: [{ text }] });

let server, root, life, got, send;
beforeEach(async () => {
  server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  got = [];
  send = undefined;
  window.WebSocket = class extends WebSocket {
    constructor(url) { super(`ws://127.0.0.1:${server.address().port}${new URL(url).pathname}`); }
  };
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ groups: [] })));
  root = document.createElement('div');
  document.body.append(root);
  life = new Lifecycle((err) => { throw err; });
});
afterEach(async () => {
  act(() => life.dispose());
  for (const client of server.clients) client.terminate();
  await new Promise((resolve) => server.close(resolve));
  delete window.WebSocket;
  vi.unstubAllGlobals();
  root.remove();
});

const open = async (init) => {
  server.on('connection', (client) => {
    send = (frame) => client.send(JSON.stringify(frame));
    client.on('message', (raw) => {
      const frame = JSON.parse(String(raw));
      if (frame.t === 'hello') send({ t: 'init', bot: 'Coo', ...init });
      else got.push(frame);
    });
  });
  const ui = createConsoleUi({ doc: document, overlayHost: document.body, signal: life.signal, memo: { get: (_key, fallback) => fallback, set() {} } });
  await act(() => chatPage.mount({
    root, ui, lifecycle: life, signal: life.signal, capabilities: {},
    router: { navigate() {}, addLeaveGuard: () => ({ dispose() {} }) },
    onError: (err) => { throw err; },
    mountPanel: async () => ({ dispose() {} }),
  }));
};
/** Lines, messages and the live row in order; a waiting message ends in `…`, a failed one in `!`. */
const thread = () => [...root.querySelectorAll('.chat-activity.live, .sayrow, .msg-user')].map((el) => {
  if (el.matches('.live')) return 'live';
  const text = el.querySelector('.bubble, .pet-bubble').textContent;
  return text + (el.matches('.waiting') ? '…' : '') + (el.querySelector('.chat-fail') ? '!' : '');
});
const message = (text) => [...root.querySelectorAll('.msg-user')].find((el) => el.textContent.startsWith(text));
const buttons = (text) => [...message(text).querySelectorAll('.msg-wait button')];

it('a waiting message stands under the live row and what the bot says meanwhile, and goes where it was delivered', async () => {
  await open({ items: [say(1, 'hello'), user(2, 'one'), user(3, 'two', 'voice')], pending: [2, 3], activity: { steps: ['pet_cua_click'], startedAt: Date.now() } });
  await vi.waitFor(() => expect(thread()).toEqual(['hello', 'live', 'one…', 'two…']));
  // what was said cannot be sent at once or taken back
  expect(buttons('two')).toEqual([]);
  send({ t: 'item', item: say(4, 'busy') });
  await vi.waitFor(() => expect(thread()).toEqual(['hello', 'busy', 'live', 'one…', 'two…']));

  const [now, back] = buttons('one');
  expect(now.textContent).toBe(S.sendNow);
  now.click();
  expect(now.disabled).toBe(true);
  await vi.waitFor(() => expect(got).toContainEqual({ t: 'now', cursor: 2 }));
  // a withdrawal that comes too late says so at its button, which works again
  back.click();
  await vi.waitFor(() => expect(got).toContainEqual({ t: 'withdraw', cursor: 2 }));
  expect(back.disabled).toBe(true);
  send({ t: 'notice', cursor: 2, text: 'too late' });
  await vi.waitFor(() => expect(document.body.textContent).toContain('too late'));
  expect(back.disabled).toBe(false);

  send({ t: 'settled', cursors: [2], outcome: 'delivered', at: 5, ts: ts(2) });
  send({ t: 'item', item: say(6, 'done') });
  await vi.waitFor(() => expect(thread()).toEqual(['hello', 'busy', 'one', 'done', 'live', 'two…']));
});

it('pausing disables sending at once, and a message whose queue was cleared is marked with the reason in its hint', async () => {
  await open({ items: [user(2, 'one')], pending: [2] });
  await vi.waitFor(() => expect(thread()).toEqual(['one…']));
  send({ t: 'paused', paused: true });
  await vi.waitFor(() => expect(buttons('one')[0].disabled).toBe(true));
  expect(buttons('one')[0].title).toBe(S.queuedPaused);
  expect(buttons('one')[1].disabled).toBe(false);
  send({ t: 'settled', cursors: [2], outcome: 'discarded' });
  await vi.waitFor(() => expect(thread()).toEqual(['one!']));
  expect(root.querySelector('.chat-fail').getAttribute('aria-label')).toBe(S.discarded);
  expect(root.textContent).not.toContain(S.discarded);
});

it('a message taken in at once never shows that it waits', async () => {
  await open({ items: [] });
  await vi.waitFor(() => expect(send).toBeTypeOf('function'));
  const seen = [];
  const watch = new MutationObserver(() => seen.push(...root.querySelectorAll('.waiting')));
  watch.observe(root, { subtree: true, childList: true, attributes: true });
  send({ t: 'item', item: user(2, 'one'), pending: true });
  await vi.waitFor(() => expect(thread()).toEqual(['one']));
  send({ t: 'settled', cursors: [2], outcome: 'delivered' });
  await new Promise((resolve) => setTimeout(resolve, 600));
  watch.disconnect();
  expect(seen).toEqual([]);
  // one that is still waiting then does
  send({ t: 'item', item: user(3, 'two'), pending: true });
  await vi.waitFor(() => expect(thread()).toEqual(['one', 'two…']));
});

it('the new-messages line takes the time along where a time divider would stand too', async () => {
  await open({ items: [say(1, 'hello')] });
  await vi.waitFor(() => expect(thread()).toEqual(['hello']));
  const scroll = root.querySelector('.chat-scroll');
  Object.defineProperties(scroll, { scrollHeight: { value: 2000 }, clientHeight: { value: 400 } });
  scroll.scrollTop = 0;
  send({ t: 'item', item: say(2, 'later', 30) });
  await vi.waitFor(() => expect(thread()).toEqual(['hello', 'later']));
  const lines = [...root.querySelectorAll('.time-divider')];
  expect(lines).toHaveLength(2);
  expect(lines[1].classList.contains('new')).toBe(true);
  expect(lines[1].textContent).toBe(`${S.newLine}${GAP}${dividerLabel(Date.parse(ts(30)))}`);
});

it('a message withdrawn that was not sent from this page asks for its picture too', async () => {
  const asked = [];
  vi.stubGlobal('fetch', async (url) => {
    if (!String(url).includes('blob')) return new Response(JSON.stringify({ groups: [] }));
    asked.push(String(url));
    return new Response('x', { status: 500 });
  });
  await open({ items: [{ ...user(2, 'one'), images: [{ ref: 'log:a.png', mime: 'image/png', name: 'a.png' }] }], pending: [2] });
  await vi.waitFor(() => expect(thread()).toEqual(['one…']));
  send({ t: 'withdrawn', cursor: 2 });
  await vi.waitFor(async () => { await act(async () => {}); expect(root.querySelector('textarea').value).toBe('one'); });
  expect(asked.at(-1)).toContain(encodeURIComponent('log:a.png'));
  // a picture that cannot be read says so and leaves the text
  await vi.waitFor(async () => { await act(async () => {}); expect(root.querySelector('.prompt-input-host').textContent).toContain(COMMON.imageReadFailed); });
});

it('goes to a day, holds back what comes in meanwhile, and returns to the newest', async () => {
  const today = new Date(), month = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const ms = new Date(today.getFullYear(), today.getMonth(), 1).getTime();
  await open({ items: [say(10, 'now')] });
  await vi.waitFor(() => expect(thread()).toEqual(['now']));
  const clock = root.querySelector('.chat-when');
  Object.defineProperty(clock, 'offsetWidth', { value: 24 });
  clock.click();
  // the month shown is that of what is at the top of the view; jsdom lays nothing out, so it is today's
  await vi.waitFor(() => expect(got.at(-1)).toMatchObject({ t: 'days', month }));
  const cell = () => document.querySelector(`.calendar [data-day="${month}-01"]`);
  cell().click();
  expect(got.at(-1).t).toBe('days');
  send({ t: 'days', month, has: [true], earlier: false });
  await vi.waitFor(() => expect(cell().getAttribute('aria-disabled')).toBe('false'));
  cell().click();
  await vi.waitFor(() => expect(got.at(-1)).toEqual({ t: 'at', ts: ms }));
  // the time under the days goes to the same day at that time
  const time = document.querySelector('.calendar-time input');
  const typed = (text, caret) => { time.value = text; time.setSelectionRange(caret, caret); time.dispatchEvent(new Event('input', { bubbles: true })); };
  const press = (key) => time.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  const chosen = () => time.value.slice(time.selectionStart, time.selectionEnd);
  time.focus();
  expect([time.value, chosen()]).toEqual(['00:00', '00']);
  press('ArrowDown');
  expect(time.value).toBe('23:00');
  press('ArrowRight');
  press('ArrowUp');
  expect(time.value).toBe('23:01');
  press('ArrowDown');
  // the wheel steps the part under the pointer; jsdom gives the field no width, so that is the minute
  const roll = (deltaY) => time.dispatchEvent(new WheelEvent('wheel', { deltaY, clientX: 5, bubbles: true, cancelable: true }));
  roll(-100);
  roll(-10);
  expect(time.value).toBe('23:01');
  roll(100);
  expect(time.value).toBe('23:00');
  typed('1:00', 1);
  expect(time.value).toBe('1:00');
  typed('9:00', 1);
  expect([time.value, time.selectionStart]).toEqual(['09:00', 3]);
  const nine = new Date(today.getFullYear(), today.getMonth(), 1, 9).getTime();
  await vi.waitFor(() => expect(got.at(-1)).toEqual({ t: 'at', ts: nine }));
  // the answer to the day alone comes too late
  send({ t: 'at', ts: ms, target: 1, items: [say(1, 'stale')], refs: {}, more: false, before: null, after: 1 });
  send({ t: 'at', ts: nine, target: 2, items: [say(2, 'then')], refs: {}, more: false, before: null, after: 2 });
  await vi.waitFor(() => expect(thread()).toEqual(['then']));
  send({ t: 'item', item: say(11, 'fresh') });
  send({ t: 'item', item: user(12, 'mine'), pending: true });
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(thread()).toEqual(['then']);

  // the end of the stretch is near: it goes on, and what was held back follows once it reaches the newest
  root.querySelector('.chat-scroll').dispatchEvent(new Event('scroll'));
  await vi.waitFor(() => expect(got.at(-1)).toEqual({ t: 'newer', after: 2 }));
  // one that answers for a stretch left meanwhile is not taken
  send({ t: 'newer', from: 1, items: [say(9, 'elsewhere')], refs: {}, after: 9 });
  send({ t: 'newer', from: 2, items: [say(10, 'now')], refs: {}, after: null });
  await vi.waitFor(() => expect(thread()).toEqual(['then', 'now', 'fresh', 'mine…']));
});
