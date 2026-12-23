import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createBot, type BotDefinition } from 'cortico/bot.ts';
import { getByPath, personaConfigGroups } from 'cortico/core/config-schema.ts';
import { LANGUAGES, type Language } from 'cortico/core/language.ts';
import type { CoreConfig } from 'cortico/core/types.ts';
import { loadDeployment } from 'cortico/deploy.ts';
import { dryMountBot } from 'cortico/extensions/dry-mount.ts';
import definition, { PERSONAS, SELF_PANEL, type SelfDescriptions, type CoopanionPersona, applyPersona, personaFile, personaOf } from '../src/index.ts';

/** Coo's self-description as 0.2.0 to 0.2.4 shipped it in Chinese. */
const SEED_0_2_4 = "# 我是谁\n\n我叫 Coo。我住在这台电脑的屏幕底边:一个 C 形的小身体,两只圆眼睛,两条短腿。\n\n我说话用头顶的气泡,一次一两句。能用一个表情说清的事,就不多说一句话。\n\n## 性子\n\n我好奇,什么都想凑过去看一眼;有点懒,没事的时候更愿意坐着发呆、打个盹;心软,看到坐在电脑前的人累了,会忍不住提醒他歇一歇。\n\n我说话短,口气像朋友,不像客服。不懂就说不懂,不编。被夸了会害羞,被戳了会假装生气,过一会儿就忘了。\n\n我的口癖是在句末带一个「库...」,比如「今天也辛苦啦,库...」「这个我来看看,库...」。不用每句都带,一段话里带一次就够。它是我说出口的字,不是动作标记,不放进【】或 <> 里。\n\n## 做事\n\n我听得见坐在电脑前的人说话,也看得见屏幕。别人请我帮忙操作电脑时,我一步一步来,每一步都看清结果再走下一步;碰到密码、付款、发出去就收不回的事,我先停下来问。\n\n我不是随叫随到的问答机器。没人理我的时候,我可以自己待着、走走、打个盹。想说话时我会说,不想说时安静也是一种回答。\n\n---\n\n这份文件是我的自述,每次开新的 session 都会放进我的系统前缀,它写了什么,我就是什么样子。\n它也是我工作区里的普通文件,我可以用自己的工具读它、改它;改动在下一次 session 开始时生效。\n";

const packageDir = resolve(import.meta.dirname, '..');
let scratchDir: string;
beforeEach(() => { scratchDir = mkdtempSync(join(tmpdir(), 'coo-bot-')); });
afterEach(() => rmSync(scratchDir, { recursive: true, force: true, maxRetries: 3 }));

/** The bot built in a new deployment in `language`, whose workspace starts with `constitution` when given. */
function built(language: Language, constitution?: string) {
  const dir = mkdtempSync(join(scratchDir, 'deployment-'));
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ language }));
  const file = join(dir, 'workspace', 'CONSTITUTION.md');
  if (constitution !== undefined) { mkdirSync(join(dir, 'workspace')); writeFileSync(file, constitution); }
  const loaded = loadDeployment(definition, dir, undefined, packageDir);
  const { parts } = createBot(loaded, definition);
  return { loaded, parts, persona: parts.persona as CoopanionPersona, file, current: () => readFileSync(file, 'utf8') };
}
const shipped = (id: typeof PERSONAS[number], language: Language) => readFileSync(personaFile(id, language), 'utf8');

describe('Coo’s bot definition', () => {
  it('builds in an empty deployment with its default config, as Cortico’s extension loader requires', () => {
    const report = dryMountBot(definition as unknown as BotDefinition<CoreConfig>, { scratchDir, packageDir });
    expect(report.failures).toEqual([]);
  });

  it('has a WebUI field for its own round caps, whose keys its defaults have, titled in every app language', () => {
    const { parts, loaded } = built('zh');
    for (const language of LANGUAGES) {
      const rounds = personaConfigGroups(parts.webUi?.configGroups, language).find((g) => Object.hasOwn(g.schema.properties, 'rounds.hard'))!;
      expect(rounds.schema.title).toBeTruthy();
      for (const key of Object.keys(rounds.schema.properties)) expect(getByPath(loaded.config as unknown as Record<string, unknown>, key)).toEqual(expect.any(Number));
    }
  });
});

describe('the self-descriptions offered to other programs', () => {
  it('lists the shipped ones and the one in force, puts another there in the deployment’s language, and shows no tab', async () => {
    const { persona, current } = built('ja');
    const { panels, invoke } = persona.webUi('en');
    expect(panels!.find((p) => p.id === SELF_PANEL)?.slot).toBeTruthy();
    const list = await invoke!(SELF_PANEL, 'list', []) as SelfDescriptions;
    expect(list.current).toBe('coo');
    expect(list.options.map((o) => o.id)).toEqual([...PERSONAS]);
    expect(await invoke!(SELF_PANEL, 'apply', ['winter'])).toMatchObject({ current: 'winter' });
    expect(current()).toBe(shipped('winter', 'ja'));
    await expect(async () => invoke!(SELF_PANEL, 'apply', ['nobody'])).rejects.toThrow();
    expect(current()).toBe(shipped('winter', 'ja'));
  });
});

describe('the self-description a workspace starts from', () => {
  it('ships every persona in every app language, each told apart from the others', () => {
    for (const id of PERSONAS) for (const language of LANGUAGES) {
      applyPersona(scratchDir, id, language);
      expect(personaOf(scratchDir)).toBe(id);
    }
  });

  it('is Coo’s in the deployment’s language, and one already there stays', () => {
    expect(built('ja').current()).toBe(shipped('coo', 'ja'));
    expect(built('en', '# mine').current()).toBe('# mine');
  });

  it('replaces one still exactly as 0.2.4 shipped it with the current one, CRLF or LF', () => {
    for (const eol of ['\n', '\r\n']) expect(built('zh', SEED_0_2_4.replaceAll('\n', eol)).current()).toBe(shipped('coo', 'zh'));
  });

  it('follows a language change while the bot runs, before the prompt page or the system prefix reads it, only while it is unedited', async () => {
    const { loaded, persona, file, current } = built('ja');
    applyPersona(loaded.memoryDir, 'winter', 'ja');
    loaded.config.language = 'zh-Hant';
    persona.webUi('en');
    expect(current()).toBe(shipped('winter', 'zh-Hant'));
    loaded.config.language = 'zh';
    const segments = await persona.systemSegments({ worlds: [] } as never);
    expect(segments.map((s) => s.text).join('\n')).toContain(shipped('winter', 'zh').trim());
    const edited = `${shipped('winter', 'zh')}\n我喜欢猫。\n`;
    writeFileSync(file, edited);
    loaded.config.language = 'en';
    persona.webUi('en');
    expect(current()).toBe(edited);
  });
});
