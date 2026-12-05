/**
 * Hysteresis byte budget for inline attachments sent in a request.
 *
 * Attachments stay in every request until the total base64-encoded size of active inline
 * attachments exceeds `highBytes` (default 20 MiB, leaving headroom under Anthropic's 32 MiB and
 * DeepSeek's 48 MiB request-body limits). Once crossed, the oldest attachments are omitted in one
 * batch until the remaining inline bytes fall to or below `lowBytes` (default 10 MiB), always
 * keeping the newest active attachment. Omitted slots are remembered in memory so later requests
 * keep the same prefix until active attachments cross `highBytes` again. Each omitted attachment
 * gets an `attachmentTrimmed` line after its record's text while its `[blob …]` line stays.
 */
import { BaseProvider } from 'cortico/providers/base.ts';
import type { GenerateOptions, Generation } from 'cortico/core/generation.ts';
import type { Logger } from 'cortico/core/types.ts';
import type { ContextRecord, Item } from 'cortico/protocol/open-responses/context.ts';
import type { Request } from 'cortico/protocol/open-responses/index.ts';
import type { CompatMediaOptions } from 'cortico/providers/transport/history.ts';

/** High watermark in base64-encoded inline bytes (~15 MiB raw) that triggers a batch trim. */
export const ATTACHMENT_HIGH_BYTES = 20 * 1024 * 1024;
/** Target low watermark in base64-encoded inline bytes (~7.5 MiB raw) after a batch trim. */
export const ATTACHMENT_LOW_BYTES = 10 * 1024 * 1024;
/** Upper bound on remembered omitted slot keys so long-running sessions stay bounded in memory. */
const MAX_DROPPED_SLOTS = 4096;

export interface AttachmentBudgetOptions {
  media: CompatMediaOptions;
  /** Attachment MIME types the client sends inline; images when absent. */
  accepts?(mime: string): boolean;
  /** Encoded inline byte count above which oldest attachments are omitted in one batch. */
  highBytes?: number;
  /** Encoded inline byte count targeted when a batch trim runs. */
  lowBytes?: number;
  log?: Logger;
}

/** Follows the `[blob …]` line of an attachment omitted by the inline byte budget. */
export const attachmentTrimmed = (handle: string): string =>
  `[${handle} left out: earlier attachments were omitted to stay within the request size limit]`;

const encodedBytes = (rawBytes: number): number => Math.ceil(rawBytes / 3) * 4;

/** Record types whose `context.blobs` are serialized inline by providers. */
function carriesInlineBlobs(item: Item): boolean {
  return (item.type === 'message' && item.role === 'user') || item.type === 'function_call_output';
}

function withLine(item: Item, line: string): Item {
  if (item.type === 'message')
    return { ...item, content: typeof item.content === 'string' ? `${item.content}\n${line}` : [...item.content, { type: 'input_text', text: `\n${line}` }] } as Item;
  if (item.type === 'function_call_output')
    return { ...item, output: typeof item.output === 'string' ? `${item.output}\n${line}` : [...item.output, { type: 'input_text', text: `\n${line}` }] } as Item;
  return item;
}

export class AttachmentBudget extends BaseProvider {
  /** Insertion-ordered keys of attachment slots already omitted in earlier batch trims. */
  private readonly dropped = new Set<string>();
  /** Fallback identity for synthetic items that carry neither `id` nor `call_id`. */
  private readonly anonIds = new WeakMap<object, number>();
  private nextAnonId = 1;

  constructor(private readonly inner: BaseProvider, private readonly options: AttachmentBudgetOptions) {
    super();
  }

  respond(request: Request, options: GenerateOptions = {}): Promise<Generation> {
    if (!options.context || options.diagnostic) return this.inner.respond(request, options);
    const context = this.apply(options.context);
    return this.inner.respond(request, context === options.context ? options : { ...options, context });
  }

  /**
   * Returns `context` with previously omitted slots and, when active inline bytes exceed
   * `highBytes`, a newly omitted batch of the oldest slots removed. Idempotent on the same
   * `context`, so `AttachmentFallback`'s `attached` hook sees the exact set sent.
   */
  apply(context: readonly ContextRecord[]): readonly ContextRecord[] {
    const {
      media,
      accepts = (mime: string) => mime.startsWith('image/'),
      highBytes = ATTACHMENT_HIGH_BYTES,
    } = this.options;
    const lowBytes = Math.min(this.options.lowBytes ?? ATTACHMENT_LOW_BYTES, highBytes);
    if (!media.enabled()) return context;

    const sizes = new Map<string, number | null>();
    const sizeOf = (handle: string): number | null => {
      if (sizes.has(handle)) return sizes.get(handle)!;
      const bytes = media.read(handle);
      const size = bytes ? encodedBytes(bytes.byteLength) : null;
      sizes.set(handle, size);
      return size;
    };

    const active: Array<{ key: string; bytes: number }> = [];
    let activeBytes = 0;
    let hasDropped = false;

    for (const entry of context) {
      const blobs = entry.context.blobs;
      if (!blobs?.length || !carriesInlineBlobs(entry.item)) continue;
      const id = this.recordKey(entry.item);
      const seen = new Map<string, number>();
      for (const ref of blobs) {
        if (!accepts(ref.mime)) continue;
        const occ = seen.get(ref.handle) ?? 0;
        seen.set(ref.handle, occ + 1);
        const key = `${id}\0${ref.handle}\0${occ}`;
        if (this.dropped.has(key)) {
          hasDropped = true;
          continue;
        }
        const bytes = sizeOf(ref.handle);
        if (bytes === null) continue;
        active.push({ key, bytes });
        activeBytes += bytes;
      }
    }

    if (activeBytes > highBytes && active.length > 1) {
      const beforeBytes = activeBytes;
      let droppedNow = 0;
      for (let i = 0; i < active.length - 1 && activeBytes > lowBytes; i++) {
        this.remember(active[i].key);
        activeBytes -= active[i].bytes;
        droppedNow += 1;
      }
      if (droppedNow > 0) {
        hasDropped = true;
        this.options.log?.info('Omitted earlier inline attachments to stay within request size budget', {
          dropped: droppedNow, beforeBytes, afterBytes: activeBytes, highBytes, lowBytes,
        });
      }
    }

    if (!hasDropped) return context;

    return context.map((entry) => {
      const blobs = entry.context.blobs;
      if (!blobs?.length || !carriesInlineBlobs(entry.item)) return entry;
      const id = this.recordKey(entry.item);
      const seen = new Map<string, number>();
      const kept = [];
      const omitted: string[] = [];
      for (const ref of blobs) {
        if (!accepts(ref.mime)) {
          kept.push(ref);
          continue;
        }
        const occ = seen.get(ref.handle) ?? 0;
        seen.set(ref.handle, occ + 1);
        const key = `${id}\0${ref.handle}\0${occ}`;
        if (this.dropped.has(key)) omitted.push(ref.handle);
        else kept.push(ref);
      }
      if (!omitted.length) return entry;
      return {
        ...entry,
        item: withLine(entry.item, omitted.map(attachmentTrimmed).join('\n')),
        context: { ...entry.context, blobs: kept },
      };
    });
  }

  private recordKey(item: Item): string {
    if ('id' in item && typeof item.id === 'string' && item.id) return item.id;
    if ('call_id' in item && typeof item.call_id === 'string' && item.call_id) return item.call_id;
    let anon = this.anonIds.get(item);
    if (anon === undefined) {
      anon = this.nextAnonId++;
      this.anonIds.set(item, anon);
    }
    return `anon:${anon}`;
  }

  private remember(key: string): void {
    this.dropped.add(key);
    while (this.dropped.size > MAX_DROPPED_SLOTS) {
      const oldest = this.dropped.values().next().value;
      if (oldest === undefined) break;
      this.dropped.delete(oldest);
    }
  }
}
