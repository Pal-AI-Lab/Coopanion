/**
 * What a pack holds (pack-info.ts), kept with its item on Steam so that it can be read before a download: in Chinese and
 * English, packed into the few characters Steam keeps. The publisher's app wrote it, so it is read as a stranger's words:
 * plain text of a bounded size, or nothing.
 */
import { brotliCompressSync, brotliDecompressSync } from 'node:zlib';
import type { Language } from 'cortico/core/language.ts';
import { petText } from '../i18n/index.ts';
import { packInfo, type PackInfo } from '../pack-info.ts';
import type { FigureManifest } from '../packs.ts';
import { SUMMARY_MAX } from './source.ts';

/** Another form gets another mark; an app that does not know it downloads the pack instead. */
const MARK = '1:';
const UNPACKED_MAX = 256 * 1024;

/** Empty when it does not fit. */
export function writeSummary(m: FigureManifest): string {
  const text = MARK + brotliCompressSync(JSON.stringify({ zh: packInfo(m, 'zh'), en: packInfo(m, 'en') })).toString('base64');
  return text.length <= SUMMARY_MAX ? text : '';
}

/** The summary of item `id` for the app language: in Chinese for Chinese, in English for the others. Null when there is none to read. */
export function readSummary(text: string | undefined, language: Language, id: string): PackInfo | null {
  if (!text?.startsWith(MARK)) return null;
  try {
    const both = JSON.parse(brotliDecompressSync(Buffer.from(text.slice(MARK.length), 'base64'), { maxOutputLength: UNPACKED_MAX }).toString('utf8')) as Record<string, unknown>;
    const spoken = language === 'zh' || language === 'zh-Hant' ? 'zh' : 'en', info = both[spoken];
    if (!isInfo(info)) return null;
    const facts = info.facts.map((f) => ({ id: f.id, label: f.label, value: f.id === 'id' ? `${f.value} (${petText(spoken).packInfo.item} ${id})` : f.value }));
    return { chars: info.chars, told: info.told.map(({ title, lines }) => ({ title, lines: [...lines] })), facts };
  } catch { return null; }
}

function isInfo(v: unknown): v is PackInfo {
  const info = v as Partial<PackInfo> | null, text = (t: unknown) => typeof t === 'string';
  return typeof info?.chars === 'number'
    && Array.isArray(info.told) && info.told.every((s) => text(s?.title) && Array.isArray(s.lines) && s.lines.every(text))
    && Array.isArray(info.facts) && info.facts.every((f) => text(f?.id) && text(f.label) && text(f.value));
}
