# cortico-provider-coo (`src/index.ts`)

Coo Pet Provider:[Cortico](https://github.com/Pal-AI-Lab/Cortico) 的一个 provider 模块(`kind: "coo"`),
接 Coopanion 列出的模型服务。按端点的 `baseUrl` 认出是哪一家、哪个平台,平台决定走哪种协议:

| 协议 | 请求 | 客户端 |
|---|---|---|
| `responses` | `POST <baseUrl>/responses`,不在服务端存历史 | `src/responses.ts`(Cortico 的 `ResponsesProvider`) |
| `chat` | `POST <baseUrl>/chat/completions` | `src/chat.ts`(Cortico 的 `OpenAIHttpClient`) |
| `anthropic` | Messages API,`<baseUrl>/v1/messages`,官方 `@anthropic-ai/sdk` | `src/anthropic/` |
| `gemini` | Gemini API,`<baseUrl>/models/<model>:generateContent`,API Key | `src/gemini/` |

| id | 服务 | 平台 | 协议 | 默认模型 |
|---|---|---|---|---|
| `deepseek` | DeepSeek | `https://api.deepseek.com` | responses | `deepseek-flash` |
| `qwen` | 通义千问 | 国内 `dashscope.aliyuncs.com`,国际 `dashscope-intl.aliyuncs.com`(新加坡) | responses | `qwen3.8-flash` |
| `kimi` | Kimi | 国内 `api.moonshot.cn/v1`,国际 `api.moonshot.ai/v1` | responses | `kimi-k3` |
| `glm` | 智谱 GLM | 国内 `open.bigmodel.cn/api/v1`,国际 Z.ai `api.z.ai/api/paas/v4` | 国内 responses,国际 chat | `glm-5.3-flash` |
| `doubao` | 豆包(火山方舟) | `https://ark.cn-beijing.volces.com/api/v3` | responses | `doubao-seed-2-1-lite-260915` |
| `minimax` | MiniMax | 国内 `api.minimax.cn/v1`,国际 `api.minimax.io/v1` | responses | `MiniMax-M3` |
| `stepfun` | 阶跃星辰 | `https://api.stepfun.com/v1` | responses | `step-3.7-flash` |
| `stepfun-plan` | 阶跃 Step Plan | `https://api.stepfun.com/step_plan/v1` | chat | `step-5-preview` |
| `qianfan` | 百度千帆 | `https://qianfan.baidubce.com/v2` | chat | `glm-5.3-flash` |
| `openrouter` | OpenRouter | `https://openrouter.ai/api/v1` | responses | `deepseek/deepseek-v4.1-flash` |
| `trustedrouter` | TrustedRouter | `https://api.trustedrouter.com/v1` | chat | `deepseek/deepseek-v4.1-flash` |
| `openai` | OpenAI | `https://api.openai.com/v1` | responses | `gpt-6-luna` |
| `anthropic` | Anthropic | `https://api.anthropic.com` | anthropic | `claude-haiku-5-5` |
| `gemini` | Gemini | `https://generativelanguage.googleapis.com/v1beta` | gemini | `gemini-4-hydrogen` |
| `xai` | xAI | `https://api.x.ai/v1` | responses | `grok-4.3` |

表在 `src/vendors.ts`,数据取自各家文档(国内平台 2026-09-24,其余 2026-10-08,默认模型和智谱、OpenRouter 的思考档位 2026-10-09 复核，Gemini 4 四个型号 2026-11-19)。默认模型取每家快、便宜、能看图的那档(Gemini 取 `gemini-4-hydrogen`,能听音频);
`Vendor.models` 是另外几个推荐的模型名,任何那一家接受的模型名都能填。**拿真实 Key 跑过的只有 DeepSeek、Anthropic 和阶跃 Step Plan**。

- **哪一家、哪个平台**:按 `baseUrl` 认(`locate` / `vendorOf`),端点里不另存字段。有国内、国际两个平台的服务账号和 Key 不通用,
  各自一个端点:国内用服务 id 作端点名,国际加 `-intl`(`endpointName`)。智谱国内的 Responses 端点在 `/api/v1` 下,不是对话接口的 `/api/paas/v4`。
- **协议**:列出的服务按平台走(`Site.protocol`);`options.protocol` 可改;别的地址不填时走 `responses`。
  MiniMax 的 Responses 使用非流式兼容回退(`nonStreamingResponses`):流中可能提前结束工具项,最终响应也可能修订已结束项;
  等完整响应校验成功后再执行工具,避免空参数调用和已回复后的协议错误重试。工具开始执行前需等待整条响应返回。
- **思考档位**:不思考 / 快 / 标准 / 最深,Responses 发 `reasoning.effort`、Chat 发 `reasoning_effort` = `none` / `low` / `high` / `max`;
  某家文档写明只收别的值时按 `effortOf` 换算(`Vendor.effort`、平台的 `Site.effort`、个别模型的 `Vendor.modelEffort`):千问 `high→medium`、`max→xhigh`;
  Kimi、智谱两个平台的 GLM-5.3 系列、OpenRouter 的 `z-ai/glm-5.3-flash` 没有 `none`,换成 `low`;MiniMax、阶跃星辰(两种计费)没有 `max`,换成 `high`;千帆、智谱的 GLM-4.6V 没写 effort,不发;
  OpenAI 的 `gpt-6.1-sol`、`gpt-6-astra` 没有 `none`;xAI 没有 `max`,换成 `xhigh`,`grok-4.7` 也没有 `none`;
  TrustedRouter 按它模型列表里的 `reasoning.supported_efforts`:`z-ai/glm-5.3-flash` 没有 `none`,换成 `low`;`google/gemini-3.1-flash-lite` 换成 `none→minimal`、`max→high`;`anthropic/claude-haiku-5.5` 没有 `max`,换成 `high`。
  Anthropic 按 `src/anthropic/wire.ts` 的 `thinkingParams`(Haiku 5.5 关思考发 `disabled`,Sonnet 5.5 发 `between_tools`,Opus 5.5 关不掉,改发 low);
  Gemini 按 `src/gemini/wire.ts` 的 `thinkingConfig`(Gemini 3 关不掉,不思考时 Flash-Lite 发 `minimal`、其余发 `low`)。
- **过往推理**:Responses 默认按明文回传;OpenAI、xAI(`encryptedReasoning`)回传服务给的签名块;Chat 按 `reasoning_content` 回传;
  Anthropic 回传 thinking 块和签名,Gemini 回传 `thoughtSignature`,都只回给写出它的端点和模型。
  明文回传时，没记下推理的工具调用前默认补一条占位推理(`syntheticReasoning`,即 Cortico 的 `sendSyntheticReasoning`):
  DeepSeek 不补会回 400;OpenRouter 不补。端点因此回 400 时，桌宠的失败气泡请使用者反馈给开发者。
- **空正文的 assistant 消息**:Kimi(`assistantTextRequired`)的输入里不带正文为空或只有空白的 assistant 消息;只调工具的一轮会在上下文里留下这样一条，
  带着它的请求被回 400 `text content is empty`。上下文里的记录不变，其余服务照发。
- **图片与附件**:端点勾了「多模态」才发。新建端点和选模型时，按那一家列明能看图的模型(`Vendor.vision`)自动勾上或去掉「多模态」。
  Gemini 协议的端点还发音频、视频、PDF 和纯文本(`src/gemini/wire.ts` 的 `geminiInlineMime`),豆包还发音频(见下面「音频」),其余服务只发图片。
  上下文里的每份附件每次请求都发，直到交接。Chat 的工具结果不带图片,图片挪到紧跟其后的一条 user 消息里;
  千问、智谱国内、阶跃星辰、千帆的 Responses 文档写明 `function_call_output.output` 只收字符串(`toolOutputText`),也这样挪。
  带附件的请求被回 413,或被回 400 且不是上下文超限时，去掉这些附件再发一次(Cortico 的 `AttachmentFallback`,四种协议和 ChatGPT 套餐的 client 都套着它，
  实例声明 `handlesRefusedAttachments`;带的附件只算实际附上、端点收的那些);这次被接受，就记下这些附件，之后经这个端点的请求都不带，
  每份的 `[blob …]` 行后补一行 Cortico 的 `attachmentLeftOut`;去掉附件后仍被回 413 的按上下文超限交接。
  记录只在内存里，重启后第一次带上这些附件的请求还会被拒一次。
- **音频**:端点勾了「多模态」时，标了 `audioInput` 的 Responses 服务(豆包)把 wav、mp3、aac、m4a 作为 `input_audio` 发出(`audio_url` 里是 data URL)。录音和 Gemini 一样留在带它的那一项里:user 消息放进 `content`,工具结果放进 `output`,
  排在这一项的图片前面(方舟「创建 Response」两处都收 `input_audio`)。豆包和 Gemini 一样只看「多模态」开关，不按型号列;方舟的音频理解型号是
  doubao-seed-2-1-lite、2-0-lite、2-0-mini,换成不收音频的型号时关掉「语音输入」页的「投递录音」。和别的附件一样，被拒后去掉重发。
- **价目**:`src/pricing.ts` 内置 DeepSeek(错峰价,两个高峰时段按两倍计)、OpenAI、Anthropic、Gemini(付费档)、xAI;别家没有内置价目。
  长提示的第二档价格按 `inputBands` 计;`gemini-3.8-flash` 的现价到 2026-12-31,`gemini-4-carbon`、`gemini-4-argon` 的现价到 2026-11-30,之后开始的请求按页面列的新价。
  Gemini 4 的 `gemini-4-hydrogen`、`gemini-4-neon` 最高思考档发 `xhigh`,其余 Gemini 型号最高发 `high`。
- **标志**:`src/icons.ts`,取自 [@lobehub/icons-static-svg](https://github.com/lobehub/lobe-icons)(MIT)。标志归各自的公司所有,只用来标明是哪一家。TrustedRouter 的是自己画的一把锁,不是它的标志。
- **固定请求头**:`Vendor.headers` 随该服务的请求和模型列表发出。TrustedRouter 带 `X-Title: Coopanion`,其余服务没有。
- **语言**:控制台里的说明、思考档位与协议设置项在 `src/strings.ts`(`zh`、`en`)与 `src/strings.<语言>.ts`(只写译好的顶层键);
  `names` / `keyHint` 按语言给(`localized`);两处都是繁体中文回落简体,其余回落英文;`vendorsFor(language)` 给推荐顺序,
  非中文时豆包、百度千帆、阶跃星辰和阶跃 Step Plan(只收中国大陆账号)放在 `more` 里;`defaultRegion`:中文用国内平台,其余用国际平台。
- **接入流程**:`src/connect.ts` 的 `connectVendor` 经 Cortico WebUI 的 provider 路由给某一家的某个平台建端点
  (密钥存在该端点 `.env` 的 `Vendor.secret` 下,模型按传入的名字,留空用默认)、测试,通过后设为当前端点并恢复运行;
  已有端点留空 Key 时沿用存着的。Coopanion 的桌面引导和「开始」页都用它。

## ChatGPT 套餐

端点的 `baseUrl` 是 `https://chatgpt-plan.invalid` 时,它是 ChatGPT 套餐的端点,由 `src/chatgpt/`(`chatgptPlan`)接手:用 ChatGPT 账号登录(OpenAI 的
[Sign in with ChatGPT](https://developers.openai.com/siwc/token-sharing-open-source/sign-in),开源应用的做法),请求计入该账号的
ChatGPT 套餐。这类端点没有 Key 和协议选项,登录了才可用,不计价。表里的 `CHATGPT`(`vendors.ts`)给界面列出它,模型、思考档位、
上下文窗口沿用 OpenAI 那行;它不在 `VENDORS`(填 Key 的服务)里,`locate` 另外认它的地址。这个地址只标明端点是套餐的:`.invalid` 是保留的顶级域(RFC 2606),不会有真服务，也不向它发请求。
套餐的请求发往 OpenAI 的接口,和填 Key 的 `openai` 端点是同一个地址,所以两者靠 `baseUrl` 区分。

- **登录**(`auth.ts`):授权码 + PKCE(S256),系统浏览器打开授权页,回调在 `127.0.0.1` 上系统分配的端口;第一次用
  `client_id=dynamic_agent_client`、`agent_name_hint=Coopanion` 和端点自己的 `ext_agent_host_id` 注册,回调带回签发的 client id,
  之后的登录和刷新都用它。ID token 按签发方公布的密钥验签,并核对 issuer、audience、过期时间和 nonce;授予的 scope 里要有
  `chatgpt.tokens.use.direct`。
- **存放**:都在端点目录的 `account.env`,每项一行 `CHATGPT_*`(host id、client id、账号、邮箱、access token、过期时间、
  refresh token、scope),整份写临时文件再替换。不放 `.env`:Cortico 给端点算的版本号包含 `.env`,登录、退出和每次刷新都改令牌,
  会让设置页下一次保存被当成冲突。旧版本写在 `.env` 里的 `CHATGPT_*` 行在应用启动时(没赶上的话第一次读账号时)搬到 `account.env`;
  装回旧版本又登录过的,搬过来的覆盖原来的。access token 剩不到 5 分钟或接口回 401/403 时刷新,同一目录的刷新排队共用一次;
  每次刷新换新的 refresh token,写盘后才交出新的 access token。refresh token 不再被接受时删掉令牌,client id 与 host id 保留。
- **请求**(`client.ts`):令牌只发往 `https://api.openai.com/v1`;端点配置里的地址固定为 `https://chatgpt-plan.invalid`。`POST https://api.openai.com/v1/responses`,始终 `stream: true`、`store: false`、整段上下文重放;system 文本进 `instructions`;
  去掉该路由不收的参数(`max_output_tokens`、`temperature`、`top_p`、`service_tier`、`metadata`、`truncation`、`user` 等);
  function / custom 工具放进一个 namespace(`app`),重放的调用带上它的名字。模型表是 `GET https://api.openai.com/v1/models` 里 `visibility: "list"` 的那些,按服务给的顺序。套餐流额外的 `response.metadata` 不进入标准事件解析器。
- **用量上限**:`subscription_sharing_usage_limit_exceeded`(HTTP 429 或流里的 `response.failed`)留在客户端里处理:日志单独记一条,
  5 分钟不发请求，之后重发，上限持续多久就这样等多久;对 Core 来说只是一个慢请求，不算失败，不进连续失败的计数。新事件抢占时等待结束。
  已经流出输出的请求和诊断请求(控制台的测试连接)仍以这个 429 失败;Coopanion 的失败气泡不算它。
- **WebUI 面板方法**:页 `llm:coo` 的面板 `chatgpt`,参数是 ChatGPT 套餐端点的名字:`signIn` 回授权 URL,由调用方送到系统浏览器;`state` 报登录进度,
  登录完成后带上套餐的模型名,端点的模型不在套餐里时换成套餐的第一个(`chosen`);`signOut` 等进行中的刷新写完，删掉令牌并撤销 refresh token。
  从没保存过的端点(`saved` 为 false)不能登录;编辑页有未保存改动时带 `editing`。回调每次登录只接受一次。删除端点时先注销(`onDelete`)。
  别的端点的 `state` 是 null。`connect.ts` 的 `connectChatGPT` 建端点、登录、测试并设为当前端点。
- **编辑页**:`layout` 只有一份，协议和账号面板放进「连接」,温度、最大输出、上下文上限和密钥变量名放进「高级设置」。
  Coopanion 的编辑页按 `connect.ts` 的 `inEditor` 画每个端点用得上的条目:ChatGPT 套餐的端点是账号、模型、思考和接受图片，别的端点没有账号。
  普通 Cortico 的 WebUI 照 `layout` 全画，套餐端点上的地址、Key 和报价不起作用。账号区是本包的浏览器面板 `src/webui/client.ts`,
  `pnpm run build` 打成 `dist/webui.js` 和 `dist/webui.css`(`cortico.webUiClient` / `webUiStyle`),只用框架的类型。登录、状态、注销都作用在端点目录的账号上，编辑页里有没保存的改动也一样;
  从没保存过的端点点登录时先通过 `saveConnection` 保存，保存后重挂的面板接着登录。登录选出套餐模型时，表单没有别的未保存改动就直接保存，
  有的话模型只填进表单，跟着其余改动一起保存。

端点配置示例(`<CORTICO_HOME>/providers/qwen/config.json`,密钥在同目录 `.env` 的 `QWEN_API_KEY`):

```json
{
  "kind": "coo",
  "baseUrl": "https://dashscope.aliyuncs.com/compatible-mode/v1",
  "secret": "QWEN_API_KEY",
  "spec": { "model": "qwen3.8-flash", "thinking": true, "reasoningEffort": "high", "maxTokens": 8192 },
  "multimodal": true
}
```

在 Coopanion 里它随应用注册;单独使用时按 Cortico 的扩展方式安装(`cortico.kind = provider`,`api = 5`)。
