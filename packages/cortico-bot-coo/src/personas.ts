/** The self-descriptions Coo ships with, and which of them a workspace holds. */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { LANGUAGES, type Language } from 'cortico/core/language.ts';
import { readTextFile } from 'cortico/core/util.ts';
import { EARLIER_PERSONAS } from './seed-history.ts';
import { personaCards, type PersonaCard } from './strings.ts';

const SEED_DIR = join(import.meta.dirname, '..', 'seed');
/** The picture a new deployment gets as the bot's avatar. */
export const AVATAR_FILE = join(SEED_DIR, 'avatar.png');
/**
 * The self-descriptions Coo can start from, in the order the introduction offers them: Coo as it ships, four
 * after principles of Cultist Simulator, and the whale's (the GitHub build only). Each is in SEED_DIR/persona/
 * as `<id>.<language>.md`, one per app language.
 */
export const PERSONAS = ['coo', 'grail', 'forge', 'heart', 'winter', 'whale'] as const;
export type PersonaId = typeof PERSONAS[number];
/** The workspace file that holds Coo's self-description (Cormini's). */
const CONSTITUTION = 'CONSTITUTION.md';
export const personaFile = (id: PersonaId, language: Language) => join(SEED_DIR, 'persona', `${id}.${language}.md`);

/** SHA-256 of a file's text with line endings as LF; null when it is missing. */
const hashOf = (file: string) => (existsSync(file) ? createHash('sha256').update(readTextFile(file).replaceAll('\r\n', '\n')).digest('hex') : null);

/** Each shipped self-description by the SHA-256 of its text; computed on first use. */
let shipped: Map<string, PersonaId> | null = null;

/**
 * The persona whose shipped self-description the workspace's is, in any language, exactly; null for one
 * the person or Coo changed. Self-descriptions earlier versions shipped (seed-history.ts) count as theirs.
 */
export function personaOf(workspace: string): PersonaId | null {
  const hash = hashOf(join(workspace, CONSTITUTION));
  shipped ??= new Map(PERSONAS.flatMap((id) => LANGUAGES.map((l) => [hashOf(personaFile(id, l))!, id] as const)));
  return hash === null ? null : shipped.get(hash) ?? EARLIER_PERSONAS[hash] ?? null;
}

/** Puts persona `id` in `language` in place of the workspace's self-description; the bot reads it from its next prefix on. */
export function applyPersona(workspace: string, id: PersonaId, language: Language): void {
  copyFileSync(personaFile(id, language), join(workspace, CONSTITUTION));
}

/**
 * Puts the same persona in `language` in place of a self-description still exactly as a version shipped it;
 * one the person or Coo changed stays. The bot reads the new one from its next session on.
 */
export function followLanguage(workspace: string, language: Language): void {
  const id = personaOf(workspace);
  if (id && hashOf(join(workspace, CONSTITUTION)) !== hashOf(personaFile(id, language))) applyPersona(workspace, id, language);
}

/**
 * The Persona page's panel whose methods read and choose the self-description, for whoever introduces Coo to the
 * person. It has a slot nothing mounts, so the page shows nothing of it.
 */
export const SELF_PANEL = 'self-description';
export const SELF_PANEL_DECL = { id: SELF_PANEL, title: 'CONSTITUTION', slot: SELF_PANEL, getMethods: ['list'] };

/** What `list` of SELF_PANEL answers: the ones Coo ships with, and which of them the workspace holds; null for one that was changed. */
export interface SelfDescriptions { current: PersonaId | null; options: Array<{ id: PersonaId } & PersonaCard> }

/** The methods of SELF_PANEL: `list`, titled in `shown`, and `apply`, which takes an id and writes it in `language`. */
export function selfPanel(workspace: string, method: string, args: unknown[], language: Language, shown: Language): SelfDescriptions {
  if (method === 'apply') {
    const id = PERSONAS.find((p) => p === args[0]);
    if (!id) throw new Error(`no self-description ${JSON.stringify(args[0])}`);
    applyPersona(workspace, id, language);
  } else if (method !== 'list') throw new Error(`no method ${method}`);
  const cards = personaCards(shown);
  return { current: personaOf(workspace), options: PERSONAS.map((id) => ({ id, ...cards[id] })) };
}

/** Gives a workspace without a self-description persona `coo` in `language`. */
export function seedPersona(workspace: string, language: Language): void {
  mkdirSync(workspace, { recursive: true });
  if (!existsSync(join(workspace, CONSTITUTION))) copyFileSync(personaFile('coo', language), join(workspace, CONSTITUTION));
}
