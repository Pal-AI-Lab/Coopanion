/**
 * Sign in with ChatGPT and plan-billed requests against a local fake of the authorization server
 * (discovery, key set, token and revocation endpoints) and of the Responses API; the browser is a
 * fetch of the redirect URL.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { connect } from 'node:net';
import { existsSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GenerationError } from 'cortico/core/generation.ts';
import { nullLogger } from 'cortico/core/util.ts';
import type { BlobRef, LLMProviderEntry, Logger } from 'cortico/core/types.ts';
import type { Request } from 'cortico/protocol/open-responses/index.ts';
import { functionCall, functionResult, message } from 'cortico/protocol/open-responses/context.ts';
import { ProviderRegistry } from 'cortico/providers/registry.ts';
import COO, { SIGN_IN_PANEL, chatgptPlan, cooModule, moveChatGPTAccounts, usageLimited, USAGE_LIMIT } from '../src/index.ts';
import { ACCOUNT_FILE, CHATGPT_RESOURCE, CHATGPT_SCOPES, PLAN_SCOPE, accountAt, readStored, type ChatGPTService } from '../src/chatgpt/auth.ts';
import { DEVELOPER_INPUT_MODEL, TOOL_NAMESPACE } from '../src/chatgpt/client.ts';
import { connectChatGPT, type WebUiCall } from '../src/connect.ts';
import { cooText } from '../src/strings.ts';
import { CHATGPT, VENDORS, chatgptEntry, siteOf } from '../src/vendors.ts';

const CLIENT = 'oaiapp_test';
const KEY = generateKeyPairSync('rsa', { modulusLength: 2048 });
const OTHER_KEY = generateKeyPairSync('rsa', { modulusLength: 2048 });

const servers: Server[] = [];
afterEach(() => { for (const s of servers.splice(0)) s.close(); });

async function listen(handler: (req: IncomingMessage, res: ServerResponse, body: string) => void): Promise<string> {
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    handler(req, res, body);
  });
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}

const jwt = (claims: Record<string, unknown>, key: KeyObject = KEY.privateKey) => {
  const head = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return `${head}.${body}.${sign('RSA-SHA256', Buffer.from(`${head}.${body}`), key).toString('base64url')}`;
};

/** The fake authorization server. `scope` is what it grants; `signWith` the key of its ID tokens. */
async function authServer(opts: { scope?: string; signWith?: KeyObject; refreshError?: string; onRefresh?: () => void; profile?: Record<string, unknown> } = {}) {
  const seen = { exchanges: [] as Array<Record<string, string>>, refreshes: [] as Array<Record<string, string>>, revoked: [] as string[] };
  let challenge = '';
  let nonce = '';
  let rotation = 1;
  const issuer = await listen((req, res, body) => {
    const json = (status: number, value: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    const path = (req.url ?? '').split('?')[0];
    if (path === '/.well-known/openid-configuration') return json(200, { issuer, jwks_uri: `${issuer}/jwks`, revocation_endpoint: `${issuer}/revoke` });
    if (path === '/jwks') return json(200, { keys: [{ ...KEY.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] });
    if (path === '/revoke') { seen.revoked.push(new URLSearchParams(body).get('token') ?? ''); return res.writeHead(200).end(); }
    if (path !== '/api/accounts/oauth/token') return json(404, {});
    const form = Object.fromEntries(new URLSearchParams(body));
    if (form.grant_type === 'authorization_code') {
      seen.exchanges.push(form);
      const pkce = createHash('sha256').update(form.code_verifier ?? '').digest('base64url') === challenge;
      if (!pkce || form.code !== 'code-1' || form.client_id !== CLIENT || form.resource !== CHATGPT_RESOURCE) return json(400, { error: 'invalid_grant' });
      return json(200, {
        access_token: 'at-1', refresh_token: 'rt-1', token_type: 'Bearer', expires_in: 3600, scope: opts.scope ?? CHATGPT_SCOPES,
        id_token: jwt({ iss: issuer, aud: CLIENT, sub: 'account-1', email: 'person@example.com', ...opts.profile, nonce, exp: Math.floor(Date.now() / 1000) + 3600 }, opts.signWith),
      });
    }
    seen.refreshes.push(form);
    opts.onRefresh?.();
    if (opts.refreshError) return json(400, { error: opts.refreshError });
    if (form.refresh_token !== `rt-${rotation}`) return json(400, { error: 'refresh_token_reused' });
    rotation += 1;
    return json(200, { access_token: `at-${rotation}`, refresh_token: `rt-${rotation}`, token_type: 'Bearer', expires_in: 3600 });
  });
  /** What the browser sends to the authorization URL is read off it: the challenge and nonce the token endpoint checks. */
  const authorized = (url: string) => {
    const q = new URL(url).searchParams;
    challenge = q.get('code_challenge') ?? '';
    nonce = q.get('nonce') ?? '';
    return q;
  };
  return { issuer, seen, authorized };
}

/** The base URL that makes an endpoint the plan's. */
const PLAN_URL = siteOf(CHATGPT, 'cn').baseUrl;
/** OpenAI's own API, where a key endpoint and the plan's requests both go. */
const OPENAI_URL = siteOf(VENDORS.find((v) => v.id === 'openai')!, 'cn').baseUrl;

const entry = (baseUrl = PLAN_URL): LLMProviderEntry => ({
  kind: chatgptEntry().kind, baseUrl, spec: { model: 'm', thinking: true, reasoningEffort: 'high' }, multimodal: true,
});

function recordingLog(): Logger & { warns: string[] } {
  const warns: string[] = [];
  return { ...nullLogger(), warns, warn: (msg: string) => { warns.push(msg); } } as Logger & { warns: string[] };
}

/** The fake services, with the Responses API at `api`. */
const svc = (issuer: string, api = 'http://127.0.0.1:9/v1'): ChatGPTService => ({ issuer, api, appName: 'Test App' });

/** The module as the app registers it, its plan against `service`, with one ChatGPT endpoint `chatgpt` under a fresh directory. */
function setup(service: ChatGPTService, log: Logger = nullLogger(), save: (name: string, entry: LLMProviderEntry) => void = () => {}) {
  const root = mkdtempSync(join(tmpdir(), 'chatgpt-'));
  const dir = join(root, 'chatgpt');
  mkdirSync(dir);
  const module = cooModule(chatgptPlan(service, () => root));
  const e = entry();
  writeFileSync(join(dir, 'config.json'), JSON.stringify(e));
  const create = () => module.create('chatgpt', e, { stateDir: dir, secret: () => '', readBlob: () => null, keepThinking: () => true, log });
  const console = module.webUi!({ language: 'en', entries: () => [{ name: 'chatgpt', entry: e }], instance: create, save });
  const invoke = <T>(method: string) => console.invoke!(SIGN_IN_PANEL, method, ['chatgpt']) as Promise<T>;
  return { root, dir, module, create, console, invoke, entry: e };
}

interface State { signedIn: boolean; email: string | null; phase: string; reason: string | null; models?: string[] }

async function settled(invoke: <T>(method: string) => Promise<T>): Promise<State> {
  for (;;) {
    const state = await invoke<State>('state');
    if (state.phase !== 'waiting') return state;
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** The browser coming back to the loopback callback. */
const callback = (url: string, params: Record<string, string>) => {
  const q = new URL(url).searchParams;
  return fetch(`${q.get('redirect_uri')}?${new URLSearchParams({ state: q.get('state')!, ...params })}`);
};

describe('Sign in with ChatGPT', () => {
  it('an endpoint at OpenAI\'s own address, where the plan\'s requests go, takes a key: only the plan\'s base URL makes one the plan\'s', async () => {
    const auth = await authServer();
    const { module, invoke } = setup(svc(auth.issuer));
    const keyed = entry(OPENAI_URL);
    // with nothing signed in, the plan's endpoint is not ready and the key endpoint is
    expect(module.availability!('chatgpt', entry(), 'en').ready).toBe(false);
    expect(module.availability!('openai', keyed, 'en')).toEqual({ ready: true });
    // the protocol is a key endpoint's to choose
    expect(module.config!('chatgpt', entry(), 'en')).toEqual([]);
    expect(module.config!('openai', keyed, 'en')).toHaveLength(1);
    const create = () => module.create('openai', keyed, { stateDir: mkdtempSync(join(tmpdir(), 'openai-')), secret: () => '', readBlob: () => null, keepThinking: () => true, log: nullLogger() });
    expect(create().control).toBeUndefined();
    // the sign-in methods answer for a ChatGPT endpoint only
    const console = module.webUi!({ language: 'en', entries: () => [{ name: 'openai', entry: keyed }], instance: create, save: () => {} });
    await expect(console.invoke!(SIGN_IN_PANEL, 'signIn', ['openai'])).rejects.toThrow('Unknown ChatGPT endpoint');
    // and its panel draws nothing for a key endpoint
    expect(await console.invoke!(SIGN_IN_PANEL, 'state', ['openai'])).toBeNull();
    expect(await invoke<State>('state')).toMatchObject({ signedIn: false, phase: 'idle' });
  });

  it('an endpoint whose address is ChatGPT\'s own site is an ordinary one that keeps its address, key and protocol', () => {
    const { module } = setup(svc('http://127.0.0.1:9'));
    const typed = { ...entry('https://chatgpt.com/v1'), secret: 'SOME_KEY', options: { protocol: 'chat' } };
    expect(module.normalize!(typed)).toEqual(typed);
    expect(module.availability!('typed', typed, 'en')).toEqual({ ready: true });
    expect(module.config!('typed', typed, 'en')).toHaveLength(1);
  });

  it('registers on the first sign-in, exchanges the code with its PKCE verifier, and signs in again under the issued client id', async () => {
    const auth = await authServer();
    const { dir, module, console, invoke } = setup(svc(auth.issuer));
    // the WebUI server answers only methods of a declared panel
    expect(console.panels?.map((p) => p.id)).toContain(SIGN_IN_PANEL);
    writeFileSync(join(dir, '.env'), 'OTHER_KEY=kept\n');
    expect(module.availability!('chatgpt', entry(), 'en')).toEqual({ ready: false, reason: cooText('en').chatgpt.signedOut });
    // the stored address is the plan's and no protocol can be chosen for it
    expect(module.normalize!({ ...entry(`${PLAN_URL}/v1`), options: { protocol: 'chat' } })).toMatchObject({ baseUrl: PLAN_URL, options: {} });

    const { url } = await invoke<{ url: string }>('signIn');
    expect(url.startsWith(`${auth.issuer}/api/accounts/authorize?`)).toBe(true);
    const q = auth.authorized(url);
    expect(Object.fromEntries(q)).toMatchObject({
      client_id: 'dynamic_agent_client', agent_name_hint: 'Test App', response_type: 'code', scope: CHATGPT_SCOPES,
      resource: CHATGPT_RESOURCE, code_challenge_method: 'S256',
    });
    expect(q.get('ext_agent_host_id')).toMatch(/^urn:uuid:[0-9a-f-]{36}$/);
    expect(q.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/);
    expect(q.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);

    // a request without the sign-in's state leaves it waiting
    expect((await fetch(`${q.get('redirect_uri')}?state=forged&code=code-1`)).status).toBe(400);
    expect((await invoke<State>('state')).phase).toBe('waiting');

    // the callback page loaded twice redeems the code once
    const [page, again] = await Promise.all([1, 2].map(() => callback(url, { code: 'code-1', scope: CHATGPT_SCOPES, client_id: CLIENT })));
    expect([page!.status, again!.status].sort()).toEqual([200, 400]);
    const shown = page!.status === 200 ? page! : again!;
    expect(await shown.text()).toContain(cooText('en').chatgpt.returnToApp);
    expect(await settled(invoke)).toMatchObject({ phase: 'done', signedIn: true, email: 'person@example.com' });
    expect(auth.seen.exchanges).toHaveLength(1);
    expect(auth.seen.exchanges[0]).toMatchObject({ client_id: CLIENT, redirect_uri: q.get('redirect_uri') });
    expect(module.availability!('chatgpt', entry(), 'en')).toEqual({ ready: true });
    // the sign-in leaves the .env of Cortico's revision as it was
    expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('OTHER_KEY=kept\n');
    expect(readFileSync(join(dir, ACCOUNT_FILE), 'utf8')).toContain('CHATGPT_REFRESH_TOKEN=rt-1');
    expect(readStored(dir)).toMatchObject({ clientId: CLIENT, refreshToken: 'rt-1', accessToken: 'at-1', subject: 'account-1', hostId: q.get('ext_agent_host_id') });

    const next = await invoke<{ url: string }>('signIn');
    const q2 = auth.authorized(next.url);
    expect(q2.get('client_id')).toBe(CLIENT);
    expect(q2.has('agent_name_hint')).toBe(false);
    expect(q2.get('ext_agent_host_id')).toBe(q.get('ext_agent_host_id'));
    expect(q2.get('login_hint')).toBe('person@example.com');
    // a returning sign-in's callback may leave the client id out
    await callback(next.url, { code: 'code-1', scope: CHATGPT_SCOPES });
    expect(await settled(invoke)).toMatchObject({ phase: 'done', signedIn: true });
  });

  it('fails a sign-in that is refused, lacks the plan scope or carries an ID token of another key, and stays signed out', async () => {
    for (const [opts, params, reason] of [
      [{}, { error: 'access_denied' }, 'access_denied'],
      [{ scope: CHATGPT_SCOPES.replace(` ${PLAN_SCOPE}`, '') }, { code: 'code-1', client_id: CLIENT }, 'plan_not_granted'],
      [{ signWith: OTHER_KEY.privateKey }, { code: 'code-1', client_id: CLIENT }, 'invalid_id_token'],
    ] as const) {
      const auth = await authServer(opts);
      const { dir, invoke } = setup(svc(auth.issuer));
      const { url } = await invoke<{ url: string }>('signIn');
      auth.authorized(url);
      await callback(url, params);
      expect(await settled(invoke), reason).toMatchObject({ phase: 'failed', signedIn: false, reason });
      expect(readStored(dir).refreshToken).toBeUndefined();
    }
  });

  it('answers a malformed request or a state of other characters with a 400 and keeps waiting', async () => {
    const auth = await authServer();
    const { invoke } = setup(svc(auth.issuer));
    const { url } = await invoke<{ url: string }>('signIn');
    const redirect = new URL(new URL(url).searchParams.get('redirect_uri')!);
    const raw = await new Promise<string>((done) => {
      const socket = connect(Number(redirect.port), '127.0.0.1', () => socket.end(`GET //[ HTTP/1.1\r\nHost: ${redirect.host}\r\n\r\n`));
      let reply = '';
      socket.on('data', (chunk) => { reply += chunk; }).on('close', () => done(reply));
    });
    expect(raw).toMatch(/^HTTP\/1\.1 400/);
    expect((await fetch(`${redirect}?state=${'%C3%A9'.repeat(43)}&code=code-1`)).status).toBe(400);
    expect((await invoke<State>('state')).phase).toBe('waiting');
  });

  it('refreshes an expiring access token once for requests waiting together and stores the rotated refresh token', async () => {
    const auth = await authServer();
    const dir = mkdtempSync(join(tmpdir(), 'chatgpt-'));
    writeFileSync(join(dir, ACCOUNT_FILE), `CHATGPT_CLIENT_ID=${CLIENT}\nCHATGPT_ACCESS_TOKEN=at-1\nCHATGPT_EXPIRES_AT=${Date.now() + 1000}\nCHATGPT_REFRESH_TOKEN=rt-1\nCHATGPT_SCOPE=${PLAN_SCOPE}\n`);
    const account = accountAt(dir, svc(auth.issuer));
    expect(await Promise.all([account.accessToken(), account.accessToken(), account.accessToken()])).toEqual(['at-2', 'at-2', 'at-2']);
    expect(auth.seen.refreshes).toHaveLength(1);
    expect(auth.seen.refreshes[0]).toMatchObject({ grant_type: 'refresh_token', client_id: CLIENT, refresh_token: 'rt-1', resource: CHATGPT_RESOURCE });
    expect(readStored(dir)).toMatchObject({ refreshToken: 'rt-2', accessToken: 'at-2', scope: PLAN_SCOPE });
    // the token the API refused is refreshed even before it expires
    expect(await account.accessToken('at-2')).toBe('at-3');
    expect(readStored(dir).refreshToken).toBe('rt-3');
  });

  it('a sign-in that lands while a refresh is under way keeps its tokens, and the refresh hands them out', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'chatgpt-'));
    const signedInAgain = `CHATGPT_CLIENT_ID=${CLIENT}
CHATGPT_ACCESS_TOKEN=at-new
CHATGPT_EXPIRES_AT=${Date.now() + 3_600_000}
CHATGPT_REFRESH_TOKEN=rt-new
CHATGPT_SCOPE=${PLAN_SCOPE}
`;
    const auth = await authServer({ onRefresh: () => writeFileSync(join(dir, ACCOUNT_FILE), signedInAgain) });
    writeFileSync(join(dir, ACCOUNT_FILE), `CHATGPT_CLIENT_ID=${CLIENT}
CHATGPT_ACCESS_TOKEN=at-1
CHATGPT_EXPIRES_AT=0
CHATGPT_REFRESH_TOKEN=rt-1
CHATGPT_SCOPE=${PLAN_SCOPE}
`);
    expect(await accountAt(dir, svc(auth.issuer)).accessToken()).toBe('at-new');
    expect(readStored(dir)).toMatchObject({ accessToken: 'at-new', refreshToken: 'rt-new' });
  });

  it('signs out when the refresh token is refused, keeping the registration; signing out revokes the refresh token', async () => {
    const refused = await authServer({ refreshError: 'invalid_grant' });
    const dir = mkdtempSync(join(tmpdir(), 'chatgpt-'));
    const env = `CHATGPT_HOST_ID=urn:uuid:x\nCHATGPT_CLIENT_ID=${CLIENT}\nCHATGPT_ACCESS_TOKEN=at-1\nCHATGPT_EXPIRES_AT=0\nCHATGPT_REFRESH_TOKEN=rt-1\nCHATGPT_SCOPE=${PLAN_SCOPE}\n`;
    writeFileSync(join(dir, ACCOUNT_FILE), env);
    await expect(accountAt(dir, svc(refused.issuer)).accessToken()).rejects.toMatchObject({ code: 'invalid_grant' });
    expect(readStored(dir)).toEqual({ hostId: 'urn:uuid:x', clientId: CLIENT });

    const auth = await authServer();
    writeFileSync(join(dir, ACCOUNT_FILE), env);
    const account = accountAt(dir, svc(auth.issuer));
    await account.signOut();
    expect(auth.seen.revoked).toEqual(['rt-1']);
    expect(readStored(dir)).toEqual({ hostId: 'urn:uuid:x', clientId: CLIENT });

    // deleting the endpoint signs it out the same way
    writeFileSync(join(dir, ACCOUNT_FILE), env.replace('rt-1', 'rt-2'));
    const module = cooModule(chatgptPlan(svc(auth.issuer), () => tmpdir()));
    await module.onDelete!('chatgpt', entry(), dir);
    expect(auth.seen.revoked).toEqual(['rt-1', 'rt-2']);
    // an endpoint with a key has no account
    writeFileSync(join(dir, ACCOUNT_FILE), env.replace('rt-1', 'rt-3'));
    await module.onDelete!('keyed', entry('https://model.test/v1'), dir);
    expect(auth.seen.revoked).toEqual(['rt-1', 'rt-2']);
  });
});

/** SSE frames of a Responses stream. */
const sse = (events: Array<Record<string, unknown>>) => events.map((e, i) => `data: ${JSON.stringify({ ...e, sequence_number: i })}\n\n`).join('');
const RESPONSE = { id: 'resp_1', object: 'response', model: 'm', created_at: 1, output: [] };
const REPLY = { type: 'message', id: 'msg_1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'ok', annotations: [] }] };
const COMPLETED = sse([
  { type: 'response.created', response: { ...RESPONSE, status: 'in_progress' } },
  { type: 'response.output_item.added', output_index: 0, item: { ...REPLY, status: 'in_progress', content: [] } },
  { type: 'response.content_part.added', output_index: 0, item_id: 'msg_1', content_index: 0, part: { type: 'output_text', text: '', annotations: [] } },
  { type: 'response.output_text.delta', output_index: 0, item_id: 'msg_1', content_index: 0, delta: 'ok' },
  { type: 'response.output_text.done', output_index: 0, item_id: 'msg_1', content_index: 0, text: 'ok' },
  { type: 'response.content_part.done', output_index: 0, item_id: 'msg_1', content_index: 0, part: REPLY.content[0] },
  { type: 'response.output_item.done', output_index: 0, item: REPLY },
  { type: 'response.completed', response: { ...RESPONSE, status: 'completed', output: [REPLY], usage: { input_tokens: 5, output_tokens: 1, total_tokens: 6 } } },
]);
const LIMITED = sse([
  { type: 'response.created', response: { ...RESPONSE, status: 'in_progress' } },
  { type: 'response.failed', response: { ...RESPONSE, status: 'failed', error: { code: USAGE_LIMIT, message: 'Usage limit reached' } } },
]);

/** A signed-in endpoint whose API is `api`; tokens expire in an hour. */
async function signedInEndpoint(api: (req: IncomingMessage, res: ServerResponse, body: Record<string, unknown> | null) => void, log: Logger = nullLogger()) {
  const auth = await authServer();
  const baseUrl = await listen((req, res, raw) => api(req, res, raw ? JSON.parse(raw) as Record<string, unknown> : null));
  // the endpoint's base URL names the plan: requests go to the service's API
  const s = setup(svc(auth.issuer, `${baseUrl}/v1`), log);
  writeFileSync(join(s.dir, ACCOUNT_FILE), `CHATGPT_CLIENT_ID=${CLIENT}\nCHATGPT_ACCESS_TOKEN=at-1\nCHATGPT_EXPIRES_AT=${Date.now() + 3_600_000}\nCHATGPT_REFRESH_TOKEN=rt-1\nCHATGPT_SCOPE=${PLAN_SCOPE}\n`);
  return { ...s, auth };
}

const stream = (res: ServerResponse, body: string) => res.writeHead(200, { 'content-type': 'text/event-stream' }).end(body);

describe('requests billed to a ChatGPT plan', () => {
  it('replays the combined instructions once at the start of each growing input', async () => {
    const seen: Record<string, unknown>[] = [];
    const { create } = await signedInEndpoint((_req, res, body) => { seen.push(body!); stream(res, COMPLETED); });
    const { client } = create();
    const request = { model: DEVELOPER_INPUT_MODEL, instructions: 'first' } as Request;
    const context = [message('system', 'second'), message('developer', 'third'), message('user', 'hello')];
    await client.respond(request, { context, sessionId: 'main' });
    context.push(message('assistant', 'ok'), message('user', 'again'));
    await client.respond(request, { context, sessionId: 'main' });
    const prefix = { type: 'message', role: 'developer', content: [{ type: 'input_text', text: 'first\nsecond\nthird' }] };
    for (const body of seen) {
      expect(body).not.toHaveProperty('instructions');
      expect(body.prompt_cache_key).toBe('main');
    }
    expect(seen[0]!.input).toEqual([prefix, context[2]!.item]);
    expect(seen[1]!.input).toEqual([prefix, ...context.slice(2).map((entry) => entry.item)]);
  });

  it('keeps instructions for other models, diagnostics and sessionless calls, and adds no empty prefix', async () => {
    const seen: Record<string, unknown>[] = [];
    const { create } = await signedInEndpoint((_req, res, body) => { seen.push(body!); stream(res, COMPLETED); });
    const { client } = create();
    const request = { model: DEVELOPER_INPUT_MODEL, instructions: 'short' } as Request;
    const context = [message('user', 'hello')];
    await client.respond({ ...request, model: 'other' }, { context, sessionId: 'main' });
    await client.respond(request, { context, sessionId: 'main', diagnostic: true });
    await client.respond(request, { context });
    await client.respond({ model: request.model } as Request, { context, sessionId: 'main' });
    expect(seen.map((body) => body.instructions)).toEqual(['short', 'short', 'short', undefined]);
    for (const body of seen) expect(body.input).toEqual([context[0]!.item]);
  });

  it('streams with store off, instructions for system text, no sampling or output caps, tools and past calls in one namespace', async () => {
    const seen: Array<{ auth?: string; body: Record<string, unknown> }> = [];
    const { create } = await signedInEndpoint((req, res, body) => {
      seen.push({ auth: req.headers.authorization, body: body! });
      // the first token is refused once: the client refreshes and sends again
      if (req.headers.authorization === 'Bearer at-1') return res.writeHead(401, { 'content-type': 'application/json' }).end('{"detail":"expired"}');
      stream(res, COMPLETED);
    });
    const tool = { type: 'function', name: 'say', description: 'Says a line', parameters: { type: 'object', properties: {} } };
    const strictTool = { ...tool, name: 'ask', strict: true };
    const request = { model: 'm', tools: [tool, strictTool], max_output_tokens: 100, temperature: 0.5, top_p: 0.9, service_tier: 'priority' } as unknown as Request;
    const out = await create().client.respond(request, {
      context: [message('system', 'be brief'), message('user', 'hi'), functionCall('call_1', 'say', '{}'), functionResult('call_1', 'said')],
    });
    expect(out.response.output[0]).toMatchObject({ type: 'message', content: [{ text: 'ok' }] });
    expect(seen.map((s) => s.auth)).toEqual(['Bearer at-1', 'Bearer at-2']);
    const body = seen[1]!.body;
    expect(body).toMatchObject({ model: 'm', store: false, stream: true, instructions: 'be brief' });
    for (const key of ['max_output_tokens', 'temperature', 'top_p', 'service_tier', 'previous_response_id']) expect(body, key).not.toHaveProperty(key);
    // an omitted strict would let the route make optional parameters required
    expect(body.tools).toEqual([{ type: 'namespace', ...TOOL_NAMESPACE, tools: [{ ...tool, strict: false }, strictTool] }]);
    const input = body.input as Array<Record<string, unknown>>;
    expect(input.some((item) => item.role === 'system' || item.role === 'developer')).toBe(false);
    expect(input.find((item) => item.type === 'function_call')).toMatchObject({ name: 'say', namespace: TOOL_NAMESPACE.name });
  });

  it('replays a past call whose recorded name the route rejects under a name it takes, still paired with its output', async () => {
    const seen: Array<Record<string, unknown>> = [];
    const { create } = await signedInEndpoint((_req, res, body) => { seen.push(body!); stream(res, COMPLETED); });
    const tool = { type: 'function', name: 'pet_say', description: 'Says a line', parameters: { type: 'object', properties: {} } };
    await create().client.respond({ model: 'm', tools: [tool] } as unknown as Request, {
      context: [message('user', 'hi'), functionCall('call_1', `${TOOL_NAMESPACE.name}::pet_say`, '{}'), functionResult('call_1', '[unknown tool]'), message('user', 'again')],
    });
    const input = seen[0]!.input as Array<Record<string, unknown>>;
    const call = input.find((item) => item.type === 'function_call')!;
    expect(call).toMatchObject({ name: `${TOOL_NAMESPACE.name}__pet_say`, call_id: 'call_1' });
    // the pattern the route states when it rejects a name
    expect(call.name).toMatch(/^[a-zA-Z0-9_.-]+$/);
    expect(input.find((item) => item.type === 'function_call_output')).toMatchObject({ call_id: 'call_1' });
  });

  it('through the registry, a request refused for an image it carried is sent again without it', async () => {
    const image = Buffer.from('an image the service cannot decode');
    const picture: BlobRef = { handle: 'log:0123456789abcdef0123.png', mime: 'image/png', name: 'big.png', fallbackText: 'Image' };
    const withPicture = message('user', 'look', { blobs: [picture] });
    const carried: boolean[] = [];
    const { root, module, entry: e } = await signedInEndpoint((_req, res, body) => {
      const carries = JSON.stringify(body).includes(image.toString('base64'));
      carried.push(carries);
      if (carries) return res.writeHead(400, { 'content-type': 'application/json' }).end('{"detail":"invalid parameter"}');
      stream(res, COMPLETED);
    });
    const registry = new ProviderRegistry(() => ({ chatgpt: e }), { stateRoot: root, readBlob: () => image, keepThinking: () => true, log: nullLogger() }, [module]);
    const ask = (context: Array<typeof withPicture>) => registry.bind('chatgpt').respond({ model: 'm' } as unknown as Request, { context });
    await ask([withPicture]);
    expect(carried).toEqual([true, false]);
  });

  it('completes text and usage when plan metadata arrives between text deltas and done events', async () => {
    const events = COMPLETED.split('\n\n').filter(Boolean).map((frame) => JSON.parse(frame.slice('data: '.length)) as Record<string, unknown>);
    events.splice(4, 0, { type: 'response.metadata', response_id: RESPONSE.id, metadata: { openai_chatgpt_moderation_metadata: {} } });
    const terminal = events.at(-1)!;
    terminal.response = { ...(terminal.response as Record<string, unknown>), output: [] };
    const { create } = await signedInEndpoint((_req, res) => stream(res, sse(events)));
    const forwarded: string[] = [];
    const out = await create().client.respond({ model: 'm' } as unknown as Request, {
      context: [message('user', 'hi')], diagnostic: true, onEvent: (event) => { forwarded.push(event.type); },
    });
    expect(out.response.output).toEqual([REPLY]);
    expect(out.attempts.at(-1)?.meters).toMatchObject({ input: 5, output: 1, total: 6 });
    expect(forwarded).toContain('response.output_text.delta');
    expect(forwarded.at(-1)).toBe('response.completed');
    expect(forwarded).not.toContain('response.metadata');
  });

  it('rejects unknown stream events even when plan metadata is supported', async () => {
    const { create } = await signedInEndpoint((_req, res) => stream(res, sse([
      { type: 'response.created', response: { ...RESPONSE, status: 'in_progress' } },
      { type: 'response.unknown', response_id: RESPONSE.id },
      { type: 'response.completed', response: { ...RESPONSE, status: 'completed' } },
    ])));
    await expect(create().client.respond({ model: 'm' } as unknown as Request, { context: [message('user', 'hi')], diagnostic: true }))
      .rejects.toThrow('Unknown Open Responses event type');
  });

  it('streams a request whose caller asked for no events: the route answers streams only', async () => {
    const seen: Array<Record<string, unknown>> = [];
    const { create } = await signedInEndpoint((_req, res, body) => { seen.push(body!); stream(res, COMPLETED); });
    await create().client.respond({ model: 'm' } as unknown as Request, { context: [message('user', 'hi')] });
    expect(seen[0]).toMatchObject({ stream: true });
  });

  it('a terminal response with an empty output takes the done items, in the result and in the forwarded event', async () => {
    const { create } = await signedInEndpoint((_req, res) => stream(res, sse([
      { type: 'response.created', response: { ...RESPONSE, status: 'in_progress' } },
      { type: 'response.output_item.added', output_index: 0, item: { ...REPLY, status: 'in_progress', content: [] } },
      { type: 'response.output_item.done', output_index: 0, item: REPLY },
      { type: 'response.completed', response: { ...RESPONSE, status: 'completed', output: [] } },
    ])));
    const events: Array<{ type: string; response?: { output: unknown[] } }> = [];
    const out = await create().client.respond({ model: 'm' } as unknown as Request, { context: [message('user', 'hi')], onEvent: (e) => events.push(e) });
    expect(out.response.output).toEqual([REPLY]);
    expect(events.at(-1)).toMatchObject({ type: 'response.completed', response: { output: [REPLY] } });
  });

  it('a usage limit inside the stream is logged and waited out inside the client: no request goes out until the pause ends, then it is sent again', async () => {
    let requests = 0;
    let limited = true;
    const log = recordingLog();
    const { create, dir, auth } = await signedInEndpoint((_req, res) => { requests += 1; stream(res, limited ? LIMITED : COMPLETED); }, log);
    const pending = create().client.respond({ model: 'm' } as unknown as Request, { context: [message('user', 'hi')] });
    await new Promise((r) => setTimeout(r, 1500));
    expect(requests).toBe(1);
    expect(log.warns.filter((w) => w.includes(USAGE_LIMIT))).toHaveLength(1);
    // a new event preempting the request ends the wait
    const stop = new AbortController();
    const preempted = create().client.respond({ model: 'm' } as unknown as Request, { context: [message('user', 'again')], signal: stop.signal }).catch((e: unknown) => e);
    stop.abort();
    expect(await preempted).toBeInstanceOf(Error);
    expect(requests).toBe(1);
    // the pause ends: the request goes out again and is answered
    limited = false;
    accountAt(dir, svc(auth.issuer)).pausedUntil = 0;
    expect((await pending).response.output[0]).toMatchObject({ type: 'message', content: [{ text: 'ok' }] });
    expect(requests).toBe(2);
  });

  it('the wait for a usage limit ends with the 429 once Core stops waiting for the retry, for the request that met it and one sent in the pause', async () => {
    let requests = 0;
    const { create } = await signedInEndpoint((_req, res) => { requests += 1; stream(res, LIMITED); });
    const respond = () => {
      const wait = new AbortController();
      setTimeout(() => wait.abort(), 300);
      return create().client.respond({ model: 'm' } as unknown as Request, { context: [message('user', 'hi')], retryWaitSignal: wait.signal }).catch((e: unknown) => e);
    };
    const met = await respond();
    expect(usageLimited(met)).toBe(true);
    expect(met).toMatchObject({ attempts: { length: 1 } });
    const later = await respond();
    expect(usageLimited(later)).toBe(true);
    expect(later).toMatchObject({ status: 429, attempts: { length: 0 } });
    expect(requests).toBe(1);
  });

  it('a usage limit answered with HTTP 429 fails the console connection test with the 429', async () => {
    const { create } = await signedInEndpoint((_req, res) => {
      res.writeHead(429, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { code: USAGE_LIMIT, message: 'Usage limit reached' } }));
    });
    const err = await create().client.respond({ model: 'm' } as unknown as Request, { context: [message('user', 'hi')], diagnostic: true }).catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 429 });
    expect(usageLimited(err)).toBe(true);
  });

  it('a sign-in gives an endpoint whose model the plan does not list the plan\'s first model, with images as that model takes them', async () => {
    const auth = await authServer();
    const api = await listen((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ models: [{ slug: 'gpt-6-luna', display_name: 'Luna', visibility: 'list' }] }));
    });
    const saved: LLMProviderEntry[] = [];
    const { invoke } = setup(svc(auth.issuer, `${api}/v1`), nullLogger(), (_name, e) => { saved.push(e); });
    const { url } = await invoke<{ url: string }>('signIn');
    auth.authorized(url);
    await callback(url, { code: 'code-1', scope: CHATGPT_SCOPES, client_id: CLIENT });
    expect(await settled(invoke)).toMatchObject({ phase: 'done', signedIn: true, models: ['gpt-6-luna'], chosen: 'gpt-6-luna' });
    expect(saved.at(-1)).toMatchObject({ spec: { model: 'gpt-6-luna', thinking: true }, multimodal: true });
  });

  it('signs in the account of the endpoint\'s directory while an editor holds changes to it; an endpoint never saved cannot sign in', async () => {
    const auth = await authServer();
    const root = mkdtempSync(join(tmpdir(), 'chatgpt-'));
    mkdirSync(join(root, 'saved'));
    writeFileSync(join(root, 'saved', 'config.json'), JSON.stringify(entry()));
    const module = cooModule(chatgptPlan(svc(auth.issuer), () => root));
    const editor = (name: string) => module.webUi!({ language: 'en', editing: true, entries: () => [{ name, entry: entry() }], instance: () => { throw new Error('no instance'); }, save: () => {} });
    await expect(editor('draft').invoke!(SIGN_IN_PANEL, 'signIn', ['draft'])).rejects.toThrow(cooText('en').chatgpt.saveFirst);
    expect(await editor('draft').invoke!(SIGN_IN_PANEL, 'state', ['draft'])).toMatchObject({ saved: false, editing: true, signedIn: false });
    const { url } = await editor('saved').invoke!(SIGN_IN_PANEL, 'signIn', ['saved']) as { url: string };
    expect(url.startsWith(`${auth.issuer}/api/accounts/authorize?`)).toBe(true);
    expect(await editor('saved').invoke!(SIGN_IN_PANEL, 'state', ['saved'])).toMatchObject({ saved: true, editing: true, phase: 'waiting' });
  });

  it('keeps the name and an https picture an ID token carries, and drops them when the next sign-in carries none', async () => {
    const profile: Record<string, unknown> = { name: '  Pat   Example ', picture: 'https://pictures.example/p.png?s=48' };
    const auth = await authServer({ profile });
    const { invoke, dir } = setup(svc(auth.issuer));
    const signIn = async () => {
      const { url } = await invoke<{ url: string }>('signIn');
      auth.authorized(url);
      await callback(url, { code: 'code-1', scope: CHATGPT_SCOPES, client_id: CLIENT });
      return settled(invoke);
    };
    expect(await signIn()).toMatchObject({ signedIn: true, name: 'Pat Example', picture: 'https://pictures.example/p.png?s=48' });
    expect(readFileSync(join(dir, ACCOUNT_FILE), 'utf8')).toContain('CHATGPT_NAME=Pat%20Example');
    // a picture over http is not one the settings page loads
    delete profile.name;
    profile.picture = 'http://pictures.example/p.png';
    expect(await signIn()).toMatchObject({ signedIn: true, name: null, picture: null });
    expect(readFileSync(join(dir, ACCOUNT_FILE), 'utf8')).not.toContain('CHATGPT_NAME');
  });

  it('moves the tokens an earlier version wrote to .env to account.env, and keeps the other lines of .env', async () => {
    const { dir, module } = setup(svc('http://127.0.0.1:9'));
    writeFileSync(join(dir, '.env'), `OTHER_KEY=kept\nCHATGPT_CLIENT_ID=${CLIENT}\nCHATGPT_REFRESH_TOKEN=rt-1\nCHATGPT_SCOPE=${PLAN_SCOPE}\n`);
    expect(module.availability!('chatgpt', entry(), 'en')).toEqual({ ready: true });
    expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('OTHER_KEY=kept\n');
    expect(readStored(dir)).toMatchObject({ clientId: CLIENT, refreshToken: 'rt-1' });
    // an earlier version the app went back to signed in again and wrote .env: its account is the newer one
    writeFileSync(join(dir, '.env'), `OTHER_KEY=kept\nCHATGPT_REFRESH_TOKEN=rt-2\nCHATGPT_SCOPE=${PLAN_SCOPE}\n`);
    expect(readStored(dir)).toEqual({ refreshToken: 'rt-2', scope: PLAN_SCOPE });
    expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('OTHER_KEY=kept\n');

    // the app moves every ChatGPT endpoint's tokens as it starts; another kind's .env stays as it is
    const root = mkdtempSync(join(tmpdir(), 'chatgpt-'));
    for (const [name, config] of [['plan', chatgptEntry()], ['other', { ...chatgptEntry(), baseUrl: 'https://model.test/v1' }]] as const) {
      mkdirSync(join(root, name));
      writeFileSync(join(root, name, 'config.json'), JSON.stringify(config));
      writeFileSync(join(root, name, '.env'), 'OTHER_KEY=kept\nCHATGPT_REFRESH_TOKEN=rt-1\n');
    }
    moveChatGPTAccounts(root);
    expect(readFileSync(join(root, 'plan', '.env'), 'utf8')).toBe('OTHER_KEY=kept\n');
    expect(readFileSync(join(root, 'plan', ACCOUNT_FILE), 'utf8')).toBe('CHATGPT_REFRESH_TOKEN=rt-1\n');
    expect(readFileSync(join(root, 'other', '.env'), 'utf8')).toBe('OTHER_KEY=kept\nCHATGPT_REFRESH_TOKEN=rt-1\n');

    // a .env with nothing else goes
    const only = setup(svc('http://127.0.0.1:9'));
    writeFileSync(join(only.dir, '.env'), `CHATGPT_REFRESH_TOKEN=rt-1\nCHATGPT_SCOPE=${PLAN_SCOPE}\n`);
    expect(readStored(only.dir).refreshToken).toBe('rt-1');
    expect(existsSync(join(only.dir, '.env'))).toBe(false);
  });

  it('lists the models the plan lists, in its order', async () => {
    const { create } = await signedInEndpoint((req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ models: [
        { slug: 'b', display_name: 'B', visibility: 'list' }, { slug: 'hidden', display_name: 'H', visibility: 'hide' }, { slug: 'a', display_name: 'A', visibility: 'list' },
      ] }));
      expect(req.url).toBe('/v1/models');
    });
    expect(await create().listModels!()).toEqual([{ id: 'b', displayName: 'B' }, { id: 'a', displayName: 'A' }]);
  });
});

describe('connecting a ChatGPT plan through the WebUI routes', () => {
  /** A console with no endpoints whose sign-in is done after `waiting` looks, with the plan listing `models`. */
  function fakeConsole(final: { phase: 'done' | 'failed'; reason?: string }, models: string[], waiting = 2) {
    const calls: Array<[string, unknown]> = [];
    const call = (async (path: string, body?: unknown) => {
      calls.push([path, body]);
      if (path === '/api/providers' && body === undefined) return { providers: [] };
      if (path.endsWith('/signIn')) return { url: 'https://auth.example/authorize?x=1' };
      if (path.endsWith('/state')) return waiting-- > 0 ? { phase: 'waiting', signedIn: false } : { ...final, signedIn: final.phase === 'done', models };
      if (path.endsWith('/test')) return { ok: true, elapsedMs: 7 };
      return {};
    }) as WebUiCall;
    return { call, calls };
  }

  it('creates the endpoint, opens the authorization URL, waits for the sign-in, tests, activates and resumes', async () => {
    const { call, calls } = fakeConsole({ phase: 'done' }, ['plan-model']);
    const opened: string[] = [];
    const r = await connectChatGPT(call, (url) => opened.push(url), { pollMs: 1 });
    expect(r).toMatchObject({ ok: true, ms: 7 });
    expect(opened).toEqual(['https://auth.example/authorize?x=1']);
    const route = `/api/webui/providers/${encodeURIComponent(`llm:${COO.id}`)}/panels/${SIGN_IN_PANEL}`;
    // the module's sign-in gives the endpoint the plan's model
    expect(calls.map(([path]) => path)).toEqual([
      '/api/providers', '/api/providers', `${route}/signIn`, `${route}/state`, `${route}/state`, `${route}/state`,
      '/api/providers/chatgpt/test', '/api/providers/chatgpt/activate', '/api/run/resume',
    ]);
    expect(calls[1]![1]).toMatchObject({ name: 'chatgpt', entry: { kind: COO.id, baseUrl: PLAN_URL } });
    expect(calls[1]![1]).not.toHaveProperty('secretValue');
    expect(calls[2]![1]).toEqual({ args: ['chatgpt'] });
  });

  it('stops at a failed sign-in with its reason and leaves the active endpoint alone', async () => {
    const { call, calls } = fakeConsole({ phase: 'failed', reason: 'access_denied' }, [], 0);
    expect(await connectChatGPT(call, () => {}, { pollMs: 1 })).toEqual({ ok: false, ms: null, why: 'access_denied' });
    expect(calls.some(([path]) => path.endsWith('/activate'))).toBe(false);
  });
});
