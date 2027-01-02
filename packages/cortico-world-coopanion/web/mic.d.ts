/** The microphone capture (mic.js). */
export type MicReport =
  | { t: 'mic'; state: 'on' | 'off' | 'denied' | 'error'; detail?: string | null }
  | { t: 'devices'; list: Array<{ id: string; label: string }> };
export function createMic(opts: {
  prefs: { mic: boolean; micDevice: string };
  send(msg: MicReport): void;
  /** 20 ms of 16 kHz mono PCM16. */
  sendAudio(data: ArrayBuffer): void;
  worklet?: string;
}): { start(): Promise<void>; stop(): void };
