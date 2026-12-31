## Unreleased

- Needs Cortico 0.3.0 (`engines.cortico`): `ResponsesProvider` comes from `cortico/providers/transport/responses.ts`.
- `src/connect.ts` exports `moduleLoaded(call)`: whether Core has this module.
- A failed connection test shows the hint and the service's error apart by a space, without a middle dot; the thinking levels read `Thinking: fast` instead of `Thinking · fast`.
- The app's guide and Start page write only the endpoints they made (`options.startPage`), which the endpoint editor's save takes from them; otherwise they make one under a free name. An endpoint without the mark counts as theirs when it has the name they give. Connecting a ChatGPT plan uses the endpoint in use or one already signed in, without a new sign-in.
- The clients no longer take `keepThinking`: Cortico 0.3.0 always keeps past reasoning, so the branches that dropped it are gone.

## 0.4.0

- The Anthropic SDK is loaded by the first request that uses it, not with the package.
- The `chatgpt` module is gone: a ChatGPT plan's endpoint is a `coo` endpoint (`kind: "coo"`) whose `baseUrl` is `https://chatgpt-plan.invalid`, an address that cannot exist and only names the plan, and the package has the one module its default export gives. Requests still go to `https://api.openai.com/v1` with the account's tokens. The sign-in panel `chatgpt` moved from page `llm:chatgpt` to `llm:coo`. `describe.auth` lists `oauth` beside `api-key`.
- Package-root exports: `CHATGPT_PROVIDER` and `chatgptModule` are replaced by `cooModule` and `chatgptPlan` (`cooModule(chatgptPlan(service, stateRoot, fetchImpl))` builds the module against other services). `CHATGPT_MODULE` and `connectionVendor` left `src/vendors.ts`: use `isChatGPT(kind, baseUrl)` and `locate(baseUrl)`.
- An endpoint saved as `kind: "chatgpt"` needs `kind: "coo"` and that `baseUrl` before the module can load it; its tokens are kept. Coopanion rewrites such endpoints at startup (`core/seed.ts`).
- A ChatGPT plan's tokens are stored in the endpoint directory's `account.env`. Cortico's revision of an endpoint covers `.env`, so a sign-in, a sign-out or an hourly refresh no longer refuses the settings page's next save. `CHATGPT_*` lines in `.env` move there the first time the account is read, or for every endpoint at once with `moveChatGPTAccounts(root)`. A version before this one reads only `.env` and needs a new sign-in.
- The module lays out Cortico's endpoint editor (`layout`): the protocol beside the address, with the one the address picks as its default; sampling, the retry wait and the key's variable under advanced settings. Under a Cortico without layouts the editor stays as it was.
- The sign-in panel ships its browser side (`cortico.webUiClient`, built by `pnpm run build`): the account's name and picture, signing in from an endpoint not saved yet, and signing out. Signing in gives an endpoint whose model the plan does not list the plan's first model. Deleting a plan's endpoint signs it out (`onDelete`).
- Kimi (`api.moonshot.cn/v1`, `api.moonshot.ai/v1`): assistant messages with no text are left out of a request's input (`Vendor.assistantTextRequired`). A Kimi endpoint answered 400 `text content is empty` to every request once a turn of tool calls had left such a message in the context.
- Needs Cortico 0.2.17: a request refused for its attachments is sent again without them through Cortico's `AttachmentFallback` (`cortico/providers/transport/attachment-fallback.ts`), and every instance declares `handlesRefusedAttachments`. On the Gemini API this covers audio, video and documents as well as images. A 422 is no longer sent again without its attachments. A 413 is sent again without them whatever its body says, and one that is still refused then counts as a context overflow.
- The Gemini API no longer holds a request's inline attachments to 18 MiB: a request the service refuses for them goes through `AttachmentFallback`, as on the other protocols.
- Package-root exports no longer include `anthropicPrices`, `deepseekPrices`, `vendorPrices`, `CHATGPT_MODULE`, `chatgptEntry`, `connectionVendor`, `endpointName`, `firstVendor`, `locate`, `regionsOf`, `vendorById` or `SignInStatus`. Use `vendorPrices` from `src/pricing.ts` for price tables and look ids up in `VENDORS` (`vendorById` is gone). `CHATGPT_MODULE`, `chatgptEntry`, `connectionVendor`, `endpointName`, `firstVendor`, `locate` and `regionsOf` live in `src/vendors.ts`, and `SignInStatus` in `src/chatgpt/auth.ts`.
- Every attachment in the context goes out with each request until handoff. Attachments before the newest delivered batch used to keep only their text line, which changed the request prefix at every delivery.
- The Anthropic API client holds `Retry-After` to the endpoint's `maxRetryAfterMs`, and both it and a ChatGPT plan's usage-limit pause end when Core stops waiting for a retry (`retryWaitSignal`, sent when another endpoint is made current). The request then fails with the error it was waiting on.

## 0.3.1

- StepFun Step Plan: a new service `stepfun-plan` on the plan's endpoint `/step_plan/v1`, over Chat, starting on `step-5-preview`; its key is kept apart from the pay-as-you-go StepFun endpoint.
- ChatGPT plan: function tools without `strict` are sent with `strict: false`, so the route does not turn optional parameters into required ones.
- The package carries an icon for the extension market.

## 0.3.0

- Needs Cortico 0.2.0 (provider contract 6): the module's panels are declared by `webUi()`, and the sign-in methods of the `chatgpt` module are reached under `/api/webui/`.
- Self-description: `describe` on the `coo` and `chatgpt` modules, written out to `describe.json`.
- Whether a service gets placeholder reasoning before a tool call is set per service: DeepSeek gets it, OpenRouter does not.
- ChatGPT plan: a final response with an empty `output` takes the items of its `output_item.done` events.
