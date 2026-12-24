import type { en } from './strings.ts';

export const S: Partial<typeof en> = {
  noReply: 'O Core não responde',
  httpStatus: (status: number, snippet: string) => `HTTP ${status}: ${snippet}`,
  notJson: (status: number, snippet: string) => `A resposta não é um JSON válido (HTTP ${status}): ${snippet}`,
};
