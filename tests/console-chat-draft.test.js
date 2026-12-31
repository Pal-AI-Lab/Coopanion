// @vitest-environment jsdom
import { once } from 'node:events';
import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { Lifecycle } from '../console/base/lifecycle.ts';
import { createConsoleUi } from '../console/base/ui/index.ts';
import { chatPage } from '../console/features/chat/index.ts';
import { S } from '../console/features/chat/strings.ts';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

it('keeps what is sent while the stream is down as the draft and queues nothing', async () => {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  const frames = [];
  server.on('connection', (client) => client.on('message', (raw) => frames.push(JSON.parse(String(raw)).t)));
  const sockets = [];
  window.WebSocket = class extends WebSocket {
    constructor(url) {
      super(`ws://127.0.0.1:${server.address().port}${new URL(url).pathname}`);
      sockets.push(this);
    }
  };
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ groups: [] })));
  const root = document.createElement('div');
  document.body.append(root);
  const life = new Lifecycle((err) => { throw err; });
  try {
    const ui = createConsoleUi({ doc: document, overlayHost: document.body, signal: life.signal, memo: { get: (_, fallback) => fallback, set() {} } });
    await act(() => chatPage.mount({
      root, ui, lifecycle: life, signal: life.signal, capabilities: {},
      router: { navigate() {}, addLeaveGuard: () => ({ dispose() {} }) },
      onError: (err) => { throw err; },
      mountPanel: async () => ({ dispose() {} }),
    }));
    await vi.waitFor(() => expect(frames).toEqual(['hello']));
    const text = root.querySelector('textarea');
    const draft = 'typed while Core restarts';
    await act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(text, draft);
      text.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const closed = once(sockets[0], 'close');
    const reconnected = once(server, 'connection');
    for (const client of server.clients) client.terminate();
    await closed;
    await act(() => text.form.requestSubmit());
    expect(text.value).toBe(draft);
    expect(localStorage.getItem('cortico.console.draft.chat')).toBe(draft);
    expect(document.body.textContent).toContain(S.sendDisconnected);
    expect(text.form.textContent).not.toContain(S.sendDisconnected);

    // a queued frame goes out ahead of the page's `hello` when the stream is back
    await reconnected;
    await vi.waitFor(() => expect(frames).toEqual(['hello', 'hello']));
  } finally {
    act(() => life.dispose());
    for (const client of server.clients) client.terminate();
    await new Promise((resolve) => server.close(resolve));
    delete window.WebSocket;
    vi.unstubAllGlobals();
    root.remove();
    localStorage.clear();
  }
});
