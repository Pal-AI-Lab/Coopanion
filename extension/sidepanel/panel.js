/*
 * Coopanion browser companion — side panel (thin client).
 *
 * The panel talks to the local Coopanion agent over a WebSocket on
 * 127.0.0.1:17789. It has no model client, no API key, and no cloud
 * fallback. Its payload is: selected text + page title + page URL + the
 * user's question, plus the whole page's visible text or one viewport
 * screenshot when the user asks for the page.
 */
import {
  Config,
  STORAGE,
  getSettings,
  saveSettings,
  getSessions,
  saveSessions,
  getActiveSessionId,
  setActiveSessionId,
  newSession,
  newMessage,
  titleForSession,
  relativeTime
} from '../shared/store.js';
import { renderMarkdown, codeTextFromButton } from './lib/markdown.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const dom = {
  welcomeView: $('#welcomeView'),
  chatView: $('#chatView'),
  messages: $('#messages'),
  greetingBubble: $('#greetingBubble'),
  greetingTitle: $('#greetingTitle'),
  greetingSub: $('#greetingSub'),
  petPortrait: $('#petPortrait'),
  petPortraitFallback: $('#petPortraitFallback'),
  petLookLabel: $('#petLookLabel'),
  channelCard: $('#channelCard'),
  channelDot: $('#channelDot'),
  channelTitle: $('#channelTitle'),
  channelMeta: $('#channelMeta'),
  reconnectButton: $('#reconnectButton'),
  desktopCard: $('#desktopCard'),
  desktopName: $('#desktopName'),
  desktopMeta: $('#desktopMeta'),
  desktopConsoleButton: $('#desktopConsoleButton'),
  brandStatus: $('#brandStatus'),
  statusDot: $('#statusDot'),
  newChatButton: $('#newChatButton'),
  newConversationButton: $('#newConversationButton'),
  historyButton: $('#historyButton'),
  settingsButton: $('#settingsButton'),
  selectionBar: $('#selectionBar'),
  composerInput: $('#composerInput'),
  sendButton: $('#sendButton'),
  stopButton: $('#stopButton'),
  selectionButton: $('#selectionButton'),
  channelHint: $('#channelHint'),
  scrim: $('#scrim'),
  historyDrawer: $('#historyDrawer'),
  settingsDrawer: $('#settingsDrawer'),
  historyList: $('#historyList'),
  clearAllButton: $('#clearAllButton'),
  exportAllButton: $('#exportAllButton'),
  toast: $('#toast'),
  settingsChannelUrl: $('#settingsChannelUrl'),
  settingsChannelStatus: $('#settingsChannelStatus'),
  settingsReconnectButton: $('#settingsReconnectButton'),
  settingChannelToken: $('#settingChannelToken'),
  settingTheme: $('#settingTheme'),
  settingSelectionToolbar: $('#settingSelectionToolbar'),
  settingDisabledHosts: $('#settingDisabledHosts'),
  settingDetectDesktop: $('#settingDetectDesktop'),
  settingAllowCapture: $('#settingAllowCapture'),
  settingAllowPageActions: $('#settingAllowPageActions'),
  actionLog: $('#actionLog'),
  saveSettingsButton: $('#saveSettingsButton'),
  cancelSettingsButton: $('#cancelSettingsButton'),
  openOptionsButton: $('#openOptionsButton'),
  exportChatsButton: $('#exportChatsButton'),
  clearChatsButton: $('#clearChatsButton'),
  versionText: $('#versionText'),
  quickCards: $$('[data-quick]')
};

const CHANNEL_URL = Config.LOCAL_CHANNEL_URL;
const PROTOCOL_VERSION = Config.PROTOCOL_VERSION;
/** This side panel's own id; every open panel writes one channel-state entry under it. */
const PANEL_ID = 'p_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
/** One conversation id per panel instance, kept in session storage when it is available. */
const CONVERSATION_STORAGE_KEY = 'coopanion.conversation.v1.' + PANEL_ID;
const CHANNEL_STATE_KEY = STORAGE.channelState;
/** A panel that has not written its state for this long no longer counts. */
const CHANNEL_STATE_TTL_MS = 15 * 1000;
const CHANNEL_STATE_HEARTBEAT_MS = 5 * 1000;
/** Another panel's request blocks sending for this long if it never clears the key. */
const REQUEST_TTL_MS = 2 * 60 * 1000;
const BUSY_HINT = 'Coo 还在回答，等这一轮结束再说。';

const state = {
  settings: Config.normalizeSettings({}),
  sessions: [],
  activeId: '',
  session: null,
  selection: null,
  page: null,
  channel: null,
  channelStatus: 'idle',
  channelAgent: null,
  channelError: '',
  channelAuthFailed: false,
  channelTokenInUse: '',
  /** The status entries of every open panel, this one included, by panel id. */
  sharedChannels: new Map(),
  /** The last request any panel started; the conversation itself is not shared. */
  sharedRequest: null,
  channelStateTimer: 0,
  /** The browser conversation: generated on first send, kept across reconnects, reset by 新对话. */
  conversationId: '',
  conversationTurn: 0,
  queuedAsk: null,
  request: null,
  reconnectAttempt: 0,
  reconnectTimer: 0,
  handshakeTimer: 0,
  heartbeatTimer: 0,
  streamTimer: 0,
  desktop: null,
  desktopTimer: 0,
  desktopRefreshing: false,
  pet: {
    status: 'loading',
    portrait: '',
    label: '',
    message: '正在读取桌宠当前装扮…',
    figure: '',
    scheme: '',
    palette: ''
  },
  toastTimer: 0,
  autoScroll: true,
  composition: false,
  pendingAvailable: false,
  pendingFetching: false,
  pendingAgain: false,
  appliedPendingIds: new Set(),
  openDrawerId: '',
  intentionalClose: false
};

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function create(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function truncate(value, limit) {
  const text = String(value || '');
  return text.length > limit ? text.slice(0, limit) + '…' : text;
}

function showToast(message, type, duration) {
  if (!message) return;
  dom.toast.textContent = String(message);
  dom.toast.className = 'toast' + (type === 'error' ? ' error' : '');
  clearTimeout(state.toastTimer);
  dom.toast.classList.remove('hidden');
  requestAnimationFrame(() => dom.toast.classList.add('show'));
  state.toastTimer = setTimeout(() => {
    dom.toast.classList.remove('show');
  }, duration || (type === 'error' ? 4200 : 2600));
}

/** True when a request is in flight: shows the wait hint and returns true. */
function requestBusy() {
  if (!state.request) return false;
  showToast(BUSY_HINT);
  return true;
}

function formatTime(ms) {
  try {
    return new Date(Number(ms)).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  } catch (err) {
    return '';
  }
}

function greetingForNow() {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 11) return { bubble: '早上好。', title: '今天想读点什么？' };
  if (hour >= 11 && hour < 14) return { bubble: '午安。', title: '午休时想读点什么？' };
  if (hour >= 14 && hour < 18) return { bubble: '下午好。', title: '选中一段文字，交给我' };
  if (hour >= 18 && hour < 23) return { bubble: '晚上好。', title: '晚上想读点什么？' };
  return { bubble: '夜深了。', title: '还没睡吗？想看点什么？' };
}

function currentSessionHasContent() {
  return !!(state.session && state.session.messages && state.session.messages.length);
}

function phaseText(phase) {
  return {
    idle: '空闲',
    running: '工作中',
    paused: '已暂停',
    starting: '启动中',
    booting: '启动中',
    stopping: '停止中',
    sleeping: '休息中'
  }[phase] || phase || '';
}

function agentLabel(agent) {
  const value = agent === undefined ? state.channelAgent : agent;
  if (value && value.name) {
    return value.name + (value.version ? ' ' + value.version : '');
  }
  return '本机 agent';
}

/* ------------------------------------------------------------------ */
/* Theme                                                               */
/* ------------------------------------------------------------------ */

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

function applyTheme() {
  const theme = state.settings.theme;
  const dark = theme === 'dark' || (theme === 'system' && darkQuery.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

darkQuery.addEventListener('change', () => {
  if (state.settings.theme === 'system') applyTheme();
});

/* ------------------------------------------------------------------ */
/* Local WebSocket channel                                             */
/* ------------------------------------------------------------------ */

/* ---- shared connection state (all side panels) ---- */

function localChannelEntry() {
  return {
    status: state.channelStatus,
    agent: state.channelAgent,
    error: state.channelError,
    authFailed: state.channelAuthFailed,
    at: Date.now()
  };
}

/** Serializes this panel's writes so a slower earlier status cannot overwrite a newer one. */
let channelStateWrite = Promise.resolve();

/** Writes this panel's own status into the shared map; every other panel re-renders from storage. */
function publishChannelState() {
  const entry = localChannelEntry();
  state.sharedChannels.set(PANEL_ID, entry);
  channelStateWrite = channelStateWrite.then(async function () {
    try {
      const data = await chrome.storage.local.get(CHANNEL_STATE_KEY);
      const current = data[CHANNEL_STATE_KEY] && typeof data[CHANNEL_STATE_KEY] === 'object'
        ? data[CHANNEL_STATE_KEY] : {};
      const now = Date.now();
      const next = {};
      for (const id of Object.keys(current)) {
        const value = current[id];
        if (value && typeof value === 'object' && now - Number(value.at || 0) <= CHANNEL_STATE_TTL_MS) {
          next[id] = value;
        }
      }
      next[PANEL_ID] = entry;
      await chrome.storage.local.set({ [CHANNEL_STATE_KEY]: next });
    } catch (err) {
      // The extension context was invalidated; the existing panel state is enough.
    }
  });
  return channelStateWrite;
}

function removeChannelState() {
  try {
    void chrome.storage.local.get(CHANNEL_STATE_KEY).then(function (data) {
      const current = data[CHANNEL_STATE_KEY];
      if (!current || typeof current !== 'object') return null;
      const next = Object.assign({}, current);
      delete next[PANEL_ID];
      return chrome.storage.local.set({ [CHANNEL_STATE_KEY]: next });
    }).catch(function () {});
  } catch (err) {
    // Extension context invalidated.
  }
}

/** Open wins over connecting, which wins over an error; an idle panel is not shown as anyone's state. */
function mergedChannel() {
  const now = Date.now();
  let open = null;
  let connecting = null;
  let error = null;
  for (const entry of state.sharedChannels.values()) {
    if (!entry || now - Number(entry.at || 0) > CHANNEL_STATE_TTL_MS) continue;
    if (entry.status === 'open') open = entry;
    else if (entry.status === 'connecting' || entry.status === 'handshake') connecting = entry;
    else if (entry.status === 'error' && !error) error = entry;
  }
  return open || connecting || error || { status: 'closed', agent: null, error: '', authFailed: false };
}

function applySharedChannels(all) {
  const now = Date.now();
  const map = new Map();
  if (all && typeof all === 'object') {
    for (const id of Object.keys(all)) {
      const entry = all[id];
      if (!entry || typeof entry !== 'object') continue;
      if (now - Number(entry.at || 0) > CHANNEL_STATE_TTL_MS) continue;
      map.set(id, entry);
    }
  }
  // This panel's own entry comes from memory, not from an older write.
  map.set(PANEL_ID, localChannelEntry());
  state.sharedChannels = map;
  renderHeaderStatus();
  renderChannelCard();
  renderSettingsChannel();
  renderComposerHint();
}

function startChannelStateHeartbeat() {
  clearInterval(state.channelStateTimer);
  state.channelStateTimer = setInterval(function () {
    void publishChannelState();
  }, CHANNEL_STATE_HEARTBEAT_MS);
}

/* ---- shared last request (not the conversation) ---- */

function otherRequestActive() {
  const request = state.sharedRequest;
  if (!request || !request.id || request.owner === PANEL_ID) return false;
  return Date.now() - Number(request.at || 0) < REQUEST_TTL_MS;
}

function applySharedRequest(value) {
  state.sharedRequest = value && typeof value === 'object' && typeof value.id === 'string' && value.id
    ? value : null;
  renderComposerHint();
}

async function readSharedRequest() {
  try {
    const data = await chrome.storage.local.get(STORAGE.lastRequest);
    return data[STORAGE.lastRequest] || null;
  } catch (err) {
    return null;
  }
}

async function writeLastRequest(id) {
  try {
    if (id) {
      await chrome.storage.local.set({
        [STORAGE.lastRequest]: { id: id, owner: PANEL_ID, at: Date.now() }
      });
      return;
    }
    const data = await chrome.storage.local.get(STORAGE.lastRequest);
    const current = data[STORAGE.lastRequest];
    if (!current || current.owner === PANEL_ID) await chrome.storage.local.remove(STORAGE.lastRequest);
  } catch (err) {
    // Extension context invalidated.
  }
}

/* ---- browser conversation (one per side-panel instance) ---- */

async function loadConversation() {
  try {
    const data = await chrome.storage.session.get(CONVERSATION_STORAGE_KEY);
    const value = data[CONVERSATION_STORAGE_KEY];
    if (value && typeof value === 'object' && typeof value.id === 'string' && value.id) {
      state.conversationId = value.id.slice(0, 200);
      state.conversationTurn = Number.isSafeInteger(value.turn) && value.turn > 0 ? value.turn : 0;
    }
  } catch (err) {
    // session storage unavailable: the id and turn live in memory only.
  }
}

async function saveConversation() {
  try {
    await chrome.storage.session.set({
      [CONVERSATION_STORAGE_KEY]: { id: state.conversationId, turn: state.conversationTurn }
    });
  } catch (err) {
    // session storage unavailable: the id and turn live in memory only.
  }
}

/** 新对话: the next ask starts a new conversation id, so the desktop starts from a clean history. */
function resetConversation() {
  state.conversationId = '';
  state.conversationTurn = 0;
  try {
    void chrome.storage.session.remove(CONVERSATION_STORAGE_KEY);
  } catch (err) {
    // session storage unavailable.
  }
}

function nextConversationTurn() {
  if (!state.conversationId) {
    state.conversationId = 'c_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }
  state.conversationTurn += 1;
  void saveConversation();
  return { id: state.conversationId, turn: state.conversationTurn };
}

function setChannelStatus(status, error) {
  state.channelStatus = status;
  if (error !== undefined) state.channelError = error;
  publishChannelState();
  renderHeaderStatus();
  renderChannelCard();
  renderSettingsChannel();
  renderComposerHint();
}

function sendJson(payload) {
  const channel = state.channel;
  if (!channel || channel.readyState !== WebSocket.OPEN) return false;
  try {
    channel.send(JSON.stringify(payload));
    return true;
  } catch (err) {
    return false;
  }
}

function sendBinary(value) {
  const channel = state.channel;
  if (!channel || channel.readyState !== WebSocket.OPEN) return false;
  try {
    channel.send(value);
    return true;
  } catch (err) {
    return false;
  }
}

function connectChannel(manual) {
  if (!Config.isLoopbackWebSocketUrl(CHANNEL_URL)) {
    setChannelStatus('error', '本地通道地址不是回环地址，已拒绝连接。');
    return;
  }

  if (state.channel) {
    if (state.channel.readyState === WebSocket.OPEN || state.channel.readyState === WebSocket.CONNECTING) {
      if (!manual) return;
      try { state.channel.close(1000, 'reconnect'); } catch (err) { /* ignore */ }
    }
  }

  clearTimeout(state.reconnectTimer);
  clearTimeout(state.handshakeTimer);
  state.intentionalClose = false;
  state.channelAuthFailed = false;
  state.channelTokenInUse = state.settings.channelToken || '';
  setChannelStatus('connecting', '');
  state.channelAgent = null;

  let channel;
  try {
    channel = new WebSocket(CHANNEL_URL);
  } catch (err) {
    setChannelStatus('error', '无法创建本地 WebSocket：' + (err && err.message ? err.message : String(err)));
    scheduleReconnect();
    return;
  }
  state.channel = channel;

  channel.onopen = () => {
    if (state.channel !== channel) return;
    setChannelStatus('handshake');
    sendJson({
      type: 'hello',
      protocol: PROTOCOL_VERSION,
      // The desktop's channel requires this token from its settings; it is never logged.
      token: state.settings.channelToken || '',
      client: {
        name: 'coopanion-browser-extension',
        version: chrome.runtime.getManifest().version || Config.VERSION
      }
    });
    clearTimeout(state.handshakeTimer);
    state.handshakeTimer = setTimeout(() => {
      if (state.channel === channel && channel.readyState === WebSocket.OPEN && state.channelStatus !== 'open') {
        channel.close(1002, 'handshake timeout');
      }
    }, 5000);
  };

  channel.onmessage = (event) => handleChannelMessage(event.data, channel);

  channel.onerror = () => {
    if (state.channel !== channel) return;
    if (!state.channelAuthFailed) {
      state.channelError = '本地通道连接出错，确认 Coopanion agent 在 127.0.0.1:17789 上监听。';
    }
    setChannelStatus('error');
  };

  channel.onclose = () => {
    if (state.channel !== channel) return;
    state.channel = null;
    clearTimeout(state.handshakeTimer);
    stopHeartbeat();
    if (state.request) {
      failActiveRequest('本地通道断开了，这一轮回答没有完成。');
    }
    if (state.channelStatus === 'error') {
      renderHeaderStatus();
      renderChannelCard();
      renderSettingsChannel();
      renderComposerHint();
    } else {
      setChannelStatus('closed');
    }
    if (!state.intentionalClose) scheduleReconnect();
  };
}

function handleChannelMessage(raw, channel) {
  if (state.channel !== channel) return;
  let message;
  try {
    message = JSON.parse(String(raw));
  } catch (err) {
    return;
  }
  if (!message || typeof message !== 'object') return;

  // The desktop rejects a missing or wrong channel token before ready; wait for the user to fix
  // it in settings instead of retrying every backoff step.
  if (message.type === 'error' && message.code === 'unauthorized' && state.channelStatus !== 'open') {
    state.channelAuthFailed = true;
    state.intentionalClose = true;
    state.channelError = String(message.message || '本地通道令牌不正确。');
    setChannelStatus('error', state.channelError);
    showToast(state.channelError, 'error', 6000);
    try { channel.close(1008, 'unauthorized'); } catch (err) { /* ignore */ }
    return;
  }

  if (message.type === 'ready') {
    if (Number(message.protocol) !== PROTOCOL_VERSION) {
      clearTimeout(state.handshakeTimer);
      state.channelError = '本地通道协议版本不匹配（扩展 v' + PROTOCOL_VERSION + '，agent v' + String(message.protocol) + '）。';
      setChannelStatus('error');
      state.intentionalClose = true;
      try { channel.close(1002, 'protocol mismatch'); } catch (err) { /* ignore */ }
      showToast(state.channelError, 'error', 6000);
      return;
    }
    clearTimeout(state.handshakeTimer);
    state.channelAgent = message.agent && typeof message.agent === 'object' ? message.agent : null;
    state.channelAuthFailed = false;
    state.channelTokenInUse = state.settings.channelToken || '';
    state.reconnectAttempt = 0;
    setChannelStatus('open', '');
    startHeartbeat();
    flushQueuedAsk();
    return;
  }

  if (message.type === 'pong') return;

  if (message.type === 'notice') {
    if (message.text) showToast(String(message.text));
    return;
  }

  if (message.type === 'act') {
    void handleAct(message);
    return;
  }

  if (!state.request || String(message.id) !== state.request.id) return;

  if (message.type === 'capture') {
    void handleCaptureRequest();
    return;
  }

  if (message.type === 'delta') {
    const assistant = findMessage(state.request.assistantId);
    if (!assistant) return;
    state.autoScroll = isNearBottom();
    assistant.content = (assistant.content || '') + String(message.text || '');
    scheduleStreamingRender();
    return;
  }

  if (message.type === 'done') {
    if (message.reason === 'cancelled') {
      const assistant = findMessage(state.request.assistantId);
      if (assistant) assistant.stopped = true;
    }
    finalizeRequest('done');
    return;
  }

  if (message.type === 'error') {
    finalizeRequest('error', String(message.message || '本地 agent 返回了错误。'));
  }
}

function startHeartbeat() {
  stopHeartbeat();
  state.heartbeatTimer = setInterval(() => {
    sendJson({ type: 'ping', at: Date.now() });
  }, 20000);
}

function stopHeartbeat() {
  if (state.heartbeatTimer) {
    clearInterval(state.heartbeatTimer);
    state.heartbeatTimer = 0;
  }
}

function scheduleReconnect() {
  if (state.intentionalClose || state.channelAuthFailed) return;
  clearTimeout(state.reconnectTimer);
  const delays = [1000, 2000, 4000, 8000, 15000];
  const delay = delays[Math.min(state.reconnectAttempt, delays.length - 1)];
  state.reconnectAttempt += 1;
  state.reconnectTimer = setTimeout(() => {
    if (!state.channel) connectChannel(false);
  }, delay);
}

function manualReconnect() {
  state.reconnectAttempt = 0;
  if (state.channel) {
    try { state.channel.close(1000, 'manual reconnect'); } catch (err) { /* ignore */ }
    state.channel = null;
  }
  connectChannel(true);
}

/** Reconnect after a settings change when the saved token is not the one this connection used. */
function ensureChannelTokenCurrent() {
  const token = state.settings.channelToken || '';
  if (token === state.channelTokenInUse) return;
  state.channelTokenInUse = token;
  state.channelAuthFailed = false;
  manualReconnect();
}

function flushQueuedAsk() {
  if (!state.queuedAsk || state.channelStatus !== 'open') return;
  const payload = state.queuedAsk;
  state.queuedAsk = null;
  dispatchAsk(payload);
}

/* ------------------------------------------------------------------ */
/* Desktop status (read-only)                                          */
/* ------------------------------------------------------------------ */

async function refreshDesktopStatus() {
  if (!state.settings.detectDesktop) {
    state.desktop = null;
    updatePetLook(null);
    renderHeaderStatus();
    renderDesktopCard();
    return;
  }
  if (state.desktopRefreshing) return;
  state.desktopRefreshing = true;
  try {
    const result = await chrome.runtime.sendMessage({ type: 'coopanion:local-status' });
    state.desktop = result && result.ok ? result : { online: false };
  } catch (err) {
    state.desktop = { online: false };
  } finally {
    state.desktopRefreshing = false;
  }
  updatePetLook(state.desktop);
  renderHeaderStatus();
  renderDesktopCard();
}

function startDesktopPolling() {
  clearInterval(state.desktopTimer);
  // The status endpoint is local and read-only; this interval is what makes the portrait follow
  // a changed outfit or colour scheme while the panel stays open.
  state.desktopTimer = setInterval(() => {
    if (document.visibilityState === 'visible') void refreshDesktopStatus();
  }, 2500);
}

/* ------------------------------------------------------------------ */
/* Desktop-pet portrait (from the read-only status probe)              */
/* ------------------------------------------------------------------ */

function petPortraitUrl(id) {
  return id ? chrome.runtime.getURL('assets/pet/' + id + '.png') : '';
}

/** Updates the pet look only when it changed, so the poll does not redraw the hero every tick. */
function setPet(next) {
  const value = {
    status: next.status || 'loading',
    portrait: next.portrait || '',
    label: next.label || '',
    message: next.message || '',
    figure: next.figure || '',
    scheme: next.scheme || '',
    palette: next.palette || ''
  };
  const current = state.pet;
  if (current.status === value.status && current.portrait === value.portrait
    && current.label === value.label && current.message === value.message) return;
  state.pet = value;
  renderPetLook();
}

function updatePetLook(desktop) {
  if (!state.settings.detectDesktop) {
    setPet({ status: 'disabled', message: '桌面端检测已关闭，无法读取桌宠当前装扮。可在设置中打开。' });
    return;
  }
  if (!desktop || !desktop.online) {
    setPet({ status: 'offline', message: '读不到桌面端的桌宠状态；确认 Coopanion 正在运行。' });
    return;
  }
  const pet = desktop.pet;
  if (!pet || (!pet.figure && !pet.scheme)) {
    setPet({ status: 'missing', message: '桌面端还没有报告桌宠装扮。重启 Coopanion 后再试。' });
    return;
  }
  const figure = String(pet.figure || '');
  const scheme = String(pet.scheme || '');
  const look = Config.petLook(figure, scheme);
  if (!look.known) {
    let message = '当前桌宠配色或服装还没有内置头像。';
    if (!figure) message = '读不到桌宠当前形象。';
    else if (figure !== Config.PET_FIGURE) message = '当前桌宠形象「' + figure + '」还没有内置头像。';
    setPet({ status: 'unsupported', figure: figure, scheme: scheme, palette: pet.palette || '', message: message });
    return;
  }
  setPet({
    status: 'ready',
    portrait: look.portrait,
    label: look.label,
    figure: figure,
    scheme: scheme,
    palette: pet.palette || ''
  });
}

function renderPetLook() {
  const src = petPortraitUrl(state.pet.portrait);
  if (src) {
    dom.petPortrait.setAttribute('src', src);
    dom.petPortrait.alt = state.pet.label ? '桌宠当前头像：' + state.pet.label : '桌宠当前头像';
    dom.petPortrait.classList.remove('hidden');
    dom.petPortraitFallback.classList.add('hidden');
    dom.petPortraitFallback.textContent = '';
    if (state.pet.label) {
      dom.petLookLabel.textContent = state.pet.label;
      dom.petLookLabel.classList.remove('hidden');
    } else {
      dom.petLookLabel.textContent = '';
      dom.petLookLabel.classList.add('hidden');
    }
  } else {
    dom.petPortrait.removeAttribute('src');
    dom.petPortrait.classList.add('hidden');
    dom.petPortraitFallback.textContent = state.pet.message || '读不到桌宠当前装扮。';
    dom.petPortraitFallback.classList.remove('hidden');
    dom.petLookLabel.textContent = '';
    dom.petLookLabel.classList.add('hidden');
  }
  updateMessageAvatars();
}

/** Keeps the small assistant avatars on the same current portrait as the hero. */
function updateMessageAvatars() {
  const src = petPortraitUrl(state.pet.portrait);
  const rows = dom.messages.querySelectorAll('.message.assistant');
  for (const row of rows) {
    let avatar = row.querySelector('.message-avatar');
    if (!src) {
      if (avatar) avatar.remove();
      continue;
    }
    if (!avatar) {
      avatar = create('div', 'message-avatar');
      const created = document.createElement('img');
      created.alt = '';
      avatar.appendChild(created);
      const body = row.querySelector('.message-body');
      row.insertBefore(avatar, body || row.firstChild);
    }
    const img = avatar.querySelector('img');
    if (img && img.getAttribute('src') !== src) {
      img.setAttribute('src', src);
      img.alt = '';
    }
  }
}

/* ------------------------------------------------------------------ */
/* Header / welcome / channel UI                                       */
/* ------------------------------------------------------------------ */

function renderHeaderStatus() {
  const view = mergedChannel();
  const dot = dom.statusDot;
  dot.classList.remove('online', 'warn', 'connecting');
  if (view.status === 'open') {
    dom.brandStatus.textContent = '本地通道已连接';
    dot.classList.add('online');
    dot.title = agentLabel(view.agent);
    return;
  }
  if (view.status === 'connecting' || view.status === 'handshake') {
    dom.brandStatus.textContent = '正在连接本地通道…';
    dot.classList.add('connecting');
    dot.title = CHANNEL_URL;
    return;
  }
  if (view.status === 'error') {
    dom.brandStatus.textContent = view.authFailed ? '本地通道需要令牌' : '本地通道连接失败';
    dot.classList.add('warn');
    dot.title = view.error || CHANNEL_URL;
    return;
  }
  if (state.desktop && state.desktop.online) {
    dom.brandStatus.textContent = '桌面端在线 · 等待本地通道';
    dot.classList.add('warn');
    dot.title = '桌面端在运行，但 17789 的本地通道尚未连接';
    return;
  }
  dom.brandStatus.textContent = '本地通道未连接';
  dot.title = '扩展只会连接 127.0.0.1，不会回退到云端';
}

function renderChannelCard() {
  const view = mergedChannel();
  const dot = dom.channelDot;
  dot.classList.remove('online', 'connecting', 'error');
  if (view.status === 'open') {
    dot.classList.add('online');
    dom.channelTitle.textContent = '本地通道已连接';
    dom.channelMeta.textContent = agentLabel(view.agent) + ' · ' + CHANNEL_URL;
    dom.reconnectButton.textContent = '重连';
    dom.reconnectButton.disabled = false;
    return;
  }
  if (view.status === 'connecting' || view.status === 'handshake') {
    dot.classList.add('connecting');
    dom.channelTitle.textContent = '正在连接本地通道…';
    dom.channelMeta.textContent = CHANNEL_URL;
    dom.reconnectButton.textContent = '连接中…';
    dom.reconnectButton.disabled = true;
    return;
  }
  if (view.status === 'error') {
    dot.classList.add('error');
    dom.channelTitle.textContent = view.authFailed ? '本地通道需要令牌' : '本地通道连接失败';
    dom.channelMeta.textContent = view.error || '确认 Coopanion agent 在 127.0.0.1:17789 上监听。';
    dom.reconnectButton.textContent = '重连';
    dom.reconnectButton.disabled = false;
    return;
  }
  dot.classList.add('error');
  dom.channelTitle.textContent = '本地通道未连接';
  dom.channelMeta.textContent = '扩展不会回退到云端。桌面端接入方式见 docs/local-channel.md。';
  dom.reconnectButton.textContent = '重连';
  dom.reconnectButton.disabled = false;
}

function renderDesktopCard() {
  const desktop = state.desktop;
  const show = !!state.settings.detectDesktop && desktop && desktop.online;
  dom.desktopCard.classList.toggle('hidden', !show);
  if (!show) return;
  dom.desktopName.textContent = (desktop.displayName || '桌面端的 Coo') + ' 在线';
  const bits = [];
  if (desktop.model) bits.push('桌面模型 ' + desktop.model);
  if (desktop.phase) bits.push(phaseText(desktop.phase));
  dom.desktopMeta.textContent = bits.join(' · ') || '桌面端正在运行';
}

function renderSettingsChannel() {
  if (!dom.settingsChannelUrl) return;
  const view = mergedChannel();
  dom.settingsChannelUrl.textContent = CHANNEL_URL;
  dom.settingsChannelStatus.classList.remove('ok', 'err', 'pending');
  if (view.status === 'open') {
    dom.settingsChannelStatus.textContent = '已连接 · ' + agentLabel(view.agent);
    dom.settingsChannelStatus.classList.add('ok');
    return;
  }
  if (view.status === 'connecting' || view.status === 'handshake') {
    dom.settingsChannelStatus.textContent = '连接中…';
    dom.settingsChannelStatus.classList.add('pending');
    return;
  }
  if (view.status === 'error') {
    dom.settingsChannelStatus.textContent = view.authFailed ? '需要令牌' : '连接失败';
    dom.settingsChannelStatus.classList.add('err');
    return;
  }
  dom.settingsChannelStatus.textContent = '未连接';
  dom.settingsChannelStatus.classList.add('err');
}

function renderComposerHint() {
  if (!dom.channelHint) return;
  const view = mergedChannel();
  dom.channelHint.classList.remove('ok', 'err');
  if (otherRequestActive()) {
    dom.channelHint.textContent = '另一个窗口正在回答…';
  } else if (view.status === 'open') {
    dom.channelHint.textContent = '本地通道已连接';
    dom.channelHint.classList.add('ok');
  } else if (view.status === 'connecting' || view.status === 'handshake') {
    dom.channelHint.textContent = '正在连接本地通道…';
  } else {
    dom.channelHint.textContent = '本地通道未连接';
    dom.channelHint.classList.add('err');
  }
}

function renderWelcome() {
  const greeting = greetingForNow();
  dom.greetingBubble.textContent = greeting.bubble;
  dom.greetingTitle.textContent = greeting.title;
  dom.greetingSub.textContent = '划词、整页、解释、翻译、总结。所有回答都来自本机 Coopanion agent。';
  renderChannelCard();
  renderDesktopCard();
  renderPetLook();
}

function renderView() {
  const chat = currentSessionHasContent();
  dom.welcomeView.classList.toggle('hidden', chat);
  dom.chatView.classList.toggle('hidden', !chat);
  if (!chat) renderWelcome();
}

function renderAll() {
  renderView();
  renderHeaderStatus();
  renderChannelCard();
  renderDesktopCard();
  renderSettingsChannel();
  renderSelectionBar();
  renderComposerHint();
}

/* ------------------------------------------------------------------ */
/* Selection context                                                   */
/* ------------------------------------------------------------------ */

function setSelection(selection) {
  state.selection = selection && selection.text ? selection : null;
  if (state.selection) {
    state.page = { title: state.selection.title || '', url: state.selection.url || '' };
  }
  renderSelectionBar();
  renderComposerHint();
}

function clearSelection() {
  state.selection = null;
  renderSelectionBar();
}

function clearPage() {
  state.page = null;
  renderSelectionBar();
}

function renderSelectionBar() {
  dom.selectionBar.replaceChildren();
  if (state.selection && state.selection.text) {
    const chip = create('span', 'context-chip selection');
    const label = create('span', 'chip-label', '划词 · ' + state.selection.text.length + ' 字'
      + (state.selection.title ? ' · ' + truncate(state.selection.title, 18) : ''));
    label.title = state.selection.text;
    chip.appendChild(label);
    const remove = create('button', 'chip-remove', '×');
    remove.type = 'button';
    remove.title = '移除划词';
    remove.addEventListener('click', clearSelection);
    chip.appendChild(remove);
    dom.selectionBar.appendChild(chip);
    dom.selectionBar.classList.remove('hidden');
  } else if (state.page && (state.page.title || state.page.url)) {
    const chip = create('span', 'context-chip page');
    const label = create('span', 'chip-label', '页面 · ' + truncate(state.page.title || state.page.url, 28));
    label.title = state.page.title + '\n' + state.page.url;
    chip.appendChild(label);
    const remove = create('button', 'chip-remove', '×');
    remove.type = 'button';
    remove.title = '移除页面';
    remove.addEventListener('click', clearPage);
    chip.appendChild(remove);
    dom.selectionBar.appendChild(chip);
    dom.selectionBar.classList.remove('hidden');
  } else {
    dom.selectionBar.classList.add('hidden');
  }

  dom.composerInput.placeholder = state.selection
    ? '想问这段选中的内容什么？'
    : '先选中一段文字，或直接问 Coo…';
}

async function readCurrentSelection(options) {
  const opts = options || {};
  try {
    const result = await chrome.runtime.sendMessage({ type: 'coopanion:get-selection' });
    if (!result || !result.ok) throw new Error((result && result.error) || '读取划词失败。');
    const selection = result.selection || {};
    state.page = {
      title: selection.title || '',
      url: selection.url || ''
    };
    const text = String(selection.selection || '').trim();
    if (text) {
      setSelection({
        text: text.slice(0, Config.LIMITS.selection),
        title: state.page.title,
        url: state.page.url
      });
    } else {
      renderSelectionBar();
      if (!opts.quiet) showToast('先在页面上选中一段文字，再来找我。');
    }
    return text;
  } catch (err) {
    if (!opts.quiet) showToast(err && err.message ? err.message : String(err), 'error');
    return '';
  }
}

/* ------------------------------------------------------------------ */
/* Messages                                                            */
/* ------------------------------------------------------------------ */

function findMessage(id) {
  if (!state.session) return null;
  return state.session.messages.find((message) => message.id === id) || null;
}

function isStreamingMessage(messageId) {
  return !!(state.request && state.request.assistantId === messageId);
}

function buildMessageElement(message) {
  const row = create('div', 'message ' + message.role);
  row.dataset.messageId = message.id;

  if (message.role === 'assistant') {
    const portrait = petPortraitUrl(state.pet.portrait);
    if (portrait) {
      const avatar = create('div', 'message-avatar');
      const img = document.createElement('img');
      img.setAttribute('src', portrait);
      img.alt = '';
      avatar.appendChild(img);
      row.appendChild(avatar);
    }
  }

  const body = create('div', 'message-body');

  if (message.role === 'user' && message.quote) {
    const quote = create('div', 'message-quote', '「' + truncate(message.quote, 220) + '」');
    body.appendChild(quote);
  }

  const bubble = create('div', 'bubble');
  if (message.error) bubble.classList.add('error');

  if (message.content) {
    const content = create('div', 'md');
    content.innerHTML = renderMarkdown(message.content);
    if (isStreamingMessage(message.id)) content.appendChild(create('span', 'stream-caret'));
    bubble.appendChild(content);
  } else if (isStreamingMessage(message.id)) {
    const typing = create('span', 'typing');
    typing.innerHTML = '<i></i><i></i><i></i>';
    bubble.appendChild(typing);
  }

  if (message.error) {
    const error = create('div', 'message-error');
    error.innerHTML = '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.6"/><path d="M12 7.5v5.2M12 16.4v.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    error.appendChild(create('span', '', message.error));
    const retry = create('button', 'inline-retry', '重试');
    retry.type = 'button';
    retry.addEventListener('click', retryLastUser);
    error.appendChild(retry);
    bubble.appendChild(error);
  }

  if (message.stopped && !message.error) {
    const stopped = create('div', 'message-stopped', '（已停止）');
    bubble.appendChild(stopped);
  }

  body.appendChild(bubble);

  const meta = create('div', 'message-meta');
  meta.appendChild(create('span', '', formatTime(message.createdAt)));
  if (message.role === 'assistant' && message.content && !message.error) {
    const actions = create('div', 'message-actions');
    const copy = create('button', 'message-action');
    copy.type = 'button';
    copy.title = '复制';
    copy.innerHTML = '<svg viewBox="0 0 24 24" fill="none"><rect x="8" y="8" width="11" height="12" rx="2" stroke="currentColor" stroke-width="1.6"/><path d="M16 8V6a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h1" stroke="currentColor" stroke-width="1.6"/></svg><span>复制</span>';
    copy.addEventListener('click', () => {
      navigator.clipboard.writeText(message.content).then(() => showToast('已复制')).catch(() => showToast('复制失败', 'error'));
    });
    actions.appendChild(copy);
    if (message.id === lastAssistantMessageId()) {
      const retry = create('button', 'message-action');
      retry.type = 'button';
      retry.title = '重新发送';
      retry.innerHTML = '<svg viewBox="0 0 24 24" fill="none"><path d="M19 12a7 7 0 1 1-2-4.9M19 5v4h-4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg><span>重试</span>';
      retry.addEventListener('click', regenerateAssistant);
      actions.appendChild(retry);
    }
    meta.appendChild(actions);
  }
  body.appendChild(meta);
  row.appendChild(body);
  return row;
}

function lastAssistantMessageId() {
  if (!state.session) return '';
  for (let i = state.session.messages.length - 1; i >= 0; i--) {
    if (state.session.messages[i].role === 'assistant') return state.session.messages[i].id;
  }
  return '';
}

function renderMessages(scrollToBottom) {
  dom.messages.replaceChildren();
  if (!state.session) return;
  for (const message of state.session.messages) {
    dom.messages.appendChild(buildMessageElement(message));
  }
  if (scrollToBottom !== false) scrollMessagesToBottom();
}

function scrollMessagesToBottom() {
  dom.messages.scrollTop = dom.messages.scrollHeight;
  state.autoScroll = true;
}

function isNearBottom() {
  return dom.messages.scrollHeight - dom.messages.scrollTop - dom.messages.clientHeight < 120;
}

function updateStreamingMessage() {
  if (!state.session || !state.request) return;
  const message = findMessage(state.request.assistantId);
  if (!message) return;
  const row = dom.messages.querySelector('[data-message-id="' + message.id + '"]');
  if (!row) {
    renderMessages();
    return;
  }
  const bubble = row.querySelector('.bubble');
  if (!bubble) return;
  let content = bubble.querySelector('.md');
  if (message.content) {
    if (!content) {
      content = create('div', 'md');
      bubble.insertBefore(content, bubble.firstChild);
    }
    content.innerHTML = renderMarkdown(message.content);
    if (isStreamingMessage(message.id)) content.appendChild(create('span', 'stream-caret'));
    const typing = bubble.querySelector('.typing');
    if (typing) typing.remove();
  } else if (!bubble.querySelector('.typing')) {
    const typing = create('span', 'typing');
    typing.innerHTML = '<i></i><i></i><i></i>';
    bubble.appendChild(typing);
  }
  if (state.autoScroll) scrollMessagesToBottom();
}

function scheduleStreamingRender() {
  if (state.streamTimer) return;
  state.streamTimer = setTimeout(() => {
    state.streamTimer = 0;
    updateStreamingMessage();
  }, 70);
}

/* ------------------------------------------------------------------ */
/* Sending to the local agent                                          */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Page actions from the desktop                                       */
/* ------------------------------------------------------------------ */

function normalizeActStep(step) {
  if (!step || typeof step !== 'object') return null;
  const type = String(step.type || '');
  if (type === 'click') {
    const selector = typeof step.selector === 'string' ? step.selector.trim() : '';
    const text = typeof step.text === 'string' ? step.text.trim() : '';
    if (!selector && !text) return null;
    return { type: type, selector: selector, text: text };
  }
  if (type === 'type') {
    const selector = typeof step.selector === 'string' ? step.selector.trim() : '';
    if (!selector || typeof step.text !== 'string') return null;
    return { type: type, selector: selector, text: step.text.slice(0, 5000), submit: step.submit === true };
  }
  if (type === 'scroll') {
    const dy = Number(step.dy);
    if (!Number.isFinite(dy)) return null;
    return { type: type, dy: Math.round(Math.max(-10000, Math.min(10000, dy))) };
  }
  if (type === 'wait') {
    const ms = Number(step.ms);
    if (!Number.isFinite(ms) || ms < 0) return null;
    return { type: type, ms: Math.round(Math.min(Config.LIMITS.actWaitMs, ms)) };
  }
  if (type === 'back' || type === 'forward') return { type: type };
  return null;
}

function describeActStep(step) {
  if (!step || typeof step !== 'object') return '未知步骤';
  if (step.type === 'click') return step.selector ? '点击 ' + step.selector : '点击「' + truncate(step.text || '', 40) + '」';
  if (step.type === 'type') return '在 ' + step.selector + ' 输入 ' + String(step.text || '').length + ' 个字符' + (step.submit ? '并提交' : '');
  if (step.type === 'scroll') return '滚动 ' + (Number(step.dy) || 0) + 'px';
  if (step.type === 'wait') return '等待 ' + (Number(step.ms) || 0) + 'ms';
  if (step.type === 'back') return '后退';
  if (step.type === 'forward') return '前进';
  return '未知步骤';
}

function beginActionLog(steps) {
  const log = dom.actionLog;
  log.replaceChildren();
  log.appendChild(create('div', 'action-log-title', 'Coo 正在操作网页'));
  const rows = steps.map((step, index) => {
    const row = create('div', 'action-log-row');
    row.dataset.label = describeActStep(step);
    row.appendChild(create('span', 'action-log-idx', '#' + (index + 1)));
    row.appendChild(create('span', 'action-log-text', row.dataset.label + ' · 等待'));
    log.appendChild(row);
    return row;
  });
  log.classList.remove('hidden');
  return rows;
}

function setActionRow(row, kind, note) {
  if (!row) return;
  row.className = 'action-log-row ' + kind;
  const text = row.querySelector('.action-log-text');
  if (text) text.textContent = row.dataset.label + ' · ' + note;
  if (kind === 'running') {
    try { row.scrollIntoView({ block: 'nearest' }); } catch (err) { /* best effort */ }
  }
}

function finishActionLog(ok) {
  const title = dom.actionLog.querySelector('.action-log-title');
  if (title) title.textContent = ok ? '网页操作完成' : '网页操作未完成';
}

/** Runs the desktop's steps one at a time, showing every step before and after it runs. */
async function handleAct(message) {
  const id = typeof message.id === 'string' ? message.id : '';
  if (!id) return;
  if (!state.settings.allowPageActions) {
    sendJson({ type: 'error', id: id, code: 'act_disabled', message: '扩展里没有开启「允许 Coo 操作网页」。' });
    return;
  }
  const raw = Array.isArray(message.steps) ? message.steps.slice(0, Config.LIMITS.actSteps) : [];
  if (!raw.length) {
    sendJson({ type: 'act_result', id: id, ok: false, steps: [] });
    return;
  }
  const steps = raw.map(normalizeActStep);
  const rows = beginActionLog(steps);
  const results = [];
  for (let index = 0; index < steps.length; index++) {
    const step = steps[index];
    if (!step) {
      results.push({ index: index, ok: false, note: '步骤格式不正确' });
      setActionRow(rows[index], 'bad', '步骤格式不正确');
      for (let rest = index + 1; rest < steps.length; rest++) {
        results.push({ index: rest, ok: false, note: '前面的步骤失败，未执行' });
        setActionRow(rows[rest], 'skip', '前面的步骤失败，未执行');
      }
      break;
    }
    setActionRow(rows[index], 'running', '执行中…');
    let result;
    try {
      result = await chrome.runtime.sendMessage({ type: 'coopanion:run-act-step', step: step });
    } catch (err) {
      result = { ok: false, note: err && err.message ? err.message : String(err) };
    }
    if (!result || typeof result !== 'object' || typeof result.ok !== 'boolean') {
      result = { ok: false, note: '页面没有回应。' };
    }
    const note = String(result.note || (result.ok ? '完成' : '失败')).slice(0, 300);
    results.push({ index: index, ok: result.ok, note: note });
    setActionRow(rows[index], result.ok ? 'ok' : 'bad', note);
    if (!result.ok) {
      for (let rest = index + 1; rest < steps.length; rest++) {
        results.push({ index: rest, ok: false, note: '前面的步骤失败，未执行' });
        setActionRow(rows[rest], 'skip', '前面的步骤失败，未执行');
      }
      break;
    }
    // A click, submit, back or forward may navigate; give the next step a moment to see the new page.
    if (step.type === 'back' || step.type === 'forward' || step.type === 'click' || (step.type === 'type' && step.submit)) {
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
  const ok = results.length === steps.length && results.every((step) => step.ok);
  finishActionLog(ok);
  sendJson({ type: 'act_result', id: id, ok: ok, steps: results });
}

function userTextFor(payload) {
  if (payload.question) return payload.question;
  return {
    explain: '解释这段内容',
    translate: '翻译这段内容',
    summarize: '总结这段内容',
    page: '整页提问',
    ask: '问问 Coo'
  }[payload.action] || '问问 Coo';
}

/** A data URL from captureVisibleTab as its MIME type and bytes. */
function dataUrlImage(dataUrl) {
  const match = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!match) return null;
  let binary;
  try {
    binary = atob(match[2]);
  } catch (err) {
    return null;
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return { mime: match[1], bytes: bytes };
}

/** Answers the server's capture request with one image, when the user allows screenshots. */
async function handleCaptureRequest() {
  if (!state.request || !state.settings.allowCapture) return;
  const id = state.request.id;
  let result;
  try {
    result = await chrome.runtime.sendMessage({ type: 'coopanion:capture-visible' });
  } catch (err) {
    showToast('截图失败：' + (err && err.message ? err.message : String(err)), 'error');
    return;
  }
  if (!result || result.ok !== true || !result.dataUrl) {
    if (result && result.error) showToast(result.error, 'error');
    return;
  }
  if (!state.request || state.request.id !== id) return;
  const image = dataUrlImage(result.dataUrl);
  if (!image) {
    showToast('截图格式不正确。', 'error');
    return;
  }
  if (image.bytes.length > Config.LIMITS.imageBytes) {
    showToast('页面截图太大，无法发送。', 'error');
    return;
  }
  if (!sendJson({ type: 'image', id: id, mime: image.mime, bytes: image.bytes.length })) return;
  sendBinary(image.bytes);
}

/** The active page's title, URL and readable text; the service worker extracts them. */
async function readPageText() {
  const result = await chrome.runtime.sendMessage({ type: 'coopanion:get-page-text' });
  if (!result || result.ok !== true || !result.page) throw new Error((result && result.error) || '读取页面文字失败。');
  return result.page;
}

/** The whole-page button: fetch the readable text and send one action `page` ask. */
async function runPageAsk() {
  if (requestBusy()) return;
  let page;
  try {
    page = await readPageText();
  } catch (err) {
    showToast(err && err.message ? err.message : String(err), 'error');
    return;
  }
  if (!page.text) {
    showToast('这个页面没有可读文字，换一个页面试试。', 'error');
    return;
  }
  showChat();
  if (page.truncated) showToast('页面太长，只发送了前 ' + Config.LIMITS.pageText + ' 字。', '', 3600);
  await sendAsk({ action: 'page', selection: '', page: page, question: '' });
}

function makePayload(action, question) {
  const selectionText = state.selection ? state.selection.text : '';
  const selectionPage = state.selection
    ? { title: state.selection.title || '', url: state.selection.url || '' }
    : null;
  const page = selectionPage || state.page || { title: '', url: '' };
  return {
    action: action === 'page-ask' ? 'ask' : (action || 'ask'),
    selection: Config.truncate(selectionText, Config.LIMITS.selection),
    page: {
      title: Config.truncate(page.title, Config.LIMITS.title),
      url: Config.truncate(page.url, Config.LIMITS.url)
    },
    question: Config.truncate(question || '', Config.LIMITS.question)
  };
}

async function sendAsk(payload) {
  if (requestBusy()) return;
  if (otherRequestActive()) {
    showToast('另一个窗口正在回答，等这一轮结束再说。');
    return;
  }
  if (!payload.selection && !payload.question && payload.action === 'ask') {
    showToast('先选中一段文字，或写一句问题。');
    return;
  }
  // A retried page ask has only its title and URL saved; read the page again.
  if (payload.action === 'page' && !(payload.page && payload.page.text)) {
    try {
      payload.page = await readPageText();
    } catch (err) {
      showToast(err && err.message ? err.message : String(err), 'error');
      return;
    }
    if (!payload.page.text) {
      showToast('这个页面没有可读文字，换一个页面试试。', 'error');
      return;
    }
  }
  if (!payload.page.title && !payload.page.url) {
    await readCurrentSelection({ quiet: true });
    if (state.page) payload.page = {
      title: Config.truncate(state.page.title, Config.LIMITS.title),
      url: Config.truncate(state.page.url, Config.LIMITS.url)
    };
    if (!payload.selection && state.selection) payload.selection = state.selection.text;
  }

  if (state.channelStatus !== 'open') {
    state.queuedAsk = payload;
    if (state.channelStatus !== 'connecting' && state.channelStatus !== 'handshake') {
      connectChannel(false);
    }
    showToast('本地通道还没连上，连上后会发送；不会回退到云端。', '', 3600);
    return;
  }
  dispatchAsk(payload);
}

function dispatchAsk(payload) {
  if (state.request) return;
  if (!state.session) state.session = newSession();
  const userText = userTextFor(payload);
  const userMessage = newMessage('user', userText, {
    quote: payload.selection ? payload.selection.slice(0, 600) : '',
    selection: payload.selection,
    action: payload.action,
    question: payload.question,
    // The visible page text stays in this request only; history keeps title and URL.
    page: payload.page ? { title: payload.page.title, url: payload.page.url } : { title: '', url: '' }
  });
  state.session.messages.push(userMessage);
  if (!state.session.title) state.session.title = titleForSession(state.session);
  state.session.updatedAt = Date.now();
  if (!state.sessions.some((item) => item.id === state.session.id)) state.sessions.unshift(state.session);

  const assistant = newMessage('assistant', '', { streaming: true });
  state.session.messages.push(assistant);

  const id = 'req_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  state.request = {
    id: id,
    assistantId: assistant.id,
    sessionId: state.session.id,
    startedAt: Date.now()
  };
  void writeLastRequest(id);
  state.autoScroll = true;
  renderView();
  renderMessages();
  setComposerBusy(true);
  void saveCurrentSession();

  const conversation = nextConversationTurn();
  const sent = sendJson({
    type: 'ask',
    id: id,
    action: payload.action,
    selection: payload.selection,
    page: payload.page,
    question: payload.question,
    conversation: conversation,
    sentAt: Date.now()
  });
  if (!sent) {
    failActiveRequest('本地通道没有连上，这条消息没有发送。');
  }
}

function finalizeRequest(kind, errorMessage) {
  if (!state.request) return;
  const request = state.request;
  const assistant = findMessage(request.assistantId);
  if (assistant) {
    assistant.streaming = false;
    delete assistant.streaming;
    if (kind === 'error') assistant.error = errorMessage || '本地 agent 返回了错误。';
    else if (!assistant.content && !assistant.stopped) assistant.error = '本地 agent 没有返回内容。';
  }
  state.request = null;
  void writeLastRequest('');
  if (state.streamTimer) {
    clearTimeout(state.streamTimer);
    state.streamTimer = 0;
  }
  dom.stopButton.textContent = '停止';
  setComposerBusy(false);
  renderView();
  renderMessages(false);
  if (state.autoScroll) scrollMessagesToBottom();
  void saveCurrentSession();
  dom.composerInput.focus();
}

function failActiveRequest(message) {
  if (state.request) {
    finalizeRequest('error', message);
  } else {
    setComposerBusy(false);
  }
}

function stopActiveRequest() {
  if (!state.request) return;
  if (state.channelStatus !== 'open') {
    const assistant = findMessage(state.request.assistantId);
    if (assistant) assistant.stopped = true;
    finalizeRequest('done');
    return;
  }
  sendJson({ type: 'cancel', id: state.request.id });
  dom.stopButton.textContent = '正在停止…';
  const requestId = state.request.id;
  setTimeout(() => {
    if (state.request && state.request.id === requestId) {
      const assistant = findMessage(state.request.assistantId);
      if (assistant) assistant.stopped = true;
      finalizeRequest('done');
    }
  }, 2200);
}

function setComposerBusy(busy) {
  dom.sendButton.disabled = busy;
  dom.stopButton.classList.toggle('hidden', !busy);
  dom.selectionButton.disabled = busy;
  if (busy) dom.composerInput.placeholder = 'Coo 正在回答…';
  else renderSelectionBar();
}

function retryLastUser() {
  if (state.request || !state.session) return;
  let index = -1;
  for (let i = state.session.messages.length - 1; i >= 0; i--) {
    if (state.session.messages[i].role === 'user') {
      index = i;
      break;
    }
  }
  if (index < 0) return;
  const user = state.session.messages[index];
  // Drop the old user + failed assistant; dispatchFromMessage adds a fresh
  // user message with the same selection/question, so we don't duplicate it.
  state.session.messages = state.session.messages.slice(0, index);
  dispatchFromMessage(user);
}

function regenerateAssistant() {
  if (state.request || !state.session) return;
  let assistantIndex = -1;
  for (let i = state.session.messages.length - 1; i >= 0; i--) {
    if (state.session.messages[i].role === 'assistant') {
      assistantIndex = i;
      break;
    }
  }
  if (assistantIndex < 0) return;
  let userIndex = -1;
  for (let i = assistantIndex - 1; i >= 0; i--) {
    if (state.session.messages[i].role === 'user') {
      userIndex = i;
      break;
    }
  }
  if (userIndex < 0) return;
  const user = state.session.messages[userIndex];
  state.session.messages = state.session.messages.slice(0, userIndex);
  dispatchFromMessage(user);
}

function dispatchFromMessage(user) {
  if (!user || (!user.selection && !user.question && !user.content)) {
    showToast('没有可重发的划词或问题，请重新选中文字。', 'error');
    return;
  }
  const action = user.action || 'ask';
  const question = user.question || (action === 'ask' ? user.content : '');
  state.selection = user.selection ? {
    text: user.selection,
    title: user.page && user.page.title || '',
    url: user.page && user.page.url || ''
  } : null;
  state.page = user.page || state.page;
  renderSelectionBar();
  void sendAsk({
    action: action,
    selection: user.selection || '',
    page: user.page || { title: '', url: '' },
    question: question || ''
  });
}

/* ------------------------------------------------------------------ */
/* Pending actions                                                     */
/* ------------------------------------------------------------------ */

function listenForPending() {
  chrome.runtime.onMessage.addListener((message) => {
    if (!message || message.type !== 'coopanion:pending-available') return;
    state.pendingAvailable = true;
    if (state.session) void consumePending();
  });
}

async function consumePending() {
  if (state.pendingFetching) {
    state.pendingAgain = true;
    return;
  }
  state.pendingFetching = true;
  state.pendingAvailable = false;
  try {
    const result = await chrome.runtime.sendMessage({ type: 'coopanion:get-pending' });
    if (result && result.ok && result.pending) await applyPending(result.pending);
  } catch (err) {
    // No pending action, or the service worker is restarting.
  } finally {
    state.pendingFetching = false;
    if (state.pendingAgain || state.pendingAvailable) {
      state.pendingAgain = false;
      state.pendingAvailable = false;
      setTimeout(() => { void consumePending(); }, 0);
    }
  }
}

async function applyPending(pending) {
  if (!pending || typeof pending !== 'object' || !pending.action) return;
  if (pending.id && state.appliedPendingIds.has(pending.id)) return;
  if (pending.id) state.appliedPendingIds.add(pending.id);

  if (pending.selectionText) {
    setSelection({
      text: String(pending.selectionText).slice(0, Config.LIMITS.selection),
      title: pending.pageTitle || '',
      url: pending.pageUrl || ''
    });
  } else if (pending.pageTitle || pending.pageUrl) {
    state.page = { title: pending.pageTitle || '', url: pending.pageUrl || '' };
    state.selection = null;
    renderSelectionBar();
  }

  const action = pending.action;
  if (action === 'ask') {
    showChat();
    dom.composerInput.value = '关于这段内容，';
    autoResizeComposer();
    dom.composerInput.focus();
    dom.composerInput.setSelectionRange(dom.composerInput.value.length, dom.composerInput.value.length);
    showToast('划词已加入，想问什么？');
    return;
  }

  if (action === 'page-ask') {
    showChat();
    dom.composerInput.value = '关于这个页面，';
    autoResizeComposer();
    dom.composerInput.focus();
    dom.composerInput.setSelectionRange(dom.composerInput.value.length, dom.composerInput.value.length);
    showToast('页面已加入，想问什么？');
    return;
  }

  if (action === 'page-open') {
    showChat();
    dom.composerInput.focus();
    return;
  }

  if (action === 'explain' || action === 'translate' || action === 'summarize') {
    if (!state.selection || !state.selection.text) {
      showToast('没有读到选中的文字，请重新选择后再试。', 'error');
      return;
    }
    showChat();
    await sendAsk(makePayload(action, ''));
  }
}

function showChat() {
  dom.welcomeView.classList.add('hidden');
  dom.chatView.classList.remove('hidden');
}

/* ------------------------------------------------------------------ */
/* Composer                                                            */
/* ------------------------------------------------------------------ */

function autoResizeComposer() {
  const input = dom.composerInput;
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight || 42, 148) + 'px';
}

async function sendComposer() {
  if (requestBusy()) return;
  const text = dom.composerInput.value.trim();
  if (!text && !state.selection) {
    showToast('先选中一段文字，或写一句问题。');
    return;
  }
  const payload = makePayload('ask', text);
  dom.composerInput.value = '';
  autoResizeComposer();
  await sendAsk(payload);
}

async function runQuickAction(action) {
  if (action === 'page') {
    await runPageAsk();
    return;
  }
  if (action === 'ask') {
    await readCurrentSelection({ quiet: false });
    showChat();
    if (state.selection) {
      dom.composerInput.value = '关于这段内容，';
      dom.composerInput.setSelectionRange(dom.composerInput.value.length, dom.composerInput.value.length);
    }
    autoResizeComposer();
    dom.composerInput.focus();
    return;
  }
  const text = await readCurrentSelection({ quiet: false });
  if (!text) return;
  showChat();
  await sendAsk(makePayload(action, ''));
}

/* ------------------------------------------------------------------ */
/* Drawers                                                             */
/* ------------------------------------------------------------------ */

function openDrawer(id) {
  closeDrawers();
  state.openDrawerId = id;
  const drawer = id === 'history' ? dom.historyDrawer : dom.settingsDrawer;
  drawer.classList.add('open');
  drawer.setAttribute('aria-hidden', 'false');
  dom.scrim.classList.remove('hidden');
  if (id === 'history') renderHistory();
  if (id === 'settings') populateSettingsForm();
  const close = drawer.querySelector('[data-close-drawer]');
  if (close) close.focus();
}

function closeDrawers() {
  state.openDrawerId = '';
  dom.historyDrawer.classList.remove('open');
  dom.settingsDrawer.classList.remove('open');
  dom.historyDrawer.setAttribute('aria-hidden', 'true');
  dom.settingsDrawer.setAttribute('aria-hidden', 'true');
  dom.scrim.classList.add('hidden');
}

/* ------------------------------------------------------------------ */
/* History                                                             */
/* ------------------------------------------------------------------ */

function renderHistory() {
  dom.historyList.replaceChildren();
  const sessions = state.sessions.filter((session) => session.messages && session.messages.length);
  if (!sessions.length) {
    dom.historyList.appendChild(create('div', 'history-empty', '还没有对话。选中网页上的文字，这里就会留下记录。'));
    return;
  }
  for (const session of sessions) {
    const item = create('div', 'history-item' + (state.session && state.session.id === session.id ? ' current' : ''));
    item.setAttribute('role', 'button');
    item.tabIndex = 0;
    const main = create('div', 'history-main');
    main.appendChild(create('div', 'history-title', session.title || titleForSession(session)));
    main.appendChild(create('div', 'history-meta', relativeTime(session.updatedAt || session.createdAt) + ' · '
      + session.messages.filter((m) => m.role === 'user').length + ' 问'));
    item.appendChild(main);
    const del = create('button', 'history-delete', '×');
    del.type = 'button';
    del.title = '删除';
    del.setAttribute('aria-label', '删除对话');
    del.addEventListener('click', (event) => {
      event.stopPropagation();
      void deleteSession(session.id);
    });
    item.appendChild(del);
    const choose = () => {
      if (state.request) {
        showToast('先停止当前回答，再切换对话。');
        return;
      }
      state.session = session;
      state.activeId = session.id;
      state.selection = null;
      state.page = null;
      state.queuedAsk = null;
      closeDrawers();
      renderAll();
      void setActiveSessionId(session.id);
      if (currentSessionHasContent()) dom.composerInput.focus();
    };
    item.addEventListener('click', choose);
    item.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        choose();
      }
    });
    dom.historyList.appendChild(item);
  }
}

async function deleteSession(id) {
  if (state.request) {
    showToast('先停止当前回答，再删除对话。');
    return;
  }
  if (!window.confirm('删除这段对话？删除后无法恢复。')) return;
  state.sessions = state.sessions.filter((session) => session.id !== id);
  await saveSessions(state.sessions);
  if (state.session && state.session.id === id) {
    state.session = newSession();
    state.activeId = state.session.id;
    state.selection = null;
    state.page = null;
    await setActiveSessionId('');
  }
  renderAll();
  renderHistory();
}

async function clearAllSessions() {
  if (state.request) {
    showToast('先停止当前回答，再清空对话。');
    return;
  }
  if (!window.confirm('清空全部对话？这不会删除设置。')) return;
  state.sessions = [];
  state.session = newSession();
  state.activeId = state.session.id;
  state.selection = null;
  state.page = null;
  state.queuedAsk = null;
  await chrome.storage.local.remove([STORAGE.sessions, STORAGE.active]);
  closeDrawers();
  renderAll();
  showToast('对话已清空');
}

function sessionsToMarkdown() {
  const sessions = state.sessions.filter((session) => session.messages && session.messages.length);
  const lines = ['# Coopanion 浏览器对话导出', '', '导出时间：' + new Date().toLocaleString('zh-CN'), ''];
  for (const session of sessions) {
    lines.push('## ' + (session.title || titleForSession(session)));
    lines.push('');
    lines.push('时间：' + new Date(session.createdAt).toLocaleString('zh-CN'));
    lines.push('');
    for (const message of session.messages) {
      if (!message.content && !message.quote) continue;
      lines.push('### ' + (message.role === 'user' ? '你' : 'Coo'));
      lines.push('');
      if (message.quote) {
        lines.push('> ' + String(message.quote).replace(/\n/g, '\n> '));
        lines.push('');
      }
      if (message.content) {
        lines.push(message.content);
        lines.push('');
      }
    }
    lines.push('---');
    lines.push('');
  }
  return lines.join('\n');
}

function downloadText(filename, text, mime) {
  const blob = new Blob([text], { type: (mime || 'text/markdown') + ';charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

function exportAllSessions() {
  const sessions = state.sessions.filter((session) => session.messages && session.messages.length);
  if (!sessions.length) {
    showToast('还没有可导出的对话。');
    return;
  }
  const stamp = new Date().toISOString().slice(0, 10);
  downloadText('coopanion-chats-' + stamp + '.md', sessionsToMarkdown(), 'text/markdown');
  showToast('已导出 Markdown 文件');
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

function populateSettingsForm() {
  const s = state.settings;
  dom.settingChannelToken.value = s.channelToken || '';
  dom.settingTheme.value = s.theme;
  dom.settingSelectionToolbar.checked = !!s.selectionToolbar;
  dom.settingDisabledHosts.value = (s.selectionDisabledHosts || []).join('\n');
  dom.settingDetectDesktop.checked = !!s.detectDesktop;
  dom.settingAllowCapture.checked = !!s.allowCapture;
  dom.settingAllowPageActions.checked = !!s.allowPageActions;
  renderSettingsChannel();
  dom.versionText.textContent = 'v' + (chrome.runtime.getManifest().version || Config.VERSION);
}

/** Applies another panel's saved settings without replacing a field the person is editing. */
function syncSettingsForm() {
  const s = state.settings;
  const active = document.activeElement;
  if (active !== dom.settingChannelToken) dom.settingChannelToken.value = s.channelToken || '';
  if (active !== dom.settingTheme) dom.settingTheme.value = s.theme;
  if (active !== dom.settingSelectionToolbar) dom.settingSelectionToolbar.checked = !!s.selectionToolbar;
  if (active !== dom.settingDisabledHosts) dom.settingDisabledHosts.value = (s.selectionDisabledHosts || []).join('\n');
  if (active !== dom.settingDetectDesktop) dom.settingDetectDesktop.checked = !!s.detectDesktop;
  if (active !== dom.settingAllowCapture) dom.settingAllowCapture.checked = !!s.allowCapture;
  if (active !== dom.settingAllowPageActions) dom.settingAllowPageActions.checked = !!s.allowPageActions;
  renderSettingsChannel();
}

function readSettingsForm() {
  return Config.normalizeSettings({
    theme: dom.settingTheme.value,
    selectionToolbar: dom.settingSelectionToolbar.checked,
    selectionDisabledHosts: dom.settingDisabledHosts.value.split(/\r?\n/),
    detectDesktop: dom.settingDetectDesktop.checked,
    allowCapture: dom.settingAllowCapture.checked,
    allowPageActions: dom.settingAllowPageActions.checked,
    channelToken: dom.settingChannelToken.value
  });
}

async function saveSettingsForm() {
  state.settings = await saveSettings(readSettingsForm());
  applyTheme();
  ensureChannelTokenCurrent();
  closeDrawers();
  renderAll();
  showToast('设置已保存');
  void refreshDesktopStatus();
}

function saveCurrentSession() {
  if (!state.session) return Promise.resolve();
  state.session.updatedAt = Date.now();
  if (!state.session.title && currentSessionHasContent()) state.session.title = titleForSession(state.session);
  const exists = state.sessions.some((item) => item.id === state.session.id);
  if (!exists && currentSessionHasContent()) state.sessions.unshift(state.session);
  if (exists) state.sessions = state.sessions.map((item) => item.id === state.session.id ? state.session : item);
  state.sessions.sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
  state.sessions = state.sessions.slice(0, 40);
  return saveSessions(state.sessions).then(() => {
    void setActiveSessionId(currentSessionHasContent() ? state.session.id : '');
  }).catch((err) => {
    console.warn('[Coopanion] could not save conversation:', err);
  });
}

function newChat() {
  if (state.request) {
    showToast('先停止当前回答，再开新对话。');
    return;
  }
  state.session = newSession();
  state.activeId = state.session.id;
  state.selection = null;
  state.page = null;
  state.queuedAsk = null;
  resetConversation();
  closeDrawers();
  dom.composerInput.value = '';
  autoResizeComposer();
  renderAll();
  void setActiveSessionId('');
  dom.composerInput.focus();
}

/* ------------------------------------------------------------------ */
/* Events                                                              */
/* ------------------------------------------------------------------ */

function bindEvents() {
  dom.sendButton.addEventListener('click', sendComposer);
  dom.stopButton.addEventListener('click', stopActiveRequest);
  dom.newChatButton.addEventListener('click', newChat);
  dom.newConversationButton.addEventListener('click', newChat);
  dom.historyButton.addEventListener('click', () => openDrawer('history'));
  dom.settingsButton.addEventListener('click', () => openDrawer('settings'));
  dom.reconnectButton.addEventListener('click', manualReconnect);
  dom.settingsReconnectButton.addEventListener('click', manualReconnect);

  dom.composerInput.addEventListener('input', autoResizeComposer);
  dom.composerInput.addEventListener('compositionstart', () => { state.composition = true; });
  dom.composerInput.addEventListener('compositionend', () => { state.composition = false; });
  dom.composerInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !state.composition && !event.isComposing) {
      event.preventDefault();
      void sendComposer();
    }
  });
  dom.selectionButton.addEventListener('click', () => { void readCurrentSelection({ quiet: false }); });

  dom.scrim.addEventListener('click', closeDrawers);
  $$('[data-close-drawer]').forEach((button) => button.addEventListener('click', closeDrawers));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.openDrawerId) closeDrawers();
  });

  dom.clearAllButton.addEventListener('click', clearAllSessions);
  dom.exportAllButton.addEventListener('click', exportAllSessions);
  dom.clearChatsButton.addEventListener('click', clearAllSessions);
  dom.exportChatsButton.addEventListener('click', exportAllSessions);
  dom.saveSettingsButton.addEventListener('click', saveSettingsForm);
  dom.cancelSettingsButton.addEventListener('click', () => {
    populateSettingsForm();
    closeDrawers();
  });
  dom.openOptionsButton.addEventListener('click', () => {
    void chrome.runtime.sendMessage({ type: 'coopanion:open-options' });
  });
  dom.desktopConsoleButton.addEventListener('click', () => {
    void chrome.runtime.sendMessage({ type: 'coopanion:open-url', url: 'http://127.0.0.1:17788/' });
  });

  for (const card of dom.quickCards) {
    card.addEventListener('click', () => {
      void runQuickAction(card.getAttribute('data-quick'));
    });
  }

  dom.messages.addEventListener('click', (event) => {
    const copy = event.target.closest('[data-copy-code]');
    if (copy) {
      const text = codeTextFromButton(copy);
      navigator.clipboard.writeText(text).then(() => {
        copy.textContent = '已复制';
        setTimeout(() => { copy.textContent = '复制'; }, 1200);
      }).catch(() => showToast('复制失败', 'error'));
      return;
    }
    const anchor = event.target.closest('a[href]');
    if (anchor) {
      event.preventDefault();
      const href = anchor.getAttribute('href');
      if (/^https?:\/\//i.test(href || '')) {
        void chrome.runtime.sendMessage({ type: 'coopanion:open-url', url: href });
      }
    }
  });

  dom.messages.addEventListener('scroll', () => {
    state.autoScroll = isNearBottom();
  }, { passive: true });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[STORAGE.settings]) {
      state.settings = Config.normalizeSettings(changes[STORAGE.settings].newValue);
      applyTheme();
      ensureChannelTokenCurrent();
      if (state.openDrawerId === 'settings') syncSettingsForm();
      else populateSettingsForm();
      renderAll();
      void refreshDesktopStatus();
    }
    if (changes[STORAGE.channelReconnect]) {
      manualReconnect();
    }
    if (changes[STORAGE.channelState]) {
      applySharedChannels(changes[STORAGE.channelState].newValue);
    }
    if (changes[STORAGE.lastRequest]) {
      applySharedRequest(changes[STORAGE.lastRequest].newValue);
    }
  });

  window.addEventListener('beforeunload', () => {
    state.intentionalClose = true;
    clearInterval(state.channelStateTimer);
    removeChannelState();
    if (state.request) void writeLastRequest('');
    if (state.channel) {
      try { state.channel.close(1000, 'panel closed'); } catch (err) { /* ignore */ }
    }
    if (state.session && currentSessionHasContent()) {
      state.session.messages.forEach((message) => { delete message.streaming; });
      void saveCurrentSession();
    }
  });
}

/* ------------------------------------------------------------------ */
/* Init                                                                */
/* ------------------------------------------------------------------ */

async function init() {
  state.settings = await getSettings();
  applyTheme();
  populateSettingsForm();
  dom.versionText.textContent = 'v' + (chrome.runtime.getManifest().version || Config.VERSION);

  state.sessions = await getSessions();
  const activeId = await getActiveSessionId();
  const found = activeId ? state.sessions.find((session) => session.id === activeId) : null;
  state.session = found || newSession();
  state.activeId = state.session.id;
  await loadConversation();

  try {
    const data = await chrome.storage.local.get(CHANNEL_STATE_KEY);
    applySharedChannels(data[CHANNEL_STATE_KEY]);
  } catch (err) {
    state.sharedChannels.set(PANEL_ID, localChannelEntry());
  }
  applySharedRequest(await readSharedRequest());

  bindEvents();
  listenForPending();
  void publishChannelState();
  startChannelStateHeartbeat();
  renderAll();
  renderHistory();
  startDesktopPolling();
  void refreshDesktopStatus();
  connectChannel(false);
  await consumePending();
  if (state.pendingAvailable) await consumePending();

  if (currentSessionHasContent()) {
    renderMessages();
    dom.composerInput.focus();
  }
}

void init();
