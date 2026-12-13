# Coopanion 浏览器扩展（Edge / Chrome 侧边栏）

一个**瘦客户端**：把你在网页上明确选中的文字、页面标题和地址，交给本机的 Coopanion 做回答，在侧边栏里显示。它自己不含模型、不存 API Key、不调用任何云端接口，也没有"连不上就退回云端"的路径。

- **版本**：0.2.0（`manifest.json`）
- **协议**：v1（`docs/local-channel.md`）
- **本地通道**：`ws://127.0.0.1:17789/coopanion/browser`
- **状态探测**：`http://127.0.0.1:17788/api/status`（只读，不发送页面内容）
- **最低浏览器**：Chromium 116（`minimum_chrome_version`）

---

## 1. 它做五件事

1. **划词**：选中 2–8000 字，出现小黑条——解释 / 翻译 / 总结 / 问 Coo。
2. **整页提问**：把当前页的标题、地址、正文文字（最多 40000 字，超出置 `truncated`）发给本机 agent。
3. **截图**：桌面端要的时候，扩展截一张**当前可见区域**发过去；也可以随整页提问附带一张。
4. **网页操作**：桌面端下发一串步骤（点击 / 输入 / 滚动 / 等待 / 后退 / 前进），扩展逐步执行并在面板里逐步显示结果。
5. **同一页连着追问**：每个面板带一个会话 id，桌面端按它记住前几轮，追问接得上；点面板上的「新对话」就从头开始。

除此之外什么都不做：不自动点、不主动填表、不搬运登录态、不读浏览历史、不读写本机项目目录。

---

## 2. 装一次，配一次

### 2.1 装扩展

1. 启动桌面端 Coopanion（它自己起本地通道，默认**开**；见「设置 → 习惯 → 本地浏览器通道」）。
2. Edge 打开 `edge://extensions`，开「开发人员模式」。
3. 点「加载解压缩的扩展」，选安装目录里的 `extension` 文件夹（`Coo` 的安装目录 → `resources/app/extension`）。
4. 点工具栏的拼图图标，把 Coopanion 钉出来；`Alt+Shift+C` 开关侧边栏。

### 2.2 配对

本地通道只认带令牌的连接。令牌是 32 字符的随机串，由桌面端生成：

- **桌面端**：设置 → 习惯 → 本地浏览器通道 →「生成」→「复制」。
- **扩展**：右键扩展图标 →「选项」→「通道令牌」粘贴 → 保存。
- 想核验：目标页里按 `Alt+Shift+C`，侧边栏顶部显示连接状态。

**桌面端的引导窗**：桌面端发现「需要网页能力但一个扩展都没连」的时候，会弹一个小窗「在 Edge 里装上浏览器伙伴，就能划词问我」，里面三步说明（打开扩展文件夹 → 复制扩展页地址 → 加载解压缩的扩展）和三个按钮：**打开扩展文件夹**、**复制 Edge 扩展页地址**、**复制令牌**；底部一行状态，未连上时显示「等待扩展连接」。同一套按钮也在设置 → 习惯 → 本地浏览器通道那张卡上。触发带 30 秒去抖，不会一直弹。

### 2.3 连不上时按顺序查

1. 桌面端在跑吗？设置里的开关打开了吗？
2. 令牌两边一字不差吗（复制时别带空格；粘贴框按密码框处理，看不到明文是正常的）？
3. `17789` 被别的程序占了吗？`netstat -ano | findstr 17789`
4. 扩展页 `edge://extensions` 里有没有红色错误？点「错误」看堆栈。
5. 扩展显示「本地通道未连接」是**正常降级**：它会一直重试回环地址，不会切云端，也不会假装有回答。

---

## 3. 它发什么、收什么

一次提问只发这一条：

```json
{
  "selection": "选中的文字",
  "page": { "title": "页面标题", "url": "https://..." },
  "question": "用户的问题"
}
```

按「整页提问」时，`page` 多两个字段：

```json
{ "text": "标题 + 有序的正文文字块", "truncated": false }
```

**不发送**：原始 HTML、Cookie、请求头、浏览历史、表单内容。`page.text` 是抽出来的纯文本，不是 HTML。

### 3.1 上限

| 字段 | 上限 |
| --- | --- |
| `selection` | 8000 字 |
| `question` | 4000 字 |
| `page.title` | 300 字 |
| `page.url` | 2000 字 |
| `page.text` | 40000 字（超出截断并置 `truncated: true`） |
| 一张截图 | 4 MiB（JPEG 或 PNG） |
| 一次 `act` | 20 步；单步 `wait` ≤ 10000 ms；整次 60 s 超时 |
| 文本帧 | 256 KiB |

### 3.2 消息类型

**扩展 → 桌面端**：`hello`、`ask`、`image`（头 + 一帧二进制）、`act_result`、`cancel`、`pong`

**桌面端 → 扩展**：`ready`、`delta`、`done`、`error`、`capture`、`act`、`ping`、`notice`

**错误码**：`unauthorized`、`agent_error`、`image_too_large`、`vision_unavailable`、`bad_request`、`act_disabled`、`page_actions_disabled`、`busy`、`cancelled`、`no_extension`、`timeout`、`bad_result`、`stopped`、`bad_steps`

未知 `type` 一律忽略，不报错。

---

## 4. 网页操作：两道锁 + 每一步可见

这条能力默认**关着**，两边都要开才发得出去：

- 扩展：选项 →「允许 Coo 操作网页」（`allowPageActions`，默认 `false`）
- 桌面端：设置 → 习惯 → 本地浏览器通道 →「允许操作网页」（`pageActions`，默认 `false`）

只开一边，扩展会回 `act_disabled`，桌面端根本不该发。面板那道门和后台那道门是**两把独立的锁**，不是一处判断抄两遍。

**硬边界**（代码里真实存在，不是宣传语）：

- 只对 `http` / `https` 页面执行，`file://` 一律拒。
- `type` 必须有 `selector`；目标不可见就跳过并记 `note`。
- **输入**不进敏感字段：`type=password`、`autocomplete` 含 `current-password` / `new-password` / `cc-*`、标签或标识里含 `password|pwd|card|cvv|cvc|credit|payment|billing|密码|银行卡|信用卡|支付|验证码`，一律跳过。
- **点击**同样跳过敏感目标（按钮文字、`aria-label`、`name`、`id`，含最多 4 层祖先），所以「立即支付」这类按钮点不动。
- 不 `eval`、不执行页面里的字符串、不 `document.write`。
- 每一步都在面板里列出来：序号、做了什么、结果。没有「静默点完再告诉你」。

---

## 5. 设置项

### 扩展（选项页）

| 项 | 默认 | 说明 |
| --- | --- | --- |
| 通道令牌 `channelToken` | 空 | 桌面端生成，粘过来 |
| 主题 `theme` | 跟随系统 | 浅色 / 深色 |
| 显示划词工具栏 `selectionToolbar` | 开 | 关掉就只在侧边栏里用 |
| 不显示工具栏的网站 `selectionDisabledHosts` | 空 | 一行一个域名 |
| 检测桌面端 `detectDesktop` | 开 | 关掉就不探测 `17788/api/status` |
| 允许整页截图 `allowCapture` | 开 | 关掉就不响应桌面端的截图请求 |
| 允许 Coo 操作网页 `allowPageActions` | **关** | 见第 4 节 |

### 桌面端

```
browserChannel: { enabled: true, token: '', pageActions: false }
```

`enabled` 默认开。令牌为空时，通道启动时自动生成一个写进 `config.json`。

---

## 6. 多窗口

设置、令牌、连接状态放在 `chrome.storage.local`，每个侧边栏实例订阅变更，一个窗口里改了，另一个窗口一秒内跟上。

对话内容**不跨窗口同步**，每个面板各管各的会话。

---

## 7. 已知限制（别当功能用）

- **多轮有窗**：只记住最近 10 轮 / 30000 字符，空闲 30 分钟就清空，不落盘、不进 agent 记忆。要接着聊就趁这一段；过了就从头开始。
- **截图只有可见区域**：`mode: 'viewport'`。整页截图（`full`）需要 `chrome.debugger`，没做。
- **整页正文是抽取结果**：按可读性抽标题 + 有序正文块，复杂页面（大量脚本渲染、iframe 内正文）可能抽不全。
- **不保证所有网站都能用**：`chrome://`、扩展页、Web Store 这类页面一律不注入。
- **`edge://` 打不开是正常的**：`edge://extensions` 这类浏览器内部协议，外部程序调 `shell.openExternal` 只会弹 Windows 的「没有可打开此链接的应用」，而且返回值照样是成功，所以没法靠报错兜底。引导窗因此只提供「复制地址」，由你自己粘到地址栏。

---

## 8. 开发

```bash
node --check extension/background.js extension/content/page.js extension/sidepanel/panel.js
node extension/tools/check-encoding.mjs          # 无 BOM、无 U+FEFF
node extension/tools/stub-agent-server.mjs --port 17889
node scratch/browser-channel-stub-smoke.mjs      # 起真 WebSocket 客户端打一遍协议
```

`stub-agent-server.mjs` 实现了完整协议：`hello/ask/delta/done/cancel/ping`，以及 `capture`、`image` 头 + 二进制绑定、`image_too_large`、`act` → `act_result`。它是**测试替身**，不要当生产 agent 用。

桌面端的真实现：`core/browser-channel.ts`；设置读写：`core/companion.ts`；设置界面与习惯页那张卡：`console/features/pet/index.ts`；引导小窗本体：`console/browser-guide.html` + `console/browser-guide.ts`，preload 是 `app/browser-guide-preload.cjs`，窗口由主进程 `app/main.cjs` 的 `openBrowserGuide()` 开。

---

## 9. 权限理由（提审用）

| 权限 | 为什么需要 |
| --- | --- |
| `sidePanel` | 整个界面就在侧边栏里 |
| `storage` | 存令牌、开关、历史（都在本机） |
| `activeTab` / `scripting` | 在你主动触发时读取当前页文字、执行你要求的操作 |
| `contextMenus` | 右键菜单里的「问 Coo」 |
| `host_permissions: <all_urls>` | 划词与整页提问在任意网站上都要工作；实际注入由 `content_scripts` 限定 http/https，且只在用户主动触发时读取内容 |

唯一的对外通道是回环 WebSocket；唯一的对外 HTTP 请求是只读的 `127.0.0.1:17788/api/status`。

---

## 10. 版本记录

- 2026-12-13：引导小窗（「装浏览器伙伴」）取代原来那张只能看的卡；「打开 Edge 扩展页」改成「复制 Edge 扩展页地址」（`edge://` 外部打不开）；选项页的「保存设置」在没有改动时置灰，「重新连接」会先保存再探测。
- **0.2.0**（当前）：本地通道配对、划词工具栏、整页提问（正文 + 可见区域截图）、网页操作（双开关）、多窗口设置同步。

---

*这份文档只写代码里真实存在的行为。改动代码时同步改这里；做不到的写进「已知限制」，不要留在正文里当承诺。*
