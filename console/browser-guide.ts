/**
 * 「装浏览器伙伴」: the small window app/main.cjs shows when a page action finds no extension connected
 * (`core/companion.ts` sends `companion:browser-guide`). It holds the settings window's browser channel card
 * (console/features/pet/index.ts) in three steps and the buttons of the same card, and gets its data the same way:
 * the token from the `companion` group of `/api/config` (`companion.browserChannel.token`), the connection
 * count from `/api/status` (`browserChannel.clients`). The page is served from the Core's own origin under
 * `/coopanion/` (serveWindow), so both calls are same-origin as they are for the card.
 *
 * Its window buttons go through `window.coopanionWindow.extension`, i.e. the `settings:extension` IPC
 * (app/browser-guide-preload.cjs). The folder one is opened by the app; the extensions page one only copies
 * `edge://extensions`, because `edge://` is a browser-internal address nothing outside Edge can open (Windows
 * has no handler and `shell.openExternal` still reports success); the fourth opens the install page the local
 * browser channel serves itself (`/install`, core/install-page.ts) in the system browser, and when the app
 * cannot open that one it hands the address back so it can be copied instead. What the app put on the clipboard comes back
 * on the `settings:extension-copied` channel the settings card listens on, and the line under the buttons
 * shows it, so the steps never dead-end. Every 2 seconds it asks for the count; once an extension is connected
 * the status line says 已连接 ✅ and the window closes itself.
 *
 * The wording follows console/features/pet/strings.ts (`browserChannelCard*`), not a second set of words; the fourth
 * button's label is the one line it takes from console/strings.ts (`browserGuideOpenInstall`).
 *
 * It looks like a page of the settings window: the page loads `console/styles.css` (the same file, classes and
 * `--paper` / `--ink` / `--accent` variables as every card there) and paints the deployment's colour scheme the
 * way `console/index.ts` does, so the pet's look and the light/dark choice carry over to this window.
 */
import { applyStoredTheme, disposeThemeStudio } from './base/theme/studio.ts';
import { fetchTheme } from './base/theme/storage.ts';
import { L } from './strings.ts';

interface ChannelState { listening?: boolean; clients?: number }
interface ConfigEntry { group: { id: string }; values?: Record<string, unknown> }

/** The config group the browser channel lives in, and the token's key in it (console/features/pet/index.ts). */
const GROUP = 'companion';
const TOKEN_KEY = 'companion.browserChannel.token';
/** How often the connection count is read. */
const POLL_MS = 2000;

// the scheme first, as the settings window does it: the record this window last saw, then the deployment's
try { applyStoredTheme(); } catch { /* a bad record must not keep the steps from showing */ }
void fetchTheme().then((injected) => {
  disposeThemeStudio();
  applyStoredTheme(document, { injected });
}).catch(() => { /* the Core is not up yet: the cached colours stay until it is */ });

// not `status`: that name is the window's own (the browser's, which Electron keeps)
const statusLine = document.getElementById('status') as HTMLParagraphElement;
// the line under the buttons: empty means hidden (`.field-note:empty` in styles.css), so it only shows after a
// button was pressed — the address that was copied, or the folder's path when it could not be opened
const noticeLine = document.getElementById('notice') as HTMLParagraphElement;
const folderButton = document.getElementById('folder') as HTMLButtonElement;
const extensionsButton = document.getElementById('extensions') as HTMLButtonElement;
const copyButton = document.getElementById('copy') as HTMLButtonElement;
const installButton = document.getElementById('install') as HTMLButtonElement;
/** The fourth button's label: filled here from console/strings.ts, and it says so once an address is copied instead. */
const installLabel = document.getElementById('install-label') as HTMLSpanElement;
installLabel.textContent = L.browserGuideOpenInstall;

/** What the app put on the clipboard: the address to paste into Edge, or the folder's path to paste into a file manager. */
function notice(text: string): void {
  noticeLine.textContent = text;
}

const native = window.coopanionWindow?.extension;
folderButton.disabled = !native;
extensionsButton.disabled = !native;
installButton.disabled = !native;
// an older hint goes away when the next one is asked for; the status line cannot hold it, poll() rewrites it
folderButton.addEventListener('click', () => { notice(''); native?.openFolder(); });
extensionsButton.addEventListener('click', () => { notice(''); native?.openExtensionsPage(); });
native?.onCopied?.(notice);

/** How long the fourth button says an address was copied before it goes back to its own label. */
const LABEL_BACK_MS = 4000;
let labelTimer = 0;
installButton.addEventListener('click', async () => {
  notice('');
  window.clearTimeout(labelTimer);
  installLabel.textContent = L.browserGuideOpenInstall;
  const opened = await native?.openInstallPage?.();
  // no app to ask, or the system browser took it: nothing to say
  if (!opened || opened.ok) return;
  const address = opened.url ?? '';
  if (!address) {
    // no address at all: the channel never started in this run, so there is no page to open yet
    say('本地浏览器通道没开：先在设置的「本地浏览器通道」里打开它，再回来打开安装页。', true);
    return;
  }
  if (await copyText(address)) {
    installLabel.textContent = '地址已复制，去地址栏粘';
    notice(address);
    labelTimer = window.setTimeout(() => { installLabel.textContent = L.browserGuideOpenInstall; }, LABEL_BACK_MS);
    return;
  }
  say(`打开失败，手动复制这个地址：${address}`, true);
});

async function getJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(path, { headers: { accept: 'application/json' } });
    return res.ok ? await res.json() as T : null;
  } catch {
    // the Core is restarting, or the request was cut off with the window: no news either way
    return null;
  }
}

/** The channel token, as the settings card reads it; '' when it could not be read. */
async function readToken(): Promise<string> {
  const data = await getJson<{ groups?: ConfigEntry[] }>('/api/config');
  const value = data?.groups?.find((g) => g.group.id === GROUP)?.values?.[TOKEN_KEY];
  return typeof value === 'string' ? value : '';
}

/** The clipboard when the window is focused, the selection route otherwise. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // no permission or no focus: fall through to the old route
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  let copied = false;
  try { copied = document.execCommand('copy'); } catch { copied = false; }
  area.remove();
  return copied;
}

let closing = false;
function say(text: string, bad = false): void {
  statusLine.textContent = text;
  statusLine.classList.toggle('bad', bad);
}

copyButton.addEventListener('click', async () => {
  const token = await readToken();
  if (!token) {
    // an empty token means the Core has not made one yet, or the channel is off: nothing to paste
    say('还取不到令牌：先在设置的「本地浏览器通道」里打开通道。', true);
    return;
  }
  if (await copyText(token)) say('已复制令牌，粘贴到扩展设置的「通道令牌」里。');
  else say(`复制失败，手动选中复制：${token}`, true);
});

let timer = 0;

/** Reads the count; at 1 or more the window says so and closes. */
async function poll(): Promise<void> {
  const state = (await getJson<{ browserChannel?: ChannelState }>('/api/status'))?.browserChannel;
  if (closing) return;
  const clients = typeof state?.clients === 'number' && state.clients > 0 ? state.clients : 0;
  if (clients > 0) {
    closing = true;
    window.clearInterval(timer);
    say('已连接 ✅');
    window.setTimeout(() => window.close(), 600);
    return;
  }
  if (state?.listening === true) say('等待扩展连接');
  else say('本地浏览器通道已关闭：先在设置里打开它，再照上面的步骤装扩展。', true);
}

timer = window.setInterval(() => void poll(), POLL_MS);
void poll();
