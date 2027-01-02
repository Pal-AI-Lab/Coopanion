import type { en } from './strings.ts';

export const S: Partial<typeof en> = {
  noReply: 'Core не отвечает',
  httpStatus: (status: number, snippet: string) => `HTTP ${status}: ${snippet}`,
  notJson: (status: number, snippet: string) => `Не удалось прочитать ответ Core (HTTP ${status}): ${snippet}`,
  thisComputer: 'этом компьютере',
  unnamedDevice: 'Устройство без имени',
};
