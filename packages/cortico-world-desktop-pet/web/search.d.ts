export interface Folded { text: string; from: number[]; to: number[] }
export function foldMapped(text: string): Folded;
export function foldText(text: string): string;
export function searchTerms(query: string): string[];
export function matchesText(query: string, ...texts: readonly (string | null | undefined)[]): boolean;
