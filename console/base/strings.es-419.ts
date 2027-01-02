import type { en } from './strings.ts';

export const S: Partial<typeof en> = {
  noReply: 'Core no responde',
  httpStatus: (status: number, snippet: string) => `HTTP ${status}: ${snippet}`,
  notJson: (status: number, snippet: string) => `No se pudo leer la respuesta de Core (HTTP ${status}): ${snippet}`,
  thisComputer: 'esta computadora',
  unnamedDevice: 'Dispositivo sin nombre',
};
