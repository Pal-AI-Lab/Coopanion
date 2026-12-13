# 隐私政策 · Privacy Policy

**Coopanion 浏览器伙伴 / Coopanion Browser Companion**

最后更新：2026-12-13

## 中文

这个扩展是一个瘦客户端。它自己不含模型、不存 API Key、不调用任何云端接口。

**收集什么。** 只在你主动发起时读取：当前页面的标题、地址、正文文字，你选中的文字，以及你输入的问题。它不会在后台读取、不会定时扫描、不会记录你的浏览历史。

**送到哪里。** 全部送到你本机的 Coopanion 桌面应用，地址是 `ws://127.0.0.1:17789`（回环地址，只在这台电脑内部）。除此之外唯一的网络请求是只读的本机状态探测 `http://127.0.0.1:17788/api/status`。**没有任何数据被上传到开发者或第三方的服务器，也没有「连不上就退回云端」的路径。**

**保存多久。** 多轮对话上下文只保存在内存里，最多 10 轮 / 30000 字符，空闲 30 分钟清空，不写入磁盘。通道令牌和几个开关存在浏览器的 `chrome.storage.local` 里，只在本机。

**怎么删除。** 关闭侧边栏即清空当前会话；点面板上的「新对话」立刻清空；卸载扩展会删掉本机保存的令牌和开关。

**不碰什么。** 不自动点击、不自动填表、不搬运登录态、不读写本机文件。`file://` 页面不注入。密码、银行卡、支付、验证码这类字段和按钮一律跳过。

**联系。** 有问题请在本项目仓库提 issue：https://github.com/qinmuxue87-gif/Coopanion/issues

## English

This extension is a thin client. It contains no model, stores no API key, and calls no cloud service.

**What it reads.** Only when you start it: the title, URL and extracted text of the current page, the text you selected, and the question you typed. It does not read in the background, does not scan on a timer, and does not record your browsing history.

**Where it goes.** Everything goes to the Coopanion desktop app on your own machine at `ws://127.0.0.1:17789` (loopback only). The only other network request is a read-only local status probe at `http://127.0.0.1:17788/api/status`. **No data is uploaded to the developer or any third party, and there is no fallback-to-cloud path.**

**How long it is kept.** Conversation context lives in memory only: at most 10 turns / 30,000 characters, cleared after 30 minutes idle, never written to disk. The channel token and a few switches are kept in the browser's `chrome.storage.local` on this machine.

**How to delete it.** Close the side panel to clear the current conversation; press New chat in the panel to clear it immediately; uninstalling the extension removes the token and switches stored locally.

**What it never does.** No automatic clicking, no form filling, no carrying login state, no reading local files. `file://` pages are not injected. Password, card, payment and verification-code fields and buttons are skipped.

**Contact.** Please open an issue in this repository: https://github.com/qinmuxue87-gif/Coopanion/issues
