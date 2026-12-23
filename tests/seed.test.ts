import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chatgptPlan, cooModule } from 'cortico-provider-coo';
import { chatgptEntry, defaultRegion, endpointName, firstVendor } from 'cortico-provider-coo/src/vendors.ts';
import { PLAN_SCOPE } from 'cortico-provider-coo/src/chatgpt/auth.ts';
import type { LLMProviderEntry } from 'cortico/core/types.ts';
import { CONSOLE } from 'cortico/worlds/console/definition.ts';
import { BOT_PACKAGE, MERGED_WORLD } from '../core/builtin-list.ts';
import { DEPLOYMENT, seed } from '../core/seed.ts';

const read = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;

describe('first-run seed', () => {
  it('creates the deployment in its language, the endpoint of the first service for that language without a key, and the avatar', () => {
    for (const language of ['zh', 'en'] as const) {
      const home = mkdtempSync(join(tmpdir(), 'cc-seed-'));
      const vendor = firstVendor(language), endpoint = endpointName(vendor, defaultRegion(language));
      seed(home, language);
      expect(read(join(home, DEPLOYMENT, 'deployment.json'))).toEqual({ bot: BOT_PACKAGE });
      expect(read(join(home, DEPLOYMENT, 'config.json'))).toMatchObject({ activeProvider: endpoint, language });
      // the next start, in another system language, leaves a new install's language and computer-use asking as seeded
      seed(home, language === 'zh' ? 'en' : 'zh');
      expect(read(join(home, DEPLOYMENT, 'config.json'))).toMatchObject({ language, worlds: { 'desktop-pet': { cua: { permission: 'ask-once' } } } });
      expect(read(join(home, 'providers', endpoint, 'config.json'))).toMatchObject({ kind: 'coo', secret: vendor.secret, spec: { model: vendor.model } });
      expect(readFileSync(join(home, DEPLOYMENT, 'avatar.png')).subarray(1, 4).toString()).toBe('PNG');
    }
  });

  it('reads a config.json saved with a UTF-8 byte order mark and CRLF line ends', () => {
    const home = mkdtempSync(join(tmpdir(), 'cc-seed-'));
    mkdirSync(join(home, DEPLOYMENT));
    writeFileSync(join(home, DEPLOYMENT, 'config.json'), `﻿${JSON.stringify({ language: 'ja' }, null, 2).replaceAll('\n', '\r\n')}`);
    seed(home, 'zh');
    expect(read(join(home, DEPLOYMENT, 'config.json'))).toMatchObject({ language: 'ja' });
  });

  it('names Coo’s bot package in a deployment.json that names Cormini or cannot be read, and leaves another bot', () => {
    const home = mkdtempSync(join(tmpdir(), 'cc-seed-'));
    seed(home, 'zh');
    const file = join(home, DEPLOYMENT, 'deployment.json');
    for (const [before, after] of [['{ "bot": "cormini" }\n', BOT_PACKAGE], ['{ "bot"', BOT_PACKAGE], ['{}', BOT_PACKAGE], ['{ "bot": "someone-elses" }', 'someone-elses']] as const) {
      writeFileSync(file, before);
      seed(home, 'zh');
      expect(read(file)).toEqual({ bot: after });
    }
  });

  it('leaves endpoints of the deepseek module as they are on a restart', () => {
    const home = mkdtempSync(join(tmpdir(), 'cc-seed-'));
    seed(home, 'zh');
    const endpoint = join(home, 'providers', 'mine', 'config.json');
    mkdirSync(join(home, 'providers', 'mine'));
    writeFileSync(endpoint, JSON.stringify({ kind: 'deepseek', baseUrl: 'http://x' }));
    seed(home, 'zh');
    expect(read(endpoint)).toEqual({ kind: 'deepseek', baseUrl: 'http://x' });
  });

  it('turns an endpoint of the chatgpt module into Coo Pet Provider\'s at the plan\'s address, still signed in, and writes nothing on the next start', () => {
    const home = mkdtempSync(join(tmpdir(), 'cc-seed-'));
    seed(home, 'zh');
    const dir = join(home, 'providers', 'chatgpt');
    mkdirSync(dir);
    const file = join(dir, 'config.json');
    // as 0.2.28 wrote it: the module's own kind, at OpenAI's address
    const old = { kind: 'chatgpt', baseUrl: 'https://api.openai.com/v1', spec: { model: 'm', thinking: true, reasoningEffort: 'low' }, multimodal: true, pricing: [], options: {} };
    writeFileSync(file, JSON.stringify(old));
    const env = `CHATGPT_CLIENT_ID=c\nCHATGPT_REFRESH_TOKEN=rt\nCHATGPT_SCOPE=${PLAN_SCOPE}\n`;
    writeFileSync(join(dir, '.env'), env);
    const keyed = join(home, 'providers', endpointName(firstVendor('zh'), defaultRegion('zh')), 'config.json');
    const keyedBefore = readFileSync(keyed, 'utf8');

    seed(home, 'zh');
    const { kind, baseUrl } = chatgptEntry();
    expect(read(file)).toEqual({ ...old, kind, baseUrl });
    expect(readFileSync(join(dir, '.env'), 'utf8')).toBe(env);
    expect(readFileSync(keyed, 'utf8')).toBe(keyedBefore);
    const module = cooModule(chatgptPlan(undefined, () => join(home, 'providers')));
    expect(module.availability('chatgpt', read(file) as unknown as LLMProviderEntry, 'en')).toEqual({ ready: true });

    const migrated = readFileSync(file, 'utf8');
    seed(home, 'zh');
    expect(readFileSync(file, 'utf8')).toBe(migrated);
  });

  it('leaves files the operator already has', () => {
    const home = mkdtempSync(join(tmpdir(), 'cc-seed-'));
    seed(home, 'zh');
    const cfg = join(home, DEPLOYMENT, 'config.json');
    writeFileSync(cfg, JSON.stringify({ displayName: 'mine' }));
    const constitution = join(home, DEPLOYMENT, 'workspace', 'CONSTITUTION.md');
    mkdirSync(join(home, DEPLOYMENT, 'workspace'));
    writeFileSync(constitution, '# 我自己写的');
    seed(home, 'en');
    // a config from before the app had a language keeps Chinese, and one from before new installs got a
    // computer-use `permission` keeps the default it had
    expect(read(cfg)).toEqual({ displayName: 'mine', language: 'zh', worlds: { 'desktop-pet': { cua: { permission: 'ask-each-turn' } } } });
    expect(readFileSync(constitution, 'utf8')).toBe('# 我自己写的');
  });

  it('moves computer use from its own World into the desktop pet, whether it was on and how it asks included', () => {
    const home = mkdtempSync(join(tmpdir(), 'cc-seed-'));
    seed(home, 'zh');
    const cfg = join(home, DEPLOYMENT, 'config.json');
    const cua = { enabled: true, permission: 'never-ask', grantMinutes: 90, screenshot: { quality: 60 } };
    writeFileSync(cfg, JSON.stringify({ language: 'zh', displayName: 'mine', worlds: { cua, 'desktop-pet': { roam: 'off' } } }));
    seed(home, 'zh');
    expect(read(cfg)).toEqual({ language: 'zh', displayName: 'mine', worlds: { 'desktop-pet': { roam: 'off', cua } } });
    // an old config without its asking level keeps the default it had then
    writeFileSync(cfg, JSON.stringify({ language: 'zh', worlds: { cua: { enabled: true } } }));
    seed(home, 'zh');
    expect(read(cfg)).toEqual({ language: 'zh', worlds: { 'desktop-pet': { cua: { enabled: true, permission: 'ask-each-turn' } } } });
  });

  it('moves the terminal World, its prompt override and the console log level to the names Cortico 0.2.0 gave them', () => {
    const home = mkdtempSync(join(tmpdir(), 'cc-seed-'));
    seed(home, 'zh');
    const deploy = join(home, DEPLOYMENT);
    const cfg = join(deploy, 'config.json');
    const pet = { cua: { permission: 'ask-once' } };
    writeFileSync(cfg, JSON.stringify({ language: 'zh', worlds: { terminal: { enabled: true, pin: '123456' }, 'desktop-pet': pet }, logging: { file: 'debug', console: 'warn' } }));
    mkdirSync(join(deploy, 'worlds', 'terminal'), { recursive: true });
    writeFileSync(join(deploy, 'worlds', 'terminal', 'ENV_PROMPT.md'), 'mine');
    seed(home, 'zh');
    expect(read(cfg)).toEqual({ language: 'zh', worlds: { 'desktop-pet': pet, [CONSOLE.id]: { enabled: true, pin: '123456' } }, logging: { file: 'debug', stdout: 'warn' } });
    expect(readFileSync(join(deploy, 'worlds', CONSOLE.id, 'ENV_PROMPT.md'), 'utf8')).toBe('mine');
    // a key already under the new name wins over the old one
    writeFileSync(cfg, JSON.stringify({ language: 'zh', worlds: { terminal: { enabled: true, pin: '' }, [CONSOLE.id]: { pin: '654321' }, 'desktop-pet': pet }, logging: { console: 'warn', stdout: 'error' } }));
    seed(home, 'zh');
    expect(read(cfg)).toEqual({ language: 'zh', worlds: { [CONSOLE.id]: { enabled: true, pin: '654321' }, 'desktop-pet': pet }, logging: { stdout: 'error' } });
  });
  it('takes the section of the coopanion World out, on or off, and leaves the rest; a second start changes nothing', () => {
    const home = mkdtempSync(join(tmpdir(), 'cc-seed-'));
    seed(home, 'zh');
    const cfg = join(home, DEPLOYMENT, 'config.json');
    const pet = { roam: 'off', cua: { permission: 'ask-once' } };
    for (const enabled of [true, false]) {
      writeFileSync(cfg, JSON.stringify({ language: 'zh', displayName: 'mine', worlds: { [MERGED_WORLD]: { enabled }, 'desktop-pet': pet } }));
      seed(home, 'zh');
      expect(read(cfg)).toEqual({ language: 'zh', displayName: 'mine', worlds: { 'desktop-pet': pet } });
      const written = readFileSync(cfg, 'utf8');
      seed(home, 'zh');
      expect(readFileSync(cfg, 'utf8')).toBe(written);
    }
  });
  it('copies the app\'s own settings into the desktop pet\'s, where one changed since stays, and keeps the old section for an earlier version', () => {
    const home = mkdtempSync(join(tmpdir(), 'cc-seed-'));
    seed(home, 'zh');
    const cfg = join(home, DEPLOYMENT, 'config.json');
    const pet = { cua: { permission: 'ask-once' } }, companion = { telemetry: false, contextRing: true };
    writeFileSync(cfg, JSON.stringify({ language: 'zh', companion, worlds: { 'desktop-pet': pet } }));
    seed(home, 'zh');
    expect(read(cfg)).toEqual({ language: 'zh', companion, worlds: { 'desktop-pet': { ...pet, ...companion } } });
    writeFileSync(cfg, JSON.stringify({ language: 'zh', companion, worlds: { 'desktop-pet': { ...pet, telemetry: true, contextRing: false } } }));
    seed(home, 'zh');
    expect(read(cfg)).toEqual({ language: 'zh', companion, worlds: { 'desktop-pet': { ...pet, telemetry: true, contextRing: false } } });
  });
  it('moves the cat girl pack id from 0.2.26 to kitten in skin, saved looks and figureScales', () => {
    const home = mkdtempSync(join(tmpdir(), 'cc-seed-'));
    seed(home, 'zh');
    const cfg = join(home, DEPLOYMENT, 'config.json');
    const pet = { cua: { permission: 'ask-once' } };
    writeFileSync(cfg, JSON.stringify({ language: 'zh', worlds: { 'desktop-pet': { ...pet, skin: { figure: 'little-gemini', scheme: 'claude' }, looks: [{ id: 'a', name: '收藏', skin: { figure: 'little-gemini', scheme: 'gemini' } }], figureScales: { 'little-gemini': 1.5, whale: 1.2 } } } }));
    seed(home, 'zh');
    expect(read(cfg)).toEqual({ language: 'zh', worlds: { 'desktop-pet': { ...pet, skin: { figure: 'kitten', scheme: 'claude' }, looks: [{ id: 'a', name: '收藏', skin: { figure: 'kitten', scheme: 'gemini' } }], figureScales: { kitten: 1.5, whale: 1.2 } } } });
    // still migrates looks and figureScales when wearing another figure, without overwriting an existing kitten scale
    writeFileSync(cfg, JSON.stringify({ language: 'zh', worlds: { 'desktop-pet': { ...pet, skin: { figure: 'coo' }, looks: [{ id: 'b', name: '旧', skin: { figure: 'little-gemini', scheme: 'original' } }], figureScales: { 'little-gemini': 1.8, kitten: 1.1 } } } }));
    seed(home, 'zh');
    expect(read(cfg)).toEqual({ language: 'zh', worlds: { 'desktop-pet': { ...pet, skin: { figure: 'coo' }, looks: [{ id: 'b', name: '旧', skin: { figure: 'kitten', scheme: 'original' } }], figureScales: { kitten: 1.1 } } } });
  });
});
