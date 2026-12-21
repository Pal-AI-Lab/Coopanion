import { afterEach, expect, it, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { DESKTOP_PET_DEFAULTS } from '../packages/cortico-world-desktop-pet/src/config.ts';
import { DesktopPetWorld } from '../packages/cortico-world-desktop-pet/src/world.ts';
import { petText } from '../packages/cortico-world-desktop-pet/src/i18n/index.ts';
import bundle from '../packages/cortico-world-desktop-pet/src/webui/client.ts';
import { FakeHost } from '../packages/cortico-world-desktop-pet/tests/helpers/fake-host.ts';
import { FakePage } from '../packages/cortico-world-desktop-pet/tests/helpers/page.ts';
import { createConsoleUi } from '../console/base/ui/index.ts';

// Node environment with a window of its own: under the jsdom environment Vite rewrites the World's
// `new URL(path, import.meta.url)` file paths into http URLs.
let world, panel;

afterEach(async () => {
  panel?.unmount();
  vi.unstubAllGlobals();
  await world?.stop();
});

/** Writes a config patch into the live section, as Core does with a World's persist. */
const merge = (to, patch) => {
  for (const [k, v] of Object.entries(patch)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) merge(to[k], v);
    else to[k] = v;
  }
};

/** The 「语音输入」 panel over a started World: voice input off, no model on disk and no transcription service set, unless told otherwise. */
async function mount({ engine = 'funasr', on = false, apiUrl = '', mode = 'always' } = {}) {
  const cfg = structuredClone(DESKTOP_PET_DEFAULTS);
  Object.assign(cfg, { enabled: true, port: 0 });
  cfg.window.enabled = false;
  cfg.asr.enabled = on;
  cfg.asr.engine = engine;
  cfg.asr.mic.mode = mode;
  cfg.asr.api.baseUrl = apiUrl;
  cfg.asr.api.model = 'model';
  const dir = mkdtempSync(join(tmpdir(), 'console-voice-'));
  world = new DesktopPetWorld({
    cfg, timezone: 'Asia/Shanghai', persist: (patch) => merge(cfg, patch), runtimesRoot: () => join(dir, 'rt'), modelsDir: () => join(dir, 'm'),
    watchHotkey: async () => ({ stop() {} }),
  });
  await world.start(new FakeHost());
  const { window } = new JSDOM('<!doctype html><body></body>');
  vi.stubGlobal('window', window);
  vi.stubGlobal('document', window.document);
  // the panel's signal and its DOM come from the same window
  const controller = new window.AbortController();
  const timers = [];
  panel = { unmount: () => { controller.abort(); timers.forEach(clearInterval); } };
  const root = window.document.createElement('div');
  window.document.body.append(root);
  bundle.panels.voice.mount({
    pageId: 'world:desktop-pet', panelId: 'voice', language: 'zh', root, signal: controller.signal,
    ui: createConsoleUi({ doc: window.document, overlayHost: window.document.body, signal: controller.signal, memo: { get: (_, fallback) => fallback, set() {} } }),
    invoke: async (method, args = []) => JSON.parse(JSON.stringify(await world.webUi().invoke('voice', method, args))),
    interval: (fn, ms) => { const id = setInterval(fn, ms); timers.push(id); return { dispose: () => clearInterval(id) }; },
    own: (d) => { controller.signal.addEventListener('abort', () => d.dispose()); return d; },
    stream: () => ({ dispose() {}, send() {}, open: false }),
  });
  const t = petText('zh').panel;
  const start = [...root.querySelectorAll('button')].find((b) => b.textContent === t.start);
  const stop = [...root.querySelectorAll('button')].find((b) => b.textContent === t.stop);
  const enabled = root.querySelector('input[role="switch"]');
  /** The row a name stands on, by its text. */
  const row = (name) => [...root.querySelectorAll('.pet-row')].find((r) => r.querySelector('.pet-label').textContent === name);
  return { start, stop, enabled, row, t, Event: window.Event };
}

it('greys out 启动 while voice input is off and enables it once voice input is on', async () => {
  const { start, enabled, Event } = await mount();
  await vi.waitFor(() => expect(start.disabled).toBe(true));
  expect(enabled.checked).toBe(false);
  enabled.checked = true;
  enabled.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(start.disabled).toBe(false));
});

it('offers both 启动 and 停止 when the recognition service failed, and only 启动 once it is stopped', async () => {
  const { start, stop, enabled, Event } = await mount({ engine: 'api' });
  await vi.waitFor(() => expect(start.disabled).toBe(true));
  enabled.checked = true;
  enabled.dispatchEvent(new Event('change'));
  // no address is set for the transcription service
  await vi.waitFor(() => expect(world.voiceState().server.phase).toBe('error'));
  await vi.waitFor(() => expect([start, stop].map((b) => !b.hidden && !b.disabled)).toEqual([true, true]), { timeout: 5000 });
  stop.click();
  await vi.waitFor(() => expect([start.hidden, stop.hidden]).toEqual([false, true]));
  expect(world.voiceState().serviceEnabled).toBe(false);
});

it('says beside the switch when the microphone is open: always, or only while the talk key is held', async () => {
  const { row, t } = await mount({ on: true, mode: 'toggle' });
  const words = () => row(t.voiceLabel).querySelector('.pet-side').textContent;
  await vi.waitFor(() => expect(words()).toBe(t.enabledHint));
  await world.webUi().invoke('voice', 'setMic', [{ mode: 'hold', openOnPress: true }]);
  await vi.waitFor(() => expect(words()).toBe(t.enabledHintOnPress), { timeout: 5000 });
  await world.webUi().invoke('voice', 'setMic', [{ mode: 'always' }]);
  await vi.waitFor(() => expect(words()).toBe(t.enabledHint), { timeout: 5000 });
});

it('gives the recognition service\'s address as its state\'s tooltip, and shows the microphone in use beside the choice', async () => {
  const { row, t } = await mount({ engine: 'api', on: true, apiUrl: 'http://127.0.0.1:9/v1' });
  await vi.waitFor(() => expect(world.voiceState().server).toMatchObject({ phase: 'running', url: expect.stringContaining('127.0.0.1:9') }));
  await vi.waitFor(() => expect(row(t.server).querySelector('.pet-state').title).toBe(world.voiceState().server.url), { timeout: 5000 });
  const page = await FakePage.open(new URL((await world.webUi().invoke('pet', 'state', [])).url).origin);
  page.send({ t: 'mic', state: 'on', detail: 'USB microphone' });
  await vi.waitFor(() => expect(row(t.mic).querySelector('.pet-side').textContent).toBe('USB microphone'), { timeout: 5000 });
  await page.close();
});
