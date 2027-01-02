export function renameIn(input: HTMLInputElement, opts: {
  was: string;
  close(): void;
  save(name: string): void;
  signal?: AbortSignal;
}): void;
