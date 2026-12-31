import type { en } from './strings.ts';

export const S: Partial<typeof en> = {
  noReply: 'O Core não responde',
  httpStatus: (status: number, snippet: string) => `HTTP ${status}: ${snippet}`,
  notJson: (status: number, snippet: string) => `Não foi possível ler a resposta do Core (HTTP ${status}): ${snippet}`,
  thisComputer: 'este computador',
  unnamedDevice: 'Dispositivo sem nome',
};
