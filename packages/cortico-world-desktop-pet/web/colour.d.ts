export function parseHex(text: string): string | null;
export function hexOf(rgb: readonly number[]): string;
export function rgbToHsv(rgb: readonly number[]): [number, number, number];
export function hsvToRgb(hsv: readonly number[]): [number, number, number];
export function hsvToHsl(hsv: readonly number[]): [number, number, number];
export function hslToHsv(hsl: readonly number[]): [number, number, number];
/** Null for anything but a colour. */
export function rgbOf(hex: string): [number, number, number] | null;
