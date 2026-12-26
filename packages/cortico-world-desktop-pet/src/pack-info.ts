/**
 * What a figure pack holds, in words for the person: every sentence it gives the bot, as written, and the facts of the
 * package. There is no limit on how much a pack tells the bot, so this is where the person sees it.
 */
import type { Language } from 'cortico/core/language.ts';
import { petText } from './i18n/index.ts';
import { type FigureManifest, type Names } from './packs.ts';

export interface PackInfoSection { title: string; lines: string[] }
export interface PackInfo {
  /** How many characters `told` holds of the pack's own words. */
  chars: number;
  told: PackInfoSection[];
  facts: Array<{ id: string; label: string; value: string }>;
}

/** `m` in the app language; words the pack does not have in it are in English, for traditional Chinese in simplified. */
export function packInfo(m: FigureManifest, language: Language, item?: string): PackInfo {
  const t = petText(language).packInfo;
  const inWords = <T>(n: Record<string, T>): T | undefined => n[language] ?? (language === 'zh-Hant' ? n.zh : undefined) ?? n.en ?? n.zh ?? Object.values(n)[0];
  let chars = 0;
  const say = (n: Names) => { const s = inWords(n) ?? ''; chars += s.length; return s; };
  const told: PackInfoSection[] = [
    { title: t.about, lines: [say(m.about)] },
    { title: t.words, lines: m.vocab.map((w) => {
      const names = (inWords(w.names) ?? [w.id]).join(' / ');
      chars += names.length;
      return t.word(names || w.id, w.kind === 'motion' ? t.motion : t.expression, w.seconds, say(w.about));
    }) },
    { title: t.moves, lines: m.moves.flatMap((v) => [
      t.named(say(v.name), say(v.about)),
      ...v.params.map((p) => t.param(p.id, p.min, p.max, say(p.about))),
    ]) },
    { title: t.parts, lines: m.parts.map((p) => say(p.name)) },
    { title: t.axes, lines: m.axes.map((a) => t.named(say(a.name), a.options.map((o) => say(o.name)).join(t.sep))) },
  ].filter((s) => s.lines.length > 0);
  const facts: PackInfo['facts'] = [
    { id: 'id', label: 'ID', value: item === undefined ? m.id : `${m.id} (${t.item} ${item})` },
    { id: 'version', label: t.version, value: m.version },
    { id: 'format', label: t.format, value: `manifest ${m.manifest}, api ${m.api}` },
    ...(m.author ? [{ id: 'author', label: t.author, value: m.author }] : []),
    { id: 'license', label: t.license, value: m.license ?? t.noLicense },
    ...(m.credits?.length ? [{ id: 'credits', label: t.credits, value: m.credits.map((c) => `${c.name} (${c.role})`).join(t.sep) }] : []),
    { id: 'sounds', label: t.sounds, value: String(Object.keys(m.sounds).length) },
    { id: 'needs', label: t.needs, value: m.needs.includes('windows') ? t.needsWindows : t.needsNothing },
  ];
  return { chars, told, facts };
}
