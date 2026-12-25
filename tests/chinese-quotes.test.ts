/** Chinese UI text quotes as its script does (docs/STYLE.md 「文字」): “” in Simplified, 「」 in Traditional, never straight ones. */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { expect, it } from 'vitest';

const tables = execFileSync('git', ['ls-files', 'app/i18n', 'core/i18n', 'console', 'packages/*/src/*', 'packages/*/web/i18n/*', 'shared'], { encoding: 'utf8' })
  .split('\n').filter((file) => /(\/strings|\/strings\.zh-Hant|\/i18n\/zh(-Hant)?)\.(ts|js|cjs)$/.test(file));

/** The string literals and template pieces of a file that hold one of `marks`. */
function quoted(file: string, marks: RegExp): string[] {
  const found: string[] = [], source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, false);
  const visit = (node: ts.Node): void => {
    if ((ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) && marks.test(node.text)) found.push(`${file}: ${node.text}`);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

it('Simplified Chinese text has no corner brackets', () => {
  const files = tables.filter((file) => !file.includes('zh-Hant'));
  expect(files.length).toBeGreaterThan(10);
  expect(files.flatMap((file) => quoted(file, /[「」『』]/))).toEqual([]);
});

it('no Chinese text stands between straight quotes', () => {
  expect(tables.flatMap((file) => quoted(file, /"[^"]*\p{Script=Han}[^"]*"|'[^']*\p{Script=Han}[^']*'/u))).toEqual([]);
});

it('Traditional Chinese text has no curly double quotes', () => {
  const files = tables.filter((file) => file.includes('zh-Hant'));
  expect(files.length).toBeGreaterThan(10);
  expect(files.flatMap((file) => quoted(file, /[“”]/))).toEqual([]);
});
