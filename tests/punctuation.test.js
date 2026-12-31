import { expect, it } from 'vitest';
import { joined, listed, named, noted } from '../packages/cortico-world-coopanion/web/punctuation.js';

it('writes each language with its own marks and leaves out what is missing', () => {
  const line = (language) => noted(language, named(language, '名', joined(language, ['一', null, '', '二'])), '注');
  expect(['zh', 'zh-Hant', 'ja', 'ko', 'fr', 'en', 'de'].map(line)).toEqual([
    '名：一，二（注）', '名：一，二（注）', '名：一、二（注）', '名: 一, 二(注)', '名\u00a0: 一, 二 (注)', '名: 一, 二 (注)', '名: 一, 二 (注)',
  ]);
  expect(noted('en', 'A', undefined)).toBe('A');
});

it('keeps half-width marks where the text has no Chinese or Japanese in it', () => {
  expect(['zh', 'zh-Hant', 'ja'].map((l) => noted(l, named(l, 'A', joined(l, ['1', '2'])), 'n'))).toEqual(Array(3).fill('A: 1, 2 (n)'));
  expect([listed('zh', ['win32', 'darwin']), listed('zh', ['Windows', '苹果电脑']), listed('en', ['a', 'b'])]).toEqual(['win32, darwin', 'Windows、苹果电脑', 'a, b']);
});
