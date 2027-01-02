/**
 * One recording made on the chat page, turned into text for its input box: nothing of it goes to the
 * bot. As with a held talk key everything counts as speech; a long recording is cut at `maxUtteranceMs`
 * and recognized while it goes on, one piece after the other.
 */
import { joinSpeech, looksHallucinated, type TranscribeResult } from './result.ts';
import { Segmenter, type SegmentConfig, type Utterance } from './segmenter.ts';

/** `error` is the recognizer's, when a piece failed; `text` then has what the others gave. */
export interface Dictated { text: string; error: string | null }

export class Dictation {
  private readonly segmenter: Segmenter;
  private readonly frameMs: number;
  private readonly transcribe: (pcm: Int16Array) => Promise<TranscribeResult>;
  private readonly texts: string[] = [];
  private error: string | null = null;
  private work: Promise<void> = Promise.resolve();

  constructor(cfg: SegmentConfig, frameMs: number, transcribe: (pcm: Int16Array) => Promise<TranscribeResult>) {
    this.segmenter = new Segmenter({ ...cfg, thresholdDb: -Infinity, minSpeechMs: 0 }, frameMs);
    this.frameMs = frameMs;
    this.transcribe = transcribe;
  }

  /** Takes 16 kHz PCM of any length that is whole frames. */
  push(pcm: Int16Array): void {
    const size = this.frameMs * 16;
    for (let at = 0; at + size <= pcm.length; at += size) for (const u of this.segmenter.push(pcm.slice(at, at + size))) this.add(u);
  }

  async finish(): Promise<Dictated> {
    const tail = this.segmenter.flush();
    if (tail) this.add(tail);
    await this.work;
    return { text: joinSpeech(this.texts), error: this.error };
  }

  private add(u: Utterance): void {
    this.work = this.work.then(async () => {
      try {
        const res = await this.transcribe(u.pcm);
        if (res.error) this.error = res.error;
        else if (!looksHallucinated(res.text)) this.texts.push(res.text);
      } catch (err) {
        this.error = (err as Error).message;
      }
    });
  }
}
