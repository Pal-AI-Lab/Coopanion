/*
 * Storage helpers shared by the side panel and the options page.
 * Requires shared/config.js to have been loaded first (it defines window.CoopanionConfig).
 */

const Config = window.CoopanionConfig;
const STORAGE = Config.STORAGE;

export function normalizeSettings(raw) {
  return Config.normalizeSettings(raw);
}

export async function getSettings() {
  const data = await chrome.storage.local.get(STORAGE.settings);
  return Config.normalizeSettings(data[STORAGE.settings]);
}

export async function saveSettings(settings) {
  const normalized = Config.normalizeSettings(settings);
  await chrome.storage.local.set({ [STORAGE.settings]: normalized });
  return normalized;
}

export async function getSessions() {
  const data = await chrome.storage.local.get(STORAGE.sessions);
  const list = data[STORAGE.sessions];
  return Array.isArray(list) ? list.filter(isSession) : [];
}

function sanitizeSession(session) {
  const messages = session.messages
    // A streaming placeholder has nothing worth persisting yet. Keep partial
    // text if the panel was closed mid-answer, but never store an empty bubble.
    .filter((message) => !(message.role === 'assistant' && message.streaming && !message.content && !message.reasoning))
    .slice(-150)
    .map((message) => {
    const copy = {
      id: String(message.id || ''),
      role: message.role === 'assistant' ? 'assistant' : 'user',
      content: String(message.content || '').slice(0, 40000),
      createdAt: Number(message.createdAt) || Date.now()
    };
    if (message.reasoning) copy.reasoning = String(message.reasoning).slice(0, 20000);
    if (message.error) copy.error = String(message.error).slice(0, 1200);
    if (message.stopped) copy.stopped = true;
    if (message.elapsedMs) copy.elapsedMs = Number(message.elapsedMs) || 0;
    if (message.quote) copy.quote = String(message.quote).slice(0, 600);
    if (message.selection) copy.selection = String(message.selection).slice(0, 8000);
    if (message.action) copy.action = String(message.action).slice(0, 30);
    if (message.question) copy.question = String(message.question).slice(0, 4000);
    if (message.page && typeof message.page === 'object') {
      copy.page = {
        title: String(message.page.title || '').slice(0, 300),
        url: String(message.page.url || '').slice(0, 2000)
      };
    }
    return copy;
  });
  return {
    id: String(session.id),
    title: String(session.title || '').slice(0, 160),
    createdAt: Number(session.createdAt) || Date.now(),
    updatedAt: Number(session.updatedAt) || Date.now(),
    messages: messages
  };
}

export async function saveSessions(sessions) {
  let list = Array.isArray(sessions) ? sessions.filter(isSession).slice(0, 40).map(sanitizeSession) : [];
  try {
    await chrome.storage.local.set({ [STORAGE.sessions]: list });
    return list;
  } catch (err) {
    // Quota pressure: keep the newest conversations and retry. The panel's
    // in-memory copy is untouched, so the user still sees the full session
    // until reload.
    while (list.length > 1) {
      list.pop();
      try {
        await chrome.storage.local.set({ [STORAGE.sessions]: list });
        return list;
      } catch (second) {
        // Keep trimming.
      }
    }
    if (list.length === 1) {
      list = list.map((session) => Object.assign({}, session, {
        messages: session.messages.slice(-30).map((message) => Object.assign({}, message, {
          content: String(message.content || '').slice(0, 8000),
          reasoning: message.reasoning ? String(message.reasoning).slice(0, 4000) : undefined,
          selection: message.selection ? String(message.selection).slice(0, 2000) : undefined,
          quote: message.quote ? String(message.quote).slice(0, 300) : undefined,
          question: message.question ? String(message.question).slice(0, 1000) : undefined
        }))
      }));
      await chrome.storage.local.set({ [STORAGE.sessions]: list });
      return list;
    }
    throw err;
  }
}

export async function getActiveSessionId() {
  const data = await chrome.storage.local.get(STORAGE.active);
  const id = data[STORAGE.active];
  return typeof id === 'string' ? id : '';
}

export async function setActiveSessionId(id) {
  if (id) await chrome.storage.local.set({ [STORAGE.active]: id });
  else await chrome.storage.local.remove(STORAGE.active);
}

function isSession(value) {
  return !!value
    && typeof value === 'object'
    && typeof value.id === 'string'
    && Array.isArray(value.messages);
}

export function newSession() {
  const now = Date.now();
  return {
    id: 's_' + now.toString(36) + '_' + Math.random().toString(36).slice(2, 8),
    title: '',
    createdAt: now,
    updatedAt: now,
    messages: []
  };
}

export function newMessage(role, content, extra) {
  return Object.assign({
    id: 'm_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
    role: role,
    content: content || '',
    createdAt: Date.now()
  }, extra || {});
}

export function titleForSession(session) {
  const firstUser = (session.messages || []).find((m) => m.role === 'user' && String(m.content || '').trim());
  if (firstUser) {
    const text = String(firstUser.content).replace(/\s+/g, ' ').trim();
    return text.length > 28 ? text.slice(0, 28) + '…' : text;
  }
  return '新的对话';
}

export function relativeTime(ms) {
  const diff = Date.now() - Number(ms || 0);
  if (diff < 60 * 1000) return '刚刚';
  if (diff < 60 * 60 * 1000) return Math.floor(diff / 60000) + ' 分钟前';
  if (diff < 24 * 60 * 60 * 1000) return Math.floor(diff / 3600000) + ' 小时前';
  if (diff < 7 * 24 * 60 * 60 * 1000) return Math.floor(diff / 86400000) + ' 天前';
  const d = new Date(Number(ms));
  return (d.getMonth() + 1) + '月' + d.getDate() + '日';
}

export { Config, STORAGE };
