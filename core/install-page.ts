/**
 * The install page the local browser channel serves at `GET /install`: how to connect the Coopanion
 * Edge extension, and whether one has connected yet.
 *
 * It is one self-contained document — inline CSS, inline script, system fonts, no CDN, no external
 * font and no external script — so it renders on a machine with no network. Its only request is
 * `GET /install/status` on the same listener that served it, polled every two seconds. Links are
 * plain `<a href>` and nothing is loaded from them until the person clicks.
 *
 * It is HTML rather than a window of the app because the listener is what the browser is already
 * talking to: the page must be able to say what is wrong without the renderer or the preload bridge.
 */

/** Where the page asks for its state, and what the server answers: `{listening, clients}`. */
export const INSTALL_STATUS_PATH = '/install/status';
/** The page itself. Both paths live here so the routes and the page cannot drift apart. */
export const INSTALL_PAGE_PATH = '/install';

/** How often the status bar refreshes: quick enough to feel live, slow enough to read. */
const STATUS_POLL_MS = 2_000;
/** The store listing, annotated as still under review; a plain link, never fetched by the page. */
const STORE_URL = 'https://microsoftedge.microsoft.com/addons/search?hl=zh-CN&q=Coopanion';
/** Where the packaged extension zip is published; the repo comes from `package.json`. */
const RELEASES_URL = 'https://github.com/Pal-AI-Lab/Coopanion/releases';
/** The browser's own extensions page. A page cannot open it, so it is offered as copyable text. */
const EXTENSIONS_PAGE = 'edge://extensions';

/**
 * The whole page as one string. Everything in it is static, so there is nothing to escape; the
 * status text is chosen by the script from fixed strings, never taken from the server's answer.
 * Single-quoted attributes keep this template free of backtick and interpolation traps.
 */
export function renderInstallPage(): string {
  return `<!doctype html>
<html lang='zh-CN'>
<head>
<meta charset='utf-8'>
<meta name='viewport' content='width=device-width, initial-scale=1'>
<title>浏览器伙伴 · 安装引导</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #f4f6f8; --card: #ffffff; --text: #1b1f24; --muted: #5a626c; --line: #dde2e8;
    --code-bg: #eef1f4; --accent: #2f6fdb;
    --wait-bg: #eceff2; --wait-text: #4d545d; --wait-line: #d7dce2;
    --ok-bg: #e4f7ea; --ok-text: #14663a; --ok-line: #b7e4c6;
    --warn-bg: #fdf3d8; --warn-text: #74560c; --warn-line: #ecd79a;
    --off-bg: #eceff2; --off-text: #4d545d; --off-line: #d7dce2;
    --error-bg: #fde7e7; --error-text: #8b1f1f; --error-line: #efb9b9;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #16181c; --card: #1e2126; --text: #e8eaed; --muted: #a2a9b3; --line: #2f343b;
      --code-bg: #262a30; --accent: #79a7f5;
      --wait-bg: #262a30; --wait-text: #b9c0c9; --wait-line: #3a4048;
      --ok-bg: #173327; --ok-text: #9fe0b8; --ok-line: #2c5c44;
      --warn-bg: #33290f; --warn-text: #f0d795; --warn-line: #5c4a1e;
      --off-bg: #262a30; --off-text: #b9c0c9; --off-line: #3a4048;
      --error-bg: #35191a; --error-text: #f2b3b3; --error-line: #5e2c2e;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 32px 16px 48px; background: var(--bg); color: var(--text);
    font-family: system-ui, -apple-system, 'Segoe UI', 'Microsoft YaHei', sans-serif;
    font-size: 15px; line-height: 1.65;
  }
  .sheet { max-width: 720px; margin: 0 auto; }
  h1 { margin: 0 0 6px; font-size: 24px; }
  .lede { margin: 0 0 20px; color: var(--muted); }
  section, .steps > li {
    background: var(--card); border: 1px solid var(--line); border-radius: 12px;
    padding: 16px 18px; margin: 0 0 14px;
  }
  .status {
    display: flex; align-items: center; gap: 10px; padding: 12px 14px; font-weight: 600;
    border-radius: 10px; border: 1px solid var(--wait-line);
    background: var(--wait-bg); color: var(--wait-text);
    transition: background 120ms linear, color 120ms linear;
  }
  .status .dot { width: 10px; height: 10px; border-radius: 50%; background: currentColor; flex: none; }
  .status.ok { background: var(--ok-bg); color: var(--ok-text); border-color: var(--ok-line); }
  .status.warn { background: var(--warn-bg); color: var(--warn-text); border-color: var(--warn-line); }
  .status.off { background: var(--off-bg); color: var(--off-text); border-color: var(--off-line); }
  .status.error { background: var(--error-bg); color: var(--error-text); border-color: var(--error-line); }
  .muted { margin: 10px 0 0; color: var(--muted); font-size: 13px; }
  .steps { list-style: none; margin: 0; padding: 0; counter-reset: step; }
  .steps > li { counter-increment: step; }
  .steps > li > h2 { display: flex; align-items: baseline; gap: 10px; margin: 0 0 8px; font-size: 16px; }
  .steps > li > h2::before {
    content: counter(step); flex: none;
    display: inline-flex; align-items: center; justify-content: center;
    width: 22px; height: 22px; border-radius: 50%;
    background: var(--accent); color: #ffffff; font-size: 13px;
  }
  .steps p { margin: 0 0 8px; }
  .steps p:last-child { margin-bottom: 0; }
  .sub { margin: 0; padding-left: 20px; color: var(--muted); }
  .sub li { margin-bottom: 4px; }
  code {
    font-family: ui-monospace, SFMono-Regular, Consolas, 'Courier New', monospace;
    background: var(--code-bg); border-radius: 5px; padding: 1px 5px; font-size: 13px;
    overflow-wrap: anywhere;
  }
  a { color: var(--accent); }
  a.note { text-decoration: none; border-bottom: 1px dashed currentColor; }
  .copy-row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
  button {
    font: inherit; font-weight: 600; cursor: pointer;
    padding: 8px 16px; border-radius: 8px;
    border: 1px solid var(--accent); background: var(--accent); color: #ffffff;
  }
  button:active { transform: translateY(1px); }
  button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  button.copied { background: var(--ok-bg); color: var(--ok-text); border-color: var(--ok-line); }
  .hint { min-height: 20px; margin: 10px 0 0; color: var(--error-text); font-size: 13px; }
</style>
</head>
<body>
<main class='sheet'>
  <h1>浏览器伙伴</h1>
  <p class='lede'>扩展是个瘦客户端，它只把当前网页交给本机运行着的 Coopanion，自己不做推理、也不存密钥。</p>

  <section>
    <div id='status' class='status wait' role='status' aria-live='polite'>
      <span class='dot'></span><span id='status-text'>正在检查通道状态…</span>
    </div>
    <p class='muted'>这行每 2 秒自己刷新一次，不用手动重开页面。</p>
  </section>

  <ol class='steps'>
    <li>
      <h2>装扩展</h2>
      <p>Edge 加载项商店：<a class='note' href='${STORE_URL}' target='_blank' rel='noreferrer'>审核中，暂不可用</a>。先走下面的本地方式，效果一样。</p>
      <ol class='sub'>
        <li>到 <a href='${RELEASES_URL}' target='_blank' rel='noreferrer'>GitHub Releases</a> 下载 <code>coopanion-extension-*.zip</code>。</li>
        <li>解压到一个你找得到的文件夹，别删它，扩展是就地加载的。</li>
        <li>在地址栏打开 <code>edge://extensions</code>；记不住就点下面的复制按钮。</li>
        <li>打开页面上的「开发人员模式」。</li>
        <li>点「加载解压缩的扩展」，选刚才解压出来的那个文件夹。</li>
      </ol>
    </li>
    <li>
      <h2>粘一次通道令牌</h2>
      <p>打开扩展的选项页，把通道令牌粘进去。令牌在 Coopanion 的设置窗口里，那边复制、这边粘贴就行，只需要一次。</p>
    </li>
    <li>
      <h2>回到这一页看状态条</h2>
      <p>扩展连上以后，上面的状态条会变成绿色「已连接」。还是黄的就再等两秒；灰色的说明 Coopanion 里浏览器通道的开关没打开。</p>
    </li>
  </ol>

  <section class='copy-row'>
    <code>${EXTENSIONS_PAGE}</code>
    <button id='copy' type='button'>复制 edge://extensions</button>
  </section>
  <p id='copy-hint' class='hint' role='status'></p>
</main>
<script>
  (function () {
    var pollMs = ${STATUS_POLL_MS};
    var extensionsPage = '${EXTENSIONS_PAGE}';
    var statusBox = document.getElementById('status');
    var statusText = document.getElementById('status-text');
    var copyButton = document.getElementById('copy');
    var copyHint = document.getElementById('copy-hint');

    function show(kind, label) {
      statusBox.className = 'status ' + kind;
      statusText.textContent = label;
    }

    function poll() {
      fetch('${INSTALL_STATUS_PATH}', { cache: 'no-store' })
        .then(function (res) {
          if (!res.ok) throw new Error('http ' + res.status);
          return res.json();
        })
        .then(function (data) {
          var clients = data && typeof data.clients === 'number' ? data.clients : 0;
          if (!data || data.listening !== true) show('off', '通道没开，去 Coopanion 设置里打开');
          else if (clients > 0) show('ok', '已连接');
          else show('warn', '还没连上扩展');
        })
        .catch(function () {
          show('error', '读不到 Coopanion，确认它开着');
        })
        .then(function () {
          window.setTimeout(poll, pollMs);
        });
    }

    function copied() {
      copyButton.textContent = '已复制';
      copyButton.className = 'copied';
      copyHint.textContent = '';
    }

    function copyFailed() {
      copyHint.textContent = '没法自动复制，请手动选中 ' + extensionsPage + ' 复制。';
    }

    copyButton.addEventListener('click', function () {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
        copyFailed();
        return;
      }
      navigator.clipboard.writeText(extensionsPage).then(copied, copyFailed);
    });

    poll();
  })();
</script>
</body>
</html>`;
}
