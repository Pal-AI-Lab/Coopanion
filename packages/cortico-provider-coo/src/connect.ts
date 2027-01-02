/**
 * Connecting a service through the provider routes of Cortico's WebUI, as the app's guide and its Start
 * page do: each service gets one endpoint of theirs for each of its platforms, so switching back and
 * forth keeps each key. They write only those (`ofStartPage`); an endpoint made or saved in the endpoint
 * editor stays as it is, and a new one beside it takes a free name (`freeName`). A ChatGPT plan is signed
 * in instead (`connectChatGPT`), through the module's WebUI panel methods. `call` is the caller's way to
 * reach the WebUI routes (fetch in the Core, the settings window's own api in the browser); nothing here
 * imports Node or the DOM.
 */
import type { ConnectionLayoutItem } from 'cortico/web/shared/webui-protocol.ts';
import { CHATGPT, COO_MODULE, chatgptEntry, endpointName, isChatGPT, locate, ofStartPage, vendorEntry, type Region, type Vendor } from './vendors.ts';

/** GET when `body` is left out, POST otherwise; throws on an error status. */
export type WebUiCall = <T>(path: string, body?: unknown) => Promise<T>;

export interface Connection {
  /** The active endpoint has its model and key and its module is available. */
  ready: boolean;
  /** Which service the active endpoint is, when it is one of these. */
  vendor: Vendor | null;
  /** Which of the service's platforms; null for a service with one platform. */
  region: Region | null;
  model: string;
}

export interface ConnectResult { ok: boolean; why: string | null; ms: number | null }

interface Status { modelConnection?: { name: string; ready: boolean; model: string | null; module: string; baseUrl?: string } | null }
interface Entry { kind: string; baseUrl: string; spec?: { model?: string }; options?: Record<string, unknown>; [field: string]: unknown }
interface Detail { name: string; entry: Entry; revision: string }
interface Listed { name: string; module: string; model: string | null; baseUrl: string; readiness: { state: string } }

/** An endpoint the Start page and the guide may write. */
export interface OwnEndpoint {
  name: string;
  /** The service and platform it is for, as `endpointName` writes them. */
  service: string;
  model: string;
  /** It has its key, or its account signed in. */
  ready: boolean;
}

export interface Endpoints {
  /** Every endpoint's name. */
  names: string[];
  own: OwnEndpoint[];
  /** The ChatGPT endpoints whose account is signed in, whoever made them. */
  signedIn: string[];
}

/** The saved endpoints. One whose settings cannot be read is not the Start page's. */
export async function readEndpoints(call: WebUiCall): Promise<Endpoints> {
  const { providers } = await call<{ providers: Listed[] }>('/api/providers');
  const own = await Promise.all(providers.map(async (p): Promise<OwnEndpoint | null> => {
    const at = p.module === COO_MODULE ? locate(p.baseUrl) : null;
    if (!at) return null;
    const entry = await call<Detail>(endpointRoute(p.name)).then((d) => d.entry, () => null);
    return entry && ofStartPage(p.name, entry) ? { name: p.name, service: endpointName(at.vendor, at.region ?? 'cn'), model: p.model ?? '', ready: p.readiness.state === 'ready' } : null;
  }));
  return {
    names: providers.map((p) => p.name),
    own: own.filter((p) => p !== null),
    signedIn: providers.filter((p) => isChatGPT(p.module, p.baseUrl) && p.readiness.state === 'ready').map((p) => p.name),
  };
}

/** The one of `own` for `vendor` on `region`. */
export const ownEndpoint = (own: readonly OwnEndpoint[], vendor: Vendor, region: Region): OwnEndpoint | null =>
  own.find((e) => e.service === endpointName(vendor, region)) ?? null;

/** `base`, or `base-2`, `base-3`… when `names` has it; endpoint names are compared without case, as Cortico does. */
export function freeName(base: string, names: readonly string[]): string {
  const used = new Set(names.map((name) => name.toLowerCase()));
  let name = base;
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base}-${n}`;
  return name;
}

const endpointRoute = (name: string) => `/api/providers/${encodeURIComponent(name)}`;
interface TestReply { ok?: boolean; elapsedMs?: number; error?: string; status?: number; hint?: string }

const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));

export async function currentConnection(call: WebUiCall): Promise<Connection> {
  const mc = (await call<Status>('/api/status').catch(() => null))?.modelConnection;
  const at = locate(mc?.baseUrl);
  return { ready: !!mc?.ready, vendor: at?.vendor ?? null, region: at?.region ?? null, model: mc?.model ?? '' };
}

/** Core has this package's module, without which it takes no endpoint of these services. True when Core did not say. */
export async function moduleLoaded(call: WebUiCall): Promise<boolean> {
  const manifest = await call<{ providers: Array<{ id: string }> }>('/api/webui/manifest').catch(() => null);
  return !manifest || manifest.providers.some((page) => page.id === `llm:${COO_MODULE}`);
}

/** Why a test failed: what to do about it, then the service's own words. `signedOut` says it for a ChatGPT plan refused with 401, which has no key to check. */
export function failedTest(r: { error?: string; status?: number | null; hint?: string }, signedOut?: string): string {
  const hint = r.status === 401 && signedOut || r.hint;
  return [hint, r.error].filter(Boolean).join('\u2003') || `HTTP ${r.status ?? '?'}`;
}

/** Tests the endpoint `name` as it is saved; `signedOut` as in `failedTest`. */
export async function testEndpoint(call: WebUiCall, name: string, signedOut?: string): Promise<ConnectResult> {
  try {
    const r = await call<TestReply>(`${endpointRoute(name)}/test`, {});
    const ok = r?.ok !== false && !r?.error;
    return { ok, ms: typeof r?.elapsedMs === 'number' ? Math.round(r.elapsedMs) : null, why: ok ? null : failedTest(r ?? {}, signedOut) };
  } catch (err) {
    return { ok: false, ms: null, why: errText(err) };
  }
}

/**
 * Saves `key` and `model` in the Start page's endpoint for `vendor` on `region` (creating it when there
 * is none), tests it, and once the test passes makes it the active endpoint and resumes the run, which
 * starts paused without a key. An empty `key` keeps the one the endpoint has; a new endpoint needs one. An empty
 * `model` keeps the endpoint's model, or takes the service's default for a new endpoint. `region`
 * matters only for a service with a platform per region.
 */
export async function connectVendor(call: WebUiCall, vendor: Vendor, key: string, model = '', region: Region = 'cn'): Promise<ConnectResult> {
  const secretValue = key.trim() || undefined;
  const typed = model.trim();
  let name: string;
  try {
    const { names, own } = await readEndpoints(call);
    const mine = ownEndpoint(own, vendor, region);
    if (mine) {
      name = mine.name;
      const d = await call<Detail>(endpointRoute(name));
      const entry = { ...d.entry };
      if (typed) {
        entry.spec = { ...d.entry.spec, model: typed };
        entry.multimodal = (vendor.vision ?? []).includes(typed);
      }
      await call(`${endpointRoute(name)}/save`, { name, entry, expectedRevision: d.revision, secretValue });
    } else {
      name = freeName(endpointName(vendor, region), names);
      await call('/api/providers', { name, entry: vendorEntry(vendor, typed || vendor.model, region), secretValue });
    }
  } catch (err) {
    return { ok: false, ms: null, why: errText(err) };
  }
  return testAndStart(call, name);
}

/** Tests the endpoint `name` and, once the test passes, makes it the active endpoint and resumes the run. */
async function testAndStart(call: WebUiCall, name: string): Promise<ConnectResult> {
  const r = await testEndpoint(call, name);
  if (!r.ok) return r;
  try {
    await call(`${endpointRoute(name)}/activate`, {});
    await call('/api/run/resume', {});
  } catch (err) {
    return { ok: false, ms: r.ms, why: errText(err) };
  }
  return r;
}

/** A ChatGPT endpoint's sign-in as its `state` method reports it (`SignInStatus` in chatgpt/auth.ts). */
export interface SignInState {
  signedIn: boolean;
  email: string | null;
  /** The account's name and picture, when its sign-in carried them. */
  name?: string | null;
  picture?: string | null;
  phase: 'idle' | 'waiting' | 'done' | 'failed';
  reason: string | null;
  /** The plan's models, once a sign-in is done. */
  models?: string[];
}

/** The WebUI panel of the sign-in methods. */
export const SIGN_IN_PANEL = 'chatgpt';

/** What the endpoint editor asks of a ChatGPT plan: its address, price and request route are fixed and it has no key. */
const PLAN_FIELDS: readonly string[] = ['model', 'reasoning', 'multimodal'];

/** Whether Coopanion's endpoint editor shows `item` of a module's layout for `entry`: a ChatGPT plan's has its account and `PLAN_FIELDS`, any other of this module's no account. */
export function inEditor(entry: { kind: string; baseUrl: string }, item: ConnectionLayoutItem): boolean {
  if (entry.kind !== COO_MODULE) return true;
  const plan = isChatGPT(entry.kind, entry.baseUrl);
  if ('panel' in item) return item.panel !== SIGN_IN_PANEL || plan;
  return !plan || ('field' in item && PLAN_FIELDS.includes(item.field));
}

/** The WebUI route of a sign-in method. */
const signInRoute = (method: string) => `/api/webui/providers/${encodeURIComponent(`llm:${COO_MODULE}`)}/panels/${SIGN_IN_PANEL}/${method}`;

const chatgptState = (call: WebUiCall, name: string) => call<SignInState>(signInRoute('state'), { args: [name] });

/** How often a sign-in under way is looked at. */
const SIGN_IN_POLL_MS = 1000;

const wait = (ms: number, signal?: AbortSignal) => new Promise<void>((done, fail) => {
  if (signal?.aborted) return fail(new Error('cancelled'));
  const timer = setTimeout(done, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); fail(new Error('cancelled')); }, { once: true });
});

/** `pause` waits between two looks at the sign-in; by default a timer that `signal` ends. */
interface SignInOptions { signal?: AbortSignal; pollMs?: number; pause?(ms: number): Promise<void> }

/**
 * Signs the saved ChatGPT endpoint `name` in: `open` takes the authorization URL to the system
 * browser, and the sign-in is looked at until the browser comes back, it fails or times out
 * (`SIGN_IN_MS` in chatgpt/auth.ts), or `signal` aborts the wait (which throws). `invoke` calls a method of `SIGN_IN_PANEL`.
 */
export async function signInWith<State extends SignInState>(invoke: <T>(method: string, args: unknown[]) => Promise<T>, name: string, open: (url: string) => void, opts: SignInOptions = {}): Promise<State> {
  const { url } = await invoke<{ url: string }>('signIn', [name]);
  open(url);
  let state: State;
  do {
    await (opts.pause ?? ((ms) => wait(ms, opts.signal)))(opts.pollMs ?? SIGN_IN_POLL_MS);
    state = await invoke<State>('state', [name]);
  } while (state.phase === 'waiting');
  return state;
}

/** `signInWith` over the WebUI routes. */
export const signInChatGPT = (call: WebUiCall, name: string, open: (url: string) => void, opts?: SignInOptions): Promise<SignInState> =>
  signInWith((method, args) => call(signInRoute(method), { args }), name, open, opts);

/**
 * The ChatGPT endpoint the Start page and the guide use: the active one, else a signed-in one (their own
 * first), else their own; null when there is none. Connecting only signs it in and makes it active, so it may be the editor's.
 */
async function chatgptEndpoint(call: WebUiCall, { own, signedIn }: Endpoints): Promise<string | null> {
  const active = (await call<Status>('/api/status')).modelConnection;
  if (active && isChatGPT(active.module, active.baseUrl)) return active.name;
  const mine = ownEndpoint(own, CHATGPT, 'cn');
  return (mine?.ready ? mine.name : signedIn[0] ?? mine?.name) ?? null;
}

/** The account of `chatgptEndpoint`; null when there is no endpoint. */
export async function chatgptAccount(call: WebUiCall, endpoints: Endpoints): Promise<{ name: string; state: SignInState } | null> {
  const name = await chatgptEndpoint(call, endpoints);
  return name === null ? null : { name, state: await chatgptState(call, name) };
}

export const signOutChatGPT = (call: WebUiCall, name: string) => call<SignInState>(signInRoute('signOut'), { args: [name] });

/**
 * Connects `chatgptEndpoint`, creating one when there is none: signs it in unless it already is
 * (`signInChatGPT`), and once its test passes makes it active and resumes the run. The sign-in itself gives
 * the endpoint the plan's first model when the plan leaves its model out (`chatgpt/index.ts`).
 */
export async function connectChatGPT(call: WebUiCall, open: (url: string) => void, opts: SignInOptions = {}): Promise<ConnectResult> {
  let name: string | null;
  try {
    const endpoints = await readEndpoints(call);
    name = await chatgptEndpoint(call, endpoints);
    if (name === null) {
      name = freeName(endpointName(CHATGPT, 'cn'), endpoints.names);
      await call('/api/providers', { name, entry: chatgptEntry() });
    }
    if (!(await chatgptState(call, name)).signedIn) {
      const state = await signInChatGPT(call, name, open, opts);
      if (state.phase !== 'done' || !state.signedIn) return { ok: false, ms: null, why: state.reason ?? state.phase };
    }
  } catch (err) {
    return { ok: false, ms: null, why: errText(err) };
  }
  return testAndStart(call, name);
}
