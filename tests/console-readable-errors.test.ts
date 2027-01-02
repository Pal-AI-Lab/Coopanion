import { describe, expect, it } from 'vitest';
import { readable } from '../shared/ui/strings.ts';

describe('what a failed operation shows', () => {
  it('says it in words first and keeps the original', () => {
    expect(readable('ENOENT: no such file', 'zh-CN')).toBe('操作没有成功：ENOENT: no such file');
    expect(readable('HTTP 500: oops', 'en')).toBe('That did not work: HTTP 500: oops');
    expect(readable('Revision conflict', 'en')).toBe('That did not work: Revision conflict');
    expect(readable('GET /api/worlds failed', 'en', true)).toBe('This could not be read: GET /api/worlds failed');
    expect(readable('HTTP 500', 'zh-CN', true)).toBe('没有读取到：HTTP 500');
    expect(readable('Revision conflict', 'ja')).toBe('操作に失敗しました：Revision conflict');
  });

  it('leaves a sentence written for people as it is', () => {
    expect(readable('保存失败：ENOENT: no such file', 'zh-CN')).toBe('保存失败：ENOENT: no such file');
    expect(readable('Not saved: HTTP 500', 'en')).toBe('Not saved: HTTP 500');
  });
});
