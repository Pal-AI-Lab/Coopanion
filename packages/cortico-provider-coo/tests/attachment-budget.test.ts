/**
 * Hysteresis inline byte budget (`AttachmentBudget`): keeps earlier attachments across turns until
 * active base64 bytes exceed the high watermark, trims oldest slots in one batch down to the low
 * watermark, keeps the prefix stable per session until the high watermark is crossed again, sweeps
 * omitted slots after handoff, and integrates with `AttachmentFallback` across all four `coo`
 * protocols and the ChatGPT plan module.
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
import COO, { chatgptModule } from '../src/index.ts';
import { PLAN_SCOPE } from '../src/chatgpt/auth.ts';
import { PROTOCOLS, type Protocol } from '../src/vendors.ts';

const blob = (handle: string, mime = 'image/png'): BlobRef => ({ handle, mime, name: handle, fallbackText: 'Image' });
const userWith = (ref: BlobRef, text = 'look'): ContextRecord => message('user', `${text}\n${blobLine(ref)}`, { blobs: [ref] });
const toolWith = (callId: string, ref: BlobRef): ContextRecord => functionResult(callId, blobLine(ref), { blobs: [ref] });

/** Fake provider that records every `options.context` it receives. */
class CaptureProvider extends BaseProvider {
  readonly contexts: Array<readonly ContextRecord[] | undefined> = [];
  failNext: (() => GenerationError) | null = null;
  onRespond: ((context: readonly ContextRecord[] | undefined) => Promise<void>) | null = null;

  async respond(_request: Request, options: GenerateOptions = {}): Promise<Generation> {
    this.contexts.push(options.context);
    if (this.onRespond) await this.onRespond(options.context);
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
      attached: (context) => budget.sent(context),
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

  it('keeps budget-omitted slots dropped after a failed AttachmentFallback retry on the same handle', async () => {
    const inner = new CaptureProvider();
    const shared = blob('log:dup.png');
    const data = new Map<string, Buffer>([[shared.handle, Buffer.alloc(90, 1)]]); // 120 base64
    const media = { enabled: () => true, read: (h: string) => data.get(h) ?? null };
    const budget = new AttachmentBudget(inner, { media, highBytes: 200, lowBytes: 120 });
    const fallback = new AttachmentFallback(budget, {
      media,
      contextOverflow: isContextOverflow,
      attached: (context) => budget.sent(context),
      log: nullLogger(),
    });

    const r1 = userWith(shared, 'first');
    const r2 = userWith(shared, 'second');
    let attempt = 0;
    inner.onRespond = async () => {
      attempt += 1;
      if (attempt === 1) throw new GenerationError('bad', [], null, { instance: 'x', module: 'coo', model: 'm', compatibilityDomain: 'test' }, 400, '{"error":"invalid"}');
      if (attempt === 2) throw new GenerationError('down', [], null, { instance: 'x', module: 'coo', model: 'm', compatibilityDomain: 'test' }, 500, 'err');
    };
    await expect(fallback.respond(dummyRequest, { context: [r1, r2], sessionId: 'main' })).rejects.toThrow('down');
    inner.onRespond = null;

    // Retry failed so AttachmentFallback did not mark shared refused; r1 must stay omitted by AttachmentBudget
    await fallback.respond(dummyRequest, { context: [r1], sessionId: 'main' });
    expect(blobHandles(inner.contexts.at(-1))).toEqual([]);
    expect(itemText(inner.contexts.at(-1)![0].item)).toContain(attachmentTrimmed(shared.handle));
  });

  it('isolates omitted slots per sessionId and preserves AttachmentFallback attribution across concurrent sessions', async () => {
    const inner = new CaptureProvider();
    const data = new Map<string, Buffer>([
      ['log:a.png', Buffer.alloc(60, 1)], // 80 base64
      ['log:b.png', Buffer.alloc(60, 2)], // 80 base64
      ['log:c.png', Buffer.alloc(60, 3)], // 80 base64
    ]);
    const media = { enabled: () => true, read: (h: string) => data.get(h) ?? null };
    const budget = new AttachmentBudget(inner, { media, highBytes: 200, lowBytes: 100 });
    const fallback = new AttachmentFallback(budget, {
      media,
      contextOverflow: isContextOverflow,
      attached: (context) => budget.sent(context),
      log: nullLogger(),
    });

    const r1 = userWith(blob('log:a.png'), 'a');
    const r2 = userWith(blob('log:b.png'), 'b');
    const r3 = userWith(blob('log:c.png'), 'c');

    // Main session starts a request carrying a and b (160 <= 200) and waits in flight
    let releaseMain!: () => void;
    let calls = 0;
    inner.onRespond = async () => {
      calls += 1;
      if (calls === 1) {
        await new Promise<void>((r) => { releaseMain = r; });
        throw new GenerationError('bad', [], null, { instance: 'x', module: 'coo', model: 'm', compatibilityDomain: 'test' }, 400, '{"error":"invalid"}');
      }
    };

    const mainCtx = [r1, r2];
    const mainReq = fallback.respond(dummyRequest, { context: mainCtx, sessionId: 'main' });

    // Fork session shares r1 and r2 and adds r3 (240 > 200), trimming r1 and r2 only for fork-1
    await fallback.respond(dummyRequest, { context: [r1, r2, r3], sessionId: 'fork-1' });
    expect(blobHandles(inner.contexts[1])).toEqual(['log:c.png']);

    // Main session's prefix is unaffected by fork-1, and its 400 retry blames both a and b that main actually sent
    releaseMain();
    await mainReq;
    expect(blobHandles(inner.contexts[0])).toEqual(['log:a.png', 'log:b.png']);
    expect(blobHandles(inner.contexts[2])).toEqual([]);
    expect(itemText(inner.contexts[2]![0].item)).toContain(attachmentLeftOut('log:a.png'));
    expect(itemText(inner.contexts[2]![1].item)).toContain(attachmentLeftOut('log:b.png'));

    // Fork-1 still omits r1 and r2 on its next turn while keeping r3
    const freshInner = new CaptureProvider();
    const isolated = new AttachmentBudget(freshInner, { media, highBytes: 200, lowBytes: 100 });
    await isolated.respond(dummyRequest, { context: [r1, r2, r3], sessionId: 'fork-1' });
    await isolated.respond(dummyRequest, { context: [r1, r2], sessionId: 'main' });
    expect(blobHandles(freshInner.contexts[0])).toEqual(['log:c.png']);
    expect(blobHandles(freshInner.contexts[1])).toEqual(['log:a.png', 'log:b.png']);
  });

  it('never resurrects active omitted slots in large batches and sweeps stale entries after handoff', async () => {
    const inner = new CaptureProvider();
    const tiny = Buffer.alloc(3, 1); // 4 base64 bytes each
    const budget = new AttachmentBudget(inner, {
      media: { enabled: () => true, read: () => tiny },
      highBytes: 100,
      lowBytes: 40,
    });

    const records = Array.from({ length: 4200 }, (_, i) => userWith(blob(`log:f${i}.png`), `m${i}`));
    await budget.respond(dummyRequest, { context: records, sessionId: 'long' });
    const keptAfterFirst = blobHandles(inner.contexts.at(-1));
    expect(keptAfterFirst).toHaveLength(10);
    expect(keptAfterFirst[0]).toBe('log:f4190.png');

    // Next turn adds one record (44 <= 100): all 4190 omitted earlier records stay omitted
    const extra = userWith(blob('log:f4200.png'), 'm4200');
    await budget.respond(dummyRequest, { context: [...records, extra], sessionId: 'long' });
    expect(blobHandles(inner.contexts.at(-1))).toHaveLength(11);
    expect(blobHandles(inner.contexts.at(-1))[0]).toBe('log:f4190.png');

    // Handoff replaces context with a fresh record: stale dropped record ids are swept
    const handoff = [userWith(blob('log:fresh.png'), 'summary')];
    await budget.respond(dummyRequest, { context: handoff, sessionId: 'long' });
    expect(blobHandles(inner.contexts.at(-1))).toEqual(['log:fresh.png']);

    // Re-introducing an old record after handoff proves its prior dropped state was cleared
    await budget.respond(dummyRequest, { context: [records[0]], sessionId: 'long' });
    expect(blobHandles(inner.contexts.at(-1))).toEqual(['log:f0.png']);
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

    // Each image encodes to just under ATTACHMENT_LOW_BYTES (3 images > ATTACHMENT_HIGH_BYTES, 1 image <= ATTACHMENT_LOW_BYTES)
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

  it('on Anthropic, budgets PDF documents and ignores unsupported image types like image/bmp', async () => {
    const bodies: string[] = [];
    server = createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      bodies.push(body);
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(REPLIES['/v1/messages']));
    });
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
    const url = `http://127.0.0.1:${(server!.address() as { port: number }).port}`;

    const spec = { model: 'm', thinking: false };
    const entry: LLMProviderEntry = { kind: 'coo', baseUrl: url, secret: 'COO_TEST_KEY', options: { protocol: 'anthropic' }, spec, multimodal: true };
    expect(COO.accepts!(entry, spec, 'application/pdf')).toBe(true);
    expect(COO.accepts!(entry, spec, 'image/webp')).toBe(true);
    expect(COO.accepts!(entry, spec, 'image/bmp')).toBe(false);

    const rawEach = Math.floor((ATTACHMENT_LOW_BYTES * 3) / 4) - 3;
    const pdf1 = Buffer.alloc(rawEach, 0x31);
    const pdf2 = Buffer.alloc(rawEach, 0x32);
    const pdf3 = Buffer.alloc(rawEach, 0x33);
    const bmp = Buffer.alloc(rawEach, 0x34);
    const r1 = blob('log:doc1.pdf', 'application/pdf');
    const r2 = blob('log:doc2.pdf', 'application/pdf');
    const r3 = blob('log:doc3.pdf', 'application/pdf');
    const rBmp = blob('log:pic.bmp', 'image/bmp');
    const store = new Map<string, Buffer>([[r1.handle, pdf1], [r2.handle, pdf2], [r3.handle, pdf3], [rBmp.handle, bmp]]);

    const root = mkdtempSync(join(tmpdir(), 'coo-budget-claude-'));
    mkdirSync(join(root, 'x'));
    writeFileSync(join(root, 'x', '.env'), 'COO_TEST_KEY=sk-test\n');
    const registry = new ProviderRegistry(() => ({ x: entry }), {
      stateRoot: root, keepThinking: () => true, log: nullLogger(), readBlob: (h) => store.get(h) ?? null,
    }, [COO]);
    const ctx = [userWith(rBmp, 'bmp'), userWith(r1, 'one'), userWith(r2, 'two'), userWith(r3, 'three')];
    await registry.bind('x').respond({ model: 'm', input: [] } as unknown as Request, { context: ctx });

    expect(bodies[0]).not.toContain(pdf1.subarray(0, 24).toString('base64'));
    expect(bodies[0]).not.toContain(pdf2.subarray(0, 24).toString('base64'));
    expect(bodies[0]).toContain(pdf3.subarray(0, 24).toString('base64'));
    expect(bodies[0]).toContain(attachmentTrimmed(r1.handle));
    expect(bodies[0]).toContain(attachmentTrimmed(r2.handle));
    expect(bodies[0]).not.toContain(attachmentTrimmed(rBmp.handle));
  });

  it('omits oldest images through chatgptModule once encoded bytes exceed ATTACHMENT_HIGH_BYTES', async () => {
    const bodies: string[] = [];
    const response = { id: 'resp_1', object: 'response', model: 'm', created_at: 1, output: [] };
    const reply = { type: 'message', id: 'msg_1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'ok', annotations: [] }] };
    const completed = [
      { type: 'response.created', response: { ...response, status: 'in_progress' } },
      { type: 'response.output_item.added', output_index: 0, item: { ...reply, status: 'in_progress', content: [] } },
      { type: 'response.content_part.added', output_index: 0, item_id: 'msg_1', content_index: 0, part: { type: 'output_text', text: '', annotations: [] } },
      { type: 'response.output_text.delta', output_index: 0, item_id: 'msg_1', content_index: 0, delta: 'ok' },
      { type: 'response.output_text.done', output_index: 0, item_id: 'msg_1', content_index: 0, text: 'ok' },
      { type: 'response.content_part.done', output_index: 0, item_id: 'msg_1', content_index: 0, part: reply.content[0] },
      { type: 'response.output_item.done', output_index: 0, item: reply },
      { type: 'response.completed', response: { ...response, status: 'completed', output: [reply], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } },
    ].map((e, i) => `data: ${JSON.stringify({ ...e, sequence_number: i })}\n\n`).join('');

    server = createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      bodies.push(body);
      res.writeHead(200, { 'content-type': 'text/event-stream' }).end(completed);
    });
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
    const api = `http://127.0.0.1:${(server!.address() as { port: number }).port}/v1`;

    const rawEach = Math.floor((ATTACHMENT_LOW_BYTES * 3) / 4) - 3;
    const img1 = Buffer.alloc(rawEach, 0x51);
    const img2 = Buffer.alloc(rawEach, 0x52);
    const img3 = Buffer.alloc(rawEach, 0x53);
    const r1 = blob('log:cg1.png');
    const r2 = blob('log:cg2.png');
    const r3 = blob('log:cg3.png');
    const store = new Map<string, Buffer>([[r1.handle, img1], [r2.handle, img2], [r3.handle, img3]]);

    const root = mkdtempSync(join(tmpdir(), 'coo-budget-chatgpt-'));
    mkdirSync(join(root, 'chatgpt'));
    writeFileSync(join(root, 'chatgpt', '.env'),
      `CHATGPT_CLIENT_ID=oaiapp_test\nCHATGPT_ACCESS_TOKEN=at-1\nCHATGPT_EXPIRES_AT=${Date.now() + 3_600_000}\nCHATGPT_REFRESH_TOKEN=rt-1\nCHATGPT_SCOPE=${PLAN_SCOPE}\n`);
    const mod = chatgptModule({ issuer: 'http://127.0.0.1:9', api, appName: 'Test App' }, () => root);
    const entry: LLMProviderEntry = { kind: 'chatgpt', baseUrl: api, spec: { model: 'm', thinking: false }, multimodal: true };
    const registry = new ProviderRegistry(() => ({ chatgpt: entry }), {
      stateRoot: root, keepThinking: () => true, log: nullLogger(), readBlob: (h) => store.get(h) ?? null,
    }, [mod]);

    await registry.bind('chatgpt').respond({ model: 'm', input: [] } as unknown as Request, {
      context: [userWith(r1, 'one'), userWith(r2, 'two'), userWith(r3, 'three')],
    });
    expect(bodies[0]).not.toContain(img1.subarray(0, 24).toString('base64'));
    expect(bodies[0]).not.toContain(img2.subarray(0, 24).toString('base64'));
    expect(bodies[0]).toContain(img3.subarray(0, 24).toString('base64'));
    expect(bodies[0]).toContain(attachmentTrimmed(r1.handle));
    expect(bodies[0]).toContain(attachmentTrimmed(r2.handle));
  });
});
