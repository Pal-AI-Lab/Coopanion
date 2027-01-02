/** Computer use's part of the desktop-pet config, `worlds.desktop-pet.cua`: its defaults and console config group. */
import type { ConfigGroup } from 'cortico/core/config-schema.ts';
import type { Language } from 'cortico/core/language.ts';
import { cuaText } from './i18n/index.ts';
import { petText } from '../i18n/index.ts';

/**
 * When the person is asked before the bot uses the computer, from strictest to loosest:
 * - ask-each-turn: every turn, before the first screenshot, window list or input;
 * - ask-before-acting: screenshots and the window list are free; every turn, before the first input;
 * - ask-once: screenshots and the window list are free; before an input, and a yes holds for `grantMinutes`;
 * - never-ask: never.
 */
export const PERMISSION_LEVELS = ['ask-each-turn', 'ask-before-acting', 'ask-once', 'never-ask'] as const;
export type PermissionLevel = (typeof PERMISSION_LEVELS)[number];

export interface CuaConfig {
  /** Off: no computer-use tools and no computer-use part in the environment prompt. */
  enabled: boolean;
  /** The person confirmed the risks in the settings window; the pet's computer use button then turns it on as well as off. */
  risksConfirmed: boolean;
  /** false: screenshots and the window list only; every input tool fails with that reason. */
  control: boolean;
  /** See PERMISSION_LEVELS. */
  permission: PermissionLevel;
  /** ask-once and the terminal question: how long a yes holds. */
  grantMinutes: number;
  /** On: typing and keys in a terminal window and Win+R are asked about only as `permission` says, like any other input. */
  skipTerminalAsk: boolean;
  screenshot: {
    maxWidth: number;
    maxHeight: number;
    /** JPEG quality, 1–100. */
    quality: number;
    /** Input tools attach a screenshot unless the call says otherwise. */
    afterAction: boolean;
    /** Wait after an action before taking its screenshot. */
    settleMs: number;
  };
  /** Before sending input, the user must have left mouse and keyboard alone this long. */
  userIdleMs: number;
  /** How long an input tool waits for that before giving up. */
  maxYieldWaitMs: number;
  /** Pause between 16-character chunks while typing. */
  typeChunkDelayMs: number;
}

export const CUA_DEFAULTS: CuaConfig = {
  enabled: false,
  risksConfirmed: false,
  control: true,
  permission: 'ask-once',
  grantMinutes: 30,
  skipTerminalAsk: false,
  screenshot: { maxWidth: 1280, maxHeight: 800, quality: 75, afterAction: true, settleMs: 500 },
  userIdleMs: 2000,
  maxYieldWaitMs: 15_000,
  typeChunkDelayMs: 20,
};

const K = 'worlds.desktop-pet.cua';

/** The console's config group, titled in `language` (the console's). */
export function cuaConfigGroup(language: Language = 'zh'): ConfigGroup {
  const c = cuaText(language).config;
  const seconds = petText(language).config.snoreSeconds.suffix;
  return {
    id: 'world:desktop-pet:cua',
    owner: 'world:desktop-pet',
    schema: {
      type: 'object',
      title: c.group,
      properties: {
        [`${K}.enabled`]: { type: 'boolean', title: c.enabled.title, 'x-hot': true },
        [`${K}.risksConfirmed`]: { type: 'boolean', title: c.risksConfirmed.title, description: c.risksConfirmed.description, 'x-hot': true, 'x-warning': true },
        [`${K}.control`]: { type: 'boolean', title: c.control.title, 'x-hot': true },
        [`${K}.permission`]: { type: 'string', title: c.permission.title, enum: [...PERMISSION_LEVELS], 'x-hot': true, description: c.permission.description, 'x-labels': c.levels },
        [`${K}.grantMinutes`]: { type: 'integer', title: c.grantMinutes.title, minimum: 1, maximum: 1440, 'x-suffix': c.grantMinutes.suffix, 'x-hot': true },
        [`${K}.skipTerminalAsk`]: { type: 'boolean', title: c.skipTerminalAsk.title, description: c.skipTerminalAsk.description, 'x-hot': true, 'x-warning': true },
        [`${K}.userIdleMs`]: { type: 'integer', title: c.userIdleMs.title, minimum: 0, maximum: 30000, multipleOf: 100, 'x-scale': 1000, 'x-suffix': seconds, 'x-hot': true },
        [`${K}.maxYieldWaitMs`]: { type: 'integer', title: c.maxYieldWaitMs.title, minimum: 0, maximum: 120000, multipleOf: 100, 'x-scale': 1000, 'x-suffix': seconds, description: c.maxYieldWaitMs.description, 'x-hot': true },
        [`${K}.screenshot.maxWidth`]: { type: 'integer', title: c.maxWidth.title, minimum: 320, maximum: 3840, 'x-suffix': 'px', 'x-hot': true, 'x-section': c.screenshots },
        [`${K}.screenshot.maxHeight`]: { type: 'integer', title: c.maxHeight.title, minimum: 240, maximum: 2160, 'x-suffix': 'px', 'x-hot': true, 'x-section': c.screenshots },
        [`${K}.screenshot.quality`]: { type: 'integer', title: c.quality.title, minimum: 30, maximum: 95, 'x-suffix': '%', 'x-hot': true, 'x-section': c.screenshots },
        [`${K}.screenshot.afterAction`]: { type: 'boolean', title: c.afterAction.title, 'x-hot': true, 'x-section': c.screenshots },
        [`${K}.screenshot.settleMs`]: { type: 'integer', title: c.settleMs.title, minimum: 0, maximum: 5000, multipleOf: 100, 'x-scale': 1000, 'x-suffix': seconds, 'x-hot': true, 'x-section': c.screenshots },
      },
    },
  };
}
