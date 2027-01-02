export function colourPicker(opts: {
  hex: string; label: string; shadeLabel: string; hueLabel: string;
  onInput(hex: string): void; reshape?(change: () => void): void;
}): HTMLElement;
