export interface StripOptions {
  signal?: AbortSignal;
  ends?(back: boolean, forward: boolean): void;
  items?(): HTMLElement[];
  inset?: number;
  wheel?: boolean;
  held?(): boolean;
}
export function strip(row: HTMLElement, opts: StripOptions): { paint(): void; turn(dir: -1 | 1): void };
export function wheelTurns(area: HTMLElement, rowAt: (e: WheelEvent) => HTMLElement | null, signal?: AbortSignal): void;
