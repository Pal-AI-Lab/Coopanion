/**
 * Cortico's own pages (memory, persona, the providers) and the panels of the Worlds installed from the market are drawn in the settings window with
 * console/styles.css, though their markup is in vendor/cortico: a class they use and Cortico's stylesheet styles needs
 * a rule here too, even where nothing in this repository names it.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

/** Styled whole in the page's own stylesheet. */
const STYLED_BY_THE_PAGE = ['dir'];

const classes = (css: string): Set<string> =>
  new Set([...css.replace(/\/\*[\s\S]*?\*\//g, ' ').matchAll(/([^{}]+)\{/g)].flatMap(([, selector]) => [...selector!.matchAll(/\.([a-z_][\w-]*)/gi)].map((m) => m[1]!)));
const list = (...args: string[]): string[] => execFileSync('git', args, { encoding: 'utf8' }).split('\n').filter(Boolean);

it("the classes of Cortico's pages keep their styles", () => {
  const pages = list('-C', 'vendor/cortico', 'ls-files', '--', 'bots/cormini/webui', 'src/worlds/*/webui/*', 'src/providers/*/webui/*',
    // not in the app: scripts/stage.ts leaves it out
    ':!src/providers/llamacpp')
    .filter((file) => file.endsWith('.ts') && !file.includes('strings.'));
  expect(pages.some((file) => file.startsWith('bots/cormini/webui/'))).toBe(true);
  const words = new Set(pages.flatMap((file) =>
    [...readFileSync(`vendor/cortico/${file}`, 'utf8').matchAll(/(["'`])([^"'`\n]*)\1|class="([^"]*)"/g)].flatMap((m) => (m[2] ?? m[3] ?? '').split(/\s+/))));
  const theirs = classes(readFileSync('vendor/cortico/src/web/public/styles.css', 'utf8'));
  const ours = classes(list('ls-files', '--', 'console/*.css').map((file) => readFileSync(file, 'utf8')).join('\n'));
  expect([...theirs].filter((name) => words.has(name) && !ours.has(name))).toEqual(STYLED_BY_THE_PAGE);
});
