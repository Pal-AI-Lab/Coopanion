import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { packInfo } from '../src/pack-info.ts';
import { readManifest } from '../src/packs.ts';

it('what a pack tells the bot is listed whole in the app language, counted, and in English when it lacks that', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pack-'));
  writeFileSync(join(dir, 'figure.json'), JSON.stringify({
    manifest: 2, api: 2, id: 'robot', name: { zh: '机器人', en: 'Robot' }, about: { zh: '一个机器人', en: 'A robot' }, summary: { en: 'Rolls' }, entry: 'figure.js', export: 'createBody',
    vocab: [{ id: 'beep', kind: 'motion', names: { zh: ['哔'], en: ['chirp'] }, about: { zh: '亮一下灯', en: 'Flashes its lamp' }, seconds: 1 }],
  }));
  const m = readManifest(dir);
  if (typeof m === 'string') throw new Error(m);
  expect(m.summary).toEqual({ en: 'Rolls' });
  const en = packInfo(m, 'en');
  expect(en.told.map((s) => s.lines)).toEqual([['A robot'], ['chirp (motion, 1 s): Flashes its lamp']]);
  expect(en.chars).toBe('A robotchirpFlashes its lamp'.length);
  expect(packInfo(m, 'fr').told[0]!.lines).toEqual(['A robot']);
  expect(packInfo(m, 'zh-Hant').told[0]!.lines).toEqual(packInfo(m, 'zh').told[0]!.lines);
});
