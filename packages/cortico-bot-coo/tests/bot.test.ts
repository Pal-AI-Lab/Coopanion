import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { BotDefinition } from 'cortico/bot.ts';
import type { CoreConfig } from 'cortico/core/types.ts';
import { dryMountBot } from 'cortico/extensions/dry-mount.ts';
import definition from '../src/index.ts';

const packageDir = resolve(import.meta.dirname, '..');
let scratchDir: string;
beforeEach(() => { scratchDir = mkdtempSync(join(tmpdir(), 'coo-bot-')); });
afterEach(() => rmSync(scratchDir, { recursive: true, force: true }));

describe('Coo’s bot definition', () => {
  it('builds in an empty deployment with its default config, as Cortico’s extension loader requires', () => {
    const report = dryMountBot(definition as unknown as BotDefinition<CoreConfig>, { scratchDir, packageDir });
    expect(report.failures).toEqual([]);
  });
});
