import type { en } from './strings.ts';

export const S: Partial<typeof en> = {
  noReply: 'Core antwortet nicht',
  httpStatus: (status: number, snippet: string) => `HTTP ${status}: ${snippet}`,
  notJson: (status: number, snippet: string) => `Die Antwort von Core konnte nicht gelesen werden (HTTP ${status}): ${snippet}`,
  thisComputer: 'diesem Computer',
  unnamedDevice: 'Unbenanntes Gerät',
};
