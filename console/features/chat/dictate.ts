/**
 * Speaking into the chat page's input box. The page records with its own microphone capture (the pet page's mic.js),
 * so it works while the pet is hidden; the World recognizes it with the engine set on the Voice input page and gives
 * the text back (`dictate`, `pcm` and `dictation` frames, `onDictate` in the World), and nothing goes to the bot.
 */
import { createMic } from 'cortico-world-coopanion/web/mic.js';
import type { VoiceState } from '../../base/ui/prompt-input.tsx';
import { S } from './strings.ts';

/** PCM goes out in pieces of about this many bytes: 100 ms. */
const PIECE = 3200;

export interface Dictate {
  start(): void;
  /** Ends the recording; the text comes to `onText`, with `send` as given. */
  finish(send: boolean): void;
  /** Drops the recording; `why` is shown. */
  cancel(why?: string): void;
  /** A `dictation` frame from the World. */
  frame(f: Record<string, unknown>): void;
}

export function dictate(opts: {
  signal: AbortSignal;
  send(frame: Record<string, unknown>): void;
  onState(state: VoiceState): void;
  /** The loudness now, 0 to 1. */
  onLevel(level: number): void;
  onText(text: string, send: boolean): void;
  onProblem(text: string): void;
}): Dictate {
  const { signal, send, onState, onLevel, onText, onProblem } = opts;
  let state: VoiceState = 'idle';
  let sendAfter = false;
  let piece: Uint8Array[] = [];
  const prefs = { mic: false, micDevice: '' };
  let mic: ReturnType<typeof createMic> | null = null;
  const to = (next: VoiceState): void => { state = next; onState(next); };

  const post = (): void => {
    if (!piece.length) return;
    let bytes = '';
    for (const part of piece) for (const byte of part) bytes += String.fromCharCode(byte);
    piece = [];
    send({ t: 'pcm', data: btoa(bytes) });
  };
  const hear = (data: ArrayBuffer): void => {
    piece.push(new Uint8Array(data));
    if (piece.length * data.byteLength >= PIECE) post();
    let sum = 0;
    const pcm = new Int16Array(data);
    for (const v of pcm) sum += (v / 32768) ** 2;
    // from a quiet room, about -55 dBFS, to a loud voice, about -15
    onLevel(Math.min(1, Math.max(0, (10 * Math.log10(sum / pcm.length + 1e-10) + 55) / 40)));
  };
  const close = (): void => {
    prefs.mic = false;
    mic?.stop();
    onLevel(0);
  };
  const cancel = (why?: string): void => {
    if (state === 'idle') return;
    close();
    piece = [];
    send({ t: 'dictate', cancel: true });
    to('idle');
    if (why) onProblem(why);
  };
  async function record(device: string): Promise<void> {
    // the World knows the chosen microphone by the pet page's id, which is another one here: the label is the same
    const inputs = device ? await navigator.mediaDevices?.enumerateDevices().catch(() => []) ?? [] : [];
    // ended, or begun by an earlier answer
    if (state !== 'starting' || prefs.mic) return;
    prefs.micDevice = inputs.find((d) => d.kind === 'audioinput' && d.label === device)?.deviceId ?? '';
    prefs.mic = true;
    if (!navigator.mediaDevices) { cancel(S.micFailed); return; }
    mic ??= createMic({
      prefs, sendAudio: hear, worklet: new URL('mic-worklet.js', document.baseURI).href,
      send: (msg) => {
        if (msg.t !== 'mic') return;
        if (msg.state === 'on' && state === 'starting') to('recording');
        else if (msg.state === 'denied') cancel(S.micDenied);
        else if (msg.state === 'error') cancel(S.micFailed);
      },
    });
    await mic.start();
    // ended while the microphone was opening
    if (!prefs.mic) mic.stop();
  }
  signal.addEventListener('abort', () => { if (state !== 'idle') { state = 'idle'; close(); } }, { once: true });

  return {
    start() {
      if (state !== 'idle') return;
      to('starting');
      send({ t: 'dictate', on: true });
    },
    finish(after) {
      if (state !== 'recording') return;
      sendAfter = after;
      close();
      post();
      send({ t: 'dictate', on: false });
      to('working');
    },
    cancel,
    frame(f) {
      if (f.state === 'on' && state === 'starting') { void record(typeof f.device === 'string' ? f.device : ''); return; }
      if (f.state === 'off' && state === 'starting') { to('idle'); onProblem(String(f.reason ?? '')); return; }
      if (f.state !== 'done' || state !== 'working') return;
      const text = typeof f.text === 'string' ? f.text : '', reason = typeof f.reason === 'string' ? f.reason : '';
      to('idle');
      // what was only partly recognized is not sent by itself
      if (text) onText(text, sendAfter && !reason);
      if (reason || !text) onProblem(reason || S.heardNothing);
    },
  };
}
