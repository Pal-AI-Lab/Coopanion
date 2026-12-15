/*
 * Coopanion browser companion — service worker.
 *
 * Thin-client boundary:
 *  - The extension does NOT call any model endpoint. It has no API key, no
 *    OpenAI client, and no cloud fallback.
 *  - Its only job is to collect selected text + page title/URL, read the
 *    whole page's visible text or capture the visible tab when the panel asks
 *    for it, open the side panel, and let the panel talk to the local
 *    Coopanion agent over ws://127.0.0.1:17789/coopanion/browser.
 *  - The only other network access is a read-only GET of the desktop app's
 *    local status endpoint (127.0.0.1:17788).
 */
'use strict';

importScripts('shared/config.js');

const Config = self.CoopanionConfig;

// Keep in step with shared/capabilities.js; importScripts cannot load an ES module.
const EXTENSION_CAPABILITIES = {
  features: ['guard'],
  stepTypes: ['click', 'type', 'scroll', 'wait', 'back', 'forward', 'confirm'],
  expectFields: ['selector', 'state', 'count', 'text', 'timeoutMs'],
  retryModes: ['safe', 'never', 'safe_with_verify']
};
const STORAGE = Config.STORAGE;

const MENU = {
  selection: 'coopanion-selection',
  selAsk: 'coopanion-sel-ask',
  selExplain: 'coopanion-sel-explain',
  selTranslate: 'coopanion-sel-translate',
  selSummarize: 'coopanion-sel-summarize',
  pageOpen: 'coopanion-page-open',
  pageAsk: 'coopanion-page-ask'
};

const CONTEXT_ACTIONS = {
  [MENU.selAsk]: 'ask',
  [MENU.selExplain]: 'explain',
  [MENU.selTranslate]: 'translate',
  [MENU.selSummarize]: 'summarize'
};

/* ------------------------------------------------------------------ */
/* Small utilities                                                     */
/* ------------------------------------------------------------------ */

function isChineseUI() {
  try {
    return chrome.i18n.getUILanguage().toLowerCase().indexOf('zh') === 0;
  } catch (err) {
    return true;
  }
}

function menuText() {
  if (isChineseUI()) {
    return {
      selection: '用 Coopanion 处理选中内容',
      ask: '问 Coopanion…',
      explain: '解释这段',
      translate: '翻译这段',
      summarize: '总结这段',
      pageOpen: '打开 Coopanion 侧边栏',
      pageAsk: '问 Coopanion 关于本页'
    };
  }
  return {
    selection: 'Coopanion: selected text',
    ask: 'Ask Coopanion…',
    explain: 'Explain this',
    translate: 'Translate this',
    summarize: 'Summarize this',
    pageOpen: 'Open Coopanion side panel',
    pageAsk: 'Ask Coopanion about this page'
  };
}

function safeString(value, max) {
  return String(value == null ? '' : value).slice(0, max || 4000);
}

function randomId() {
  return Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
}

/* ------------------------------------------------------------------ */
/* Install / startup                                                   */
/* ------------------------------------------------------------------ */

async function ensureDefaults() {
  const data = await chrome.storage.local.get(STORAGE.settings);
  if (!data[STORAGE.settings]) {
    await chrome.storage.local.set({ [STORAGE.settings]: Config.normalizeSettings({}) });
  }
}

let panelBehaviorReady = false;

async function configurePanelBehavior() {
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
    panelBehaviorReady = true;
  } catch (err) {
    panelBehaviorReady = false;
    console.warn('[Coopanion] side panel behavior:', err);
  }
}

let menuBuild = null;
let menusReady = false;

function buildContextMenus() {
  if (menusReady) return Promise.resolve();
  if (menuBuild) return menuBuild;
  const text = menuText();
  menuBuild = new Promise((resolve) => {
    chrome.contextMenus.removeAll(() => {
      void chrome.runtime.lastError;
    chrome.contextMenus.create({
      id: MENU.selection,
      title: text.selection,
      contexts: ['selection']
    });
    chrome.contextMenus.create({
      id: MENU.selAsk,
      parentId: MENU.selection,
      title: text.ask,
      contexts: ['selection']
    });
    chrome.contextMenus.create({
      id: MENU.selExplain,
      parentId: MENU.selection,
      title: text.explain,
      contexts: ['selection']
    });
    chrome.contextMenus.create({
      id: MENU.selTranslate,
      parentId: MENU.selection,
      title: text.translate,
      contexts: ['selection']
    });
    chrome.contextMenus.create({
      id: MENU.selSummarize,
      parentId: MENU.selection,
      title: text.summarize,
      contexts: ['selection']
    });
    chrome.contextMenus.create({
      id: MENU.pageOpen,
      title: text.pageOpen,
      contexts: ['page']
    });
    chrome.contextMenus.create({
      id: MENU.pageAsk,
      title: text.pageAsk,
      contexts: ['page']
    });
    resolve();
  });
  }).finally(() => { menuBuild = null; menusReady = true; });
  return menuBuild;
}

chrome.runtime.onInstalled.addListener(() => {
  void ensureDefaults();
  void configurePanelBehavior();
  buildContextMenus();
  ensureChannelAlarm();
  void connectBackgroundChannel();
});

chrome.runtime.onStartup.addListener(() => {
  void configurePanelBehavior();
  buildContextMenus();
  ensureChannelAlarm();
  void connectBackgroundChannel();
});

void configurePanelBehavior();
void ensureDefaults();

/* ------------------------------------------------------------------ */
/* Local browser channel (background connection)                       */
/* ------------------------------------------------------------------ */

const CHANNEL_ALARM = 'coopanion-browser-channel';
const CHANNEL_PING_MS = 20000;
const CHANNEL_HANDSHAKE_TIMEOUT_MS = 5000;
const CHANNEL_RECONNECT_DELAYS = [1000, 2000, 4000, 8000, 15000];
const ACT_CONFIRM_TIMEOUT_DEFAULT_MS = 60000;

let channelSocket = null;
let channelReady = false;
let channelAuthFailed = false;
let channelConnecting = null;
let channelPingTimer = 0;
let channelHandshakeTimer = 0;
let channelReconnectTimer = 0;
let channelReconnectAttempt = 0;
let activeBackgroundAct = null;
let pendingBackgroundConfirm = null;

function sendChannelFrame(payload) {
  const socket = channelSocket;
  if (!socket || socket.readyState !== WebSocket.OPEN) return false;
  try {
    socket.send(JSON.stringify(payload));
    return true;
  } catch (err) {
    return false;
  }
}

function startChannelPing() {
  stopChannelPing();
  channelPingTimer = setInterval(function () {
    sendChannelFrame({ type: 'ping', at: Date.now() });
  }, CHANNEL_PING_MS);
}

function stopChannelPing() {
  if (channelPingTimer) {
    clearInterval(channelPingTimer);
    channelPingTimer = 0;
  }
}

function scheduleChannelReconnect() {
  if (channelAuthFailed) return;
  clearTimeout(channelReconnectTimer);
  const delay = CHANNEL_RECONNECT_DELAYS[Math.min(channelReconnectAttempt, CHANNEL_RECONNECT_DELAYS.length - 1)];
  channelReconnectAttempt += 1;
  channelReconnectTimer = setTimeout(function () {
    channelReconnectTimer = 0;
    void connectBackgroundChannel();
  }, delay);
}

async function readChannelSettings() {
  const data = await chrome.storage.local.get(STORAGE.settings);
  return Config.normalizeSettings(data ? data[STORAGE.settings] : null);
}

async function connectBackgroundChannel() {
  if (typeof WebSocket === 'undefined') return;
  if (channelAuthFailed) return;
  if (channelSocket && (channelSocket.readyState === WebSocket.OPEN || channelSocket.readyState === WebSocket.CONNECTING)) return;
  if (channelConnecting) return channelConnecting;
  if (!Config.isLoopbackWebSocketUrl(Config.LOCAL_CHANNEL_URL)) return;
  channelConnecting = (async function () {
    clearTimeout(channelReconnectTimer);
    channelReconnectTimer = 0;
    const settings = await readChannelSettings();
    if (channelSocket && (channelSocket.readyState === WebSocket.OPEN || channelSocket.readyState === WebSocket.CONNECTING)) return;
    let socket;
    try {
      socket = new WebSocket(Config.LOCAL_CHANNEL_URL);
    } catch (err) {
      scheduleChannelReconnect();
      return;
    }
    channelSocket = socket;
    channelReady = false;
    socket.onopen = function () {
      if (channelSocket !== socket) return;
      sendChannelFrame({
        type: 'hello',
        protocol: Config.PROTOCOL_VERSION,
        capabilities: EXTENSION_CAPABILITIES,
        token: settings.channelToken || '',
        client: {
          name: 'coopanion-browser-extension',
          version: chrome.runtime.getManifest().version || Config.VERSION,
          role: 'background'
        }
      });
      clearTimeout(channelHandshakeTimer);
      channelHandshakeTimer = setTimeout(function () {
        if (channelSocket === socket && !channelReady) {
          try { socket.close(1002, 'handshake timeout'); } catch (err) { /* ignore */ }
        }
      }, CHANNEL_HANDSHAKE_TIMEOUT_MS);
    };
    socket.onmessage = function (event) {
      if (channelSocket !== socket) return;
      let message;
      try {
        message = JSON.parse(String(event.data));
      } catch (err) {
        return;
      }
      if (!message || typeof message !== 'object') return;
      handleChannelFrame(message);
    };
    socket.onerror = function () {
      // onclose schedules the reconnect.
    };
    socket.onclose = function () {
      if (channelSocket !== socket) return;
      channelSocket = null;
      channelReady = false;
      clearTimeout(channelHandshakeTimer);
      channelHandshakeTimer = 0;
      stopChannelPing();
      abortBackgroundAct();
      resolveBackgroundConfirm('stop');
      if (!channelAuthFailed) scheduleChannelReconnect();
    };
  })().catch(function (err) {
    console.warn('[Coopanion] browser channel connect failed:', err);
    scheduleChannelReconnect();
  }).finally(function () {
    channelConnecting = null;
  });
  return channelConnecting;
}

function dropChannelConnection(reason) {
  const socket = channelSocket;
  channelSocket = null;
  channelReady = false;
  clearTimeout(channelHandshakeTimer);
  channelHandshakeTimer = 0;
  clearTimeout(channelReconnectTimer);
  channelReconnectTimer = 0;
  stopChannelPing();
  abortBackgroundAct();
  resolveBackgroundConfirm('stop');
  if (socket) {
    try { socket.close(1000, reason || 'reconnect'); } catch (err) { /* ignore */ }
  }
}

function ensureChannelAlarm() {
  if (!chrome.alarms || typeof chrome.alarms.get !== 'function') return;
  try {
    chrome.alarms.get(CHANNEL_ALARM, function (existing) {
      if (chrome.runtime.lastError) return;
      if (!existing) chrome.alarms.create(CHANNEL_ALARM, { periodInMinutes: 0.5 });
    });
  } catch (err) {
    // Alarms are unavailable; the socket heartbeat and reconnect timer still run while awake.
  }
}

if (chrome.alarms && chrome.alarms.onAlarm && typeof chrome.alarms.onAlarm.addListener === 'function') {
  chrome.alarms.onAlarm.addListener(function (alarm) {
    if (alarm && alarm.name === CHANNEL_ALARM) void connectBackgroundChannel();
  });
}

function restartBackgroundChannel() {
  channelAuthFailed = false;
  channelReconnectAttempt = 0;
  dropChannelConnection('reconnect');
  void connectBackgroundChannel();
}

chrome.storage.onChanged.addListener(function (changes, area) {
  if (area !== 'local') return;
  if (changes[STORAGE.channelReconnect]) {
    restartBackgroundChannel();
    return;
  }
  if (changes[STORAGE.settings]) {
    const before = Config.normalizeSettings(changes[STORAGE.settings].oldValue).channelToken || '';
    const after = Config.normalizeSettings(changes[STORAGE.settings].newValue).channelToken || '';
    if (before !== after) restartBackgroundChannel();
  }
});

function handleChannelFrame(message) {
  if (message.type === 'ready') {
    if (Number(message.protocol) !== Config.PROTOCOL_VERSION) {
      channelAuthFailed = true;
      try { if (channelSocket) channelSocket.close(1002, 'protocol mismatch'); } catch (err) { /* ignore */ }
      return;
    }
    clearTimeout(channelHandshakeTimer);
    channelHandshakeTimer = 0;
    channelReady = true;
    channelAuthFailed = false;
    channelReconnectAttempt = 0;
    startChannelPing();
    return;
  }
  if (message.type === 'error') {
    if (!channelReady && (message.code === 'unauthorized' || message.code === 'protocol')) {
      channelAuthFailed = true;
      try { if (channelSocket) channelSocket.close(1008, String(message.code)); } catch (err) { /* ignore */ }
    }
    return;
  }
  if (message.type === 'pong') return;
  if (message.type === 'act') {
    void handleBackgroundAct(message);
    return;
  }
  if (message.type === 'act_confirm_result') {
    const pending = pendingBackgroundConfirm;
    if (!pending || String(message.id) !== pending.id) return;
    const action = message.action === 'continue' || message.action === 'skip' ? message.action : 'stop';
    pending.done(action);
    return;
  }
  if (message.type === 'act_cancel') {
    const act = activeBackgroundAct;
    if (act && (typeof message.id !== 'string' || message.id === act.id)) {
      act.cancelled = true;
      abortBackgroundAct();
    }
  }
}

/* ---- page actions over the background connection ---- */

/** 0-based step to start at, clamped into a non-empty steps array. */
function actStartIndex(fromStep, stepCount) {
  if (!Number.isInteger(fromStep) || fromStep < 0) return 0;
  if (fromStep >= stepCount) return Math.max(0, stepCount - 1);
  return fromStep;
}

function mergeActTried(all, more) {
  if (!Array.isArray(more)) return;
  for (const item of more) {
    if (item !== 'selector' && item !== 'text' && item !== 'single-visible') continue;
    if (!all.includes(item)) all.push(item);
  }
}

function actRetryPolicy(step) {
  if (step && step.retry === 'never') return 'never';
  if (step && step.retry === 'safe_with_verify') return 'safe_with_verify';
  return 'safe';
}

function actFailureFields(result) {
  if (!result) return {};
  return {
    ...(result.code ? { code: result.code } : {}),
    ...(result.reason ? { reason: result.reason } : {}),
    ...(result.expected ? { expected: result.expected } : {}),
    ...(result.observed ? { observed: result.observed } : {})
  };
}

/** Keep in step with shared/act-loop.js; importScripts cannot load an ES module. */
async function runStepWithRetry(step, hooks) {
  const tried = [];
  const policy = actRetryPolicy(step);
  const attempts = policy === 'never' ? 1 : 2;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (hooks.aborted()) return { stopped: true };
    const resolveMode = attempt === 0 ? 'selector-first' : 'text-first';
    const result = await hooks.run(attempt, resolveMode);
    mergeActTried(tried, result && result.tried);
    if (hooks.aborted() || (result && result.stopped)) return { stopped: true };
    if (result && result.skipped) return { skipped: true };
    if (result && result.code === 'target_not_found') {
      if (attempt === 0 && policy !== 'never') {
        await hooks.pause(250);
        continue;
      }
      return {
        ok: false, code: 'target_not_found', note: result.note, tried: tried,
        ...(result.reason ? { reason: result.reason } : {}),
        observed: result.observed,
        ...(attempt > 0 ? { retried: true } : {})
      };
    }
    if (!result || !result.ok) {
      return { ok: false, note: result && result.note, tried: tried, ...actFailureFields(result) };
    }
    if (!step.expect) {
      return { ok: true, note: result.note, tried: tried, retried: attempt > 0 };
    }
    const wait = await hooks.waitExpect(step.expect);
    if (hooks.aborted() || (wait && wait.aborted)) return { stopped: true };
    if (wait && wait.ok) {
      const suffix = tried.length ? '（换了找法，第二次成）' : '（第二次成）';
      const note = attempt > 0 ? (result.note || '') + suffix : result.note;
      return { ok: true, note: note, tried: tried, retried: attempt > 0 };
    }
    if (attempt === 0 && policy !== 'never') {
      if (policy === 'safe_with_verify' && step.retryVerify && typeof hooks.verifyRetry === 'function') {
        const verified = await hooks.verifyRetry(step.retryVerify);
        if (hooks.aborted() || (verified && verified.aborted)) return { stopped: true };
        if (verified && verified.ok) {
          return {
            ok: true, note: (result.note || '') + '（已确认第一次生效）',
            tried: tried, retried: false
          };
        }
      }
      continue;
    }
    return {
      ok: false, code: 'expect_failed', note: wait && wait.note, tried: tried,
      reason: (wait && wait.reason) || 'timeout_state',
      expected: step.expect, observed: wait && wait.observed,
      ...(attempt > 0 ? { retried: true } : {})
    };
  }
  return { ok: false, note: '步骤没有执行', tried: tried };
}

function normalizeActExpect(expect) {
  if (!expect || typeof expect !== 'object') return null;
  const selector = typeof expect.selector === 'string' ? expect.selector.trim().slice(0, 1000) : '';
  if (!selector) return null;
  const timeout = Number(expect.timeoutMs);
  const out = {
    selector: selector,
    state: expect.state === 'absent' ? 'absent' : 'present',
    timeoutMs: Math.round(Math.min(10000, Math.max(200, Number.isFinite(timeout) ? timeout : 2500)))
  };
  if (typeof expect.count === 'number' && Number.isSafeInteger(expect.count) && expect.count >= 0) out.count = expect.count;
  if (typeof expect.text === 'string') out.text = expect.text;
  return out;
}

function normalizeActRetryVerify(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const selector = typeof value.selector === 'string' ? value.selector.trim().slice(0, 1000) : '';
  if (!selector) return null;
  return { selector: selector, state: value.state === 'absent' ? 'absent' : 'present' };
}

function normalizeActStep(step) {
  if (!step || typeof step !== 'object') return null;
  const type = String(step.type || '');
  const expect = type === 'confirm' ? null : normalizeActExpect(step.expect);
  const retry = type !== 'confirm' && (step.retry === 'safe' || step.retry === 'never' || step.retry === 'safe_with_verify')
    ? step.retry : '';
  const retryVerify = type !== 'confirm' ? normalizeActRetryVerify(step.retryVerify) : null;
  const withExpect = (value) => {
    const out = expect ? { ...value, expect: expect } : value;
    if (retry) out.retry = retry;
    if (retryVerify) out.retryVerify = retryVerify;
    return out;
  };
  if (type === 'click') {
    const selector = typeof step.selector === 'string' ? step.selector.trim() : '';
    const text = typeof step.text === 'string' ? step.text.trim() : '';
    if (!selector && !text) return null;
    return withExpect({ type: type, selector: selector, text: text });
  }
  if (type === 'type') {
    const selector = typeof step.selector === 'string' ? step.selector.trim() : '';
    if (!selector || typeof step.text !== 'string') return null;
    return withExpect({ type: type, selector: selector, text: step.text.slice(0, 5000), submit: step.submit === true });
  }
  if (type === 'scroll') {
    const dy = Number(step.dy);
    if (!Number.isFinite(dy)) return null;
    return withExpect({ type: type, dy: Math.round(Math.max(-10000, Math.min(10000, dy))) });
  }
  if (type === 'wait') {
    const ms = Number(step.ms);
    if (!Number.isFinite(ms) || ms < 0) return null;
    return withExpect({ type: type, ms: Math.round(Math.min(Config.LIMITS.actWaitMs, ms)) });
  }
  if (type === 'confirm') {
    return {
      type: type,
      question: typeof step.question === 'string' ? step.question.trim().slice(0, 200) : '',
      note: typeof step.note === 'string' ? step.note.trim().slice(0, 500) : ''
    };
  }
  if (type === 'back' || type === 'forward') return withExpect({ type: type });
  return null;
}

function backgroundActConfirmTimeoutMs(value) {
  const ms = typeof value === 'number' && Number.isFinite(value) ? value : ACT_CONFIRM_TIMEOUT_DEFAULT_MS;
  return Math.min(180000, Math.max(60000, Math.round(ms)));
}

function abortBackgroundAct() {
  const act = activeBackgroundAct;
  if (!act) return;
  act.aborted = true;
  if (act.confirm) act.confirm('stop');
  if (act.waitAbort) act.waitAbort();
}

function resolveBackgroundConfirm(action) {
  const pending = pendingBackgroundConfirm;
  if (!pending) return;
  pending.done(action);
}

/** Lets an open panel show the action bar and stop button for an act running here. */
function publishBackgroundActState(active, id) {
  try {
    const sent = chrome.runtime.sendMessage({
      type: 'coopanion:background-act',
      active: active === true,
      id: id ? String(id) : ''
    });
    if (sent && typeof sent.catch === 'function') sent.catch(function () {});
  } catch (err) {
    // No extension page is open to receive it.
  }
}

function requestBackgroundActConfirm(act, index, question, note) {
  return new Promise(function (resolve) {
    let timer = 0;
    const done = function (action) {
      if (act.confirm !== done) return;
      act.confirm = null;
      clearTimeout(timer);
      if (pendingBackgroundConfirm && pendingBackgroundConfirm.done === done) pendingBackgroundConfirm = null;
      resolve(action);
    };
    timer = setTimeout(function () { done('stop'); }, act.confirmMs);
    act.confirm = done;
    pendingBackgroundConfirm = { id: act.id, done: done };
    if (!sendChannelFrame({
      type: 'act_confirm',
      id: act.id,
      index: index,
      question: String(question || '').slice(0, 200),
      note: String(note || '').slice(0, 500)
    })) {
      done('stop');
    }
  });
}

async function backgroundWaitActExpect(act, expect) {
  if (act.aborted) return { aborted: true };
  let abortResolve = null;
  const abortPromise = new Promise(function (resolve) { abortResolve = resolve; });
  const onAbort = function () { abortResolve({ aborted: true }); };
  act.waitAbort = onAbort;
  sendChannelFrame({ type: 'act_wait', id: act.id });
  const timeoutMs = typeof expect.timeoutMs === 'number' ? expect.timeoutMs : 2500;
  const watchdog = new Promise(function (resolve) {
    setTimeout(function () { resolve({ ok: false, note: '页面没有回应。' }); }, timeoutMs + 2000);
  });
  try {
    const waiting = waitActExpect(null, expect).then(function (result) {
      return result && typeof result === 'object' ? result : { ok: false, note: '页面没有回应。' };
    }).catch(function (err) {
      return { ok: false, note: err && err.message ? err.message : String(err) };
    });
    return await Promise.race([waiting, abortPromise, watchdog]);
  } finally {
    if (act.waitAbort === onAbort) act.waitAbort = null;
    sendChannelFrame({ type: 'act_wait_done', id: act.id });
  }
}

async function runBackgroundActWait(act, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (act.aborted) return { ok: false, note: '已停止' };
    await new Promise(function (resolve) {
      setTimeout(resolve, Math.min(100, end - Date.now()));
    });
  }
  return act.aborted ? { ok: false, note: '已停止' } : { ok: true, note: '等待 ' + ms + 'ms' };
}

async function runBackgroundActStep(step, confirmed, fingerprint, resolve) {
  try {
    return await runActStep(null, step, confirmed, fingerprint, resolve);
  } catch (err) {
    return { ok: false, note: err && err.message ? err.message : String(err) };
  }
}

function markBackgroundStepsSkipped(results, from, total, note) {
  for (let index = from; index < total; index++) results.push({ index: index, ok: false, note: note });
}

async function handleBackgroundAct(message) {
  const id = typeof message.id === 'string' ? message.id : '';
  if (!id) return;
  const data = await chrome.storage.local.get(STORAGE.settings);
  const settings = Config.normalizeSettings(data ? data[STORAGE.settings] : null);
  if (!settings.allowPageActions) {
    sendChannelFrame({
      type: 'error',
      id: id,
      code: 'act_disabled',
      message: '扩展里没有开启「允许 Coo 操作网页」。'
    });
    return;
  }
  const raw = Array.isArray(message.steps) ? message.steps.slice(0, Config.LIMITS.actSteps) : [];
  if (!raw.length) {
    sendChannelFrame({ type: 'act_result', id: id, ok: false, steps: [] });
    return;
  }
  const steps = raw.map(normalizeActStep);
  const results = [];
  const rawGuard = message.guard;
  let guard = null;
  if (rawGuard !== undefined && rawGuard !== null) {
    if (typeof rawGuard !== 'object' || Array.isArray(rawGuard)
      || typeof rawGuard.origin !== 'string' || !rawGuard.origin.trim()
      || (rawGuard.mismatch !== 'confirm' && rawGuard.mismatch !== 'refuse')) {
      const note = '守卫参数不合法，一步都没跑';
      markBackgroundStepsSkipped(results, 0, steps.length, note);
      sendChannelFrame({ type: 'act_result', id: id, ok: false, code: 'guard_unavailable', note: note, steps: [] });
      return;
    }
    guard = { origin: rawGuard.origin.trim(), mismatch: rawGuard.mismatch };
  }
  if (activeBackgroundAct) abortBackgroundAct();
  const act = {
    id: id,
    aborted: false,
    cancelled: false,
    confirm: null,
    waitAbort: null,
    confirmMs: backgroundActConfirmTimeoutMs(message.confirmMs)
  };
  activeBackgroundAct = act;
  publishBackgroundActState(true, act.id);
  const start = actStartIndex(message.fromStep, steps.length);
  let stopped = false;
  let failureCode = '';
  let approvedNext = false;
  try {
    const guardCheck = await checkActGuard(null, guard);
    if (act.aborted) {
      sendChannelFrame({ type: 'act_result', id: id, ok: false, code: act.cancelled ? 'cancelled' : 'stopped', steps: [] });
      return;
    }
    if (guardCheck.code === 'origin_mismatch') {
      const recorded = guard && guard.origin ? guard.origin : '原来的站点';
      const current = typeof guardCheck.origin === 'string' && guardCheck.origin ? guardCheck.origin : '当前页面';
      const action = await requestBackgroundActConfirm(
        act, start,
        '这个技能是在 ' + recorded + ' 录的，现在在 ' + current + ' 上，要继续吗？',
        '换站点回放'
      );
      if (act.aborted || action !== 'continue') {
        markBackgroundStepsSkipped(results, start + 1, steps.length, '已停止，未执行');
        sendChannelFrame({ type: 'act_result', id: id, ok: false, code: act.cancelled ? 'cancelled' : 'stopped', steps: [] });
        return;
      }
    } else if (guardCheck.ok !== true) {
      const code = typeof guardCheck.code === 'string' && guardCheck.code ? guardCheck.code : 'guard_unavailable';
      const note = code === 'act_disabled'
        ? '扩展里没有开启「允许 Coo 操作网页」。'
        : code === 'origin_refused'
          ? '这个技能录制的站点和当前站点不同，已拒绝回放。'
          : guardCheck.rule === 'payment'
            ? '当前页面是支付页，不能回放。'
            : guardCheck.rule === 'login'
              ? '当前页面是登录页，不能回放。'
              : '没能确认当前页面是否安全，回放没有开始。';
      markBackgroundStepsSkipped(results, start, steps.length, note);
      sendChannelFrame({
        type: 'act_result',
        id: id,
        ok: false,
        code: code,
        ...(guardCheck.rule === 'login' || guardCheck.rule === 'payment' ? { rule: guardCheck.rule } : {}),
        steps: []
      });
      return;
    }
    for (let index = start; index < steps.length; index++) {
      if (act.aborted) {
        markBackgroundStepsSkipped(results, index, steps.length, '已停止，未执行');
        stopped = true;
        break;
      }
      const approved = approvedNext;
      approvedNext = false;
      const step = steps[index];
      if (!step) {
        results.push({ index: index, ok: false, note: '步骤格式不正确' });
        markBackgroundStepsSkipped(results, index + 1, steps.length, '前面的步骤失败，未执行');
        break;
      }
      if (step.type === 'confirm') {
        const action = await requestBackgroundActConfirm(act, index, step.question, step.note);
        if (act.aborted || action === 'stop') {
          results.push({ index: index, ok: false, note: '已停止' });
          markBackgroundStepsSkipped(results, index + 1, steps.length, '已停止，未执行');
          stopped = true;
          break;
        }
        if (action === 'skip') {
          results.push({ index: index, ok: true, note: '已跳过下一步' });
          if (index + 1 < steps.length) {
            results.push({ index: index + 1, ok: false, note: '已按确认跳过' });
            index++;
          }
          continue;
        }
        results.push({ index: index, ok: true, note: '继续' });
        approvedNext = true;
        continue;
      }
      const outcome = await runStepWithRetry(step, {
        aborted: () => act.aborted,
        pause: (ms) => runBackgroundActWait(act, ms),
        run: async (attempt, resolveMode) => {
          if (step.type === 'wait') return runBackgroundActWait(act, step.ms);
          let result = await runBackgroundActStep(step, attempt === 0 ? approved : false, undefined, resolveMode);
          if (!act.aborted && result.needConfirm === true && result.confirm && typeof result.confirm === 'object') {
            const action = await requestBackgroundActConfirm(act, index, result.confirm.question, result.confirm.note);
            if (act.aborted || action === 'stop') return { stopped: true };
            if (action === 'skip') return { skipped: true };
            result = await runBackgroundActStep(step, true, result.fingerprint, resolveMode);
          }
          return result;
        },
        waitExpect: (expect) => backgroundWaitActExpect(act, expect),
        verifyRetry: (retryVerify) => checkActExpect(null, retryVerify)
      });
      if (outcome.stopped) {
        results.push({ index: index, ok: false, note: '已停止' });
        markBackgroundStepsSkipped(results, index + 1, steps.length, '已停止，未执行');
        stopped = true;
        break;
      }
      if (outcome.skipped) {
        results.push({ index: index, ok: false, note: '已按确认跳过' });
        continue;
      }
      const note = String(outcome.note || (outcome.ok ? '完成' : '失败')).slice(0, 300);
      const entry = { index: index, ok: outcome.ok, note: note };
      if (outcome.retried) entry.retried = true;
      if (outcome.code) entry.code = outcome.code;
      if (outcome.reason) entry.reason = outcome.reason;
      if (outcome.tried && (outcome.tried.length || outcome.code)) entry.tried = outcome.tried;
      if (outcome.expected) entry.expected = outcome.expected;
      if (outcome.observed) entry.observed = outcome.observed;
      results.push(entry);
      if (act.aborted) {
        markBackgroundStepsSkipped(results, index + 1, steps.length, '已停止，未执行');
        stopped = true;
        break;
      }
      if (!outcome.ok) {
        failureCode = outcome.code || '';
        markBackgroundStepsSkipped(results, index + 1, steps.length, '前面的步骤失败，未执行');
        break;
      }
      if (step.type === 'back' || step.type === 'forward' || step.type === 'click' || (step.type === 'type' && step.submit)) {
        await new Promise(function (resolve) { setTimeout(resolve, 400); });
      }
    }
  } finally {
    if (activeBackgroundAct === act) {
      activeBackgroundAct = null;
      publishBackgroundActState(false, act.id);
    }
  }
  if (stopped) {
    sendChannelFrame({ type: 'act_result', id: id, ok: false, code: act.cancelled ? 'cancelled' : 'stopped', steps: results });
    return;
  }
  const ok = results.length === steps.length - start && results.every((step) => step.ok);
  sendChannelFrame({
    type: 'act_result',
    id: id,
    ok: ok,
    ...(ok || !failureCode ? {} : { code: failureCode }),
    steps: results
  });
}

ensureChannelAlarm();
void connectBackgroundChannel();

/* ------------------------------------------------------------------ */
/* Pending actions and opening the panel                               */
/* ------------------------------------------------------------------ */

async function rememberPending(pending) {
  if (!pending) return;
  await chrome.storage.session.set({ [STORAGE.pending]: pending });
}

// Only one extension page may consume a pending action. Every `get-pending`
// call goes through this queue, so two panels cannot both replay the same
// selection action.
let pendingClaimQueue = Promise.resolve();

function claimPending() {
  const claim = pendingClaimQueue.then(async () => {
    const data = await chrome.storage.session.get(STORAGE.pending);
    const pending = data[STORAGE.pending];
    if (pending) await chrome.storage.session.remove(STORAGE.pending);
    if (!pending || typeof pending !== 'object') return null;
    if (!pending.createdAt || Date.now() - Number(pending.createdAt) > 5 * 60 * 1000) return null;
    return pending;
  });
  pendingClaimQueue = claim.catch(() => null);
  return claim;
}

async function notifyPanel() {
  try {
    // Do not send the pending payload itself: every extension page would
    // receive it. A panel that hears this asks the worker to claim the
    // pending action atomically via `coopanion:get-pending`.
    await chrome.runtime.sendMessage({ type: 'coopanion:pending-available' });
  } catch (err) {
    // No panel is listening; the stored pending action is picked up on load.
  }
}

async function openStandaloneWindow() {
  const url = chrome.runtime.getURL('sidepanel/panel.html?standalone=1');
  const data = await chrome.storage.session.get('coopanion.standaloneWindow');
  const existingId = Number(data['coopanion.standaloneWindow']);
  if (existingId) {
    try {
      await chrome.windows.update(existingId, { focused: true, drawAttention: true });
      void notifyPanel();
      return;
    } catch (err) {
      // Window is gone; create a new one below.
    }
  }
  const win = await chrome.windows.create({
    url: url,
    type: 'popup',
    width: 440,
    height: 760,
    focused: true
  });
  if (win && win.id != null) {
    await chrome.storage.session.set({ 'coopanion.standaloneWindow': win.id });
  }
  void notifyPanel();
}

function openSidePanel(windowId) {
  try {
    return chrome.sidePanel.open({ windowId: windowId });
  } catch (err) {
    return Promise.reject(err);
  }
}

// Without a user gesture, an already-open panel can still claim the pending
// action from a notification; create the standalone window only when none does.
async function openFallback(pending) {
  if (pending) {
    void notifyPanel();
    await new Promise((resolve) => setTimeout(resolve, 350));
    const data = await chrome.storage.session.get(STORAGE.pending);
    if (!data[STORAGE.pending]) return;
  }
  await openStandaloneWindow();
}

function finishPanelOpen(opening, pending) {
  return opening.then(async () => {
    await rememberPending(pending);
    if (pending) void notifyPanel();
  }).catch(async (err) => {
    console.warn('[Coopanion] sidePanel.open failed:', err);
    await rememberPending(pending);
    await openFallback(pending);
  });
}

async function openPanel(tab, pending) {
  let opening;
  try {
    if (tab && tab.windowId != null) {
      opening = openSidePanel(tab.windowId);
    } else {
      const activeWindow = await chrome.windows.getLastFocused({ populate: false });
      if (!activeWindow || activeWindow.id == null) throw new Error('找不到可用的浏览器窗口。');
      opening = openSidePanel(activeWindow.id);
    }
  } catch (err) {
    opening = Promise.reject(err);
  }
  await finishPanelOpen(opening, pending);
}

function makePending(tab, source, action, extra) {
  return Object.assign({
    id: randomId(),
    source: source,
    action: action,
    tabId: tab && tab.id != null ? tab.id : null,
    windowId: tab && tab.windowId != null ? tab.windowId : null,
    pageTitle: tab && tab.title ? safeString(tab.title, Config.LIMITS.title) : '',
    pageUrl: tab && tab.url ? safeString(tab.url, Config.LIMITS.url) : '',
    selectionText: '',
    createdAt: Date.now()
  }, extra || {});
}

function selectionPending(tab, message) {
  return makePending(tab, 'toolbar', safeString(message.action, 30), {
    selectionText: safeString(message.text, Config.LIMITS.selection)
  });
}

chrome.action.onClicked.addListener((tab) => {
  if (!panelBehaviorReady) void openPanel(tab || null, null);
});

function pendingFromContextMenu(info, tab) {
  const id = String(info.menuItemId);
  if (CONTEXT_ACTIONS[id]) {
    return makePending(tab, 'context-selection', CONTEXT_ACTIONS[id], {
      selectionText: safeString(info.selectionText, Config.LIMITS.selection)
    });
  }
  if (id === MENU.pageOpen) return makePending(tab, 'context-page', 'page-open');
  if (id === MENU.pageAsk) return makePending(tab, 'context-page', 'page-ask');
  return null;
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab || tab.windowId == null) return;
  const id = String(info.menuItemId);
  if (!CONTEXT_ACTIONS[id] && id !== MENU.pageOpen && id !== MENU.pageAsk) return;
  // sidePanel.open() needs the click's gesture, so it must run before any await.
  void finishPanelOpen(openSidePanel(tab.windowId), pendingFromContextMenu(info, tab));
});

/* ------------------------------------------------------------------ */
/* Reading the current selection                                       */
/* ------------------------------------------------------------------ */

async function resolveTab(tabId) {
  if (tabId != null) {
    try {
      return await chrome.tabs.get(Number(tabId));
    } catch (err) {
      return null;
    }
  }
  const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (active && !/^chrome-extension:/i.test(active.url || '')) return active;
  // The standalone fallback window can be the last focused window. In that
  // case prefer any active http(s) tab from the other browser windows.
  const actives = await chrome.tabs.query({ active: true });
  const web = actives.find((tab) => /^https?:/i.test(tab.url || ''));
  return web || active || null;
}

async function ensureContentScript(tabId) {
  try {
    await chrome.scripting.executeScript({ target: { tabId: tabId }, files: ['shared/config.js', 'content/recorder.js', 'content/page.js'] });
  } catch (err) {
    // Restricted pages (edge://, Web Store, PDF viewer, ...) cannot be injected.
  }
}

async function sendToTab(tab, message) {
  if (!tab || tab.id == null) throw new Error('没有找到当前标签页。');
  if (/^(edge|chrome|chrome-extension|about|devtools|view-source|extensions):/i.test(tab.url || '')) {
    throw new Error('这个页面不允许扩展读取，换一个普通网页试试。');
  }
  try {
    return await chrome.tabs.sendMessage(tab.id, message);
  } catch (err) {
    await ensureContentScript(tab.id);
    try {
      return await chrome.tabs.sendMessage(tab.id, message);
    } catch (second) {
      throw new Error('这个页面暂时读不到。可以刷新页面后再试。');
    }
  }
}

async function readSelection(tabId) {
  const tab = await resolveTab(tabId);
  if (!tab) throw new Error('找不到当前标签页。');
  const result = await sendToTab(tab, { type: 'coopanion:get-selection' });
  if (!result || result.ok !== true) throw new Error((result && result.error) || '读取划词失败。');
  return {
    ok: true,
    selection: safeString(result.selection, Config.LIMITS.selection),
    title: safeString(result.title || tab.title, Config.LIMITS.title),
    url: safeString(result.url || tab.url, Config.LIMITS.url),
    tabId: tab.id
  };
}

async function readPageText(tabId) {
  const tab = await resolveTab(tabId);
  if (!tab) throw new Error('找不到当前标签页。');
  const result = await sendToTab(tab, { type: 'coopanion:get-page-text' });
  if (!result || result.ok !== true) throw new Error((result && result.error) || '读取页面文字失败。');
  return {
    title: safeString(result.title || tab.title, Config.LIMITS.title),
    url: safeString(result.url || tab.url, Config.LIMITS.url),
    text: safeString(result.text, Config.LIMITS.pageText),
    truncated: result.truncated === true
  };
}

/**
 * Runs one page-action step in the active tab. The panel asks first, this reads the setting
 * again as a second lock, and the content script checks the page and the step once more.
 */
async function runActStep(tabId, step, confirmed, fingerprint, resolve) {
  const data = await chrome.storage.local.get(STORAGE.settings);
  const settings = Config.normalizeSettings(data ? data[STORAGE.settings] : null);
  if (!settings.allowPageActions) {
    return { ok: false, type: 'error', code: 'act_disabled', note: '扩展里没有开启「允许 Coo 操作网页」。' };
  }
  const tab = await resolveTab(tabId);
  if (!tab || tab.id == null) throw new Error('找不到当前标签页。');
  if (!/^https?:/i.test(tab.url || '')) throw new Error('只允许在 http(s) 页面操作，file:// 页面不允许。');
  const result = await sendToTab(tab, {
    type: 'coopanion:act-step', step: step, confirmed: confirmed === true, fingerprint: fingerprint || null, resolve: resolve || 'selector-first'
  });
  return result && typeof result === 'object' ? result : { ok: false, note: '页面没有回应。' };
}

/**
 * Checks the live page's origin guard and login/payment rules in the content script before a
 * chain starts. A page that cannot answer is not allowed to start.
 */
async function checkActGuard(tabId, guard) {
  const data = await chrome.storage.local.get(STORAGE.settings);
  const settings = Config.normalizeSettings(data ? data[STORAGE.settings] : null);
  if (!settings.allowPageActions) {
    return { ok: false, code: 'act_disabled', note: '扩展里没有开启「允许 Coo 操作网页」。' };
  }
  const tab = await resolveTab(tabId);
  if (!tab || tab.id == null) return { ok: false, code: 'guard_unavailable' };
  if (!/^https?:/i.test(tab.url || '')) return { ok: false, code: 'guard_unavailable' };
  try {
    // Forward the field as it came: an absent field means no guard, and a present invalid value
    // must reach the page's own guard check instead of being rewritten to "no guard".
    const message = { type: 'coopanion:check-act-guard' };
    if (guard !== undefined) message.guard = guard;
    const result = await sendToTab(tab, message);
    return result && typeof result === 'object' ? result : { ok: false, code: 'guard_unavailable' };
  } catch (err) {
    return { ok: false, code: 'guard_unavailable' };
  }
}

/**
 * The tab recording right now, kept across the panel's polls so a later tab switch does not move
 * stop/state to another page. The 2 s poll keeps the service worker from sleeping mid-recording.
 */
let recordingTabId = null;

/**
 * Events the content script flushed on its way out (page navigation / tab close), keyed by tab id.
 * A full page load replaces the document, so the next record-stop finds an empty buffer there.
 */
const RECORD_STASH_KEY = 'coopanion.recordStash.v1';

async function readRecordStashMap() {
  try {
    const data = await chrome.storage.session.get(RECORD_STASH_KEY);
    const map = data ? data[RECORD_STASH_KEY] : null;
    if (!map || typeof map !== 'object') return {};
    return Object.assign({}, map);
  } catch (err) {
    return {};
  }
}

async function stashRecordEvents(tabId, payload) {
  if (tabId == null || !payload || typeof payload !== 'object') return;
  const events = Array.isArray(payload.events) ? payload.events : [];
  if (!events.length) return;
  const map = await readRecordStashMap();
  map[String(tabId)] = {
    events: events,
    origin: safeString(payload.origin, 300),
    url: safeString(payload.url, 2000),
    title: safeString(payload.title, 300),
    reason: safeString(payload.reason, 40),
    at: Date.now(),
  };
  await chrome.storage.session.set({ [RECORD_STASH_KEY]: map });
}

async function takeRecordStash(tabId) {
  if (tabId == null) return null;
  const key = String(tabId);
  const map = await readRecordStashMap();
  const item = map[key];
  if (!item) return null;
  delete map[key];
  try {
    if (Object.keys(map).length) await chrome.storage.session.set({ [RECORD_STASH_KEY]: map });
    else await chrome.storage.session.remove(RECORD_STASH_KEY);
  } catch (err) { /* ignore */ }
  return item;
}

async function clearRecordStash(tabId) {
  if (tabId == null) return;
  const key = String(tabId);
  const map = await readRecordStashMap();
  if (!Object.prototype.hasOwnProperty.call(map, key)) return;
  delete map[key];
  try {
    if (Object.keys(map).length) await chrome.storage.session.set({ [RECORD_STASH_KEY]: map });
    else await chrome.storage.session.remove(RECORD_STASH_KEY);
  } catch (err) { /* ignore */ }
}

function recordStashResult(stash) {
  return {
    ok: true,
    recording: false,
    events: stash.events,
    origin: stash.origin,
    url: stash.url,
    title: stash.title,
    reason: 'page-left',
  };
}

async function startRecording() {
  if (recordingTabId != null) {
    const old = await resolveTab(recordingTabId);
    recordingTabId = null;
    if (old) {
      try { await sendToTab(old, { type: 'coopanion:record-stop' }); } catch (err) { /* old tab gone */ }
    }
  }
  const tab = await resolveTab(null);
  if (!tab || tab.id == null) return { ok: false, error: '找不到当前标签页。' };
  await clearRecordStash(tab.id);
  const result = await sendToTab(tab, { type: 'coopanion:record-start' });
  if (result && result.ok === true) recordingTabId = tab.id;
  return result;
}

async function stopRecording() {
  const tabId = recordingTabId;
  const tab = await resolveTab(recordingTabId);
  recordingTabId = null;
  if (!tab) {
    const stash = await takeRecordStash(tabId);
    if (stash && Array.isArray(stash.events) && stash.events.length) return recordStashResult(stash);
    return { ok: false, recording: false, events: [], origin: '', url: '', title: '', error: '录制的标签页已经关闭。' };
  }
  const result = await sendToTab(tab, { type: 'coopanion:record-stop' });
  const events = result && Array.isArray(result.events) ? result.events : [];
  if (!events.length) {
    const stash = await takeRecordStash(tabId);
    if (stash && Array.isArray(stash.events) && stash.events.length) return recordStashResult(stash);
    return result;
  }
  await clearRecordStash(tabId);
  return result;
}

async function recordingState() {
  const tab = await resolveTab(recordingTabId);
  if (!tab) return { recording: false, count: 0, origin: '', stopped: true };
  return await sendToTab(tab, { type: 'coopanion:record-state' });
}

/**
 * Ends the recording in its own tab when the person switches away, but keeps the tab id so the
 * panel's next stop still collects the buffered events from that page exactly once.
 */
async function finaliseRecordingTab(reason) {
  const tab = await resolveTab(recordingTabId);
  if (!tab) return;
  try {
    await sendToTab(tab, { type: 'coopanion:record-finalise', reason: reason || 'tab-hidden' });
  } catch (err) {
    /* The tab or its content script is already gone; the panel's stop reports that separately. */
  }
}

chrome.tabs.onActivated.addListener((activeInfo) => {
  if (recordingTabId == null || activeInfo.tabId === recordingTabId) return;
  void finaliseRecordingTab('tab-hidden');
});

/** Waits in the active tab for one step's expect; read-only, and the content script owns the timeout. */
async function waitActExpect(tabId, expect) {
  const data = await chrome.storage.local.get(STORAGE.settings);
  const settings = Config.normalizeSettings(data ? data[STORAGE.settings] : null);
  if (!settings.allowPageActions) {
    return { ok: false, waitedMs: 0, matchedCount: 0, note: '扩展里没有开启「允许 Coo 操作网页」。' };
  }
  const tab = await resolveTab(tabId);
  if (!tab || tab.id == null) throw new Error('找不到当前标签页。');
  if (!/^https?:/i.test(tab.url || '')) throw new Error('只允许在 http(s) 页面操作，file:// 页面不允许。');
  const result = await sendToTab(tab, { type: 'coopanion:act-expect', expect: expect });
  return result && typeof result === 'object'
    ? result
    : { ok: false, waitedMs: 0, matchedCount: 0, reason: 'timeout_state', note: '页面没有回应。' };
}

/** Checks one retry-verification condition in the active tab without waiting. */
async function checkActExpect(tabId, expect) {
  const data = await chrome.storage.local.get(STORAGE.settings);
  const settings = Config.normalizeSettings(data ? data[STORAGE.settings] : null);
  if (!settings.allowPageActions) {
    return { ok: false, code: 'act_disabled' };
  }
  const tab = await resolveTab(tabId);
  if (!tab || tab.id == null) return { ok: false };
  if (!/^https?:/i.test(tab.url || '')) return { ok: false };
  try {
    const result = await sendToTab(tab, { type: 'coopanion:check-act-expect', expect: expect });
    return result && typeof result === 'object' ? result : { ok: false };
  } catch (err) {
    return { ok: false };
  }
}

/** The visible area of the tab, as a JPEG data URL. Requires the page to be a normal web page. */
async function captureVisible(tabId) {
  const tab = await resolveTab(tabId);
  if (!tab || tab.windowId == null) throw new Error('找不到当前标签页。');
  if (/^(edge|chrome|chrome-extension|about|devtools|view-source|extensions):/i.test(tab.url || '')) {
    throw new Error('这个页面不允许扩展截屏，换一个普通网页试试。');
  }
  const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 80 });
  if (!/^data:image\/(?:jpeg|png);base64,/i.test(String(dataUrl || ''))) throw new Error('截图的格式不正确。');
  return { ok: true, dataUrl: dataUrl };
}

/* ------------------------------------------------------------------ */
/* Read-only Coopanion desktop status                                  */
/* ------------------------------------------------------------------ */

// The side panel polls the pet portrait a few times a minute; keep the local GET cheap but fresh.
const STATUS_CACHE_MS = 1500;
let statusCache = { at: 0, value: null };

async function fetchLocalStatus() {
  if (statusCache.value && Date.now() - statusCache.at < STATUS_CACHE_MS) return statusCache.value;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1600);
  try {
    const res = await fetch(Config.LOCAL_STATUS_URL, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    // The desktop reports the live skin; without it the panel shows why it has no portrait.
    const pet = data.pet && typeof data.pet === 'object'
      ? {
        figure: safeString(data.pet.figure, 80),
        scheme: safeString(data.pet.scheme, 120),
        palette: safeString(data.pet.palette, 80)
      }
      : null;
    const value = {
      ok: true,
      online: true,
      displayName: safeString(data.displayName, 80),
      model: safeString(data.modelConnection && data.modelConnection.model, 120),
      provider: safeString(data.modelConnection && data.modelConnection.name, 80),
      baseUrl: safeString(data.modelConnection && data.modelConnection.baseUrl, 300),
      phase: safeString(data.loop && data.loop.phase && data.loop.phase.state, 40),
      uptimeSec: Number(data.uptimeSec) || 0,
      pet: pet
    };
    statusCache = { at: Date.now(), value: value };
    return value;
  } catch (err) {
    const value = {
      ok: true,
      online: false,
      displayName: '',
      model: '',
      provider: '',
      baseUrl: '',
      phase: '',
      uptimeSec: 0,
      pet: null
    };
    statusCache = { at: Date.now(), value: value };
    return value;
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ */
/* Message router                                                      */
/* ------------------------------------------------------------------ */

async function handleMessage(message, sender) {
  if (!message || typeof message !== 'object') return { ok: false, error: '无效的请求。' };

  switch (message.type) {
    case 'coopanion:selection-action': {
      const tab = await resolveTab(null);
      if (!tab) return { ok: false, error: '找不到当前标签页。' };
      const pending = selectionPending(tab, message);
      await rememberPending(pending);
      await openFallback(pending);
      return { ok: true };
    }

    case 'coopanion:get-pending': {
      const pending = await claimPending();
      return { ok: true, pending: pending };
    }

    case 'coopanion:get-selection':
      return { ok: true, selection: await readSelection(message.tabId) };

    case 'coopanion:get-page-text':
      return { ok: true, page: await readPageText(message.tabId) };

    case 'coopanion:capture-visible':
      return await captureVisible(message.tabId);

    case 'coopanion:run-act-step':
      return await runActStep(message.tabId, message.step, message.confirmed === true, message.fingerprint || null, message.resolve);
    case 'coopanion:wait-act-expect':
      return await waitActExpect(message.tabId, message.expect);
    case 'coopanion:check-act-expect':
      return await checkActExpect(message.tabId, message.expect);
    case 'coopanion:check-act-guard':
      return await checkActGuard(message.tabId, message.guard);

    case 'coopanion:record-start':
      return await startRecording();
    case 'coopanion:record-stop':
      return await stopRecording();
    case 'coopanion:record-state':
      return await recordingState();

    case 'coopanion:record-flush': {
      const tabId = sender && sender.tab && sender.tab.id != null ? sender.tab.id : null;
      if (tabId == null || recordingTabId == null || tabId !== recordingTabId) {
        return { ok: false, error: '当前没有在这个标签页录制。' };
      }
      await stashRecordEvents(tabId, message.payload);
      return { ok: true };
    }

    case 'coopanion:local-status':
      return await fetchLocalStatus();

    case 'coopanion:open-options':
      await chrome.runtime.openOptionsPage();
      return { ok: true };

    case 'coopanion:get-background-act':
      return { ok: true, id: activeBackgroundAct ? activeBackgroundAct.id : '' };

    case 'coopanion:stop-act': {
      const act = activeBackgroundAct;
      if (!act) {
        publishBackgroundActState(false, '');
        return { ok: true, stopped: false };
      }
      act.cancelled = true;
      sendChannelFrame({ type: 'cancel', id: act.id });
      abortBackgroundAct();
      return { ok: true, stopped: true };
    }

    case 'coopanion:open-url': {
      const url = String(message.url || '');
      if (!/^https?:\/\//i.test(url)) return { ok: false, error: '只允许打开 http(s) 地址。' };
      await chrome.tabs.create({ url: url });
      return { ok: true };
    }

    case 'coopanion:ping':
      return { ok: true, version: chrome.runtime.getManifest().version };

    default:
      return { ok: false, error: '未知的请求类型。' };
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message && message.type === 'coopanion:selection-action') {
    const senderTab = sender && sender.tab ? sender.tab : null;
    if (senderTab && senderTab.windowId != null) {
      // sidePanel.open() needs the click's gesture, which only survives while
      // it is called synchronously before any await in this listener.
      const opening = openSidePanel(senderTab.windowId);
      const pending = selectionPending(senderTab, message);
      void finishPanelOpen(opening, pending).then(
        () => sendResponse({ ok: true }),
        (err) => sendResponse({ ok: false, error: err && err.message ? err.message : String(err) })
      );
      return true;
    }
  }
  handleMessage(message, sender)
    .then((result) => sendResponse(result))
    .catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : String(err) }));
  return true;
});

chrome.windows.onRemoved.addListener((windowId) => {
  void chrome.storage.session.get('coopanion.standaloneWindow').then((data) => {
    if (Number(data['coopanion.standaloneWindow']) === windowId) {
      return chrome.storage.session.remove('coopanion.standaloneWindow');
    }
    return undefined;
  });
});
