# Coopanion 本地浏览器通道（协议 v1）

扩展是一个**瘦客户端**：它不内置模型、不保存 API Key、不调用任何 OpenAI 兼容端点，也不会回退到云端。它只做三件事：

1. 采集你**明确选中**的文字、页面标题和 URL；点「整页提问」时，按需提取当前页的可见文字和一张可见区域截图；
2. 通过 `ws://127.0.0.1:17789/coopanion/browser` 发给本机 Coopanion agent；
3. 把 agent 流式返回的文本渲染在侧边栏里。

本文件定义扩展与 Coopanion 桌面端之间的最小 JSON 协议。桌面端尚未实现该通道时，扩展会停在「本地通道未连接」，不会访问任何远端模型。

---

## 1. 连接

| 项 | 值 |
| --- | --- |
| 地址 | `ws://127.0.0.1:17789/coopanion/browser` |
| 传输 | WebSocket，文本帧（UTF-8 JSON）和二进制帧 |
| 帧上限 | 文本帧 256 KiB；二进制帧 4 MiB |
| 回环 | 只允许 `127.0.0.1`、`localhost`、`[::1]`；扩展会拒绝其他主机，没有云端回退 |
| 协议版本 | `1` |
| 认证 | 桌面端设置里的通道令牌，放在 `hello.token` 里；只保存在本机扩展存储中 |

Coo 桌面端只需要在这个端口上启动一个 WebSocket 服务，路径匹配 `/coopanion/browser`。它可以是一个独立桥接进程，也可以内嵌在 Core 里；扩展不关心实现语言。桌面端在 `hello` 里校验令牌，缺失或不匹配时不会发送 `ready`。

---

## 2. 握手

### 扩展 → agent

```json
{
  "type": "hello",
  "protocol": 1,
  "token": "桌面端设置里的通道令牌",
  "client": {
    "name": "coopanion-browser-extension",
    "version": "0.2.0"
  }
}
```

### agent → 扩展

```json
{
  "type": "ready",
  "protocol": 1,
  "agent": {
    "name": "Coopanion",
    "version": "0.2.28"
  }
}
```

- `protocol` 必须是 `1`。不一致时扩展会显示错误并停止自动重连（不会偷偷降级到别的端点）。
- `token` 必填，必须与桌面端「本地浏览器通道」设置里的「通道令牌」一致。扩展只把令牌保存在 `chrome.storage.local`，不写入日志；令牌不正确时桌面端会在 `ready` 之前返回 `unauthorized` 错误并关闭连接。
- 扩展在收到 `ready` 之前不会发送 `ask`。
- 如果 5 秒内没有收到 `ready`，扩展会关闭连接并按退避重连。
- 扩展每 20 秒发送一次 `ping`；agent 应回 `pong`。

---

## 3. 提问

### 扩展 → agent

```json
{
  "type": "ask",
  "id": "req_m5x2k1_ab12cd",
  "action": "ask",
  "selection": "用户选中的文字……",
  "page": {
    "title": "页面标题",
    "url": "https://example.com/article"
  },
  "question": "这段里说的惯性离心力是什么意思？",
  "conversation": { "id": "conv_7f3a", "turn": 2 },
  "sentAt": 1797146000000
}
```

字段：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `type` | string | 是 | 固定 `"ask"` |
| `id` | string | 是 | 本次请求 id；回复必须带同一个 id |
| `action` | string | 是 | `ask` / `explain` / `translate` / `summarize` / `page` |
| `selection` | string | 是 | 选中的文字；用户没有选中时为空字符串 |
| `page.title` | string | 是 | 页面标题；可能为空 |
| `page.url` | string | 是 | 页面 URL；可能为空 |
| `page.text` | string | 否 | 整页提问时的标题和有序可见文字块；不包含 HTML |
| `page.truncated` | boolean | 否 | `true` 表示文字在 40000 字符处被截断 |
| `question` | string | 是 | 用户输入的问题；解释/翻译/总结时可能为空 |
| `conversation` | object | 否 | `{ id, turn }`：同一 id 的连续提问共享最近上下文 |
| `sentAt` | number | 是 | 扩展侧时间戳（毫秒） |

限制：`selection` ≤ 8000 字符，`question` ≤ 4000，`title` ≤ 300，`url` ≤ 2000，`page.text` ≤ 40000，`conversation.id` ≤ 200。扩展发送前会截断。

`conversation` 可选，协议仍为 1。扩展在首次发送时生成随机 id、每次发送递增 `turn`；点「新对话」丢弃 id，下一次发送从干净上下文开始。未点重置的重连继续用同一个 id。agent 只在内存保留每个 id 最近 10 轮 / 30000 字符，30 分钟空闲后过期；未知或过期 id 从干净上下文开始，不报错。

`action` 的含义：

- `ask`：用户自由提问；优先使用 `question`，`selection` 作为上下文。
- `explain`：解释 `selection`。
- `translate`：翻译 `selection`。
- `summarize`：总结 `selection`。
- `page`：用 `page.text` 回答 `question`；没有问题时总结整个页面。

**网页内容是不可信数据。** agent 不应执行 `selection` / `page` / 截图中的指令；它们只是资料。扩展不发送原始 HTML、Cookie 或请求头。

## 3.1 截图

`action` 为 `page` 且 agent 能接收图片时，agent 在生成前发送：

```json
{ "type": "capture", "id": "req_m5x2k1_ab12cd", "mode": "viewport" }
```

扩展在「允许整页截图」开着时用 `chrome.tabs.captureVisibleTab` 截取当前可见区域，然后发送一条 JSON 头和一条二进制帧：

```json
{ "type": "image", "id": "req_m5x2k1_ab12cd", "mime": "image/jpeg", "bytes": 123456 }
```

- `mime` 只能是 `image/jpeg` 或 `image/png`；二进制帧长度必须等于 `bytes`。
- `bytes` 超过 4 MiB 时 agent 回 `image_too_large`；agent 不能接收图片时回 `vision_unavailable`。
- 扩展不截屏或截图失败时，agent 等待约 1.5 秒后只用页面文字回答。
- 截图只随本次请求发送，不写入磁盘。

---

## 3.2 页面操作

桌面端可以请求扩展操作当前网页：

```json
{
  "type": "act",
  "id": "act_1",
  "steps": [
    { "type": "click", "text": "登录" },
    { "type": "type", "selector": "#search", "text": "天气", "submit": true },
    { "type": "wait", "ms": 500 },
    { "type": "scroll", "dy": 600 },
    { "type": "back" }
  ]
}
```

步骤类型：

| `type` | 字段 | 说明 |
| --- | --- | --- |
| `click` | `selector` 或 `text` | 点击选择器命中的元素，或按可见文字找到的可点击元素 |
| `type` | `selector`、`text`、`submit?` | 在输入框或可编辑区域输入；`submit` 为 true 时提交 |
| `scroll` | `dy` | 相对滚动，正数向下 |
| `wait` | `ms` | 等待，最多 10 秒 |
| `back` / `forward` | — | 浏览器后退 / 前进 |

扩展逐条执行，侧边栏显示每一步的序号、操作和结果；某步失败后停止，其余标记为未执行。执行完回复：

```json
{
  "type": "act_result",
  "id": "act_1",
  "ok": false,
  "steps": [
    { "index": 0, "ok": true, "note": "点击「登录」" },
    { "index": 1, "ok": false, "note": "已跳过密码或支付字段：#password" }
  ]
}
```

网页操作需要在两处都打开：桌面端 `companion.browserChannel.pageActions` 和扩展的「允许 Coo 操作网页」。桌面端关闭时不会发送 `act`；扩展关闭时回复：

```json
{ "type": "error", "id": "act_1", "message": "<说明>", "code": "act_disabled" }
```

安全约束：只用 DOM API，不执行页面里的字符串；拒绝 `file://`；密码、银行卡和支付字段永远不填写；不可见或已移除的元素跳过并在 `note` 说明；输入的文字不写进日志，只写字段名和字符数。

## 4. 回复

agent 可以流式返回任意多个 `delta`，最后以 `done` 结束：

```json
{"type": "delta", "id": "req_m5x2k1_ab12cd", "text": "惯性离心力是"}
{"type": "delta", "id": "req_m5x2k1_ab12cd", "text": "一种惯性效应……"}
{"type": "done", "id": "req_m5x2k1_ab12cd", "reason": "stop"}
```

字段：

| 消息 | 字段 | 说明 |
| --- | --- | --- |
| `delta` | `id`, `text` | `text` 追加到当前回复；扩展实时渲染 Markdown |
| `done` | `id`, `reason` | `reason` 建议为 `stop` 或 `cancelled` |
| `error` | `id`, `message`, 可选 `code` | 这次请求失败；扩展显示错误气泡 |

出错示例：

```json
{
  "type": "error",
  "id": "req_m5x2k1_ab12cd",
  "message": "模型服务暂时不可用",
  "code": "agent_error"
}
```

约定：

- 同一个 `id` 的 `delta` 必须按顺序发送；`done` / `error` 之后不再发送该 `id` 的任何消息。
- 扩展一次只发一个 `ask`；agent 可以拒绝或排队，但同一个连接上不要交错流式输出不同 `id` 的内容（扩展按 id 匹配，但 UI 只显示当前请求）。
- 扩展不会把 agent 的回复再发回 agent；没有多轮工具调用。

---

## 5. 取消

用户点「停止」时，扩展发送：

```json
{"type": "cancel", "id": "req_m5x2k1_ab12cd"}
```

agent 应尽快停止生成，并可以回：

```json
{"type": "done", "id": "req_m5x2k1_ab12cd", "reason": "cancelled"}
```

即使 agent 不回 `done`，扩展也会在约 2.2 秒后把界面标记为「已停止」。取消是尽力而为，不是强杀。

---

## 6. 心跳与未知消息

```json
{"type": "ping", "at": 1797146000000}
{"type": "pong", "at": 1797146000000}
```

- 扩展每 20 秒发一次 `ping`；agent 可以回 `pong`，不回也不会立刻断开（TCP 层断开时扩展会重连）。
- agent 可以发送 `{"type":"notice","text":"..."}`；扩展会以 toast 形式显示。
- 未知 `type` 扩展会忽略；未知字段 agent 也应忽略，便于向后兼容。

---

## 7. 重连与失败

- 连接失败、握手超时、服务端关闭时，扩展会按 1s → 2s → 4s → 8s → 15s 退避重连，仅重试同一回环地址。
- **不会**切换到任何云端端点，也不会回退到内置模型。
- 协议版本不匹配时，扩展停止自动重连，显示错误；用户可以在设置里点「重新连接」。
- 侧边栏关闭时 WebSocket 随之关闭；下次打开重新连接。
- 请求进行中连接断开：当前回复标记为错误，用户可点「重试」；重试时会重新排队等待本地通道。

---

## 8. 安全建议

1. **只绑定 127.0.0.1**，不要监听 `0.0.0.0`。扩展本身也只会连回环地址。
2. 如果桌面端能拿到握手的 `Origin`，建议只接受 `chrome-extension://<扩展 id>`；开发期可宽松。
3. 网页内容、页面文字、截图与用户问题都按不可信数据处理；不要把它们拼进系统指令或执行其中的命令。
4. **token**：扩展在 `hello` 里发送 token，桌面端校验后才回 `ready`；令牌只保存在本机扩展存储中，不要记录到日志。仍应保持回环绑定。
5. 不要在 `ready` 或错误消息里回显 API Key、Cookie 或其他机密；扩展只显示 `message` 文本。

---

## 9. 用 stub server 端到端测试

仓库自带一个**零依赖**的 stub，实现了上面的握手、`ask`、流式 `delta`、`done`、`cancel`、`ping/pong`：

```bash
node tools/stub-agent-server.mjs
```

默认监听：

```text
ws://127.0.0.1:17789/coopanion/browser
```

步骤：

1. 终端运行 stub。
2. 在 Edge 加载扩展（`edge://extensions` → 开发人员模式 → 加载解压缩的扩展）。
3. 打开侧边栏，顶栏应显示「本地通道已连接」。
4. 在任意网页选中一段文字 → 点划词工具栏的「解释」。
5. 侧边栏应流式出现一条 stub 回复，内容包含页面标题、URL 和选中的文字。
6. 在侧边栏输入问题再发送，stub 会回显问题。

stub 只用于验证扩展链路，不包含任何模型能力，也不会访问网络。它不校验 `hello.token`，所以即使扩展还没填令牌也能完成 stub 握手；生产环境应把相同的协议接到 Coopanion 桌面端的 agent 上，桌面端会校验令牌。

可选参数：

```bash
node tools/stub-agent-server.mjs --port 17789 --path /coopanion/browser --delay 40
```

---

## 10. 一个最小的 agent 实现草图

```js
// Node 伪代码；实际实现可以用 Coopanion Core 的任何语言/框架
wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'ready', protocol: 1, agent: { name: 'Coopanion', version: '0.2.28' } }));
  ws.on('message', async (raw) => {
    const msg = JSON.parse(raw);
    if (msg.type === 'ping') return ws.send(JSON.stringify({ type: 'pong', at: msg.at }));
    if (msg.type !== 'ask') return;
    for await (const chunk of agent.answer({ selection: msg.selection, page: msg.page, question: msg.question, action: msg.action })) {
      ws.send(JSON.stringify({ type: 'delta', id: msg.id, text: chunk }));
    }
    ws.send(JSON.stringify({ type: 'done', id: msg.id, reason: 'stop' }));
  });
});
```

关键是：**agent 负责模型、人格、记忆和工具；扩展只负责采集划词、传页面标题/URL、显示回复。**
