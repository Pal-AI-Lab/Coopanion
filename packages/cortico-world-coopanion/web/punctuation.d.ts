type Part = string | false | null | undefined;
export const GAP: string;
export function joined(language: string, parts: readonly Part[]): string;
export function listed(language: string, parts: readonly Part[]): string;
export function named(language: string, name: string, value: string): string;
export function noted(language: string, text: string, note: Part): string;
