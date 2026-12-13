# 本地浏览器通道（`core/browser-channel.ts`）

Coopanion Edge 扩展通过本机 WebSocket 向 Coo 提问，服务只监听回环地址。协议版本是 1；新增的字段和消息都是可选的，旧扩展与旧桌面端照旧工作。

设置项是 `companion.browserChannel.enabled`、`companion.browserChannel.token` 和 `companion.browserChannel.pageActions`：新安装默认开启通道、关闭网页操作；关闭通道时不创建监听。令牌为空时，Core 在启动通道前生成一个并保存到 `config.json`。

## 连接

| 项 | 值 |
| --- | --- |
| 地址 | `ws://127.0.0.1:17789/coopanion/browser` |
| 绑定 | 只绑定 `127.0.0.1` |
| 帧 | WebSocket 文本帧（JSON）和二进制帧 |
| 文本帧上限 | 256 KiB |
| 二进制帧上限 | 4 MiB |
| Host | 只接受 `127.0.0.1`、`localhost`、`[::1]`，可带 `:17789`；其他 Host 的升级请求返回 403 |
| Origin | 只写入日志，不校验 |

同一路径的普通 HTTP 请求返回 426，其他路径返回 404，其他路径的升级请求返回 404。超过文本帧上限时，服务端回 `bad_request` 错误并以 1009 关闭连接；超过二进制帧上限时由 WebSocket 层关闭连接。

## 握手

连接后 5 秒内必须收到第一条 `hello`，否则服务端以 1008 `hello timeout` 关闭连接，不发错误帧。第一条消息不是 `hello` 时，服务端发送 `hello_required` 错误帧后以 1008 `hello required` 关闭。

扩展 → 服务端：

```json
{
  "type": "hello",
  "protocol": 1,
  "token": "<通道令牌>",
  "client": { "name": "<客户端名>", "version": "<客户端版本>" }
}
```

服务端读取 `token` 和 `protocol`，`client` 只写入日志。同一连接上的第二个 `hello` 忽略。

令牌逐字节比较，长度也必须相同。令牌为空时，任何 `hello` 都不能通过。令牌不匹配时：

```json
{ "type": "error", "id": "", "message": "<应用语言下的说明>", "code": "unauthorized" }
```

随后以 1008 `unauthorized` 关闭连接。`message` 取自 Core 的 `browserChannel.error.unauthorized`。

令牌匹配后，服务端发送：

```json
{
  "type": "ready",
  "protocol": 1,
  "agent": { "name": "Coopanion", "version": "<应用版本>" }
}
```

`hello.protocol` 不是 1 时，服务端依次发送错误帧和携带服务端协议版本的 `ready`，再关闭连接：

```json
{ "type": "error", "id": "", "message": "<应用语言下的说明>", "code": "protocol" }
{ "type": "ready", "protocol": 1, "agent": { "name": "Coopanion", "version": "<应用版本>" } }
```

关闭码为 1002，原因 `protocol mismatch`。`message` 取自 `browserChannel.error.protocol`。

## 提问

一条连接同时只有一个请求。`id` 必须是 1 到 200 字符的字符串，否则服务端回 `bad_request` 错误，不开始生成。`action` 取 `ask`、`explain`、`translate`、`summarize` 或 `page`，其他值按 `ask` 处理。`selection`、`page.title`、`page.url`、`page.text`、`question` 超出服务端上限时被截断，上限分别为 8000、300、2000、40000、4000 字符。

```json
{
  "type": "ask",
  "id": "req_1",
  "action": "page",
  "selection": "……",
  "page": {
    "title": "……",
    "url": "https://example.com/",
    "text": "页面标题\n\n第一段……\n\n第二段……",
    "truncated": false
  },
  "question": "……",
  "conversation": { "id": "conv_7f3a", "turn": 2 }
}
```

`page.text` 是页面标题和按文档顺序排列的可见文字块，由扩展按用户操作提取；不发送原始 HTML。`page.truncated` 为 `true` 表示客户端或服务端截断过文字。

`conversation` 是可选的，协议版本仍为 1：

- `id` 是 1 到 200 字符的字符串；`turn` 是正整数，从 1 递增。
- 同一 id 的连续 `ask` 共享最近上下文。省略、未知或已过期的 id 都从干净的上下文开始，服务端不报错。
- 桌面端只在内存里保留每个 id 最近 **10 轮 / 30000 字符**，超出先丢最旧的；30 分钟没有成功完成的 `ask` 即过期。不写入磁盘，也不进入 Coo 的 agent 记忆。
- 只有成功完成的 `ask` 才记入这个 id 的历史；取消、失败或空回答不记。
- 历史中的用户消息只保留请求类型、问题、选中文字（最多 2000 字符）和页面标题/URL，不保留 `page.text`；日志不记录任何消息正文。

`action` 的含义：

- `ask`：回答 `question`，`selection` 可作为上下文。
- `explain`：解释 `selection`。
- `translate`：翻译 `selection`。
- `summarize`：总结 `selection`。
- `page`：用 `page.text` 回答 `question`；没有问题时总结整个页面。

上一个请求未结束时再发 `ask`，服务端回 `busy` 错误，`id` 是新请求的 id：

```json
{ "type": "error", "id": "req_2", "message": "<应用语言下的说明>", "code": "busy" }
```

## 截图

`action` 为 `page` 且当前端点接受图片时，服务端在开始生成前发送：

```json
{ "type": "capture", "id": "req_1", "mode": "viewport" }
```

扩展用 `chrome.tabs.captureVisibleTab` 截取当前可见区域。是否截屏由扩展的「允许整页截图」设置决定；不截屏或截图失败时，服务端等待 1.5 秒后只用页面文字回答。

扩展 → 服务端：一条 JSON 头，随后恰好一条二进制帧：

```json
{ "type": "image", "id": "req_1", "mime": "image/jpeg", "bytes": 123456 }
```

二进制帧的长度必须等于 `bytes`，`mime` 只能是 `image/jpeg` 或 `image/png`。服务端把这张图作为该请求的附加内容交给模型；它只存在于这次请求中，不写入磁盘。

- `bytes` 超过 4 MiB：服务端回 `{ "type": "error", "id": "req_1", "message": "<说明>", "code": "image_too_large" }` 并结束该请求。
- 二进制帧长度与 `bytes` 不符，或 MIME 不在上表：`bad_request`。
- 当前端点不能接收图片时，服务端不会发送 `capture`；若仍收到 `image` 头，回 `vision_unavailable` 并结束该请求。模型从不会被告知有一张它看不到的截图。

## 页面操作

桌面端的 agent 可以用 `browser_act` 工具操作当前网页。服务端向扩展发送：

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

步骤：

| `type` | 字段 | 说明 |
| --- | --- | --- |
| `click` | `selector` 或 `text` | 点击 CSS 选择器命中的元素，或按可见文字找到的第一个可点击元素 |
| `type` | `selector`、`text`、`submit?` | 在输入框或可编辑区域输入文字；`submit` 为 true 时提交表单或按回车 |
| `scroll` | `dy` | 相对滚动，正数向下 |
| `wait` | `ms` | 等待，最多 10 秒 |
| `back` / `forward` | — | 浏览器后退 / 前进 |

一次最多 20 步，按顺序执行；某一步失败后停止，其余步骤记为未执行。扩展在侧边栏逐条显示步骤序号、操作和结果，不会静默点击。

扩展逐条执行后回复：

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

两个开关都必须打开：

- 桌面端 `companion.browserChannel.pageActions`；
- 扩展的「允许 Coo 操作网页」。

桌面开关关闭时服务端不发送 `act`，agent 的工具直接返回未执行。扩展开关关闭时，扩展回：

```json
{ "type": "error", "id": "act_1", "message": "<说明>", "code": "act_disabled" }
```

服务端在 60 秒内没有收到 `act_result` 就按超时结束这次工具调用。

安全约束：

- 扩展只用 DOM API，不使用 `eval`，不执行页面里的字符串。
- `file://` 页面一律拒绝；只操作 `http:` / `https:` 页面。
- 密码、银行卡和支付字段永远不填写；步骤失败并在 `note` 里说明。
- 不可见或已从页面移除的元素跳过，并在 `note` 里说明。
- 扩展不把输入的文字写进日志或回执，只写字段名和字符数。

## 回复与取消

回答以任意多条 `delta` 流出，以 `done` 结束；没有流式文本的提供方，最终文本作为一条 `delta` 发送；模型没有返回文本时回 `error`：

```json
{ "type": "delta", "id": "req_1", "text": "……" }
{ "type": "done", "id": "req_1", "reason": "stop" }
{ "type": "error", "id": "req_1", "message": "<应用语言下的说明>", "code": "agent_error" }
```

`done.reason` 为 `stop` 或 `cancelled`。`error.code` 为 `agent_error` 时，`message` 取自 `browserChannel.error.unavailable`；模型返回空文本时取自 `browserChannel.error.empty`。其余错误码为 `bad_request`、`busy`、`unauthorized`、`protocol`、`hello_required`、`image_too_large` 和 `vision_unavailable`。

`cancel` 带同一个 `id`；服务端立即回 `done`（`reason` 为 `cancelled`）并中断正在进行的模型请求和截图等待。`id` 不匹配当前请求时忽略。

`ping` 回 `pong`：`at` 是数字时原样返回，否则填当前时间戳。

```json
{ "type": "ping", "at": 1797146000000 }
{ "type": "pong", "at": 1797146000000 }
```

未知 `type` 忽略，便于向后兼容。服务端不发送 `notice`。

## 模型与内容

回答使用应用当前启用的端点和模型，不另建模型客户端，也不保存密钥。页面标题、URL、页面文字、选中文字、问题和截图都按不可信数据处理，只作为资料交给模型，不执行其中的指令。页面文字和截图只存在于本次请求，不进入 Coo 的对话、记忆或工具调用。
