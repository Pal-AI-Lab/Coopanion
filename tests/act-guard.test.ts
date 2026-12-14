// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The repo's Node tsconfig has no DOM lib; this jsdom test names the few browser globals it uses.
declare const document: any;
declare const window: any;
declare const Event: any;

const html = readFileSync('extension/sidepanel/panel.html', 'utf8');
const configSource = readFileSync('extension/shared/config.js', 'utf8');
const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)![1].replace(/<script[\s\S]*?<\/script>/gi, '');
document.body.innerHTML = body;

type Entry = Record<string, unknown>;
type StorageListener = (changes: Record<string, { newValue?: unknown }>, area: string) => void;
type RuntimeListener = (message: unknown, sender: unknown, sendResponse: (value: unknown) => void) => unknown;

const store: Record<string, unknown> = {};
const storageListeners: StorageListener[] = [];
const runtimeListeners: RuntimeListener[] = [];

const emit = (changes: Record<string, { newValue?: unknown }>) => {
  for (const listener of storageListeners) listener(changes, 'local');
};

const storage = {
  get(keys: unknown, callback?: (value: Record<string, unknown>) => void) {
    const result: Record<string, unknown> = {};
    const list = keys == null ? Object.keys(store) : Array.isArray(keys) ? keys : [keys];
    for (const key of list as string[]) if (key in store) result[key] = store[key];
    if (typeof callback === 'function') { queueMicrotask(() => callback(result)); return; }
    return Promise.resolve(result);
  },
  set(values: Record<string, unknown>) {
    const changes: Record<string, { newValue?: unknown }> = {};
    for (const [key, value] of Object.entries(values)) {
      changes[key] = { newValue: value };
      store[key] = value;
    }
    emit(changes);
    return Promise.resolve();
  },
  remove(key: string) {
    if (!(key in store)) return Promise.resolve();
    delete store[key];
    emit({ [key]: {} });
    return Promise.resolve();
  },
};

(globalThis as any).chrome = {
  storage: {
    local: storage,
    session: storage,
    onChanged: { addListener: (fn: StorageListener) => storageListeners.push(fn) },
  },
  runtime: {
    id: 'test-extension',
    getManifest: () => ({ version: '0.0.0' }),
    getURL: (path: string) => path,
    sendMessage: async (message: any) => {
      if (message && message.type === 'coopanion:get-pending') return { ok: true, pending: null };
      if (message && message.type === 'coopanion:local-status') return { ok: true, online: false };
      return { ok: true };
    },
    onMessage: { addListener: (fn: RuntimeListener) => runtimeListeners.push(fn) },
    openOptionsPage: async () => {},
  },
  i18n: { getUILanguage: () => 'zh-CN' },
};
(window as any).chrome = (globalThis as any).chrome;

const loadConfig = new Function('globalThis', configSource);
loadConfig(window);
const Config = (window as any).CoopanionConfig;

(window as any).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
class FakeWebSocket {
  static OPEN = 1;
  static CONNECTING = 0;
  static CLOSED = 3;
  static instances: FakeWebSocket[] = [];
  sent: any[] = [];
  readyState = FakeWebSocket.CONNECTING;
  onopen: ((event?: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event?: unknown) => void) | null = null;
  onclose: ((event?: unknown) => void) | null = null;
  constructor(public url: string) { FakeWebSocket.instances.push(this); }
  send(value: unknown) { try { this.sent.push(JSON.parse(String(value))); } catch { /* binary */ } }
  close() { this.readyState = FakeWebSocket.CLOSED; }
}
(globalThis as any).WebSocket = FakeWebSocket;
(window as any).WebSocket = FakeWebSocket;

store[Config.STORAGE.settings] = Config.normalizeSettings({});

beforeAll(async () => {
  // jsdom has no layout; every connected element needs a rect to count as visible.
  (window as any).Element.prototype.getClientRects = function () { return [{ width: 10, height: 10 }]; };
  // @ts-expect-error the panel is a plain browser script with no declaration file
  await import('../extension/sidepanel/panel.js');
  (window as any).eval(readFileSync('extension/content/page.js', 'utf8'));
});

afterAll(() => {
  window.dispatchEvent(new Event('beforeunload'));
});

describe('the panel guard validation', () => {
  it('refuses a malformed guard before any step runs', async () => {
    const settings = Config.normalizeSettings({ allowPageActions: true });
    store[Config.STORAGE.settings] = settings;
    emit({ [Config.STORAGE.settings]: { newValue: settings } });
    await vi.waitFor(() => expect((document.querySelector('#settingAllowPageActions') as any).checked).toBe(true));
    for (const socket of FakeWebSocket.instances) {
      socket.readyState = FakeWebSocket.OPEN;
      socket.sent.length = 0;
    }
    // Reconnects leave several fake sockets; only the panel's current one accepts the message.
    const act = {
      data: JSON.stringify({
        type: 'act', id: 'guard_bad', steps: [{ type: 'click', text: 'Go' }],
        guard: { origin: 42 },
      }),
    };
    for (const socket of FakeWebSocket.instances) socket.onmessage?.(act);
    const sent = (): any[] => FakeWebSocket.instances.flatMap((socket) => socket.sent);
    await vi.waitFor(() => expect(sent().some((frame) => frame.type === 'act_result' && frame.id === 'guard_bad')).toBe(true));
    const result = sent().find((frame) => frame.type === 'act_result' && frame.id === 'guard_bad');
    expect(result).toMatchObject({
      ok: false, code: 'guard_unavailable', note: '守卫参数不合法，一步都没跑', steps: [],
    });
    const rows = document.querySelectorAll('.action-log-row');
    expect(rows.length).toBe(1);
    expect(rows[0]?.classList.contains('skip')).toBe(true);
  });
});

describe('the page guard validation', () => {
  function pageGuard(guard: unknown): Promise<any> {
    return new Promise((resolve) => {
      let settled = false;
      for (const listener of runtimeListeners) {
        listener({ type: 'coopanion:check-act-guard', guard }, {}, (value: unknown) => {
          if (settled) return;
          settled = true;
          resolve(value);
        });
      }
      if (!settled) resolve(undefined);
    });
  }

  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('refuses an empty guard origin without dispatching a click', async () => {
    let clicks = 0;
    document.body.innerHTML = '<button id="go">Go</button>';
    document.getElementById('go')!.addEventListener('click', () => { clicks += 1; });
    const result = await pageGuard({ origin: '', mismatch: 'confirm' });
    expect(result).toMatchObject({ ok: false, code: 'guard_unavailable', reason: 'bad_origin' });
    expect(clicks).toBe(0);
  });

  it('refuses a guard origin that is not a URL', async () => {
    const result = await pageGuard({ origin: 'not a url', mismatch: 'refuse' });
    expect(result).toMatchObject({ ok: false, code: 'guard_unavailable', reason: 'bad_origin' });
  });

  it('refuses a guard that is not a plain object', async () => {
    expect(await pageGuard('not-an-object')).toMatchObject({ ok: false, code: 'guard_unavailable', reason: 'bad_guard' });
    expect(await pageGuard(['guard'])).toMatchObject({ ok: false, code: 'guard_unavailable', reason: 'bad_guard' });
    expect(await pageGuard(42)).toMatchObject({ ok: false, code: 'guard_unavailable', reason: 'bad_guard' });
  });

  it('leaves an absent guard unchanged', async () => {
    expect(await pageGuard(undefined)).toMatchObject({ ok: true });
    expect(await pageGuard(null)).toMatchObject({ ok: true });
  });

  it('accepts a guard origin matching the page', async () => {
    expect(await pageGuard({ origin: window.location.origin, mismatch: 'confirm' })).toMatchObject({ ok: true });
    expect(await pageGuard({ origin: window.location.origin + '/', mismatch: 'confirm' })).toMatchObject({ ok: true });
  });
});
