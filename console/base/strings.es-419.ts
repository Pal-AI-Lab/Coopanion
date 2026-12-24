import type { en } from './strings.ts';

export const S: Partial<typeof en> = {
  noReply: 'Core no responde',
  httpStatus: (status: number, snippet: string) => `HTTP ${status}: ${snippet}`,
  notJson: (status: number, snippet: string) => `La respuesta no es JSON válido (HTTP ${status}): ${snippet}`,
};
