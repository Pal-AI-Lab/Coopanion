/** First-run files of the app's deployment. */
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AVATAR_FILE, CONSOLE_PORT, DISPLAY_NAME, followLanguage, seedPersona } from 'cortico-bot-coo';
import { chatgptEntry, defaultRegion, endpointName, firstVendor, vendorEntry } from 'cortico-provider-coo/src/vendors.ts';
import type { Language } from 'cortico/core/language.ts';
import { readTextFile } from 'cortico/core/util.ts';
import { appLanguage } from './language.ts';

export const DEPLOYMENT = 'companion';
/** When computer use asks first (`worlds.desktop-pet.cua.permission`): new installs get it written out, so a config without it is from before and keeps the default it had. */
const CUA_ASK = 'ask-once';
const OLD_CUA_ASK = 'ask-each-turn';
/** The id of the World that told Coo the app's news and kept its alarms, up to 0.2.28: both are the desktop-pet World's now. No extension takes the id, since `seed` removes its section. */
export const MERGED_WORLD = 'coopanion';

/**
 * Writes the first-run files that are missing. A new deployment config gets `language` and an
 * endpoint without a key: the first model service listed for that language, on its platform for that
 * language (vendors.ts). Existing files are left as the operator made them, except a self-description
 * still exactly as a version seeded it, which becomes the same persona in the config's `language`
 * (the bot package's `followLanguage`), a config of computer use as its own World (`worlds.cua`), whose section, whether
 * it was on included, moves to `worlds.desktop-pet.cua`, a config without a computer-use `permission`, which
 * keeps the `ask-each-turn` it had before new installs got `ask-once`, the keys Cortico 0.2.0 renamed
 * (`moveTerminalToConsole`), the cat girl's pack id from 0.2.26 and 0.2.27 (`renameKitten`), the section of
 * the `coopanion` World (`dropMergedWorld`), and the endpoints of the `chatgpt` provider module (`chatgptIntoCoo`).
 */
export function seed(home: string, language: Language): void {
  const deploy = join(home, DEPLOYMENT);
  const workspace = join(deploy, 'workspace');
  mkdirSync(workspace, { recursive: true });
  mkdirSync(join(home, 'providers'), { recursive: true });
  const write = (file: string, value: unknown) => { if (!existsSync(file)) writeFileSync(file, JSON.stringify(value, null, 2) + '\n'); };
  write(join(deploy, 'deployment.json'), { bot: 'cormini' });
  const config = join(deploy, 'config.json');
  const upgrading = existsSync(config);
  if (!upgrading) {
    const vendor = firstVendor(language), region = defaultRegion(language), endpoint = join(home, 'providers', endpointName(vendor, region));
    mkdirSync(endpoint, { recursive: true });
    write(join(endpoint, 'config.json'), vendorEntry(vendor, vendor.model, region));
    write(config, {
      displayName: DISPLAY_NAME,
      language,
      activeProvider: endpointName(vendor, region),
      providerSchemaVersion: 3,
      web: { port: CONSOLE_PORT },
      worlds: { 'desktop-pet': { cua: { permission: CUA_ASK } } },
    });
  }
  const configured = appLanguage((JSON.parse(readTextFile(config)) as { language?: unknown }).language);
  seedPersona(workspace, configured);
  // the console shows it as the bot's avatar
  if (!existsSync(join(deploy, 'avatar.png'))) copyFileSync(AVATAR_FILE, join(deploy, 'avatar.png'));
  followLanguage(workspace, configured);
  if (upgrading) {
    moveCuaIntoPet(config);
    keepCuaAsking(config);
    moveTerminalToConsole(deploy, config);
    renameKitten(config);
    dropMergedWorld(config);
  }
  chatgptIntoCoo(join(home, 'providers'));
}

/** The `kind` of a ChatGPT plan's endpoint up to 0.2.28, when Coo Pet Provider had a second module for it. */
const OLD_CHATGPT_KIND = 'chatgpt';

/**
 * A ChatGPT plan's endpoint of the `chatgpt` module becomes one of Coo Pet Provider's own module at
 * the plan's base URL; model, thinking level and the rest of its config stay. The account's tokens
 * are in the endpoint's `.env`, which is not written.
 */
function chatgptIntoCoo(providers: string): void {
  const { kind, baseUrl } = chatgptEntry();
  for (const dir of readdirSync(providers, { withFileTypes: true })) {
    const file = join(providers, dir.name, 'config.json');
    if (!dir.isDirectory() || !existsSync(file)) continue;
    const entry = JSON.parse(readTextFile(file)) as Section;
    if (entry.kind === OLD_CHATGPT_KIND) writeFileSync(file, JSON.stringify({ ...entry, kind, baseUrl }, null, 2) + '\n');
  }
}

type Section = Record<string, unknown>;
type WorldSections = { worlds?: Record<string, Section | undefined> };

/**
 * Cortico 0.2.0 renamed the `terminal` World to `console` and `logging.console` to `logging.stdout`:
 * `worlds.terminal`, `logging.console` and the deployment's `worlds/terminal/` prompt override move to
 * the new names. A key or folder already at the new name stays as it is.
 */
function moveTerminalToConsole(deploy: string, file: string): void {
  const config = JSON.parse(readTextFile(file)) as WorldSections & { logging?: Section };
  let changed = false;
  const old = config.worlds?.terminal;
  if (config.worlds && old) {
    config.worlds.console = { ...old, ...config.worlds.console };
    delete config.worlds.terminal;
    changed = true;
  }
  const logging = config.logging;
  if (logging && 'console' in logging) {
    logging.stdout ??= logging.console;
    delete logging.console;
    changed = true;
  }
  if (changed) writeFileSync(file, JSON.stringify(config, null, 2) + '\n');
  const prompts = join(deploy, 'worlds', 'terminal');
  if (existsSync(prompts) && !existsSync(join(deploy, 'worlds', 'console'))) renameSync(prompts, join(deploy, 'worlds', 'console'));
}

/** The cat girl's pack, `little-gemini` in 0.2.26 and 0.2.27, is `kitten`: skin, saved looks and figureScales follow. */
function renameKitten(file: string): void {
  const config = JSON.parse(readTextFile(file)) as WorldSections;
  const pet = config.worlds?.['desktop-pet'];
  if (!pet) return;
  const skins = [pet.skin, ...(Array.isArray(pet.looks) ? pet.looks.map((l) => (l as { skin?: unknown } | null)?.skin) : [])];
  let changed = false;
  for (const s of skins) if ((s as Section | undefined)?.figure === 'little-gemini') { (s as Section).figure = 'kitten'; changed = true; }
  const scales = pet.figureScales as Section | undefined;
  if (scales && typeof scales === 'object' && 'little-gemini' in scales) { scales.kitten ??= scales['little-gemini']; delete scales['little-gemini']; changed = true; }
  if (changed) writeFileSync(file, JSON.stringify(config, null, 2) + '\n');
}

/**
 * `worlds.coopanion` is removed. It held only whether that World was on; what the World did now runs with the
 * desktop-pet World, and its files (`notice.json`, `alarms.json`) stay where they are.
 */
function dropMergedWorld(file: string): void {
  const config = JSON.parse(readTextFile(file)) as WorldSections;
  if (!config.worlds || !(MERGED_WORLD in config.worlds)) return;
  delete config.worlds[MERGED_WORLD];
  writeFileSync(file, JSON.stringify(config, null, 2) + '\n');
}

/** `worlds.cua` becomes `worlds.desktop-pet.cua`; a key already there stays as it is. */
function moveCuaIntoPet(file: string): void {
  const config = JSON.parse(readTextFile(file)) as WorldSections;
  const old = config.worlds?.cua;
  if (!config.worlds || !old) return;
  const pet = config.worlds['desktop-pet'] ?? {};
  config.worlds['desktop-pet'] = { ...pet, cua: { ...old, ...pet.cua as Section | undefined } };
  delete config.worlds.cua;
  writeFileSync(file, JSON.stringify(config, null, 2) + '\n');
}

function keepCuaAsking(file: string): void {
  const config = JSON.parse(readTextFile(file)) as WorldSections;
  const pet = config.worlds?.['desktop-pet'];
  const cua = pet?.cua as Section | undefined;
  if (cua?.permission !== undefined) return;
  config.worlds = { ...config.worlds, 'desktop-pet': { ...pet, cua: { ...cua, permission: OLD_CUA_ASK } } };
  writeFileSync(file, JSON.stringify(config, null, 2) + '\n');
}
