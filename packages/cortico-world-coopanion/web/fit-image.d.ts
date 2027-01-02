export const IMAGE_MIMES: readonly string[];
export const IMAGE_EDGE: number;
export const IMAGE_BYTES: number;
export class ImageProblem extends Error { constructor(kind: string); kind: 'undecodable' | 'canvas' | 'encode' | 'read' | 'tooLarge' }
export function fitWithin(width: number, height: number, edge: number): { width: number; height: number };
export function fitImage(file: File, opts?: { maxEdge?: number; maxBytes?: number }): Promise<{ name: string; mime: string; base64: string; bytes: number; width: number; height: number }>;
