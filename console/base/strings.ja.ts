import type { en } from './strings.ts';

export const S: Partial<typeof en> = {
  noReply: 'Core が応答しません',
  httpStatus: (status: number, snippet: string) => `HTTP ${status}：${snippet}`,
  notJson: (status: number, snippet: string) => `Core の応答を読み取れませんでした（HTTP ${status}）：${snippet}`,
  thisComputer: 'このコンピューター',
  unnamedDevice: '名前のないデバイス',
};
