import type { en } from './strings.ts';

export const S: Partial<typeof en> = {
  noReply: 'Core ne répond pas',
  httpStatus: (status: number, snippet: string) => `HTTP ${status} : ${snippet}`,
  notJson: (status: number, snippet: string) => `Impossible de lire la réponse de Core (HTTP ${status}) : ${snippet}`,
  thisComputer: 'cet ordinateur',
  unnamedDevice: 'Appareil sans nom',
};
