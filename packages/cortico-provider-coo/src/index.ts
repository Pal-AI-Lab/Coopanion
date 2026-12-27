/**
 * Coo Pet Provider: one Cortico provider module for the model services Coo can talk through. Which
 * service and platform an endpoint is comes from its base URL (`locate`), and the platform decides
 * the protocol (`Site.protocol`): OpenAI-compatible Responses (stateless, past reasoning replayed as
 * plain text, or as the signed blocks for `encryptedReasoning` services) or Chat Completions,
 * Anthropic's Messages API, or the Gemini API. `options.protocol` overrides it; an endpoint on any
 * other URL uses Responses without it. An endpoint is plain Cortico config and nothing else is stored.
 * An endpoint at the ChatGPT plan's base URL has no key: it is signed in with the account, and its
 * availability, sign-in panel and client are the plan's (chatgpt/index.ts).
 *
 * Thinking is a four-step choice: off sends `reasoning.effort = none`, the others low / high /
 * max, each rewritten to the value a service documents where it takes other ones (`effortOf`); the
 * Messages and Gemini APIs get the levels in their own form. Images are sent only when the endpoint
 * is marked multimodal, and on the Gemini API so are audio, video and documents, on Responses services marked `audioInput` audio,
 * which stays in the message or tool result that carries it; tool results may carry images too, which move to a user message after the
 * results on Chat and for `toolOutputText` services on Responses. Every attachment in the context goes out with each request;
 * a request the service rejects for its attachments is sent again without them (Cortico's `AttachmentFallback`). Prices are built in for DeepSeek, OpenAI, Anthropic, Gemini and xAI.
 * Streamed reasoning from services marked `lenientReasoning` is rewritten into standard events
 * (`LenientReasoningAssembly`). `nonStreamingResponses` services use a non-streaming fallback so
 * tools execute only after the complete response has been read and validated. `assistantTextRequired`
 * services are sent no assistant message without text.
 */
import type { BaseProvider, ProviderModule, ProviderInstance } from 'cortico/providers/base.ts';
import type { LLMProviderEntry, ReasoningTier } from 'cortico/core/types.ts';
import type { ConfigGroup } from 'cortico/core/config-schema.ts';
import type { Language } from 'cortico/core/language.ts';
import type { ConnectionLayoutGroup } from 'cortico/providers/webui/types.ts';
import { isContextOverflow } from 'cortico/providers/transport/errors.ts';
import { AttachmentFallback } from 'cortico/providers/transport/attachment-fallback.ts';
import { ModelCatalog } from 'cortico/providers/openai-responses-compat/native.ts';
import { ClaudeProvider } from './anthropic/client.ts';
import { VendorChat } from './chat.ts';
import { GeminiProvider, listGeminiModels } from './gemini/client.ts';
import { geminiInlineMime } from './gemini/wire.ts';
import { vendorPrices } from './pricing.ts';
import { VendorResponses, responsesAudioMime } from './responses.ts';
import { cooText } from './strings.ts';
import { plainRemote } from './address.ts';
import { CHATGPT, COO_MODULE, PROTOCOLS, VENDORS, defaultProtocol, effortOf, locate, siteOf, vendorOf, vendorName, type Language as VendorLanguage, type Protocol } from './vendors.ts';
import { SIGN_IN_PANEL, chatgptPlan, type ChatGPTPlan } from './chatgpt/index.ts';

/** vendors.ts spells out Cortico's `Language`; this stops compiling when the two differ. */
const SAME_LANGUAGES: [Language, VendorLanguage] extends [VendorLanguage, Language] ? true : never = true;

type CooText = ReturnType<typeof cooText>;

/** The four thinking levels, labelled from `t`. */
const tiers = (t: CooText['tiers']): ReasoningTier[] => [
  { id: 'off', label: t.off, thinking: false },
  { id: 'low', label: t.low, thinking: true, effort: 'low' },
  { id: 'high', label: t.high, thinking: true, effort: 'high' },
  { id: 'max', label: t.max, thinking: true, effort: 'max' },
];

export interface CooOptions {
  /** Unset: the listed service's own protocol, Responses for any other URL. */
  protocol?: Protocol;
}

const cooOptions = (entry: LLMProviderEntry): CooOptions => (entry.options ?? {}) as CooOptions;

/** The longest Anthropic model list read; listing stops there. */
const MODELS_MAX = 2000;

export const protocolOf = (entry: LLMProviderEntry): Protocol =>
  cooOptions(entry).protocol ?? defaultProtocol(entry.baseUrl);

/** The Messages API states an oversized prompt as `prompt is too long`, the Gemini API as a token count over the maximum. */
function contextOverflow(error: { status: number; body: string }): boolean {
  return isContextOverflow(error)
    || (error.status === 400 && /prompt is too long|exceeds? the (model's )?context|input token count.*exceeds the maximum/i.test(error.body));
}

/** The module's own fields; the protocol's default is the one the endpoint's address picks. */
function optionsGroup(name: string, entry: LLMProviderEntry, t: CooText): ConfigGroup {
  return {
    id: `llm.coo.${name}`,
    owner: 'provider:coo',
    schema: {
      type: 'object', title: name,
      properties: {
        [`providers.${name}.options.protocol`]: {
          type: 'string', enum: [...PROTOCOLS], default: defaultProtocol(entry.baseUrl), title: t.protocol, description: t.protocolHint,
        },
      },
    },
  };
}

/** The endpoint's base URL is the ChatGPT plan's. */
const onPlan = (entry: LLMProviderEntry): boolean => vendorOf(entry.baseUrl) === CHATGPT;

function normalize(entry: LLMProviderEntry): LLMProviderEntry {
  const options: Record<string, unknown> = { ...entry.options };
  // a ChatGPT plan has one address and one route
  const plan = onPlan(entry);
  if (options.protocol === '' || plan) delete options.protocol;
  return { ...entry, ...(plan ? { baseUrl: siteOf(CHATGPT, 'cn').baseUrl } : {}), options };
}

/**
 * Attachment types an endpoint takes: images when it is marked multimodal, on the Gemini API also audio, video and documents,
 * and on a Responses service with `audioInput` also audio.
 */
function takes(entry: LLMProviderEntry, mime: string): boolean {
  return entry.multimodal === true && (mime.startsWith('image/')
    || (protocolOf(entry) === 'gemini' && geminiInlineMime(mime) !== null)
    || (protocolOf(entry) === 'responses' && vendorOf(entry.baseUrl)?.audioInput === true && responsesAudioMime(mime) !== null));
}

/**
 * The editor's groups: the protocol beside the address; generation, the retry wait and the key's variable
 * under advanced. One list for every endpoint: the account panel draws a ChatGPT plan's sign-in and
 * nothing for the others, and Coopanion's editor leaves out what an endpoint has no use for (`inEditor`).
 */
const layout = (t: ReturnType<typeof cooText>): ConnectionLayoutGroup[] => [
  { id: 'connection', title: t.layout.connection, items: [{ field: 'baseUrl' }, { option: 'protocol' }, { field: 'key' }, { panel: SIGN_IN_PANEL }] },
  { id: 'model', title: t.layout.model, items: [{ field: 'model' }, { field: 'reasoning' }, { field: 'serviceTier' }, { field: 'multimodal' }] },
  { id: 'pricing', title: t.layout.pricing, defaultOpen: false, items: [{ field: 'pricing' }] },
  { id: 'advanced', title: t.layout.advanced, defaultOpen: false, items: [
    { caption: t.layout.generation }, { field: 'temperature' }, { field: 'maxTokens' }, { field: 'contextWindow' },
    { caption: t.layout.requests }, { field: 'maxRetryAfterMs' },
    { caption: t.layout.key }, { field: 'secret' },
  ] },
];

/** The module with `plan` for its ChatGPT endpoints; tests pass one built on local fakes. */
export const cooModule = (plan: ChatGPTPlan = chatgptPlan()) => ({
  id: COO_MODULE,
  title: 'Coo Pet Provider',
  description: 'DeepSeek, Qwen, Kimi, GLM, Doubao, MiniMax, StepFun, Baidu Qianfan, OpenRouter, TrustedRouter, OpenAI, Anthropic, Gemini and xAI by API key; a ChatGPT plan by signing in.',
  describe: { protocols: ['openai-responses', 'openai-chat', 'anthropic-messages', 'gemini'], auth: ['api-key', 'oauth'], local: false, input: ['text', 'image', 'audio', 'video'] },
  localize: (language) => {
    const t = cooText(language);
    return { description: t.description([...VENDORS, CHATGPT].map((v) => vendorName(v, language))), reasoningTiers: tiers(t.tiers) };
  },
  defaultBaseUrl: siteOf(VENDORS[0]!, 'cn').baseUrl,
  baseUrlSuggestions: VENDORS.flatMap((v) => Object.values(v.sites).map((s) => s.baseUrl)),
  reasoningTiers: tiers(cooText('en').tiers),
  serviceTiers: [],
  normalize,
  availability: (name, entry, language) => (onPlan(entry) ? plan.availability(name, entry, language) : { ready: true }),
  config: (name, entry, language) => (onPlan(entry) ? [] : [optionsGroup(name, entry, cooText(language))]),
  webUi: (host) => ({ ...plan.webUi(host), layout: layout(cooText(host.language)) }),
  onDelete: async (name, entry, stateDir) => { if (onPlan(entry)) await plan.onDelete(name, entry, stateDir); },
  validateEntry: (entry, language) => {
    const { protocol } = cooOptions(entry);
    if (protocol !== undefined && !PROTOCOLS.includes(protocol))
      throw new Error(cooText(language).badProtocol(PROTOCOLS.join(' / ')));
    if (plainRemote(entry.baseUrl)) throw new Error(cooText(language).httpRemote);
  },
  accepts: (entry, _spec, mime) => takes(entry, mime),
  prices: (entry, _request, at) => vendorPrices(vendorOf(entry.baseUrl)?.id, at.startedAt),
  contextOverflow,
  create(name: string, entry: LLMProviderEntry, host): ProviderInstance {
    if (onPlan(entry)) return plan.create(name, entry, host);
    if (plainRemote(entry.baseUrl)) {
      // an endpoint saved before the rule stays listed; each request fails before anything is sent
      const client = new VendorResponses({ baseUrl: entry.baseUrl, log: host.log }, {});
      client.respond = () => Promise.reject(new Error(cooText('en').httpRemote));
      return { client };
    }
    const apiKey = entry.secret ? host.secret(entry.secret) : undefined;
    const current = () => host.currentEntry?.() ?? entry;
    const located = locate(entry.baseUrl);
    const vendor = located?.vendor ?? null;
    const protocol = protocolOf(entry);
    const media = { enabled: () => current().multimodal === true, read: host.readBlob };
    /** `client` behind the attachment fallback, declared so that `ProviderRegistry.bind` adds no second one. */
    const withFallback = (client: BaseProvider) => ({
      client: new AttachmentFallback(client, {
        media, contextOverflow, accepts: (mime) => takes(current(), mime), log: host.log,
      }),
      handlesRefusedAttachments: true,
    });
    const compatibilityKey = () => [vendor?.id ?? 'coo', name, ...(protocol === 'responses' ? [] : [protocol])];
    const stated = (model: string) => vendor?.contextWindows?.[model];
    // the listing carries the windows the vendor table states, so the console fills them in instead of asking
    const withStated = <M extends { id: string; contextWindow?: number }>(models: M[]) =>
      models.map((model) => (stated(model.id) ? { ...model, contextWindow: stated(model.id) } : model));

    if (protocol === 'anthropic') {
      const client = new ClaudeProvider({ baseUrl: entry.baseUrl, apiKey, keepThinking: host.keepThinking, log: host.log, media });
      const windows = new Map<string, number | undefined>();
      return {
        ...withFallback(client), compatibilityKey,
        contextWindow: (model) => stated(model) ?? windows.get(model),
        listModels: async () => {
          const models = [];
          for await (const model of client.client().models.list()) {
            // the SDK pages on while the service says there is more
            if (models.length >= MODELS_MAX) break;
            const row = model as typeof model & { max_input_tokens?: number; max_tokens?: number };
            windows.set(model.id, row.max_input_tokens);
            models.push({ id: model.id, displayName: model.display_name,
              ...(row.max_input_tokens ? { contextWindow: row.max_input_tokens } : {}), ...(row.max_tokens ? { maxOutputTokens: row.max_tokens } : {}) });
          }
          return withStated(models);
        },
      };
    }
    if (protocol === 'gemini') {
      const windows = new Map<string, number | undefined>();
      return {
        ...withFallback(new GeminiProvider({ baseUrl: entry.baseUrl, apiKey, media, keepThinking: host.keepThinking, log: host.log })),
        compatibilityKey,
        contextWindow: (model) => stated(model) ?? windows.get(model),
        listModels: async () => {
          const models = await listGeminiModels(entry.baseUrl, apiKey ?? '');
          for (const model of models) windows.set(model.id, model.contextWindow);
          return withStated(models);
        },
      };
    }
    const effort = (model: string) => (located ? effortOf(located.vendor, located.site, model) : undefined);
    const headers: Record<string, string> = { ...vendor?.headers, ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) };
    const catalog = new ModelCatalog(() => ({ baseUrl: entry.baseUrl, headers }));
    return {
      listModels: async () => withStated(await catalog.list()),
      contextWindow: (model) => stated(model) ?? catalog.contextWindow(model),
      compatibilityKey,
      ...withFallback(protocol === 'chat'
        ? new VendorChat({ baseUrl: entry.baseUrl, apiKey, media, keepThinking: host.keepThinking, log: host.log, effort, syntheticReasoning: vendor?.syntheticReasoning, extraHeaders: vendor?.headers })
        : new VendorResponses({
          baseUrl: entry.baseUrl,
          apiKey,
          extraHeaders: vendor?.headers,
          log: host.log,
          media,
          keepThinking: host.keepThinking,
          reasoningReplay: vendor?.encryptedReasoning ? 'encrypted' : 'plaintext',
          sendSyntheticReasoning: vendor?.syntheticReasoning,
        }, { effort, lenientReasoning: vendor?.lenientReasoning, nonStreamingResponses: vendor?.nonStreamingResponses, toolOutputText: vendor?.toolOutputText,
          assistantTextRequired: vendor?.assistantTextRequired,
          ...(vendor?.audioInput ? { audio: media } : {}) })),
    };
  },
}) satisfies ProviderModule;

export const COO = cooModule();
export default COO;
export { OFF_PEAK } from './pricing.ts';
export { plainRemote } from './address.ts';
export {
  CHATGPT, VENDORS, defaultRegion, localized, siteOf, vendorEntry, vendorName, vendorOf, vendorsFor,
  type Language, type Localized, type Protocol, type Region, type Site, type Vendor,
} from './vendors.ts';
export { VENDOR_ICONS } from './icons.ts';
export { SIGN_IN_PANEL, USAGE_LIMIT, chatgptPlan, moveChatGPTAccounts, signedIn, usageLimited } from './chatgpt/index.ts';
