#!/usr/bin/env node
/*
 * Fails if any project text file starts with a UTF-8 BOM (EF BB BF) or
 * contains U+FEFF anywhere. Coopanion users have hit BOM problems before;
 * this keeps the extension folder clean after edits from PowerShell or
 * older Windows tools.
 *
 * Usage: node tools/check-encoding.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXTENSIONS = new Set(['.js', '.mjs', '.json', '.html', '.css', '.md', '.svg', '.txt']);
const SKIP_DIRS = new Set(['node_modules', '.git', '.idea', '.vscode']);

function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') && entry.isDirectory()) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(full, out);
      continue;
    }
    if (EXTENSIONS.has(path.extname(entry.name).toLowerCase())) out.push(full);
  }
  return out;
}

const files = walk(ROOT, []).sort();
const bad = [];
for (const file of files) {
  const bytes = fs.readFileSync(file);
  const rel = path.relative(ROOT, file);
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    bad.push('BOM at start: ' + rel);
    continue;
  }
  const text = bytes.toString('utf8');
  if (text.includes('\uFEFF')) bad.push('U+FEFF in body: ' + rel);
}

if (bad.length) {
  console.error('FAIL: ' + bad.length + ' file(s) with BOM / U+FEFF');
  for (const line of bad) console.error('  - ' + line);
  process.exit(1);
}

console.log('OK: no BOM / U+FEFF found (' + files.length + ' text files checked)');
