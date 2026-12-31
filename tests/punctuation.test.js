import { expect, it } from 'vitest';
import { joined, named, noted } from '../packages/cortico-world-desktop-pet/web/punctuation.js';

it('writes each language with its own marks and leaves out what is missing', () => {
  const line = (language) => noted(language, named(language, 'A', joined(language, ['1', null, '', '2'])), 'n');
  expect(['zh', 'zh-Hant', 'ja', 'ko', 'fr', 'en', 'de'].map(line)).toEqual([
    'A：1，2（n）', 'A：1，2（n）', 'A：1、2（n）', 'A: 1, 2(n)', 'A\u00a0: 1, 2 (n)', 'A: 1, 2 (n)', 'A: 1, 2 (n)',
  ]);
  expect(noted('en', 'A', undefined)).toBe('A');
});
