import type { en } from './strings.ts';

export const S: Partial<typeof en> = {
  noReply: 'Core가 응답하지 않습니다',
  httpStatus: (status: number, snippet: string) => `HTTP ${status}: ${snippet}`,
  notJson: (status: number, snippet: string) => `Core의 응답을 읽을 수 없습니다(HTTP ${status}): ${snippet}`,
};
