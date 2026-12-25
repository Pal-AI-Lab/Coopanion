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
let world, panel, page, refresh;

afterEach(async () => {
  panel?.unmount();
  await page?.close();
  page = undefined;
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
    interval: (fn, ms) => { refresh = fn; const id = setInterval(fn, ms); timers.push(id); return { dispose: () => clearInterval(id) }; },
    own: (d) => { controller.signal.addEventListener('abort', () => d.dispose()); return d; },
    stream: () => ({ dispose() {}, send() {}, open: false }),
  });
  const t = petText('zh').panel;
  const start = [...root.querySelectorAll('button')].find((b) => b.textContent === t.start);
  const stop = [...root.querySelectorAll('button')].find((b) => b.textContent === t.stop);
  const enabled = root.querySelector('input[role="switch"]');
  /** The row a name stands on, by its text. */
  const row = (name) => [...root.querySelectorAll('.setting-row')].find((r) => r.querySelector('.setting-label').textContent === name);
  return { start, stop, enabled, row, t, Event: window.Event };
}

/** The same with a pet page connected, whose microphone reports reach the World. */
async function mountWithPage(opts) {
  const view = await mount(opts);
  page = await FakePage.open(world.petUrl.replace(/\/pet$/, ''));
  return { ...view, page };
}

/** The panel's own periodic read, done now. */
const refreshed = async () => { refresh(); await new Promise((r) => setTimeout(r, 20)); };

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

it('says beside the switch that the microphone stays open only while it does', async () => {
  const { row, t, page } = await mountWithPage({ on: true, mode: 'toggle' });
  const words = () => row(t.voiceLabel).querySelector('.pet-side').textContent;
  const mic = async (state, shown) => {
    page.send({ t: 'mic', state });
    await vi.waitFor(() => expect(world.voiceState().mic.state).toBe(state));
    await refreshed();
    expect(words()).toBe(shown);
  };
  await mic('off', '');
  await mic('on', t.enabledHint);
  await mic('denied', '');
  await mic('on', t.enabledHint);
  // held to talk, with the microphone open all along
  await world.webUi().invoke('voice', 'setMic', [{ mode: 'hold', openOnPress: false }]);
  await refreshed();
  expect(words()).toBe(t.enabledHint);
  // opened by the held talk key only
  await world.webUi().invoke('voice', 'setMic', [{ mode: 'hold', openOnPress: true }]);
  await refreshed();
  expect(words()).toBe('');
  await world.webUi().invoke('voice', 'setMic', [{ mode: 'always' }]);
  await refreshed();
  expect(words()).toBe(t.enabledHint);
  await world.webUi().invoke('voice', 'setEnabled', [false]);
  await refreshed();
  expect(words()).toBe(t.disabledHint);
});

it('names the microphone in use beside the choice only while the default device is chosen and open', async () => {
  const { row, t, page } = await mountWithPage({ on: true });
  const words = () => row(t.mic).querySelector('.pet-side').textContent;
  page.send({ t: 'mic', state: 'on', detail: 'USB microphone' });
  await vi.waitFor(() => expect(words()).toBe('USB microphone'), { timeout: 5000 });
  await world.webUi().invoke('voice', 'setMic', [{ deviceId: 'usb' }]);
  await refreshed();
  expect(words()).toBe('');
  await world.webUi().invoke('voice', 'setMic', [{ deviceId: '' }]);
  await refreshed();
  expect(words()).toBe('USB microphone');
  page.send({ t: 'mic', state: 'off' });
  await vi.waitFor(() => expect(words()).toBe(''), { timeout: 5000 });
});

it('gives the recognition service\'s address as its state\'s tooltip', async () => {
  const { row, t } = await mount({ engine: 'api', on: true, apiUrl: 'http://127.0.0.1:9/v1' });
  await vi.waitFor(() => expect(row(t.server).querySelector('.pet-state').title).toBe('http://127.0.0.1:9/v1/audio/transcriptions'), { timeout: 5000 });
});

it('keeps a failure short and gives its reason as a hint the keyboard reaches', async () => {
  const { row, t, page } = await mountWithPage({ on: true });
  const side = row(t.mic).querySelector('.pet-side');
  page.send({ t: 'mic', state: 'denied', detail: 'NotAllowedError' });
  await vi.waitFor(() => expect([side.textContent, side.title, side.tabIndex, side.getAttribute('aria-description')])
    .toEqual([t.micStates.denied, 'NotAllowedError', 0, 'NotAllowedError']), { timeout: 5000 });
  page.send({ t: 'mic', state: 'off' });
  await vi.waitFor(() => expect([side.textContent, side.title, side.hasAttribute('tabindex'), side.hasAttribute('aria-description')])
    .toEqual(['', '', false, false]), { timeout: 5000 });
});
