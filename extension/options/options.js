import {
  Config,
  STORAGE,
  getSettings,
  saveSettings,
  getSessions,
  saveSessions,
  setActiveSessionId,
  titleForSession
} from '../shared/store.js';
import { EXTENSION_CAPABILITIES } from '../shared/capabilities.js';

const $ = (selector) => document.querySelector(selector);

const dom = {
  versionText: $('#versionText'),
  openPanelButton: $('#openPanelButton'),
  channelUrl: $('#channelUrl'),
  channelStatus: $('#channelStatus'),
  reconnectButton: $('#reconnectButton'),
  settingChannelToken: $('#settingChannelToken'),
  settingTheme: $('#settingTheme'),
  settingSelectionToolbar: $('#settingSelectionToolbar'),
  settingDisabledHosts: $('#settingDisabledHosts'),
  settingDetectDesktop: $('#settingDetectDesktop'),
  settingAllowCapture: $('#settingAllowCapture'),
  settingAllowPageActions: $('#settingAllowPageActions'),
  saveButton: $('#saveButton'),
  resetButton: $('#resetButton'),
  exportChatsButton: $('#exportChatsButton'),
  clearChatsButton: $('#clearChatsButton'),
  saveHint: $('#saveHint'),
  toast: $('#toast')
};

let settings = Config.normalizeSettings({});
let savedSnapshot = '';
let toastTimer = 0;
let dirty = false;
let probeSocket = null;
let probeTimer = 0;

function snapshotOf(value) {
  return JSON.stringify(value);
}

function applyTheme() {
  const theme = settings.theme;
  if (theme === 'dark' || theme === 'light') {
    document.documentElement.dataset.theme = theme;
  } else {
    delete document.documentElement.dataset.theme;
  }
}

function showToast(message, type) {
  dom.toast.textContent = message;
  dom.toast.className = 'toast' + (type === 'error' ? ' error' : '');
  dom.toast.classList.remove('hidden');
  requestAnimationFrame(() => dom.toast.classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    dom.toast.classList.remove('show');
  }, type === 'error' ? 4200 : 2400);
}

function populate() {
  dom.channelUrl.textContent = Config.LOCAL_CHANNEL_URL;
  dom.settingChannelToken.value = settings.channelToken || '';
  dom.settingTheme.value = settings.theme;
  dom.settingSelectionToolbar.checked = !!settings.selectionToolbar;
  dom.settingDisabledHosts.value = (settings.selectionDisabledHosts || []).join('\n');
  dom.settingDetectDesktop.checked = !!settings.detectDesktop;
  dom.settingAllowCapture.checked = !!settings.allowCapture;
  dom.settingAllowPageActions.checked = !!settings.allowPageActions;
  savedSnapshot = snapshotOf(readForm());
  dirty = false;
  updateDirtyHint();
}

function readForm() {
  return Config.normalizeSettings({
    theme: dom.settingTheme.value,
    selectionToolbar: dom.settingSelectionToolbar.checked,
    selectionDisabledHosts: dom.settingDisabledHosts.value.split(/\r?\n/),
    detectDesktop: dom.settingDetectDesktop.checked,
    allowCapture: dom.settingAllowCapture.checked,
    allowPageActions: dom.settingAllowPageActions.checked,
    escalationSensitivity: settings.escalationSensitivity,
    channelToken: dom.settingChannelToken.value
  });
}

function updateDirtyHint() {
  dirty = snapshotOf(readForm()) !== savedSnapshot;
  dom.saveHint.textContent = dirty ? '有未保存的修改' : '所有修改都已保存';
  dom.saveHint.style.color = dirty ? 'var(--accent)' : '';
  // The footer button stays visible so it can be found, but there is nothing to
  // click when the form already matches what is stored. Ctrl+S still saves.
  dom.saveButton.disabled = !dirty;
}

async function save() {
  const previousToken = settings.channelToken || '';
  settings = await saveSettings(readForm());
  applyTheme();
  savedSnapshot = snapshotOf(readForm());
  dirty = false;
  updateDirtyHint();
  showToast('设置已保存');
  // A new token needs a new handshake; the open side panel also sees the storage change.
  if ((settings.channelToken || '') !== previousToken) probeChannel();
}

function setChannelStatus(kind, text) {
  dom.channelStatus.className = 'channel-status';
  if (kind === 'ok') dom.channelStatus.classList.add('ok');
  if (kind === 'err') dom.channelStatus.classList.add('err');
  if (kind === 'pending') dom.channelStatus.classList.add('pending');
  dom.channelStatus.textContent = text;
}

function closeProbe() {
  clearTimeout(probeTimer);
  if (probeSocket) {
    try { probeSocket.close(); } catch (err) { /* ignore */ }
    probeSocket = null;
  }
}

/**
 * A read-only handshake probe for the options page. This is not a second
 * chat channel; it only tells the user whether the local agent is listening.
 */
function probeChannel() {
  closeProbe();
  if (!Config.isLoopbackWebSocketUrl(Config.LOCAL_CHANNEL_URL)) {
    setChannelStatus('err', '地址不是回环地址，已拒绝');
    return;
  }
  setChannelStatus('pending', '连接中…');
  let settled = false;
  const ws = new WebSocket(Config.LOCAL_CHANNEL_URL);
  probeSocket = ws;
  const finish = (kind, text) => {
    if (settled) return;
    settled = true;
    clearTimeout(probeTimer);
    setChannelStatus(kind, text);
    try { ws.close(1000, 'probe done'); } catch (err) { /* ignore */ }
    if (probeSocket === ws) probeSocket = null;
  };
  probeTimer = setTimeout(() => finish('err', '超时，未收到 ready'), 4000);
  ws.onopen = () => {
    try {
      ws.send(JSON.stringify({
        type: 'hello',
        protocol: Config.PROTOCOL_VERSION,
        // Wire features and field lists this build can honour; this is not the app version.
        capabilities: EXTENSION_CAPABILITIES,
        token: settings.channelToken || '',
        client: {
          name: 'coopanion-browser-extension-options',
          version: chrome.runtime.getManifest().version || Config.VERSION,
          role: 'options'
        }
      }));
    } catch (err) {
      finish('err', '发送握手失败');
    }
  };
  ws.onmessage = (event) => {
    let message;
    try { message = JSON.parse(String(event.data)); } catch (err) { return; }
    if (!message || typeof message !== 'object') return;
    if (message.type === 'error') {
      // The desktop rejects a missing or wrong channel token before it sends ready.
      finish('err', message.code === 'unauthorized'
        ? '通道令牌不正确或未填写'
        : String(message.message || '本地通道握手失败'));
      return;
    }
    if (message.type === 'ready') {
      if (Number(message.protocol) !== Config.PROTOCOL_VERSION) {
        finish('err', '协议版本不匹配');
        return;
      }
      const agent = message.agent && message.agent.name ? message.agent.name : '本机 agent';
      finish('ok', '已连接 · ' + agent);
    }
  };
  ws.onerror = () => finish('err', '连接失败');
  ws.onclose = () => {
    if (!settled) finish('err', '未连接');
  };
}

function sessionsToMarkdown(sessions) {
  const list = sessions.filter((session) => session.messages && session.messages.length);
  const lines = ['# Coopanion 浏览器对话导出', '', '导出时间：' + new Date().toLocaleString('zh-CN'), ''];
  for (const session of list) {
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

function downloadText(filename, text) {
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

async function exportChats() {
  const sessions = await getSessions();
  if (!sessions.some((session) => session.messages && session.messages.length)) {
    showToast('还没有可导出的对话。');
    return;
  }
  downloadText('coopanion-chats-' + new Date().toISOString().slice(0, 10) + '.md', sessionsToMarkdown(sessions));
  showToast('已导出 Markdown 文件');
}

async function clearChats() {
  if (!window.confirm('清空全部对话？这不会删除设置。')) return;
  await saveSessions([]);
  await setActiveSessionId('');
  showToast('对话已清空');
}

function bind() {
  dom.saveButton.addEventListener('click', save);
  dom.resetButton.addEventListener('click', populate);
  dom.reconnectButton.addEventListener('click', async () => {
    // probeChannel() reads the saved settings, so a token typed but not saved
    // would be ignored. Save first, using the same save() as the footer button.
    if (dirty) await save();
    // Ask an open side panel to reconnect too, then probe from this page.
    void chrome.storage.local.set({ [STORAGE.channelReconnect]: Date.now() });
    probeChannel();
  });
  dom.openPanelButton.addEventListener('click', async () => {
    try {
      const win = await chrome.windows.getCurrent();
      if (!win || win.id == null) throw new Error('找不到当前窗口。');
      // sidePanel.open() needs the click's gesture; a message to the service
      // worker loses it, so the options page calls it directly.
      await chrome.sidePanel.open({ windowId: win.id });
    } catch (err) {
      showToast('打不开侧边栏，请点浏览器工具栏上的 Coopanion 图标。', 'error');
    }
  });
  dom.exportChatsButton.addEventListener('click', exportChats);
  dom.clearChatsButton.addEventListener('click', clearChats);

  document.addEventListener('input', updateDirtyHint);
  document.addEventListener('change', updateDirtyHint);
  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      void save();
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[STORAGE.settings]) return;
    const previousToken = settings.channelToken || '';
    settings = Config.normalizeSettings(changes[STORAGE.settings].newValue);
    applyTheme();
    if (!dirty) populate();
    if ((settings.channelToken || '') !== previousToken) probeChannel();
  });

  window.addEventListener('beforeunload', closeProbe);
}

async function init() {
  settings = await getSettings();
  applyTheme();
  populate();
  dom.versionText.textContent = 'v' + (chrome.runtime.getManifest().version || Config.VERSION);
  bind();
  probeChannel();
}

void init();
