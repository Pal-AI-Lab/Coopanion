/**
 * Cormini, the Persona Coo's is built on, as the Cortico that runs this package has it. Cortico keeps its bots
 * outside the `cortico/` module paths, so its modules are imported by file from the checkout root (`repoRoot`),
 * and their types are read from the Cortico this repository vendors. Every other file of the package takes
 * Cormini from here.
 */
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { BotDefinition } from 'cortico/bot.ts';
import type { Language } from 'cortico/core/language.ts';
import { repoRoot } from 'cortico/paths.ts';
import type { CorminiConfig } from '../../../vendor/cortico/bots/cormini/index.ts';
import type { contextStageConfigGroup } from '../../../vendor/cortico/bots/cormini/persona/config.ts';
import type { Cormini } from '../../../vendor/cortico/bots/cormini/persona/persona.ts';

export type { Cormini, CorminiConfig };
export type { GitAuthor, WorkspaceGit } from '../../../vendor/cortico/bots/cormini/persona/workspaceGit.ts';

/** Cormini's bot definition, its Persona class and its context config group by language. */
export async function cormini() {
  const load = <T>(...path: string[]) => import(pathToFileURL(join(repoRoot(), 'bots', 'cormini', ...path)).href) as Promise<T>;
  const [definition, persona, config] = await Promise.all([
    load<{ default: BotDefinition<CorminiConfig> }>('index.ts'),
    load<{ Cormini: typeof Cormini }>('persona', 'persona.ts'),
    load<{ contextStageConfigGroup: typeof contextStageConfigGroup }>('persona', 'config.ts'),
  ]);
  return {
    definition: definition.default,
    Cormini: persona.Cormini,
    contextGroup: (language: Language) => config.contextStageConfigGroup('cormini', language),
  };
}
