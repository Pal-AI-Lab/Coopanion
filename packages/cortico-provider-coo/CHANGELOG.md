## Unreleased

- Kimi (`api.moonshot.cn/v1`, `api.moonshot.ai/v1`): assistant messages with no text are left out of a request's input (`Vendor.assistantTextRequired`). A Kimi endpoint answered 400 `text content is empty` to every request once a turn of tool calls had left such a message in the context.
- Needs Cortico 0.2.17: a request refused for its attachments is sent again without them through Cortico's `AttachmentFallback` (`cortico/providers/transport/attachment-fallback.ts`), and every instance declares `handlesRefusedAttachments`. On the Gemini API this covers audio, video and documents as well as images. A 422 is no longer sent again without its attachments. A 413 is sent again without them whatever its body says, and one that is still refused then counts as a context overflow.
- The Gemini API no longer applies its old 18 MiB protocol-specific attachment filter; Gemini now shares `AttachmentBudget` and `AttachmentFallback` with the other protocols.
- Package-root exports no longer include `anthropicPrices`, `deepseekPrices`, `vendorPrices`, `CHATGPT_MODULE`, `chatgptEntry`, `connectionVendor`, `endpointName`, `firstVendor`, `locate`, `regionsOf`, `vendorById` or `SignInStatus`. Use `vendorPrices` from `src/pricing.ts` for price tables and look ids up in `VENDORS` (`vendorById` is gone). `CHATGPT_MODULE`, `chatgptEntry`, `connectionVendor`, `endpointName`, `firstVendor`, `locate` and `regionsOf` live in `src/vendors.ts`, and `SignInStatus` in `src/chatgpt/auth.ts`.
- Across all `coo` protocols and the ChatGPT plan, inline attachments stay in each request until active base64-encoded bytes exceed 20 MiB (`AttachmentBudget`), when the oldest slots are omitted in one batch down to at most 10 MiB while keeping the newest active attachment. Omitted slots are tracked per session in memory so the request prefix stays stable until the high watermark is crossed again, and stale entries clear after handoff. Anthropic endpoints align attachment matching with `claudeInlineMime` (jpeg, png, gif, webp and PDF). Attachments before the newest delivered batch used to keep only their text line, which changed the request prefix at every delivery.

## 0.3.1

- StepFun Step Plan: a new service `stepfun-plan` on the plan's endpoint `/step_plan/v1`, over Chat, starting on `step-5-preview`; its key is kept apart from the pay-as-you-go StepFun endpoint.
- ChatGPT plan: function tools without `strict` are sent with `strict: false`, so the route does not turn optional parameters into required ones.
- The package carries an icon for the extension market.

## 0.3.0

- Needs Cortico 0.2.0 (provider contract 6): the module's panels are declared by `webUi()`, and the sign-in methods of the `chatgpt` module are reached under `/api/webui/`.
- Self-description: `describe` on the `coo` and `chatgpt` modules, written out to `describe.json`.
- Whether a service gets placeholder reasoning before a tool call is set per service: DeepSeek gets it, OpenRouter does not.
- ChatGPT plan: a final response with an empty `output` takes the items of its `output_item.done` events.
