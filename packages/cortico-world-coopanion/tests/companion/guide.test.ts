import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LANGUAGES, type Language } from 'cortico/core/language.ts';
import type { WebUiCall } from 'cortico-provider-coo/src/connect.ts';
import { runGuide, type GuidePet } from '../../src/companion/guide.ts';
import { companionText } from '../../src/companion/i18n/index.ts';
import type { PetDialog, PetDialogAnswer } from '../../src/world.ts';

/** The self-descriptions the bot offers here, as its panel lists them. */
const PERSONAS = ['coo', 'forge', 'heart', 'winter', 'whale'];
const CARDS = PERSONAS.map((id) => ({ id, label: `the ${id} one`, line: `said as ${id}` }));

/** A pet that answers each bubble from `answers` (then closes), and a Core that takes what the introduction saves. */
function setup(start: Language, answers: PetDialogAnswer[], { done = false, whale = true, persona = 'coo' as string | null, panel = true, coo = true, tray = true, statistics = true } = {}) {
  const doneFile = join(mkdtempSync(join(tmpdir(), 'guide-')), 'guide.json');
  if (done) writeFileSync(doneFile, '{}');
  const dressed: unknown[] = [];
  const posted: string[] = [];
  let language = start;
  const chosen = { persona };
  const shown: PetDialog[] = [];
  const saved: Array<{ group?: string; values?: Record<string, unknown> }> = [];
  const tracked: Array<[string, Record<string, unknown>]> = [];
  const opened: string[] = [];
  const pet: GuidePet = {
    petState: () => ({ connected: true }),
    dress: (skin) => { dressed.push(skin); },
    dialog: (d) => {
      shown.push(d);
      return { answer: Promise.resolve(answers.shift() ?? { closed: true }), close() {}, update() {} };
    },
    voiceState: () => ({}),
    installVoice: async () => {},
  };
  const call = (async (path: string, body?: { group?: string; values?: Record<string, unknown>; args?: string[] }) => {
    if (path === '/api/webui/manifest') return { providers: [panel ? { id: 'persona:some-bot', panels: [{ id: 'self-description' }] } : { id: 'persona:some-bot' }, ...(coo ? [{ id: 'llm:coo' }] : [])] };
    if (body) posted.push(path);
    if (path.endsWith('/self-description/apply')) chosen.persona = body!.args![0]!;
    if (path.includes('/self-description/')) return { current: chosen.persona, options: CARDS };
    if (body) saved.push(body);
    if (body?.group === 'core' && typeof body.values?.language === 'string') language = body.values.language as Language;
    return {};
  }) as WebUiCall;
  const run = runGuide({ pet, call, doneFile, open: (route) => { opened.push(route); }, browse() {}, tray, language: () => language, figures: () => (whale ? ['coo', 'whale'] : ['coo']),
    ...(statistics ? { track: (type, fields) => { tracked.push([type, fields]); } } : {}) });
  return { run, shown, saved, chosen, dressed, posted, tracked, opened };
}

describe('the introduction asks for the language first', () => {
  it('asks with the language in force picked, then speaks the language picked', async () => {
    const { run, shown, saved } = setup('ja', [{ index: LANGUAGES.indexOf('zh') }]);
    await run;
    const first = shown[0]!;
    expect(first.step).toEqual([1, 8]);
    expect(first.input?.kind).toBe('choices');
    expect(first.input?.kind === 'choices' && first.input.value).toBe(LANGUAGES.indexOf('ja'));
    // each card says hello over its language's name, without a region in it
    const options = first.input?.kind === 'choices' ? first.input.options : [];
    expect(options[LANGUAGES.indexOf('es-419')]).toEqual({ label: '¡Hola!', note: 'Español' });
    expect(options[LANGUAGES.indexOf('pt-BR')]).toEqual({ label: 'Olá!', note: 'Português' });
    expect(options[LANGUAGES.indexOf('en')]).toEqual({ label: 'Hello!', note: 'English' });
    expect(saved).toContainEqual({ group: 'core', values: { language: 'zh' } });
    // the next line, the hello, is in the language picked, and the dots moved on by one
    expect(shown[1]!.text).toBe(companionText('zh').guide.hello);
    expect(shown[1]!.step).toEqual([2, 8]);
  }, 10_000);

  it('keeps the language when the page is closed', async () => {
    const { run, shown, saved } = setup('zh', [{ closed: true }]);
    await run;
    expect(saved.filter((b) => b.group === 'core')).toEqual([]);
    expect(shown.at(-1)!.text).toBe(companionText('zh').guide.closed);
  }, 10_000);

  it('saves nothing when the language in force is kept', async () => {
    const { run, shown, saved } = setup('de', [{ index: LANGUAGES.indexOf('de') }], { done: true });
    await run;
    expect(saved.filter((b) => b.group === 'core')).toEqual([]);
    expect(shown[1]!.text).toBe(companionText('de').guide.hello);
  }, 10_000);
});

describe('the introduction asks who Coo is', () => {
  /** Answers up to the persona cards: the language kept, hello, a name, a source; then `pick`, then a close. */
  const upToPersona = (pick: PetDialogAnswer): PetDialogAnswer[] => [
    { index: LANGUAGES.indexOf('zh') }, { index: 0 }, { text: '小明' }, { done: true }, { index: 0 }, { done: true }, pick,
  ];

  it('writes the persona picked, dresses Coo in its colours and reloads the prefix', async () => {
    const { run, shown, chosen, dressed, posted } = setup('zh', upToPersona({ index: PERSONAS.indexOf('winter') }));
    await run;
    const cards = shown.find((d) => d.text === companionText('zh').guide.askPersona)!;
    expect(cards.input?.kind === 'choices' && cards.input.options.map((o) => o.label)).toEqual(CARDS.map((c) => c.label));
    expect(chosen.persona).toBe('winter');
    expect(dressed).toEqual([{ figure: 'coo', palette: 'winter' }]);
    expect(posted).toContain('/api/session/reload-prefix');
  }, 10_000);

  it('offers none whose figure did not come with the package, and leaves the persona as it was when closed', async () => {
    const { run, shown, chosen, dressed } = setup('zh', upToPersona({ closed: true }), { whale: false });
    await run;
    const cards = shown.find((d) => d.text === companionText('zh').guide.askPersona)!;
    expect(cards.input?.kind === 'choices' && cards.input.options.map((o) => o.icon)).not.toContain('persona_whale');
    expect(chosen.persona).toBe('coo');
    expect(dressed).toEqual([]);
  }, 10_000);

  it.each([
    ['the self-description has been changed', { persona: null }],
    ['the bot offers none', { panel: false }],
  ])('skips the cards when %s', async (_why, options) => {
    const { run, shown } = setup('zh', upToPersona({ closed: true }), options);
    await run;
    expect(shown.map((d) => d.text)).not.toContain(companionText('zh').guide.askPersona);
  }, 10_000);
});

describe('the introduction goes back and forward', () => {
  it('shows the step answered before as it was answered, and keeps and counts what is answered last', async () => {
    const S = companionText('zh').guide;
    const { run, shown, chosen, dressed, tracked } = setup('zh', [
      { index: LANGUAGES.indexOf('zh') }, { index: 0 }, { text: '小明' }, { done: true }, { index: 0 }, { done: true },
      // back from the persona cards to the source, past the line after it; another source, then a persona
      { move: -1 }, { index: 5 }, { done: true }, { index: PERSONAS.indexOf('winter') },
      // back from how lively to the persona cards, and another persona
      { move: -1 }, { index: PERSONAS.indexOf('heart') },
    ]);
    await run;
    expect(shown[0]!.nav!.back.go).toBe(false);
    const sources = shown.filter((d) => d.text === S.askSource);
    expect(sources).toHaveLength(2);
    expect(sources[1]!.nav!.back).toEqual({ label: S.back, go: true });
    expect(sources[1]!.input?.kind === 'buttons' && sources[1]!.input.options.map((o) => !!o.primary)).toEqual(S.sources.map((_, i) => i === 0));
    const personas = shown.filter((d) => d.text === S.askPersona);
    expect(personas).toHaveLength(3);
    expect(personas[2]!.input?.kind === 'choices' && personas[2]!.input.value).toBe(PERSONAS.indexOf('winter'));
    expect(chosen.persona).toBe('heart');
    expect(dressed).toEqual([{ figure: 'coo', palette: 'winter' }, { figure: 'coo', palette: 'heart' }]);
    expect(tracked.filter(([type]) => type === 'source' || type === 'persona'))
      .toEqual([['source', { answer: S.sources[5]![1] }], ['persona', { id: 'heart' }]]);
  }, 10_000);

  it('goes to a step reached by its dot, and forward again past what was answered without answering it again', async () => {
    const S = companionText('zh').guide;
    const { run, shown, chosen, saved } = setup('zh', [
      { index: LANGUAGES.indexOf('zh') }, { index: 0 }, { text: '小明' }, { done: true }, { index: 0 }, { done: true }, { index: PERSONAS.indexOf('winter') },
      // how lively: back to the first dot, then forward over every page to here
      { goto: 0 }, { move: 1 }, { move: 1 }, { move: 1 }, { move: 1 }, { move: 1 },
      // the line after an answer: back to its question, then past the line
      { index: 2 }, { move: -1 }, { index: 2 }, { move: 1 },
    ]);
    await run;
    const go = (d: PetDialog) => ({ dots: d.nav!.stops.map((s, i) => (s.go ? i : -1)).filter((i) => i >= 0), back: d.nav!.back.go, forward: d.nav!.forward.go });
    const roam = shown.findIndex((d) => d.text === S.askRoam);
    // as far as it was reached and no further
    expect(go(shown[roam]!)).toEqual({ dots: [0, 1, 2], back: true, forward: false });
    expect(go(shown[roam + 1]!)).toEqual({ dots: [1, 2, 3], back: false, forward: true });
    expect(shown.slice(roam + 1).map((d) => d.text)).toEqual([
      shown[0]!.text, S.hello, S.askName, S.askSource, S.askPersona, S.askRoam,
      S.roamDone, S.askRoam, S.roamDone, S.askWake, S.closed,
    ]);
    const nameAgain = shown[roam + 3]!;
    expect(nameAgain.input?.kind === 'text' && nameAgain.input.value).toBe('小明');
    expect(chosen.persona).toBe('winter');
    expect(saved.filter((b) => b.values?.['worlds.desktop-pet.user'])).toHaveLength(1);
  }, 10_000);

  it('goes from the language page straight to a later step by its dot', async () => {
    const S = companionText('zh').guide;
    const { run, shown } = setup('zh', [
      { index: LANGUAGES.indexOf('zh') }, { index: 0 }, { text: '小明' }, { done: true }, { index: 0 }, { done: true }, { index: PERSONAS.indexOf('winter') },
      { goto: 0 }, { goto: 3 },
    ]);
    await run;
    const roam = shown.findIndex((d) => d.text === S.askRoam);
    expect(shown.slice(roam + 1).map((d) => d.text)).toEqual([shown[0]!.text, S.askRoam, S.closed]);
  }, 10_000);
});

describe('the introduction in a Cortico of the person\'s own', () => {
  it('walks through to the end where Core has no module for the services it connects, and sends the person to the settings', async () => {
    const S = companionText('zh').guide;
    const { run, shown, posted, opened } = setup('zh', [
      { index: LANGUAGES.indexOf('zh') }, { index: 0 }, { text: '小明' }, { done: true },
      // how lively, the response mode
      { index: 1 }, { done: true }, { index: 1 }, { done: true },
      // the settings, then the line after it was put off; how to talk, the buttons, the persona page, dressing
      { index: 0 }, { done: true }, { index: 0 }, { picked: [0] }, { index: 0 }, { index: 1 },
    ], { panel: false, coo: false, tray: false, statistics: false });
    await run;
    expect(shown.map((d) => d.text)).toEqual(expect.arrayContaining([S.noService, S.keySkipped, S.persona, S.finishMenu]));
    expect(shown.map((d) => d.text)).not.toContain(S.askSource);
    const last = shown.at(-1)!;
    expect(last.text).toBe(S.finishMenu);
    expect(last.input?.kind === 'buttons' && last.input.link).toEqual({ label: S.manualLink, url: 'https://coo.palailab.org/guide/' });
    expect(opened).toEqual(['#/home', '#/dress']);
    expect(posted.filter((path) => path.startsWith('/api/providers'))).toEqual([]);
  }, 10_000);
});
