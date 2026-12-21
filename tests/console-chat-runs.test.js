// @vitest-environment jsdom
/** Which action rows of the 「对话」 page fold into one: a run of more than three, of one side only, and never across a figure that failed to load. */
import { once } from 'node:events';
import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { Lifecycle } from '../console/base/lifecycle.ts';
import { createConsoleUi } from '../console/base/ui/index.ts';
import { chatPage } from '../console/features/chat/index.ts';
import { S } from '../console/features/chat/strings.ts';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let cursor = 0;
const at = () => ({ cursor: ++cursor, ts: '2026-01-01T00:00:00.000+08:00' });
const steps = (n) => Array.from({ length: n }, () => ({ kind: 'activity', ...at(), steps: ['pet_act'], ms: 1000 }));
const notes = (n) => Array.from({ length: n }, (_, i) => ({ kind: 'touch', ...at(), text: `note ${i}` }));
const say = () => ({ kind: 'say', ...at(), beats: [{ text: 'line' }] });
const failed = () => ({ kind: 'figure', ...at(), figure: { kind: 'failed', name: { id: 'fig' } } });

/** The thread's rows in order: a folded run by its title, any other action row or note as `row`, a spoken line as `say`. */
const rows = (root) => [...root.querySelectorAll('.chat-run, .chat-activity, .chat-note, .sayrow')]
  .filter((el) => !el.parentElement.closest('.chat-run'))
  .map((el) => (el.matches('.chat-run') ? el.querySelector('.fold-head').children[1].textContent : el.matches('.sayrow') ? 'say' : 'row'));

it.each([
  ['three rows stay, the fourth folds them', () => [...steps(3), say(), ...steps(4), say(), ...notes(3), say(), ...notes(4)],
    ['row', 'row', 'row', 'say', S.runs(4), 'say', 'row', 'row', 'row', 'say', S.runsMine(4)]],
  ['the bot\'s rows and the person\'s notes are counted apart', () => [...steps(2), ...notes(3), ...steps(2), ...notes(4), ...steps(4)],
    ['row', 'row', 'row', 'row', 'row', 'row', 'row', S.runsMine(4), S.runs(4)]],
  ['a figure that failed to load stands alone and splits the notes around it', () => [...notes(2), failed(), ...notes(2), failed(), ...notes(4)],
    ['row', 'row', 'row', 'row', 'row', 'row', S.runsMine(4)]],
])('%s', async (_, items, expected) => {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  server.on('connection', (client) => client.on('message', () => client.send(JSON.stringify({ t: 'init', bot: 'Coo', items: items() }))));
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
    await vi.waitFor(() => expect(rows(root)).toEqual(expected));
  } finally {
    act(() => life.dispose());
    for (const client of server.clients) client.terminate();
    await new Promise((resolve) => server.close(resolve));
    delete window.WebSocket;
    vi.unstubAllGlobals();
    root.remove();
  }
});
