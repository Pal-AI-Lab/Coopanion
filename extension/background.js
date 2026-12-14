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
});

chrome.runtime.onStartup.addListener(() => {
  void configurePanelBehavior();
  buildContextMenus();
});

void configurePanelBehavior();
void ensureDefaults();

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

async function openPanel(tab, pending) {
  await rememberPending(pending);
  try {
    if (tab && tab.windowId != null) {
      await chrome.sidePanel.open({ windowId: tab.windowId });
    } else {
      const activeWindow = await chrome.windows.getLastFocused({ populate: false });
      if (activeWindow && activeWindow.id != null) {
        await chrome.sidePanel.open({ windowId: activeWindow.id });
      } else {
        throw new Error('找不到可用的浏览器窗口。');
      }
    }
    if (pending) void notifyPanel();
  } catch (err) {
    console.warn('[Coopanion] sidePanel.open failed:', err);
    // An already-open panel (side panel or standalone window) can still
    // receive the pending action. Give it a moment to claim the action before
    // creating another window; this avoids two live views of one conversation.
    if (pending) {
      void notifyPanel();
      await new Promise((resolve) => setTimeout(resolve, 350));
      const data = await chrome.storage.session.get(STORAGE.pending);
      if (!data[STORAGE.pending]) return;
    }
    await openStandaloneWindow();
  }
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

chrome.action.onClicked.addListener((tab) => {
  if (!panelBehaviorReady) void openPanel(tab || null, null);
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab) return;
  const id = String(info.menuItemId);
  if (CONTEXT_ACTIONS[id]) {
    const pending = makePending(tab, 'context-selection', CONTEXT_ACTIONS[id], {
      selectionText: safeString(info.selectionText, Config.LIMITS.selection)
    });
    void openPanel(tab, pending);
    return;
  }
  if (id === MENU.pageOpen) {
    void openPanel(tab, makePending(tab, 'context-page', 'page-open'));
    return;
  }
  if (id === MENU.pageAsk) {
    void openPanel(tab, makePending(tab, 'context-page', 'page-ask'));
  }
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
      const tab = sender && sender.tab ? sender.tab : await resolveTab(null);
      if (!tab) return { ok: false, error: '找不到当前标签页。' };
      const pending = makePending(tab, 'toolbar', safeString(message.action, 30), {
        selectionText: safeString(message.text, Config.LIMITS.selection)
      });
      await openPanel(tab, pending);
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

    case 'coopanion:open-panel': {
      const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      await openPanel(active || null, null);
      return { ok: true };
    }

    case 'coopanion:open-options':
      await chrome.runtime.openOptionsPage();
      return { ok: true };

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
