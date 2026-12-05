/**
 * Hysteresis inline byte budget (`AttachmentBudget`): keeps earlier attachments across turns until
 * active base64 bytes exceed the high watermark, trims oldest slots in one batch down to the low
 * watermark, keeps the prefix stable until the high watermark is crossed again, and integrates with
 * `AttachmentFallback` across all four `coo` protocols.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BaseProvider } from 'cortico/providers/base.ts';
import type { GenerateOptions, Generation } from 'cortico/core/generation.ts';
import { nullLogger } from 'cortico/core/util.ts';
import type { BlobRef, LLMProviderEntry } from 'cortico/core/types.ts';
import type { Request } from 'cortico/protocol/open-responses/index.ts';
import { functionResult, itemText, message, type ContextRecord } from 'cortico/protocol/open-responses/context.ts';
import { blobLine } from 'cortico/core/blobs.ts';
import { ProviderRegistry } from 'cortico/providers/registry.ts';
import { AttachmentFallback, attachmentLeftOut } from 'cortico/providers/transport/attachment-fallback.ts';
import { isContextOverflow } from 'cortico/providers/transport/errors.ts';
import { GenerationError } from 'cortico/core/generation.ts';
import {
  ATTACHMENT_HIGH_BYTES,
  ATTACHMENT_LOW_BYTES,
  AttachmentBudget,
  attachmentTrimmed,
} from '../src/attachment-budget.ts';
import COO from '../src/index.ts';
import { PROTOCOLS, type Protocol } from '../src/vendors.ts';

const blob = (handle: string, mime = 'image/png'): BlobRef => ({ handle, mime, name: handle, fallbackText: 'Image' });
const userWith = (ref: BlobRef, text = 'look'): ContextRecord => message('user', `${text}\n${blobLine(ref)}`, { blobs: [ref] });
const toolWith = (callId: string, ref: BlobRef): ContextRecord => functionResult(callId, blobLine(ref), { blobs: [ref] });

/** Fake provider that records every `options.context` it receives. */
class CaptureProvider extends BaseProvider {
  readonly contexts: Array<readonly ContextRecord[] | undefined> = [];
  failNext: (() => GenerationError) | null = null;

  async respond(_request: Request, options: GenerateOptions = {}): Promise<Generation> {
    this.contexts.push(options.context);
    if (this.failNext) {
      const err = this.failNext();
      this.failNext = null;
      throw err;
    }
    return {
      response: { id: 'r1', object: 'response', model: 'm', status: 'completed', created_at: 1, output: [] } as unknown as Generation['response'],
      origin: { instance: 'x', module: 'coo', model: 'm', compatibilityDomain: 'test' },
      attempts: [],
    };
  }
}

const dummyRequest = { model: 'm', input: [] } as unknown as Request;
const blobHandles = (context: readonly ContextRecord[] | undefined): string[] =>
  (context ?? []).flatMap((entry) => (entry.context.blobs ?? []).map((ref) => ref.handle));

describe('AttachmentBudget', () => {
  it('keeps all attachments unchanged while active encoded bytes stay at or below highBytes', async () => {
    const inner = new CaptureProvider();
    // 75 raw bytes -> 100 base64 bytes each
    const data = new Map<string, Buffer>([
      ['log:a.png', Buffer.alloc(75, 1)],
      ['log:b.png', Buffer.alloc(75, 2)],
    ]);
    const budget = new AttachmentBudget(inner, {
      media: { enabled: () => true, read: (h) => data.get(h) ?? null },
      highBytes: 200,
      lowBytes: 100,
    });
    const ctx = [userWith(blob('log:a.png')), userWith(blob('log:b.png'))];
    await budget.respond(dummyRequest, { context: ctx });
    expect(inner.contexts[0]).toBe(ctx);
    expect(blobHandles(inner.contexts[0])).toEqual(['log:a.png', 'log:b.png']);
  });

  it('trims oldest attachments in one batch down to lowBytes and keeps the prefix stable until highBytes is crossed again', async () => {
    const inner = new CaptureProvider();
    // 60 raw bytes -> 80 base64 bytes each; high=240 (3 items), low=120 (1 item = 80)
    const data = new Map<string, Buffer>();
    const make = (name: string) => {
      const handle = `log:${name}.png`;
      data.set(handle, Buffer.alloc(60, name.charCodeAt(0)));
      return userWith(blob(handle), name);
    };
    const budget = new AttachmentBudget(inner, {
      media: { enabled: () => true, read: (h) => data.get(h) ?? null },
      highBytes: 240,
      lowBytes: 120,
    });

    const r1 = make('a');
    const r2 = make('b');
    const r3 = make('c');
    const r4 = make('d');
    const r5 = make('e');
    const r6 = make('f');
    const r7 = make('g');

    // Turns 1-3: 80, 160, 240 <= 240 -> no trim
    await budget.respond(dummyRequest, { context: [r1, r2, r3] });
    expect(blobHandles(inner.contexts.at(-1))).toEqual(['log:a.png', 'log:b.png', 'log:c.png']);

    // Turn 4: 320 > 240 -> batch trim oldest until <= 120: drops a, b, c; keeps d (80)
    await budget.respond(dummyRequest, { context: [r1, r2, r3, r4] });
    const turn4 = inner.contexts.at(-1)!;
    expect(blobHandles(turn4)).toEqual(['log:d.png']);
    expect(itemText(turn4[0].item)).toContain(attachmentTrimmed('log:a.png'));
    expect(itemText(turn4[1].item)).toContain(attachmentTrimmed('log:b.png'));
    expect(itemText(turn4[2].item)).toContain(attachmentTrimmed('log:c.png'));
    expect(itemText(turn4[3].item)).not.toContain('left out');

    // Turns 5-6: active bytes become 160, 240 <= 240 -> hysteresis keeps d, e, f without dropping d
    await budget.respond(dummyRequest, { context: [r1, r2, r3, r4, r5] });
    const turn5 = inner.contexts.at(-1)!;
    expect(blobHandles(turn5)).toEqual(['log:d.png', 'log:e.png']);
    expect(turn5.slice(0, 4)).toEqual(turn4);

    await budget.respond(dummyRequest, { context: [r1, r2, r3, r4, r5, r6] });
    const turn6 = inner.contexts.at(-1)!;
    expect(blobHandles(turn6)).toEqual(['log:d.png', 'log:e.png', 'log:f.png']);
    expect(turn6.slice(0, 4)).toEqual(turn4);

    // Turn 7: active bytes become 320 > 240 -> second batch trim drops d, e, f; keeps g (80)
    await budget.respond(dummyRequest, { context: [r1, r2, r3, r4, r5, r6, r7] });
    const turn7 = inner.contexts.at(-1)!;
    expect(blobHandles(turn7)).toEqual(['log:g.png']);
    expect(itemText(turn7[3].item)).toContain(attachmentTrimmed('log:d.png'));
    expect(itemText(turn7[5].item)).toContain(attachmentTrimmed('log:f.png'));
  });

  it('always keeps the newest active attachment even when it exceeds lowBytes or highBytes alone', async () => {
    const inner = new CaptureProvider();
    // 180 raw -> 240 base64 (> highBytes=200); 60 raw -> 80 base64
    const data = new Map<string, Buffer>([
      ['log:old.png', Buffer.alloc(60, 1)],
      ['log:big.png', Buffer.alloc(180, 2)],
    ]);
    const budget = new AttachmentBudget(inner, {
      media: { enabled: () => true, read: (h) => data.get(h) ?? null },
      highBytes: 200,
      lowBytes: 100,
    });

    // Single oversized attachment stays untouched
    const single = [userWith(blob('log:big.png'))];
    await budget.respond(dummyRequest, { context: single });
    expect(blobHandles(inner.contexts.at(-1))).toEqual(['log:big.png']);

    // Older + oversized newest: drops older, keeps newest
    const both = [userWith(blob('log:old.png')), userWith(blob('log:big.png'))];
    await budget.respond(dummyRequest, { context: both });
    expect(blobHandles(inner.contexts.at(-1))).toEqual(['log:big.png']);
  });

  it('tracks omitted attachments per record slot so a later reuse of the same handle stays attached', async () => {
    const inner = new CaptureProvider();
    // 90 raw -> 120 base64; high=200, low=120
    const shared = blob('log:same.png');
    const data = new Map<string, Buffer>([['log:same.png', Buffer.alloc(90, 7)]]);
    const budget = new AttachmentBudget(inner, {
      media: { enabled: () => true, read: (h) => data.get(h) ?? null },
      highBytes: 200,
      lowBytes: 120,
    });

    const first = toolWith('c1', shared);
    const second = toolWith('c2', shared);
    await budget.respond(dummyRequest, { context: [first, second] });
    const sent = inner.contexts.at(-1)!;
    expect(sent[0].context.blobs).toEqual([]);
    expect(itemText(sent[0].item)).toContain(attachmentTrimmed('log:same.png'));
    expect(sent[1].context.blobs).toEqual([shared]);
  });

  it('counts only accepted readable attachments and leaves unaccepted ones untouched', async () => {
    const inner = new CaptureProvider();
    const audio = blob('log:clip.wav', 'audio/wav');
    const img = blob('log:pic.png', 'image/png');
    const missing = blob('log:gone.png', 'image/png');
    const data = new Map<string, Buffer>([
      ['log:clip.wav', Buffer.alloc(300, 1)],
      ['log:pic.png', Buffer.alloc(60, 2)],
    ]);
    const budget = new AttachmentBudget(inner, {
      media: { enabled: () => true, read: (h) => data.get(h) ?? null },
      accepts: (mime) => mime.startsWith('image/'),
      highBytes: 200,
      lowBytes: 100,
    });

    const ctx = [userWith(audio), userWith(missing), userWith(img)];
    await budget.respond(dummyRequest, { context: ctx });
    expect(inner.contexts[0]).toBe(ctx);
  });

  it('coordinates with AttachmentFallback so a 400 retry blames only the attachments actually sent', async () => {
    const inner = new CaptureProvider();
    const data = new Map<string, Buffer>([
      ['log:a.png', Buffer.alloc(90, 1)], // 120 base64
      ['log:b.png', Buffer.alloc(90, 2)], // 120 base64
    ]);
    const media = { enabled: () => true, read: (h: string) => data.get(h) ?? null };
    const budget = new AttachmentBudget(inner, { media, highBytes: 200, lowBytes: 120 });
    const fallback = new AttachmentFallback(budget, {
      media,
      contextOverflow: isContextOverflow,
      attached: (context) => budget.apply(context),
      log: nullLogger(),
    });

    const r1 = userWith(blob('log:a.png'), 'first');
    const r2 = userWith(blob('log:b.png'), 'second');
    inner.failNext = () => new GenerationError('bad image', [], null, { instance: 'x', module: 'coo', model: 'm', compatibilityDomain: 'test' }, 400, '{"error":"invalid image"}');

    await fallback.respond(dummyRequest, { context: [r1, r2] });

    // First attempt sent only b (a was omitted by budget); retry sent neither and added left-out only for b
    expect(blobHandles(inner.contexts[0])).toEqual(['log:b.png']);
    expect(blobHandles(inner.contexts[1])).toEqual([]);
    expect(itemText(inner.contexts[1]![0].item)).toContain(attachmentTrimmed('log:a.png'));
    expect(itemText(inner.contexts[1]![0].item)).not.toContain(attachmentLeftOut('log:a.png'));
    expect(itemText(inner.contexts[1]![1].item)).toContain(attachmentLeftOut('log:b.png'));

    // A later fresh record reusing log:a.png still goes out because AttachmentFallback did not mark log:a.png refused
    const r3 = userWith(blob('log:a.png'), 'again');
    await fallback.respond(dummyRequest, { context: [r1, r2, r3] });
    expect(blobHandles(inner.contexts[2])).toEqual(['log:a.png']);
  });
});

const REPLIES: Record<string, object> = {
  '/responses': { id: 'r1', object: 'response', model: 'm', status: 'completed', created_at: 1, usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
    output: [{ type: 'message', id: 'm1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'ok', annotations: [] }] }] },
  '/chat/completions': { id: 'c1', model: 'm', choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } },
  '/v1/messages': { id: 'msg_1', type: 'message', role: 'assistant', model: 'm', content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn',
    stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } },
  '/models/m:generateContent': { candidates: [{ content: { role: 'model', parts: [{ text: 'ok' }] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } },
};

let server: Server | null = null;
afterEach(() => { server?.close(); server = null; });

describe('AttachmentBudget through COO on every protocol', () => {
  it('omits oldest images in one batch once encoded bytes exceed ATTACHMENT_HIGH_BYTES', async () => {
    const bodies: string[] = [];
    server = createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      bodies.push(body);
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(REPLIES[(req.url ?? '').split('?')[0]!] ?? {}));
    });
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
    const url = `http://127.0.0.1:${(server!.address() as { port: number }).port}`;

    // Each image encodes to slightly more than half of ATTACHMENT_LOW_BYTES (3 images > ATTACHMENT_HIGH_BYTES, 1 image <= ATTACHMENT_LOW_BYTES)
    const rawEach = Math.floor((ATTACHMENT_LOW_BYTES * 3) / 4) - 3;
    expect(Math.ceil(rawEach / 3) * 4 * 3).toBeGreaterThan(ATTACHMENT_HIGH_BYTES);
    expect(Math.ceil(rawEach / 3) * 4).toBeLessThanOrEqual(ATTACHMENT_LOW_BYTES);

    const img1 = Buffer.alloc(rawEach, 0x41);
    const img2 = Buffer.alloc(rawEach, 0x42);
    const img3 = Buffer.alloc(rawEach, 0x43);
    const marker1 = img1.subarray(0, 24).toString('base64');
    const marker2 = img2.subarray(0, 24).toString('base64');
    const marker3 = img3.subarray(0, 24).toString('base64');
    const r1 = blob('log:00000001.png');
    const r2 = blob('log:00000002.png');
    const r3 = blob('log:00000003.png');
    const store = new Map<string, Buffer>([[r1.handle, img1], [r2.handle, img2], [r3.handle, img3]]);
    const ctx = [userWith(r1, 'one'), userWith(r2, 'two'), userWith(r3, 'three')];

    for (const protocol of PROTOCOLS) {
      bodies.length = 0;
      const root = mkdtempSync(join(tmpdir(), 'coo-budget-'));
      mkdirSync(join(root, 'x'));
      writeFileSync(join(root, 'x', '.env'), 'COO_TEST_KEY=sk-test\n');
      const entry: LLMProviderEntry = { kind: 'coo', baseUrl: url, secret: 'COO_TEST_KEY', options: { protocol: protocol as Protocol }, spec: { model: 'm', thinking: false }, multimodal: true };
      const registry = new ProviderRegistry(() => ({ x: entry }), {
        stateRoot: root, keepThinking: () => true, log: nullLogger(), readBlob: (h) => store.get(h) ?? null,
      }, [COO]);
      await registry.bind('x').respond({ model: 'm', input: [] } as unknown as Request, { context: ctx });

      expect(bodies[0].includes(marker1), protocol).toBe(false);
      expect(bodies[0].includes(marker2), protocol).toBe(false);
      expect(bodies[0].includes(marker3), protocol).toBe(true);
      expect(bodies[0], protocol).toContain(attachmentTrimmed(r1.handle));
      expect(bodies[0], protocol).toContain(attachmentTrimmed(r2.handle));
    }
  });
});
