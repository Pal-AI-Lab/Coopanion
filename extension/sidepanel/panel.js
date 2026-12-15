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
import { actStartIndex, runStepWithRetry } from '../shared/act-loop.js';
import { EXTENSION_CAPABILITIES } from '../shared/capabilities.js';
import {
  ESCALATION_DEDUP_MS,
  ESCALATION_QUEUE_LIMIT,
  escalationDedupeKey,
  escalationReasonForKind,
  loadEscalationSensitivity,
  persistEscalationSensitivity,
  sanitizeEscalationSensitivity,
  shouldEscalateFailure
} from '../shared/escalation.js';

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
  skillsButton: $('#skillsButton'),
  skillsDrawer: $('#skillsDrawer'),
  skillsList: $('#skillsList'),
  skillDetail: $('#skillDetail'),
  selectionBar: $('#selectionBar'),
  composerInput: $('#composerInput'),
  sendButton: $('#sendButton'),
  stopButton: $('#stopButton'),
  selectionButton: $('#selectionButton'),
  askCooButton: $('#askCooButton'),
  channelHint: $('#channelHint'),
  scrim: $('#scrim'),
  historyDrawer: $('#historyDrawer'),
  settingsDrawer: $('#settingsDrawer'),
  historyList: $('#historyList'),
  clearAllButton: $('#clearAllButton'),
  exportAllButton: $('#exportAllButton'),
  toast: $('#toast'),
  recordingBar: $('#recordingBar'),
  recordingDot: $('#recordingDot'),
  recordingStatus: $('#recordingStatus'),
  recordingToggle: $('#recordingToggle'),
  recordingPanel: $('#recordingPanel'),
  recordingNote: $('#recordingNote'),
  recordingList: $('#recordingList'),
  recordingDistill: $('#recordingDistill'),
  recordingSave: $('#recordingSave'),
  recordingDiscard: $('#recordingDiscard'),
  recordingDistillChoice: $('#recordingDistillChoice'),
  recordingDistillChoiceText: $('#recordingDistillChoiceText'),
  recordingUpdateSkill: $('#recordingUpdateSkill'),
  recordingSaveNewSkill: $('#recordingSaveNewSkill'),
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
/** The panel's default confirmation wait; the desktop sends the configured value with each act. */
const ACT_CONFIRM_TIMEOUT_DEFAULT_MS = 60 * 1000;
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
  /** One frame per new chat message; held while the channel is down and flushed on ready. */
  chatLogQueue: [],
  /** Escalation frames held while the channel is down; duplicates suppressed for 60 s per session. */
  escalationQueue: [],
  escalationDedup: new Map(),
  /** The page-action chain running now: its id, abort flag and pending confirmation. */
  act: null,
  /** The id of an act the background connection is running for this panel to show and stop. */
  backgroundAct: '',
  /** The current recording session and, after stop, the draft waiting to be saved. */
  recording: {
    active: false,
    count: 0,
    origin: '',
    url: '',
    title: '',
    reason: '',
    events: [],
    draft: null,
    draftId: '',
    pendingExisting: null,
    pollTimer: 0
  },
  /** The side panel's skills view: list, selected detail and save state. */
  skills: {
    loaded: false,
    list: [],
    problems: [],
    selectedId: '',
    detail: null,
    detailError: '',
    editing: false,
    saving: false
  },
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

/** ISO 8601 with the local offset, so the desktop writes the day/time the person actually saw. */
function localIsoTimestamp(ms) {
  const date = new Date(Number(ms) || Date.now());
  const pad = (value) => String(value).padStart(2, '0');
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  const absolute = Math.abs(offset);
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
    + 'T' + pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds())
    + sign + pad(Math.floor(absolute / 60)) + ':' + pad(absolute % 60);
}

function sendOrQueueChatLog(frame) {
  if (sendJson(frame)) return;
  if (state.chatLogQueue.some((entry) => entry.id === frame.id && entry.role === frame.role)) return;
  state.chatLogQueue.push(frame);
  if (state.chatLogQueue.length > 200) state.chatLogQueue.splice(0, state.chatLogQueue.length - 200);
}

function flushChatLogQueue() {
  if (state.channelStatus !== 'open' || !state.chatLogQueue.length) return;
  const pending = state.chatLogQueue.splice(0);
  for (let index = 0; index < pending.length; index++) {
    if (!sendJson(pending[index])) {
      state.chatLogQueue = pending.slice(index).concat(state.chatLogQueue);
      break;
    }
  }
}

/** One chat_log frame per new visible message; never the whole history. */
function logChatMessage(message) {
  if (!message || !message.id || !state.session || message.chatLogged) return;
  const role = message.role === 'assistant' ? 'assistant' : 'user';
  const content = String(message.content || '');
  const text = content || (message.error ? '（失败）' + String(message.error) : (message.stopped ? '（已停止）' : ''));
  if (!text) return;
  let pageUrl = message.page && typeof message.page === 'object' ? String(message.page.url || '') : '';
  if (!pageUrl && role === 'assistant') {
    for (let i = state.session.messages.length - 1; i >= 0; i--) {
      const previous = state.session.messages[i];
      if (previous && previous.role === 'user' && previous.page && previous.page.url) {
        pageUrl = String(previous.page.url);
        break;
      }
    }
  }
  if (!pageUrl && state.page && state.page.url) pageUrl = String(state.page.url);
  message.chatLogged = true;
  sendOrQueueChatLog({
    type: 'chat_log',
    id: message.id,
    at: localIsoTimestamp(message.createdAt || Date.now()),
    role: role,
    text: text,
    sessionId: state.session.id,
    ...(pageUrl ? { pageUrl: pageUrl.slice(0, 2000) } : {})
  });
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

/** The last line of the last assistant reply; the only chat text an escalation may quote. */
function lastAssistantExcerpt() {
  if (!state.session || !Array.isArray(state.session.messages)) return '';
  for (let index = state.session.messages.length - 1; index >= 0; index--) {
    const message = state.session.messages[index];
    if (!message || message.role !== 'assistant' || !message.content) continue;
    const lines = String(message.content).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (lines.length) return lines[lines.length - 1].slice(0, 1600);
  }
  return '';
}

/** A step's visible target for the excerpt; a type step's value is never read, only its selector. */
function stepExcerpt(step) {
  if (!step || typeof step !== 'object') return lastAssistantExcerpt();
  if (step.type === 'click') return String(step.text || step.selector || '').trim().slice(0, 1600) || lastAssistantExcerpt();
  if (step.type === 'type') return String(step.selector || '').trim().slice(0, 1600) || lastAssistantExcerpt();
  if (step.type === 'confirm') return String(step.question || step.note || '').trim().slice(0, 1600) || lastAssistantExcerpt();
  if (step.type === 'wait') return 'wait ' + (Number(step.ms) || 0) + 'ms';
  if (step.type === 'scroll') return 'scroll ' + (Number(step.dy) || 0) + 'px';
  return String(step.selector || (step.expect && step.expect.selector) || step.type || '').trim().slice(0, 1600)
    || lastAssistantExcerpt();
}

function stepFailureWhy(kind, index, step, outcome) {
  const target = stepExcerpt(step);
  const label = target ? '：' + target : '';
  if (kind === 'recovered') return `第 ${index + 1} 步重试后成功${label}`;
  const reason = [outcome && outcome.reason, outcome && outcome.code, outcome && outcome.note]
    .filter(Boolean).join(' / ');
  return `第 ${index + 1} 步失败${label}${reason ? '（' + reason + '）' : ''}`;
}

/** Sends one escalation frame, or queues it while the channel is down; identical why is suppressed for 60 s. */
function sendEscalation(kind, why, excerpt) {
  if (!state.session) return false;
  const text = String(why || '').trim().slice(0, 500);
  if (!text) return false;
  const now = Date.now();
  const key = escalationDedupeKey(state.session.id, text);
  const last = state.escalationDedup.get(key);
  if (typeof last === 'number' && now - last < ESCALATION_DEDUP_MS) return false;
  state.escalationDedup.set(key, now);
  if (state.escalationDedup.size > 200) {
    const oldest = state.escalationDedup.keys().next().value;
    if (oldest !== undefined) state.escalationDedup.delete(oldest);
  }
  const frame = {
    type: 'escalation',
    why: text,
    excerpt: String(excerpt || '').trim().slice(0, 1600),
    at: localIsoTimestamp(now),
    sessionId: state.session.id,
    reason: escalationReasonForKind(kind)
  };
  if (sendJson(frame)) return true;
  if (state.escalationQueue.length >= ESCALATION_QUEUE_LIMIT) state.escalationQueue.shift();
  state.escalationQueue.push(frame);
  return false;
}

function maybeEscalateFailure(kind, why, excerpt) {
  if (!shouldEscalateFailure(state.settings.escalationSensitivity, { kind: kind })) return false;
  return sendEscalation(kind, why, excerpt);
}

function flushEscalationQueue() {
  if (state.channelStatus !== 'open' || !state.escalationQueue.length) return;
  const pending = state.escalationQueue.splice(0);
  for (let index = 0; index < pending.length; index++) {
    if (!sendJson(pending[index])) {
      state.escalationQueue = pending.slice(index).concat(state.escalationQueue);
      if (state.escalationQueue.length > ESCALATION_QUEUE_LIMIT) {
        state.escalationQueue.splice(0, state.escalationQueue.length - ESCALATION_QUEUE_LIMIT);
      }
      break;
    }
  }
}

/** The desktop's browser_settings/ready value is kept locally so reopening the panel uses it. */
function acceptEscalationSensitivity(value) {
  const sensitivity = sanitizeEscalationSensitivity(value);
  if (state.settings.escalationSensitivity === sensitivity) return;
  state.settings = Object.assign({}, state.settings, { escalationSensitivity: sensitivity });
  void persistEscalationSensitivity(chrome.storage.local, STORAGE.settings, sensitivity).catch(function () {});
}

/** The small "让 Coo 看看" button: the explicit operator trigger, allowed at sensitivity 0. */
function requestOperatorEscalation() {
  const excerpt = lastAssistantExcerpt();
  if (!excerpt) {
    showToast('还没有 Coo 的回复可以带过去。');
    return;
  }
  const sent = maybeEscalateFailure('user_asked', 'the operator asked you to look at this', excerpt);
  if (sent) {
    showToast('已经请 Coo 看看这段。');
    return;
  }
  showToast(state.channelStatus === 'open' ? '刚刚已经叫过 Coo 了。' : '本地通道还没连上，连上后会叫 Coo。', 'error');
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
      // Wire features and field lists this build can honour; this is not the app version.
      capabilities: EXTENSION_CAPABILITIES,
      // The desktop's channel requires this token from its settings; it is never logged.
      token: state.settings.channelToken || '',
      client: {
        name: 'coopanion-browser-extension',
        version: chrome.runtime.getManifest().version || Config.VERSION,
        role: 'panel'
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
    if (state.act) abortAct();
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
    if (typeof message.escalationSensitivity === 'number' && Number.isFinite(message.escalationSensitivity)) {
      acceptEscalationSensitivity(message.escalationSensitivity);
    }
    state.channelAuthFailed = false;
    state.channelTokenInUse = state.settings.channelToken || '';
    state.reconnectAttempt = 0;
    setChannelStatus('open', '');
    startHeartbeat();
    flushQueuedAsk();
    flushChatLogQueue();
    flushEscalationQueue();
    if (state.openDrawerId === 'skills') requestSkillsList();
    return;
  }

  if (message.type === 'pong') return;

  if (message.type === 'browser_settings') {
    if (typeof message.escalationSensitivity === 'number' && Number.isFinite(message.escalationSensitivity)) {
      acceptEscalationSensitivity(message.escalationSensitivity);
    }
    return;
  }

  if (message.type === 'notice') {
    if (message.text) showToast(String(message.text));
    return;
  }

  if (message.type === 'act') {
    void handleAct(message);
    return;
  }

  if (message.type === 'act_confirm_result') {
    const act = state.act;
    if (!act || String(message.id) !== act.id || !act.confirm) return;
    const action = message.action;
    act.confirm(action === 'continue' || action === 'skip' ? action : 'stop');
    return;
  }

  if (message.type === 'act_cancel') {
    const act = state.act;
    if (!act || String(message.id) !== act.id) return;
    act.cancelled = true;
    abortAct();
    return;
  }

  if (message.type === 'distill_result') {
    handleDistillResult(message);
    return;
  }

  if (message.type === 'skills_result') {
    handleSkillsResult(message);
    return;
  }

  if (message.type === 'skill_detail_result') {
    handleSkillDetailResult(message);
    return;
  }

  if (message.type === 'skill_save_result') {
    handleSkillSaveResult(message);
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
  const chat = currentSessionHasContent() || !!state.act || !!state.backgroundAct;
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

/** The page wait a step may carry; the desktop validates it, this only keeps the shape safe. */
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

function describeActStep(step) {
  if (!step || typeof step !== 'object') return '未知步骤';
  if (step.type === 'click') return step.selector ? '点击 ' + step.selector : '点击「' + truncate(step.text || '', 40) + '」';
  if (step.type === 'type') return '在 ' + step.selector + ' 输入 ' + String(step.text || '').length + ' 个字符' + (step.submit ? '并提交' : '');
  if (step.type === 'scroll') return '滚动 ' + (Number(step.dy) || 0) + 'px';
  if (step.type === 'wait') return '等待 ' + (Number(step.ms) || 0) + 'ms';
  if (step.type === 'back') return '后退';
  if (step.type === 'forward') return '前进';
  if (step.type === 'confirm') return step.question ? '确认：' + truncate(step.question, 40) : '等待确认';
  return '未知步骤';
}

function beginActionLog(steps) {
  const log = dom.actionLog;
  log.dataset.source = 'panel';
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

/** The action bar for an act the background is running while this panel is open. */
function renderBackgroundAct() {
  if (state.act) return;
  const log = dom.actionLog;
  if (!state.backgroundAct) {
    if (log.dataset.source === 'background') {
      delete log.dataset.source;
      log.replaceChildren();
      log.classList.add('hidden');
    }
    return;
  }
  log.dataset.source = 'background';
  log.replaceChildren();
  log.appendChild(create('div', 'action-log-title', 'Coo 正在操作网页'));
  const row = create('div', 'action-log-row running');
  row.appendChild(create('span', 'action-log-idx', '…'));
  row.appendChild(create('span', 'action-log-text', '等待页面回应'));
  log.appendChild(row);
  log.classList.remove('hidden');
}

/** Ends a running chain from outside its loop: the next check sees the flag and no step is sent. */
function abortAct() {
  const act = state.act;
  if (!act) return;
  act.aborted = true;
  if (act.confirm) act.confirm('stop');
  if (act.waitAbort) act.waitAbort();
}

/** The desktop's configured confirmation wait, clamped to 60–180 s; the default when the act does not say. */
function actConfirmTimeoutMs(value) {
  const ms = typeof value === 'number' && Number.isFinite(value) ? value : ACT_CONFIRM_TIMEOUT_DEFAULT_MS;
  return Math.min(180000, Math.max(60000, Math.round(ms)));
}

/** Asks the desktop to confirm one step; resolves 'continue', 'skip' or 'stop'. */
function requestActConfirm(act, index, question, note, step) {
  return new Promise(function (resolve) {
    let timer = 0;
    const done = function (action) {
      if (act.confirm !== done) return;
      act.confirm = null;
      clearTimeout(timer);
      resolve(action);
    };
    timer = setTimeout(function () {
      maybeEscalateFailure(
        'failed',
        '等待确认超时：' + truncate(question, 80),
        step ? stepExcerpt(step) : lastAssistantExcerpt()
      );
      done('stop');
    }, act.confirmMs);
    act.confirm = done;
    if (!sendJson({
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

/** One step through the service worker to the page; a guarded step comes back with `needConfirm`. */
async function runActStepInPage(step, confirmed, fingerprint, resolve) {
  let result;
  try {
    result = await chrome.runtime.sendMessage({
      type: 'coopanion:run-act-step',
      step: step,
      confirmed: confirmed === true,
      fingerprint: fingerprint && typeof fingerprint === 'object' ? fingerprint : null,
      resolve: resolve === 'text-first' ? 'text-first' : 'selector-first'
    });
  } catch (err) {
    result = { ok: false, note: err && err.message ? err.message : String(err) };
  }
  if (!result || typeof result !== 'object' || typeof result.ok !== 'boolean') {
    result = { ok: false, note: '页面没有回应。' };
  }
  return result;
}

/** Asks the page whether a `safe_with_verify` retry condition already holds; no waiting. */
async function checkRetryVerifyInPage(retryVerify) {
  try {
    const result = await chrome.runtime.sendMessage({
      type: 'coopanion:check-act-expect',
      expect: { selector: retryVerify.selector, state: retryVerify.state }
    });
    return result && typeof result === 'object' ? result : { ok: false };
  } catch (err) {
    return { ok: false };
  }
}

/** Asks the page to apply the act's origin guard and login/payment rules before the first step. */
async function checkActGuard(guard) {
  let result;
  const message = { type: 'coopanion:check-act-guard' };
  if (guard !== undefined) message.guard = guard;
  try {
    result = await chrome.runtime.sendMessage(message);
  } catch (err) {
    result = null;
  }
  return result && typeof result === 'object' ? result : { ok: false, code: 'guard_unavailable' };
}

function actGuardNote(code, check) {
  if (code === 'origin_refused') return '这个技能录制的站点和当前站点不同，已拒绝回放。';
  if (code === 'origin_mismatch') return '这个技能录制的站点和当前站点不同，需要确认。';
  if (code === 'unsafe_page') return check && check.rule === 'payment' ? '当前页面是支付页，不能回放。' : '当前页面是登录页，不能回放。';
  if (code === 'act_disabled') return '扩展里没有开启「允许 Coo 操作网页」。';
  return '没能确认当前页面是否安全，回放没有开始。';
}

/**
 * Waits in the page for an expect, suspending the desktop's act budget for as long as it waits.
 * Resolves `{aborted:true}` at once when the act is stopped.
 */
async function waitForActExpect(act, expect) {
  if (act.aborted) return { aborted: true };
  let abortResolve = null;
  const onAbort = function () { abortResolve({ aborted: true }); };
  const abortPromise = new Promise(function (resolve) { abortResolve = resolve; });
  act.waitAbort = onAbort;
  sendJson({ type: 'act_wait', id: act.id });
  // The content script owns the expect timeout; this watchdog only covers a page that stopped answering.
  const timeoutMs = typeof expect.timeoutMs === 'number' ? expect.timeoutMs : 2500;
  const watchdog = new Promise(function (resolve) {
    setTimeout(function () { resolve({ ok: false, note: '页面没有回应。' }); }, timeoutMs + 2000);
  });
  try {
    const waiting = chrome.runtime.sendMessage({ type: 'coopanion:wait-act-expect', expect: expect })
      .then(function (result) {
        return result && typeof result === 'object' ? result : { ok: false, note: '页面没有回应。' };
      })
      .catch(function (err) {
        return { ok: false, note: err && err.message ? err.message : String(err) };
      });
    return await Promise.race([waiting, abortPromise, watchdog]);
  } finally {
    if (act.waitAbort === onAbort) act.waitAbort = null;
    sendJson({ type: 'act_wait_done', id: act.id });
  }
}

/** A wait in 100 ms slices, so a stop between slices ends it at once. */
async function runActWait(act, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (act.aborted) return { ok: false, note: '已停止' };
    await new Promise(function (resolve) {
      setTimeout(resolve, Math.min(100, end - Date.now()));
    });
  }
  return act.aborted ? { ok: false, note: '已停止' } : { ok: true, note: '等待 ' + ms + 'ms' };
}

/** Marks every step from `from` on as not run; the chain is ending. */
function markActStepsSkipped(steps, rows, results, from, note) {
  for (let rest = from; rest < steps.length; rest++) {
    results.push({ index: rest, ok: false, note: note });
    setActionRow(rows[rest], 'skip', note);
  }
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
  const rawGuard = message.guard;
  let guard = null;
  if (rawGuard !== undefined && rawGuard !== null) {
    if (typeof rawGuard !== 'object' || Array.isArray(rawGuard)
      || typeof rawGuard.origin !== 'string' || !rawGuard.origin.trim()
      || (rawGuard.mismatch !== 'confirm' && rawGuard.mismatch !== 'refuse')) {
      const note = '守卫参数不合法，一步都没跑';
      const target = stepExcerpt(steps.find(Boolean));
      maybeEscalateFailure('failed', '守卫拒绝：guard_unavailable（' + note + '）' + (target ? '：' + target : ''), target);
      markActStepsSkipped(steps, rows, results, 0, note);
      finishActionLog(false);
      sendJson({ type: 'act_result', id: id, ok: false, code: 'guard_unavailable', note: note, steps: [] });
      return;
    }
    guard = { origin: rawGuard.origin.trim(), mismatch: rawGuard.mismatch };
  }
  const act = { id: id, aborted: false, cancelled: false, confirm: null, waitAbort: null, confirmMs: actConfirmTimeoutMs(message.confirmMs) };
  state.act = act;
  // 桌宠发来的 act 也可能在等 expect，停止按钮得从这一刻起就露出来。
  renderView();
  setComposerBusy(Boolean(state.request));
  const start = actStartIndex(message.fromStep, steps.length);
  for (let prior = 0; prior < start; prior++) {
    setActionRow(rows[prior], 'skip', '从第 ' + (start + 1) + ' 步继续，未重放');
  }
  let stopped = false;
  let failureCode = '';
  // A confirm step's "continue" is consent for the step right after it, so that step runs without a second ask.
  let approvedNext = false;
  try {
    const guardCheck = await checkActGuard(guard);
    if (act.aborted) {
      finishActionLog(false);
      sendJson({ type: 'act_result', id: id, ok: false, code: act.cancelled ? 'cancelled' : 'stopped', steps: [] });
      return;
    }
    if (guardCheck.code === 'origin_mismatch') {
      const recorded = guard && guard.origin ? guard.origin : '原来的站点';
      const current = typeof guardCheck.origin === 'string' && guardCheck.origin ? guardCheck.origin : '当前页面';
      setActionRow(rows[start], 'running', '等待确认跨站点回放…');
      const action = await requestActConfirm(act, start, '这个技能是在 ' + recorded + ' 录的，现在在 ' + current + ' 上，要继续吗？', '换站点回放', steps[start]);
      if (act.aborted || action !== 'continue') {
        setActionRow(rows[start], 'bad', '已停止');
        markActStepsSkipped(steps, rows, results, start + 1, '已停止，未执行');
        finishActionLog(false);
        sendJson({ type: 'act_result', id: id, ok: false, code: act.cancelled ? 'cancelled' : 'stopped', steps: [] });
        return;
      }
    } else if (guardCheck.ok !== true) {
      const code = typeof guardCheck.code === 'string' && guardCheck.code ? guardCheck.code : 'guard_unavailable';
      const note = actGuardNote(code, guardCheck);
      const target = stepExcerpt(steps[start]);
      maybeEscalateFailure('failed', '守卫拒绝：' + code + (target ? '：' + target : '') + '（' + note + '）', target);
      setActionRow(rows[start], 'bad', note);
      markActStepsSkipped(steps, rows, results, start + 1, note);
      finishActionLog(false);
      sendJson({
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
        markActStepsSkipped(steps, rows, results, index, '已停止，未执行');
        stopped = true;
        break;
      }
      const approved = approvedNext;
      approvedNext = false;
      const step = steps[index];
      if (!step) {
        results.push({ index: index, ok: false, note: '步骤格式不正确' });
        setActionRow(rows[index], 'bad', '步骤格式不正确');
        markActStepsSkipped(steps, rows, results, index + 1, '前面的步骤失败，未执行');
        break;
      }
      if (step.type === 'confirm') {
        setActionRow(rows[index], 'running', '等待确认…');
        const action = await requestActConfirm(act, index, step.question, step.note, step);
        if (act.aborted || action === 'stop') {
          results.push({ index: index, ok: false, note: '已停止' });
          setActionRow(rows[index], 'bad', '已停止');
          markActStepsSkipped(steps, rows, results, index + 1, '已停止，未执行');
          stopped = true;
          break;
        }
        if (action === 'skip') {
          results.push({ index: index, ok: true, note: '已跳过下一步' });
          setActionRow(rows[index], 'ok', '已跳过下一步');
          if (index + 1 < steps.length) {
            results.push({ index: index + 1, ok: false, note: '已按确认跳过' });
            setActionRow(rows[index + 1], 'skip', '已按确认跳过');
            index++;
          }
          continue;
        }
        results.push({ index: index, ok: true, note: '继续' });
        setActionRow(rows[index], 'ok', '继续');
        approvedNext = true;
        continue;
      }
      setActionRow(rows[index], 'running', '执行中…');
      const outcome = await runStepWithRetry(step, {
        aborted: () => act.aborted,
        pause: (ms) => runActWait(act, ms),
        run: async (attempt, resolveMode) => {
          if (step.type === 'wait') return runActWait(act, step.ms);
          let result = await runActStepInPage(step, attempt === 0 ? approved : false, undefined, resolveMode);
          if (!act.aborted && result.needConfirm === true && result.confirm && typeof result.confirm === 'object') {
            setActionRow(rows[index], 'running', '等待确认…');
            const action = await requestActConfirm(act, index, result.confirm.question, result.confirm.note, step);
            if (act.aborted || action === 'stop') return { stopped: true };
            if (action === 'skip') return { skipped: true };
            result = await runActStepInPage(step, true, result.fingerprint, resolveMode);
          }
          return result;
        },
        waitExpect: (expect) => waitForActExpect(act, expect),
        verifyRetry: (retryVerify) => checkRetryVerifyInPage(retryVerify)
      });
      if (outcome.stopped) {
        results.push({ index: index, ok: false, note: '已停止' });
        setActionRow(rows[index], 'bad', '已停止');
        markActStepsSkipped(steps, rows, results, index + 1, '已停止，未执行');
        stopped = true;
        break;
      }
      if (outcome.skipped) {
        results.push({ index: index, ok: false, note: '已按确认跳过' });
        setActionRow(rows[index], 'skip', '已按确认跳过');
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
      setActionRow(rows[index], outcome.ok ? 'ok' : 'bad', note);
      if (act.aborted) {
        markActStepsSkipped(steps, rows, results, index + 1, '已停止，未执行');
        stopped = true;
        break;
      }
      if (outcome.ok && outcome.retried) {
        maybeEscalateFailure('recovered', stepFailureWhy('recovered', index, step, outcome), stepExcerpt(step));
      }
      if (!outcome.ok) {
        maybeEscalateFailure('failed', stepFailureWhy('failed', index, step, outcome), stepExcerpt(step));
        failureCode = outcome.code || '';
        markActStepsSkipped(steps, rows, results, index + 1, '前面的步骤失败，未执行');
        break;
      }
      // A click, submit, back or forward may navigate; give the next step a moment to see the new page.
      if (step.type === 'back' || step.type === 'forward' || step.type === 'click' || (step.type === 'type' && step.submit)) {
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
    }
  } finally {
    if (state.act === act) state.act = null;
    dom.stopButton.textContent = '停止';
    renderBackgroundAct();
    renderView();
    setComposerBusy(Boolean(state.request));
  }
  if (stopped) {
    finishActionLog(false);
    sendJson({ type: 'act_result', id: id, ok: false, code: act.cancelled ? 'cancelled' : 'stopped', steps: results });
    return;
  }
  const ok = results.length === steps.length - start && results.every((step) => step.ok);
  finishActionLog(ok);
  sendJson({ type: 'act_result', id: id, ok: ok, ...(ok || !failureCode ? {} : { code: failureCode }), steps: results });
}

/* ------------------------------------------------------------------ */
/* Recording                                                           */
/* ------------------------------------------------------------------ */

function describeRecordedEvent(event) {
  if (!event || typeof event !== 'object') return '未知事件';
  if (event.kind === 'navigate') return '跳转：' + String(event.url || '');
  const names = { click: '点击', input: '输入', submit: '提交' };
  const kind = names[event.kind] || String(event.kind || '事件');
  const where = event.selector || event.text || '';
  return kind + '：' + where + (event.weak ? '（弱选择器）' : '');
}

/** Why the recorder ended on its own, or '' for a manual stop. */
function recordingNoteText(reason) {
  if (reason === 'tab-hidden') return '切到别的标签页，录制已自动停止';
  if (reason === 'origin') return '页面换了站点，录制已自动停止';
  if (reason === 'page-left') return '页面跳走了，录制已自动停止';
  return '';
}

function renderRecording() {
  const r = state.recording;
  const showDraft = !r.active && !!(r.draft && r.draft.events.length);
  dom.recordingDot.classList.toggle('hidden', !r.active);
  dom.recordingToggle.textContent = r.active ? '停止录制' : '开始录制';
  dom.recordingToggle.classList.toggle('hidden', showDraft);
  dom.recordingStatus.textContent = r.active ? '正在录制 · 已记 ' + r.count + ' 步' : '开始录制一段网页操作。';
  dom.recordingBar.classList.toggle('hidden', showDraft);
  dom.recordingPanel.classList.toggle('hidden', !showDraft);
  const pending = showDraft && r.pendingExisting ? r.pendingExisting : null;
  if (dom.recordingDistillChoice) {
    dom.recordingDistillChoice.classList.toggle('hidden', !pending);
    if (pending) {
      dom.recordingDistillChoiceText.textContent = '已经有一个同站点的技能「' + pending.name + '」（' + pending.id + '）。要更新它，还是另存为新技能？';
    }
  }
  const note = showDraft ? recordingNoteText(r.reason) : '';
  dom.recordingNote.textContent = note;
  dom.recordingNote.classList.toggle('hidden', !note);
  if (!showDraft) {
    dom.recordingList.replaceChildren();
    return;
  }
  dom.recordingList.replaceChildren();
  r.draft.events.forEach(function (event, index) {
    const row = create('li', 'recording-row');
    row.appendChild(create('span', 'recording-idx', '#' + (index + 1)));
    row.appendChild(create('span', 'recording-text', describeRecordedEvent(event)));
    const remove = create('button', 'text-danger recording-delete', '删除');
    remove.type = 'button';
    remove.addEventListener('click', function () {
      if (!state.recording.draft) return;
      state.recording.draft.events.splice(index, 1);
      state.recording.count = state.recording.draft.events.length;
      if (!state.recording.draft.events.length) state.recording.draft = null;
      renderRecording();
    });
    row.appendChild(remove);
    dom.recordingList.appendChild(row);
  });
}

function stopRecordingPoll() {
  if (state.recording.pollTimer) clearInterval(state.recording.pollTimer);
  state.recording.pollTimer = 0;
}

function startRecordingPoll() {
  stopRecordingPoll();
  state.recording.pollTimer = setInterval(function () {
    void pollRecording();
  }, 2000);
}

async function pollRecording() {
  if (!state.recording.active) return;
  let result;
  try {
    result = await chrome.runtime.sendMessage({ type: 'coopanion:record-state' });
  } catch (err) {
    result = null;
  }
  // The user may have stopped while this poll was in flight; then its state is already collected.
  if (!state.recording.active) return;
  if (!result || result.recording !== true) {
    await stopRecording(true);
    return;
  }
  state.recording.count = Number(result.count) || 0;
  if (typeof result.origin === 'string' && result.origin) state.recording.origin = result.origin;
  renderRecording();
}

async function startRecording() {
  if (state.recording.active) return;
  let result;
  try {
    result = await chrome.runtime.sendMessage({ type: 'coopanion:record-start' });
  } catch (err) {
    result = { ok: false, error: err && err.message ? err.message : String(err) };
  }
  if (!result || result.ok !== true) {
    showToast((result && result.error) || '无法开始录制，换一个普通网页试试。', 'error');
    return;
  }
  state.recording.active = true;
  state.recording.count = Number(result.count) || 0;
  state.recording.origin = String(result.origin || '');
  state.recording.url = String(result.url || '');
  state.recording.title = String(result.title || '');
  state.recording.reason = '';
  state.recording.events = [];
  state.recording.draft = null;
  state.recording.draftId = '';
  state.recording.pendingExisting = null;
  startRecordingPoll();
  renderRecording();
  showToast('开始录制。');
}

async function stopRecording(auto) {
  if (!state.recording.active && !auto) return;
  state.recording.active = false;
  stopRecordingPoll();
  let result;
  try {
    result = await chrome.runtime.sendMessage({ type: 'coopanion:record-stop' });
  } catch (err) {
    result = { ok: false, error: err && err.message ? err.message : String(err) };
  }
  const events = result && Array.isArray(result.events) ? result.events : [];
  state.recording.events = events;
  state.recording.count = events.length;
  if (result && typeof result.origin === 'string' && result.origin) state.recording.origin = result.origin;
  if (result && typeof result.url === 'string' && result.url) state.recording.url = result.url;
  if (result && typeof result.title === 'string') state.recording.title = result.title;
  state.recording.reason = result && typeof result.reason === 'string' ? result.reason : '';
  state.recording.draftId = '';
  state.recording.pendingExisting = null;
  state.recording.draft = events.length
    ? { events: events, url: state.recording.url, title: state.recording.title, origin: state.recording.origin }
    : null;
  renderRecording();
  if (result && result.ok === false && result.error) {
    maybeEscalateFailure('failed', '录制没有完成：' + String(result.error).slice(0, 200), lastAssistantExcerpt());
    showToast(String(result.error), 'error');
  } else if (events.length) {
    showToast(auto ? '录制已停止。' : '录制停止，共 ' + events.length + ' 步。');
  } else {
    showToast(auto ? '录制已停止：页面已经离开，没有留下步骤。' : '录制停止，没有记录到步骤。', auto ? 'error' : '');
  }
}

function saveRecordingDraft() {
  const draft = state.recording.draft;
  if (!draft || !draft.events.length) {
    showToast('没有可保存的步骤。');
    return;
  }
  const id = 'draft_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  const sent = sendJson({
    type: 'record_result',
    id: id,
    events: draft.events,
    url: draft.url,
    title: draft.title,
    origin: draft.origin
  });
  if (!sent) {
    maybeEscalateFailure('failed', '草稿没有发送：本地通道没有连上', lastAssistantExcerpt());
    showToast('本地通道没有连上，草稿没有发送。', 'error');
    return;
  }
  state.recording.draft = null;
  state.recording.draftId = '';
  state.recording.pendingExisting = null;
  state.recording.events = [];
  state.recording.count = 0;
  renderRecording();
  showToast('草稿已发送到桌面端。');
}

/** Save the current draft and ask the desktop to turn it into a validated skill. */
function distillRecordingDraft(choice) {
  const draft = state.recording.draft;
  if (!draft || !draft.events.length) {
    showToast('没有可整理的步骤。');
    return;
  }
  if (!state.recording.draftId) {
    state.recording.draftId = 'draft_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }
  const id = state.recording.draftId;
  const sent = sendJson({
    type: 'record_result',
    id: id,
    events: draft.events,
    url: draft.url,
    title: draft.title,
    origin: draft.origin
  });
  if (!sent) {
    maybeEscalateFailure('failed', '草稿没有发送：本地通道没有连上', lastAssistantExcerpt());
    showToast('本地通道没有连上，草稿没有发送。', 'error');
    return;
  }
  const request = { type: 'distill_draft', id: id };
  if (choice && typeof choice === 'object') {
    if (typeof choice.updateSkillId === 'string' && choice.updateSkillId) request.updateSkillId = choice.updateSkillId;
    if (choice.saveNew === true) request.saveNew = true;
  }
  if (!sendJson(request)) {
    maybeEscalateFailure('failed', '技能整理请求没有发送：本地通道没有连上', lastAssistantExcerpt());
    showToast('本地通道没有连上，技能没有开始整理。', 'error');
    return;
  }
  state.recording.pendingExisting = null;
  renderRecording();
  showToast(choice && choice.updateSkillId ? '正在把草稿更新到已有技能…' : '正在把草稿整理成技能…');
}

/** The desktop's answer to a draft distillation: keep the draft on failure, clear it on success. */
function handleDistillResult(message) {
  const id = typeof message.id === 'string' ? message.id : '';
  const matches = !!id && state.recording.draftId === id;
  if (message.ok === true) {
    const name = typeof message.name === 'string' && message.name ? '「' + message.name + '」' : '';
    const skillId = typeof message.skillId === 'string' && message.skillId ? '：' + message.skillId : '';
    showToast('技能' + name + (message.updated ? '已更新' : '已保存') + skillId + '。');
    if (matches) {
      state.recording.draft = null;
      state.recording.draftId = '';
      state.recording.pendingExisting = null;
      state.recording.events = [];
      state.recording.count = 0;
      renderRecording();
    }
    if (state.skills.loaded || state.openDrawerId === 'skills') requestSkillsList();
    return;
  }
  const existing = message.existing && typeof message.existing === 'object'
    && typeof message.existing.id === 'string' && message.existing.id ? message.existing : null;
  if (existing && matches) {
    state.recording.pendingExisting = { id: existing.id, name: String(existing.name || existing.id) };
    renderRecording();
    showToast('这个站点已经有一个技能，请选择更新它还是另存为新技能。');
    return;
  }
  const problems = Array.isArray(message.problems) ? message.problems : [];
  const first = problems[0] && typeof problems[0].message === 'string' ? problems[0].message : '';
  maybeEscalateFailure('failed', '草稿没能存成技能：' + (first || '未知问题'), lastAssistantExcerpt());
  showToast(first ? '没能存成技能：' + first : '没能存成技能，草稿还在。', 'error');
}

function discardRecordingDraft() {
  state.recording.draft = null;
  state.recording.draftId = '';
  state.recording.pendingExisting = null;
  state.recording.events = [];
  state.recording.count = 0;
  renderRecording();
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
  logChatMessage(userMessage);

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
    logChatMessage(assistant);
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
  const act = state.act;
  if (act) {
    act.cancelled = true;
    abortAct();
    if (state.channelStatus === 'open') sendJson({ type: 'cancel', id: act.id });
  }
  if (!act && state.backgroundAct) {
    dom.stopButton.textContent = '正在停止…';
    try {
      const stopping = chrome.runtime.sendMessage({ type: 'coopanion:stop-act' });
      if (stopping && typeof stopping.catch === 'function') stopping.catch(function () {});
    } catch (err) {
      // The service worker is restarting; the next state message resets the button.
    }
    if (!state.request) return;
  }
  if (!state.request) {
    if (act) dom.stopButton.textContent = '正在停止…';
    return;
  }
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
  dom.stopButton.classList.toggle('hidden', !busy && !state.act && !state.backgroundAct);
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
    if (message && message.type === 'coopanion:background-act') {
      applyBackgroundAct(message.active === true ? String(message.id || '') : '');
      return;
    }
    if (!message || message.type !== 'coopanion:pending-available') return;
    state.pendingAvailable = true;
    if (state.session) void consumePending();
  });
}

/** Shows or clears the action bar for an act the background service worker is running. */
function applyBackgroundAct(id) {
  const next = id ? String(id) : '';
  if (state.backgroundAct === next) return;
  state.backgroundAct = next;
  if (!next && !state.act && !state.request) dom.stopButton.textContent = '停止';
  renderBackgroundAct();
  renderView();
  setComposerBusy(Boolean(state.request));
}

function syncBackgroundAct() {
  try {
    const query = chrome.runtime.sendMessage({ type: 'coopanion:get-background-act' });
    if (query && typeof query.then === 'function') {
      query.then(function (result) {
        if (result && result.ok && result.id) applyBackgroundAct(result.id);
      }).catch(function () {});
    }
  } catch (err) {
    // The service worker is not answering yet.
  }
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
/* Skills view (experimental)                                          */
/* ------------------------------------------------------------------ */

function formatDateTime(value) {
  if (!value) return '';
  try {
    return new Date(value).toLocaleString('zh-CN', { hour12: false });
  } catch (err) {
    return String(value);
  }
}

function requestSkillsList() {
  if (state.channelStatus !== 'open') return;
  sendJson({ type: 'skills_list' });
}

function lastRunSummary(entry) {
  if (!entry || !entry.lastRun) return '还没回放';
  if (entry.lastRun.ok) return '上次成功';
  const step = entry.lastRun.step ? ' 第 ' + entry.lastRun.step + ' 步' : '';
  const code = entry.lastRun.code ? '（' + entry.lastRun.code + '）' : '';
  return '上次失败' + step + code;
}

function handleSkillsResult(message) {
  state.skills.loaded = true;
  state.skills.list = Array.isArray(message.skills) ? message.skills : [];
  state.skills.problems = Array.isArray(message.problems) ? message.problems : [];
  renderSkillsList();
}

function renderSkillsList() {
  if (!dom.skillsList) return;
  dom.skillsList.replaceChildren();
  const title = create('div', 'skills-list-head');
  title.appendChild(create('span', 'skills-list-count', state.skills.list.length ? '共 ' + state.skills.list.length + ' 个技能' : ''));
  const refresh = create('button', 'text-button', '刷新');
  refresh.type = 'button';
  refresh.addEventListener('click', () => requestSkillsList());
  title.appendChild(refresh);
  dom.skillsList.appendChild(title);
  if (!state.skills.loaded) {
    dom.skillsList.appendChild(create('div', 'skills-empty', '正在读取技能…'));
    return;
  }
  if (!state.skills.list.length) {
    dom.skillsList.appendChild(create('div', 'skills-empty', '还没有技能。录制一段网页操作，点「存为技能」就会出现在这里。'));
  }
  for (const entry of state.skills.list) {
    const item = create('button', 'skill-list-item' + (entry.id === state.skills.selectedId ? ' current' : ''));
    item.type = 'button';
    item.dataset.skillId = entry.id;
    const main = create('div', 'skill-list-main');
    const nameRow = create('div', 'skill-list-name');
    nameRow.appendChild(create('span', '', entry.name || entry.id));
    if (entry.stale === true) nameRow.appendChild(create('span', 'skill-stale-mark', '该重录'));
    main.appendChild(nameRow);
    main.appendChild(create('div', 'skill-list-meta', entry.origin || ''));
    main.appendChild(create('div', 'skill-list-meta',
      lastRunSummary(entry) + ' · 更新于 ' + formatDateTime(entry.updatedAt) + (entry.revision ? ' · 第 ' + entry.revision + ' 版' : '')));
    item.appendChild(main);
    item.addEventListener('click', () => selectSkill(entry.id));
    dom.skillsList.appendChild(item);
  }
  for (const problem of state.skills.problems) {
    dom.skillsList.appendChild(create('div', 'skill-list-problem', (problem.path || '') + ' · ' + problem.code + (problem.message ? ' · ' + problem.message : '')));
  }
}

function selectSkill(id) {
  state.skills.selectedId = id;
  state.skills.detail = null;
  state.skills.detailError = '';
  renderSkillsList();
  renderSkillDetail();
  if (!sendJson({ type: 'skill_get', id: id })) {
    state.skills.detailError = '本地通道没有连上，读不到这个技能。';
    renderSkillDetail();
  }
}

function handleSkillDetailResult(message) {
  const id = typeof message.id === 'string' ? message.id : '';
  if (!id || id !== state.skills.selectedId) return;
  if (message.ok === true && message.skill && typeof message.skill === 'object') {
    state.skills.detail = {
      skill: message.skill,
      runs: Array.isArray(message.runs) ? message.runs : []
    };
    state.skills.detailError = '';
  } else {
    state.skills.detail = null;
    const problems = Array.isArray(message.problems) ? message.problems : [];
    state.skills.detailError = problems.length
      ? problems.map((problem) => '[' + (problem.code || 'error') + '] ' + (problem.message || '')).join('\n')
      : '读不到这个技能。';
  }
  renderSkillDetail();
}

function makeSkillField(labelText, input) {
  const wrap = create('label', 'skill-field');
  wrap.appendChild(create('span', 'skill-field-label', labelText));
  wrap.appendChild(input);
  return wrap;
}

function textInput(value, placeholder) {
  const input = create('input', 'input skill-input');
  input.type = 'text';
  input.value = value == null ? '' : String(value);
  if (placeholder) input.placeholder = placeholder;
  return input;
}

function addSkillInputRow(container, input) {
  const row = create('div', 'skill-input-row');
  const key = textInput(input && input.key, 'key，例如 tag');
  key.dataset.inputField = 'key';
  const label = textInput(input && input.label, '显示名称，例如 版本号');
  label.dataset.inputField = 'label';
  const example = textInput(input && input.example, '示例（可选）');
  example.dataset.inputField = 'example';
  row.appendChild(key);
  row.appendChild(label);
  row.appendChild(example);
  const remove = create('button', 'text-danger', '删除');
  remove.type = 'button';
  remove.dataset.skillAction = 'remove-input';
  row.appendChild(remove);
  container.appendChild(row);
}

function makeExpectField(node, labelText, control) {
  const wrap = create('label', 'skill-field skill-expect-field');
  wrap.appendChild(create('span', 'skill-field-label', labelText));
  wrap.appendChild(control);
  node.appendChild(wrap);
}

function renderSkillDetail() {
  if (!dom.skillDetail) return;
  dom.skillDetail.replaceChildren();
  if (!state.skills.selectedId) {
    dom.skillDetail.appendChild(create('div', 'skills-empty', '从左边选一个技能，查看步骤、修改并保存。'));
    return;
  }
  if (state.skills.detailError) {
    dom.skillDetail.appendChild(create('div', 'skill-form-error', state.skills.detailError));
    return;
  }
  if (!state.skills.detail) {
    dom.skillDetail.appendChild(create('div', 'skills-empty', '正在读取技能…'));
    return;
  }
  const skill = state.skills.detail.skill;
  const runs = state.skills.detail.runs || [];
  const head = create('div', 'skill-detail-head');
  head.appendChild(create('div', 'skill-detail-title', skill.name || skill.id));
  head.appendChild(create('div', 'skill-list-meta',
    skill.id + ' · ' + (skill.origin || '') + ' · 第 ' + (skill.revision || 1) + ' 版 · 更新于 ' + formatDateTime(skill.updatedAt)));
  dom.skillDetail.appendChild(head);

  const form = create('div', 'skill-form');
  const name = textInput(skill.name);
  name.dataset.skillField = 'name';
  form.appendChild(makeSkillField('名称', name));
  const description = create('textarea', 'input textarea skill-input');
  description.rows = 2;
  description.value = skill.description || '';
  description.dataset.skillField = 'description';
  form.appendChild(makeSkillField('说明', description));

  const inputsHead = create('div', 'skill-section-head');
  inputsHead.appendChild(create('span', '', '输入（inputs）'));
  const addInput = create('button', 'text-button', '添加输入');
  addInput.type = 'button';
  addInput.dataset.skillAction = 'add-input';
  inputsHead.appendChild(addInput);
  form.appendChild(inputsHead);
  const inputsBox = create('div', 'skill-inputs');
  for (const input of skill.inputs || []) addSkillInputRow(inputsBox, input);
  form.appendChild(inputsBox);

  const stepsHead = create('div', 'skill-section-head');
  stepsHead.appendChild(create('span', '', '步骤（按执行顺序）'));
  form.appendChild(stepsHead);
  const stepTable = create('div', 'skill-steps');
  (skill.steps || []).forEach((step, index) => {
    const node = create('div', 'skill-step');
    node.dataset.stepIndex = String(index);
    const title = create('div', 'skill-step-head');
    title.appendChild(create('span', 'skill-step-idx', '#' + (index + 1)));
    title.appendChild(create('span', 'skill-step-type', step.type));
    node.appendChild(title);
    if (step.type === 'confirm') {
      node.appendChild(create('div', 'skill-list-meta', step.question || '确认步骤'));
    } else {
      if ('text' in step || step.type === 'click' || step.type === 'type') {
        const text = textInput(step.text == null ? '' : step.text);
        text.dataset.stepField = 'text';
        node.appendChild(makeSkillField('text', text));
      }
      if (step.type === 'click' || step.type === 'type') {
        const selector = textInput(step.selector == null ? '' : step.selector);
        selector.dataset.stepField = 'selector';
        node.appendChild(makeSkillField('selector', selector));
      }
      if (step.type === 'scroll' || step.type === 'wait') {
        const info = step.type === 'scroll' ? 'dy = ' + step.dy : 'ms = ' + step.ms;
        node.appendChild(create('div', 'skill-list-meta', info));
      }
      const say = textInput(step.say == null ? '' : step.say);
      say.dataset.stepField = 'say';
      node.appendChild(makeSkillField('say', say));
      const retry = create('select', 'input skill-input');
      retry.dataset.stepField = 'retry';
      for (const value of ['safe', 'never', 'safe_with_verify']) {
        const option = create('option', '', value === 'safe' ? 'safe（默认重试一次）' : value === 'never' ? 'never（不重试）' : 'safe_with_verify（确认已生效就不重试）');
        option.value = value;
        retry.appendChild(option);
      }
      retry.value = step.retry === 'never' || step.retry === 'safe_with_verify' ? step.retry : 'safe';
      node.appendChild(makeSkillField('retry', retry));
      const expect = step.expect || {};
      const expectBox = create('div', 'skill-expect');
      const expectSelector = textInput(expect.selector == null ? '' : expect.selector);
      expectSelector.dataset.stepField = 'expect.selector';
      makeExpectField(expectBox, 'expect.selector', expectSelector);
      const expectState = create('select', 'input skill-input');
      expectState.dataset.stepField = 'expect.state';
      for (const value of ['present', 'absent']) {
        const option = create('option', '', value);
        option.value = value;
        expectState.appendChild(option);
      }
      expectState.value = expect.state === 'absent' ? 'absent' : 'present';
      makeExpectField(expectBox, 'expect.state', expectState);
      const expectText = textInput(expect.text == null ? '' : expect.text);
      expectText.dataset.stepField = 'expect.text';
      makeExpectField(expectBox, 'expect.text', expectText);
      const expectCount = textInput(expect.count == null ? '' : expect.count);
      expectCount.dataset.stepField = 'expect.count';
      expectCount.type = 'number';
      expectCount.min = '0';
      makeExpectField(expectBox, 'expect.count', expectCount);
      const expectTimeout = textInput(expect.timeoutMs == null ? 2500 : expect.timeoutMs);
      expectTimeout.dataset.stepField = 'expect.timeoutMs';
      expectTimeout.type = 'number';
      expectTimeout.min = '200';
      expectTimeout.max = '10000';
      makeExpectField(expectBox, 'expect.timeoutMs', expectTimeout);
      node.appendChild(expectBox);
    }
    stepTable.appendChild(node);
  });
  form.appendChild(stepTable);

  const actions = create('div', 'skill-form-actions');
  const save = create('button', 'primary-button', '保存修改');
  save.type = 'button';
  save.dataset.skillAction = 'save';
  if (state.skills.saving) save.disabled = true;
  actions.appendChild(save);
  actions.appendChild(create('span', 'field-help', '保存会用同一套校验；失败时不会写入文件。'));
  form.appendChild(actions);
  const error = create('div', 'skill-form-error hidden');
  form.appendChild(error);
  dom.skillDetail.appendChild(form);

  const runsHead = create('div', 'skill-section-head');
  runsHead.appendChild(create('span', '', '最近的运行（runs.jsonl）'));
  dom.skillDetail.appendChild(runsHead);
  const runsList = create('ul', 'skill-runs');
  if (!runs.length) {
    runsList.appendChild(create('li', 'skills-empty', '还没有回放记录。'));
  }
  for (const run of runs.slice().reverse()) {
    const li = create('li', 'skill-run' + (run.ok ? ' ok' : ' bad'));
    const step = run.failedStep ? ' 第 ' + run.failedStep + ' 步' : '';
    const reason = run.reason || run.code || '';
    li.textContent = formatDateTime(run.at) + ' · ' + (run.ok ? '成功' : '失败') + step
      + (reason ? ' · ' + reason : '')
      + (run.note ? ' · ' + truncate(run.note, 80) : '');
    runsList.appendChild(li);
  }
  dom.skillDetail.appendChild(runsList);
}

function collectSkillEdit() {
  const root = dom.skillDetail;
  const detail = state.skills.detail;
  if (!root || !detail) return null;
  const name = root.querySelector('[data-skill-field="name"]');
  const description = root.querySelector('[data-skill-field="description"]');
  const inputs = Array.from(root.querySelectorAll('.skill-input-row')).map((row) => {
    const key = row.querySelector('[data-input-field="key"]').value.trim();
    const label = row.querySelector('[data-input-field="label"]').value.trim();
    const exampleValue = row.querySelector('[data-input-field="example"]').value;
    const out = { key: key, label: label };
    if (exampleValue !== '') out.example = exampleValue;
    return out;
  }).filter((row) => row.key !== '' || row.label !== '' || row.example !== undefined);
  const steps = Array.from(root.querySelectorAll('.skill-step')).map((node) => {
    const index = Number(node.dataset.stepIndex);
    const original = detail.skill.steps[index] || {};
    const step = JSON.parse(JSON.stringify(original));
    const field = (name) => node.querySelector('[data-step-field="' + name + '"]');
    if (step.type === 'confirm') {
      const say = field('say');
      if (say) {
        if (say.value.trim()) step.say = say.value.trim();
        else delete step.say;
      }
      return step;
    }
    const text = field('text');
    const selector = field('selector');
    if (text) {
      if (text.value !== '' || step.type === 'type') step.text = text.value;
      else delete step.text;
    }
    if (selector) {
      if (selector.value !== '' || step.type === 'type') step.selector = selector.value;
      else delete step.selector;
    }
    const say = field('say');
    if (say) {
      if (say.value.trim()) step.say = say.value.trim();
      else delete step.say;
    }
    const retry = field('retry');
    if (retry) step.retry = retry.value;
    const expectSelector = field('expect.selector');
    if (expectSelector) {
      const expect = {
        selector: expectSelector.value.trim(),
        state: field('expect.state') && field('expect.state').value === 'absent' ? 'absent' : 'present'
      };
      const expectText = field('expect.text');
      if (expectText && expectText.value !== '') expect.text = expectText.value;
      const expectCount = field('expect.count');
      if (expectCount && expectCount.value !== '') expect.count = Number(expectCount.value);
      const expectTimeout = field('expect.timeoutMs');
      if (expectTimeout && expectTimeout.value !== '') expect.timeoutMs = Number(expectTimeout.value);
      step.expect = expect;
    }
    return step;
  });
  return {
    name: name ? name.value : detail.skill.name,
    description: description ? description.value : detail.skill.description,
    inputs: inputs,
    steps: steps
  };
}

function saveSkillDetailForm() {
  const detail = state.skills.detail;
  if (!detail || state.skills.saving) return;
  const edit = collectSkillEdit();
  if (!edit) return;
  if (!sendJson({ type: 'skill_save', id: detail.skill.id, ...edit })) {
    showToast('本地通道没有连上，技能没有保存。', 'error');
    return;
  }
  state.skills.saving = true;
  const save = dom.skillDetail.querySelector('[data-skill-action="save"]');
  if (save) save.disabled = true;
}

function setSkillFormError(text) {
  const error = dom.skillDetail && dom.skillDetail.querySelector('.skill-form-error');
  if (!error) { if (text) showToast(text, 'error'); return; }
  error.textContent = text || '';
  error.classList.toggle('hidden', !text);
}

function handleSkillSaveResult(message) {
  const id = typeof message.id === 'string' ? message.id : '';
  state.skills.saving = false;
  if (message.ok === true && message.skill && typeof message.skill === 'object') {
    if (state.skills.selectedId === id) {
      state.skills.detail = {
        skill: message.skill,
        runs: state.skills.detail ? state.skills.detail.runs : []
      };
      renderSkillDetail();
    }
    requestSkillsList();
    showToast('技能已保存（第 ' + (message.skill.revision || 1) + ' 版）。');
    return;
  }
  const problems = Array.isArray(message.problems) ? message.problems : [];
  const text = problems.length
    ? problems.map((problem) => (problem.step ? '第 ' + problem.step + ' 步 ' : '') + '[' + (problem.code || 'error') + '] ' + (problem.message || '')).join('\n')
    : '技能没有保存。';
  const save = dom.skillDetail && dom.skillDetail.querySelector('[data-skill-action="save"]');
  if (save) save.disabled = false;
  setSkillFormError(text);
  showToast('技能没有保存：' + (problems[0] && problems[0].code ? problems[0].code : '校验失败'), 'error');
}

/* ------------------------------------------------------------------ */
/* Drawers                                                             */
/* ------------------------------------------------------------------ */

function openDrawer(id) {
  closeDrawers();
  state.openDrawerId = id;
  const drawer = id === 'history' ? dom.historyDrawer : id === 'skills' ? dom.skillsDrawer : dom.settingsDrawer;
  drawer.classList.add('open');
  drawer.setAttribute('aria-hidden', 'false');
  dom.scrim.classList.remove('hidden');
  if (id === 'history') renderHistory();
  if (id === 'settings') populateSettingsForm();
  if (id === 'skills') {
    renderSkillsList();
    renderSkillDetail();
    requestSkillsList();
  }
  const close = drawer.querySelector('[data-close-drawer]');
  if (close) close.focus();
}

function closeDrawers() {
  state.openDrawerId = '';
  for (const drawer of [dom.historyDrawer, dom.settingsDrawer, dom.skillsDrawer]) {
    if (!drawer) continue;
    drawer.classList.remove('open');
    drawer.setAttribute('aria-hidden', 'true');
  }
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
    escalationSensitivity: state.settings.escalationSensitivity,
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
  if (dom.skillsButton) dom.skillsButton.addEventListener('click', () => openDrawer('skills'));
  if (dom.skillDetail) {
    dom.skillDetail.addEventListener('click', (event) => {
      const action = event.target && event.target.closest ? event.target.closest('[data-skill-action]') : null;
      if (!action) return;
      const kind = action.getAttribute('data-skill-action');
      if (kind === 'add-input') {
        const box = dom.skillDetail.querySelector('.skill-inputs');
        if (box) addSkillInputRow(box, {});
      } else if (kind === 'remove-input') {
        const row = action.closest('.skill-input-row');
        if (row) row.remove();
      } else if (kind === 'save') {
        saveSkillDetailForm();
      }
    });
  }
  dom.reconnectButton.addEventListener('click', manualReconnect);
  dom.settingsReconnectButton.addEventListener('click', manualReconnect);
  dom.recordingToggle.addEventListener('click', () => {
    if (state.recording.active) void stopRecording(false);
    else void startRecording();
  });
  dom.recordingDistill.addEventListener('click', () => distillRecordingDraft());
  dom.recordingSave.addEventListener('click', saveRecordingDraft);
  dom.recordingDiscard.addEventListener('click', discardRecordingDraft);
  if (dom.recordingUpdateSkill) {
    dom.recordingUpdateSkill.addEventListener('click', () => {
      const existing = state.recording.pendingExisting;
      if (existing && existing.id) distillRecordingDraft({ updateSkillId: existing.id });
    });
  }
  if (dom.recordingSaveNewSkill) {
    dom.recordingSaveNewSkill.addEventListener('click', () => distillRecordingDraft({ saveNew: true }));
  }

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
  if (dom.askCooButton) dom.askCooButton.addEventListener('click', requestOperatorEscalation);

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
    if (state.recording.active) {
      try { void chrome.runtime.sendMessage({ type: 'coopanion:record-stop' }); } catch (err) { /* ignore */ }
    }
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
  // Load the operator's persisted dial before any trigger can decide to escalate.
  state.settings = Object.assign({}, state.settings, {
    escalationSensitivity: await loadEscalationSensitivity(chrome.storage.local, STORAGE.settings)
  });
  let escalationLabel = '';
  try { escalationLabel = chrome.i18n.getMessage('askCooToLook'); } catch (err) { escalationLabel = ''; }
  if (dom.askCooButton) {
    dom.askCooButton.textContent = escalationLabel || '让 Coo 看看';
    dom.askCooButton.title = dom.askCooButton.textContent;
    dom.askCooButton.setAttribute('aria-label', dom.askCooButton.textContent);
  }
  applyTheme();
  renderRecording();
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
  syncBackgroundAct();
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
