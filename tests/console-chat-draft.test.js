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

const draftKey = 'cortico.console.draft.chat';

it('preserves a chat draft submitted while disconnected across a reload and sends it once on retry', async () => {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  const frames = [];
  const clients = [];
  server.on('connection', (client) => {
    client.on('message', (raw) => {
      const frame = JSON.parse(String(raw));
      frames.push(frame);
      if (frame.t === 'send') client.send(JSON.stringify({ t: 'sent', id: frame.id, cursor: frames.length }));
    });
  });
  const originalSocket = window.WebSocket;
  window.WebSocket = class extends WebSocket {
    constructor(url) {
      super(`ws://127.0.0.1:${server.address().port}${new URL(url).pathname}`);
      clients.push(this);
    }
  };
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ groups: [] })));
  const root = document.createElement('div');
  document.body.append(root);
  let lifecycle;
  const mount = async () => {
    lifecycle = new Lifecycle();
    const signal = lifecycle.signal;
    const ui = createConsoleUi({ doc: document, overlayHost: document.body, signal,
      memo: { get: (_, fallback) => fallback, set() {} } });
    await act(() => chatPage.mount({ root, ui, lifecycle, signal, onError: () => {} }));
  };
  const text = () => root.querySelector('textarea');
  const send = () => act(() => text().form.querySelector('button[type=submit]').click());
  const sentTexts = () => frames.filter((frame) => frame.t === 'send').map((frame) => frame.text);

  try {
    await mount();
    await vi.waitFor(() => expect(frames.some((frame) => frame.t === 'hello')).toBe(true));
    const draft = 'Message while Core restarts';
    await act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(text(), draft);
      text().dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(localStorage.getItem(draftKey)).toBe(draft);

    const closed = once(clients[0], 'close');
    for (const client of server.clients) client.terminate();
    await closed;
    await send();
    expect(text().value).toBe(draft);
    expect(localStorage.getItem(draftKey)).toBe(draft);
    expect(text().form.querySelector('[role="status"]')?.textContent).toBe(S.sendDisconnected);

    await act(() => lifecycle.dispose());
    root.replaceChildren();
    await mount();
    await vi.waitFor(() => expect(frames.filter((frame) => frame.t === 'hello')).toHaveLength(2));
    expect(text().value).toBe(draft);
    expect(sentTexts()).toEqual([]);

    await send();
    await vi.waitFor(() => expect(sentTexts()).toEqual([draft]));
    expect(text().value).toBe('');
    expect(localStorage.getItem(draftKey)).toBeNull();
  } finally {
    await act(() => lifecycle?.dispose());
    for (const client of server.clients) client.terminate();
    await new Promise((resolve) => server.close(resolve));
    window.WebSocket = originalSocket;
    vi.unstubAllGlobals();
    root.remove();
    localStorage.clear();
  }
});
