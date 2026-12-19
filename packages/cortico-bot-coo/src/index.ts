/**
 * Coo's bot definition: Cormini's with Coo's Persona class (`persona.ts`), Coo's defaults and the Worlds Coo
 * is made for. The self-descriptions a workspace starts from are in `personas.ts`.
 *
 * `COOPANION_VERSION` in the environment is the version of the app that runs the bot; `build` tags the
 * workspace with it (`snapshot` in persona.ts).
 */
import { join } from 'node:path';
import type { BotDefinition, BotParts } from 'cortico/bot.ts';
import type { LoadedConfig } from 'cortico/core/config.ts';
import type { World } from 'cortico/core/types.ts';
import { cormini, type CorminiConfig } from './cormini.ts';
import { coopanionPersona, type CoopanionPersona } from './persona.ts';

export { coopanionPersona, type CoopanionPersona } from './persona.ts';
export { AVATAR_FILE, PERSONAS, applyPersona, followLanguage, personaFile, personaOf, seedPersona, type PersonaId } from './personas.ts';

/** Coo's config: Cormini's keys, with the defaults below. */
export type CooConfig = CorminiConfig;
/** What `build` returns: Cormini's parts, the Persona being Coo's. */
export interface CooParts extends BotParts<CooConfig> { persona: CoopanionPersona }

export const DISPLAY_NAME = 'Coo';
export const CONSOLE_PORT = 17788;
/** The app's version, as the Electron main process passes it; `dev` in a development run. */
const APP_VERSION = process.env.COOPANION_VERSION ?? 'dev';

const base = await cormini();
const Persona = coopanionPersona(base.Cormini);

// Cormini's own build with Coo's Persona class; the workspace is snapshotted before Coo can write to it
function build(loaded: LoadedConfig<CooConfig>, worlds: World[]): CooParts {
  const cfg = loaded.config;
  const persona = new Persona({
    memoryDir: loaded.memoryDir,
    context: () => cfg.context,
    rounds: { ...cfg.rounds },
    worlds,
    orientationOverrideFile: join(loaded.rootDir, 'prompts', 'ORIENTATION.md'),
    firstTurnDir: join(loaded.rootDir, 'prompts'),
    tickDelayMs: () => (cfg.tick.intervalMinutes === null ? null : cfg.tick.intervalMinutes * 60_000),
  });
  persona.snapshot(APP_VERSION);
  return {
    persona,
    onStart: () => persona.startRhythm(),
    onStop: () => persona.stopRhythm(),
    webUi: {
      configGroups: (language) => [base.contextGroup(language)],
      status: () => ({ context: { maxTokens: cfg.context.maxTokens, softRatio: cfg.context.softRatio } }),
    },
  };
}

const definition = {
  ...base.definition,
  id: 'coo',
  // the console, the desktop pet, and the World the app speaks to Coo through
  declares: ['console', 'desktop-pet', 'coopanion'],
  // Cormini's tools under the same names; the memory differs by PARTNER.md and the version history
  describe: {
    tools: base.definition.describe?.tools ?? [],
    memory: {
      form: {
        zh: '工作区目录里的文本文件,有 Git 时每次改动存为一个版本;CONSTITUTION.md、PARTNER.md 与文件清单进系统前缀,其余按需用文件工具读写。',
        en: 'Text files in a workspace directory, each change kept as a version where Git is available; CONSTITUTION.md, PARTNER.md and the file listing are in the system prefix, the rest is read and written with the file tools.',
      },
    },
  },
  defaults: () => ({
    ...base.definition.defaults(),
    displayName: DISPLAY_NAME,
    web: { port: CONSOLE_PORT, theme: 'mint' },
    // Cormini's 6/12 end a computer-use task partway through; 20/40 are the caps the desktop-pet
    // e2e harnesses give their persona
    rounds: { soft: 20, hard: 40 },
    context: { ...base.definition.defaults().context, maxTokens: 128_000, keepRatio: 0.25 },
  }),
  build,
} satisfies BotDefinition<CooConfig>;

export default definition;
