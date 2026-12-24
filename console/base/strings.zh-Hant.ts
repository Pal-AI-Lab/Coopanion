import type { en } from './strings.ts';

export const S: Partial<typeof en> = {
  noReply: 'Core 沒有回應',
  httpStatus: (status: number, snippet: string) => `HTTP ${status}：${snippet}`,
  notJson: (status: number, snippet: string) => `回應不是有效的 JSON（HTTP ${status}）：${snippet}`,
};
