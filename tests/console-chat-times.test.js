// @vitest-environment jsdom
/** Times on the 「对话」 page: a divider's label and the full time, and where dividers go between items. */
import { once } from 'node:events';
import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { Lifecycle } from '../console/base/lifecycle.ts';
import { createConsoleUi } from '../console/base/ui/index.ts';
import { chatPage } from '../console/features/chat/index.ts';
import { S } from '../console/features/chat/strings.ts';
import { dividerLabel, fullTime } from '../console/features/chat/time.ts';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const local = (y, mo, d, h, m, s = 0) => new Date(y, mo - 1, d, h, m, s).getTime();

it('a divider says the time today, yesterday with the word, a date this year, and the year before that; the full time has seconds', () => {
  const now = local(2026, 12, 31, 15, 0);
  expect(dividerLabel(local(2026, 12, 31, 9, 5), now)).toBe('09:05');
  expect(dividerLabel(local(2026, 12, 30, 23, 59), now)).toMatch(/^(?!12-30)\S+ 23:59$/);
  expect(dividerLabel(local(2026, 12, 25, 8, 0), now)).toBe('12-25 08:00');
  expect(dividerLabel(local(2025, 3, 4, 8, 0), now)).toBe('2025-03-04 08:00');
  // yesterday across a new year
  expect(dividerLabel(local(2026, 12, 31, 22, 0), local(2027, 1, 1, 9, 0))).toMatch(/^(?!2026)\S+ 22:00$/);
  expect(fullTime(local(2026, 1, 2, 3, 4, 5))).toBe('2026-01-02 03:04:05');
});

let cursor = 0;
/** The World writes `ts` in Coo's timezone, which need not be this computer's: the page converts it. */
const iso = (t) => new Date(t + 14 * 3_600_000).toISOString().replace('Z', '+14:00');
const at = (t) => ({ cursor: ++cursor, ts: iso(t) });
const base = local(2026, 6, 1, 10, 0);
const min = (n) => base + n * 60_000;

/** The thread's rows in order: a divider by its text, a folded run by its title, a note as `row`, a line as `say`, a message as `user`. */
const rows = (root) => [...root.querySelectorAll('.chat-divider, .chat-run, .chat-note, .sayrow, .msg-user')]
  .filter((el) => !el.parentElement.closest('.chat-run'))
  .map((el) => (el.matches('.chat-divider') ? `| ${el.textContent}` : el.matches('.chat-run') ? el.querySelector('.fold-head').children[1].textContent
    : el.matches('.sayrow') ? 'say' : el.matches('.msg-user') ? 'user' : 'row'));

it('dividers go before the first item and between two five minutes apart or more, ending a run and the bot\'s group; a message that waited is timed by its delivery', async () => {
  const items = [
    { kind: 'user', ...at(min(0)), via: 'chat', text: 'hi' },
    { kind: 'say', ...at(min(1)), beats: [{ text: 'a' }] },
    { kind: 'say', ...at(min(9)), beats: [{ text: 'b' }] },
    ...[0, 1, 2, 3, 4].map((i) => ({ kind: 'touch', ...at(min(10) + i * 1000), text: `t${i}` })),
    ...[0, 1].map((i) => ({ kind: 'touch', ...at(min(20) + i * 1000), text: `u${i}` })),
    { kind: 'say', ...at(min(21)), beats: [{ text: 'c' }] },
    { kind: 'user', ...at(min(22)), via: 'chat', text: 'late', at: 99, ts: iso(min(30)) },
  ];
  const label = (n) => `| ${dividerLabel(min(n))}`;
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  server.on('connection', (client) => client.on('message', () => client.send(JSON.stringify({ t: 'init', bot: 'Coo', items }))));
  window.WebSocket = class extends WebSocket {
    constructor(url) { super(`ws://127.0.0.1:${server.address().port}${new URL(url).pathname}`); }
  };
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ groups: [] })));
  const root = document.createElement('div');
  document.body.append(root);
  const life = new Lifecycle((err) => { throw err; });
  try {
    const ui = createConsoleUi({ doc: document, overlayHost: document.body, signal: life.signal, memo: { get: (_key, fallback) => fallback, set() {} } });
    await act(() => chatPage.mount({
      root, ui, lifecycle: life, signal: life.signal, capabilities: {},
      router: { navigate() {}, addLeaveGuard: () => ({ dispose() {} }) },
      onError: (err) => { throw err; },
      mountPanel: async () => ({ dispose() {} }),
    }));
    await vi.waitFor(() => expect(rows(root)).toEqual([
      label(0), 'user', 'say',
      label(9), 'say', S.runsMine(5),
      label(20), 'row', 'row', 'say',
      label(30), 'user',
    ]));
    // the bot's two lines eight minutes apart are two groups, each with its avatar
    expect(root.querySelectorAll('.msg-coo')).toHaveLength(3);
    expect([...root.querySelectorAll('.msg-user')].at(-1).dataset.time).toBe(fullTime(min(30)));
  } finally {
    act(() => life.dispose());
    for (const client of server.clients) client.terminate();
    await new Promise((resolve) => server.close(resolve));
    delete window.WebSocket;
    vi.unstubAllGlobals();
    root.remove();
  }
});
