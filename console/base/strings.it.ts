import type { en } from './strings.ts';

export const S: Partial<typeof en> = {
  noReply: 'Core non risponde',
  httpStatus: (status: number, snippet: string) => `HTTP ${status}: ${snippet}`,
  notJson: (status: number, snippet: string) => `Impossibile leggere la risposta di Core (HTTP ${status}): ${snippet}`,
  thisComputer: 'questo computer',
  unnamedDevice: 'Dispositivo senza nome',
};
