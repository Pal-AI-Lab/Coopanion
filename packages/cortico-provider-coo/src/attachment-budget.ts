/**
 * Hysteresis byte budget for inline attachments sent in a request.
 *
 * Attachments stay in every request until the total base64-encoded size of active inline
 * attachments exceeds `highBytes` (default 20 MiB, leaving headroom under Anthropic's 32 MiB and
 * DeepSeek's 48 MiB request-body limits). Once crossed, the oldest attachments are omitted in one
 * batch until the remaining inline bytes fall to or below `lowBytes` (default 10 MiB), always
 * keeping the newest active attachment. Omitted slots are remembered per session in memory so later
 * requests keep the same prefix until active attachments cross `highBytes` again, and stale keys
 * disappear as soon as their records leave the context (e.g. after handoff). Each omitted
 * attachment gets an `attachmentTrimmed` line after its record's text while its `[blob …]` line
 * stays.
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
/** Upper bound on tracked sessions so finished forks cannot accumulate indefinitely. */
const MAX_SESSIONS = 64;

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

function recordKey(item: Item, index: number): string {
  if ('id' in item && typeof item.id === 'string' && item.id) return item.id;
  if ('call_id' in item && typeof item.call_id === 'string' && item.call_id) return item.call_id;
  return `idx:${index}`;
}

function withLine(item: Item, line: string): Item {
  if (item.type === 'message')
    return { ...item, content: typeof item.content === 'string' ? `${item.content}\n${line}` : [...item.content, { type: 'input_text', text: `\n${line}` }] } as Item;
  if (item.type === 'function_call_output')
    return { ...item, output: typeof item.output === 'string' ? `${item.output}\n${line}` : [...item.output, { type: 'input_text', text: `\n${line}` }] } as Item;
  return item;
}

export class AttachmentBudget extends BaseProvider {
  /** Per-session map from record key to omitted attachment slot keys (`handle\0occ`), in LRU session order. */
  private readonly droppedBySession = new Map<string, Map<string, Set<string>>>();
  /** Exact budgeted view sent for each outbound `context` array, read by `AttachmentFallback.attached`. */
  private readonly sentByContext = new WeakMap<readonly ContextRecord[], readonly ContextRecord[]>();

  constructor(private readonly inner: BaseProvider, private readonly options: AttachmentBudgetOptions) {
    super();
  }

  respond(request: Request, options: GenerateOptions = {}): Promise<Generation> {
    if (!options.context || options.diagnostic) return this.inner.respond(request, options);
    const context = this.apply(options.context, options.sessionId ?? '');
    this.sentByContext.set(options.context, context);
    return this.inner.respond(request, context === options.context ? options : { ...options, context });
  }

  /** Read-only view of the records that went out with attachments for `context`, for `AttachmentFallback.attached`. */
  sent(context: readonly ContextRecord[]): readonly ContextRecord[] {
    return this.sentByContext.get(context) ?? context;
  }

  /**
   * Returns `context` with previously omitted slots for `sessionId` and, when active inline bytes
   * exceed `highBytes`, a newly omitted batch of the oldest slots removed.
   */
  apply(context: readonly ContextRecord[], sessionId = ''): readonly ContextRecord[] {
    const {
      media,
      accepts = (mime: string) => mime.startsWith('image/'),
      highBytes = ATTACHMENT_HIGH_BYTES,
    } = this.options;
    const lowBytes = Math.min(this.options.lowBytes ?? ATTACHMENT_LOW_BYTES, highBytes);
    if (!media.enabled()) return context;

    const existing = this.touchSession(sessionId);
    const sizes = new Map<string, number | null>();
    const sizeOf = (handle: string): number | null => {
      if (sizes.has(handle)) return sizes.get(handle)!;
      const bytes = media.read(handle);
      const size = bytes ? encodedBytes(bytes.byteLength) : null;
      sizes.set(handle, size);
      return size;
    };

    const presentRecords = existing ? new Set<string>() : null;
    const active: Array<{ recordId: string; slot: string; bytes: number }> = [];
    let activeBytes = 0;
    let hasDropped = false;

    for (let index = 0; index < context.length; index++) {
      const entry = context[index];
      if (!carriesInlineBlobs(entry.item)) continue;
      const id = recordKey(entry.item, index);
      presentRecords?.add(id);
      const blobs = entry.context.blobs;
      if (!blobs?.length) continue;
      const recordDropped = existing?.get(id);
      const seen = new Map<string, number>();
      for (const ref of blobs) {
        if (!accepts(ref.mime)) continue;
        const occ = seen.get(ref.handle) ?? 0;
        seen.set(ref.handle, occ + 1);
        const slot = `${ref.handle}\0${occ}`;
        if (recordDropped?.has(slot)) {
          hasDropped = true;
          continue;
        }
        const bytes = sizeOf(ref.handle);
        if (bytes === null) continue;
        active.push({ recordId: id, slot, bytes });
        activeBytes += bytes;
      }
    }

    if (existing && presentRecords) {
      for (const id of existing.keys()) {
        if (!presentRecords.has(id)) existing.delete(id);
      }
      if (!existing.size) this.droppedBySession.delete(sessionId);
    }

    let dropped = existing && existing.size ? existing : undefined;
    if (activeBytes > highBytes && active.length > 1) {
      const beforeBytes = activeBytes;
      let droppedNow = 0;
      dropped ??= this.ensureSession(sessionId);
      for (let i = 0; i < active.length - 1 && activeBytes > lowBytes; i++) {
        const { recordId, slot, bytes } = active[i];
        let slots = dropped.get(recordId);
        if (!slots) {
          slots = new Set<string>();
          dropped.set(recordId, slots);
        }
        slots.add(slot);
        activeBytes -= bytes;
        droppedNow += 1;
      }
      hasDropped = true;
      this.options.log?.info('Omitted earlier inline attachments to stay within request size budget', {
        dropped: droppedNow, beforeBytes, afterBytes: activeBytes, highBytes, lowBytes,
      });
    }

    if (!hasDropped || !dropped) return context;

    return context.map((entry, index) => {
      const blobs = entry.context.blobs;
      if (!blobs?.length || !carriesInlineBlobs(entry.item)) return entry;
      const recordDropped = dropped.get(recordKey(entry.item, index));
      if (!recordDropped?.size) return entry;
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
        if (recordDropped.has(`${ref.handle}\0${occ}`)) omitted.push(ref.handle);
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

  private touchSession(sessionId: string): Map<string, Set<string>> | undefined {
    const existing = this.droppedBySession.get(sessionId);
    if (!existing) return undefined;
    this.droppedBySession.delete(sessionId);
    this.droppedBySession.set(sessionId, existing);
    return existing;
  }

  private ensureSession(sessionId: string): Map<string, Set<string>> {
    let map = this.touchSession(sessionId);
    if (!map) {
      map = new Map<string, Set<string>>();
      this.droppedBySession.set(sessionId, map);
      while (this.droppedBySession.size > MAX_SESSIONS) {
        const oldest = this.droppedBySession.keys().next().value;
        if (oldest === undefined) break;
        this.droppedBySession.delete(oldest);
      }
    }
    return map;
  }
}
