/** Text on screen has no middle dot (docs/STYLE.md 「标点」). */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const FILES = ['app', 'console', 'core', 'shared', 'packages/*/src', 'packages/*/web', 'packages/*/describe.json'];
/** What reads the dot in text people write. */
const READS = new Set(['packages/cortico-world-desktop-pet/web/search.js']);
/** Titles, categories and list marks whose new wording is still open. */
const OPEN = /\b(docTitle|headStart|headEnd|catEnv|catDialogue|weekFull|monthFull|tiers)\b|"label": "Thinking|'· '\)|`· \$\{p\.label\}/;

it('separates nothing with a middle dot', () => {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '--', ...FILES], { encoding: 'utf8' })
    .split('\n').filter((file) => /\.(ts|tsx|js|cjs|mjs|css|html|json)$/.test(file) && !READS.has(file));
  expect(files.length).toBeGreaterThan(300);
  const found = files.flatMap((file) => readFileSync(file, 'utf8').split('\n').flatMap((line, i) =>
    /·|\\u00b7|\\b7\b|&middot;/i.test(line) && !/^\s*(\/\/|\/?\*)/.test(line) && !OPEN.test(line) ? [`${file}:${i + 1} ${line.trim().slice(0, 80)}`] : []));
  expect(found).toEqual([]);
});
