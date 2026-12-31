import type { en } from './strings.ts';

export const S: Partial<typeof en> = {
  noReply: 'Core 沒有回應',
  httpStatus: (status: number, snippet: string) => `HTTP ${status}：${snippet}`,
  notJson: (status: number, snippet: string) => `Core 的回覆無法讀取（HTTP ${status}）：${snippet}`,
  thisComputer: '這台電腦',
  unnamedDevice: '未命名的裝置',
};
