/** The Anthropic API client's wait before a retry, against a local server that refuses every request for a minute. */
import { afterEach, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { GenerateOptions } from 'cortico/core/generation.ts';
import { message } from 'cortico/protocol/open-responses/context.ts';
import type { Request } from 'cortico/protocol/open-responses/index.ts';
import { ClaudeProvider } from '../src/anthropic/client.ts';

let server: Server;
afterEach(() => { server.closeAllConnections(); server.close(); });

/** The error of one request; `onRequest` runs as the server answers each attempt. */
async function refused(options: GenerateOptions, onRequest: () => void = () => {}): Promise<unknown> {
  server = createServer((_req, res) => {
    res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '60' }).end(JSON.stringify({ type: 'error', error: { type: 'rate_limit_error', message: 'busy' } }));
    onRequest();
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const client = new ClaudeProvider({ baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, apiKey: 'key' });
  return client.respond({ model: 'm' } as unknown as Request, { context: [message('user', 'hi')], ...options }).catch((err: unknown) => err);
}

it('waits a longer Retry-After no longer than the endpoint\'s limit', async () => {
  expect(await refused({ maxRetryAfterMs: 10 })).toMatchObject({ status: 429, attempts: { length: 4 } });
});

it('fails with the last attempt\'s error once Core stops waiting for the retry', async () => {
  const wait = new AbortController();
  expect(await refused({ retryWaitSignal: wait.signal }, () => setTimeout(() => wait.abort(), 100))).toMatchObject({ status: 429, attempts: { length: 1 } });
});
