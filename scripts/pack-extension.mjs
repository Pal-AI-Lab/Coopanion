#!/usr/bin/env node
// Packs the Edge extension into a store-ready zip:
// the archive root IS the extension root (no leading "extension/" folder), which is what
// the Edge Add-ons store expects.
//
//   node scripts/pack-extension.mjs     ->    dist/coopanion-extension-<version>.zip
//
// Exclusions follow scripts/pack.ts:160-168 (tools/, docs/, REVIEW.md, *.bak) plus the
// store-safety ones (README.md, .DS_Store, *.map, node_modules/).
// Never excluded: _locales, assets, content, options, shared, sidepanel, background.js, manifest.json.
import { readFileSync, readdirSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const EXTENSION = join(ROOT, 'extension');
const manifestPath = join(EXTENSION, 'manifest.json');
if (!existsSync(manifestPath)) throw new Error(`no manifest at ${manifestPath}`);

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const version = manifest.version;
if (!version) throw new Error('extension/manifest.json has no version');

const OUT_DIR = join(ROOT, 'dist');
const OUT = join(OUT_DIR, `coopanion-extension-${version}.zip`);

const SKIP_DIRS = new Set(['tools', 'docs', 'node_modules']);
const SKIP_FILES = new Set(['README.md', 'REVIEW.md', '.DS_Store']);
const skipFile = (name) => SKIP_FILES.has(name) || name.includes('.bak') || name.endsWith('.map');

const files = [];
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(full);
      continue;
    }
    if (!entry.isFile()) continue; // junctions/symlinks stay out
    if (skipFile(entry.name)) continue;
    files.push(relative(EXTENSION, full).split(sep).join('/'));
  }
};
walk(EXTENSION);
files.sort();

if (!files.includes('manifest.json')) throw new Error('manifest.json would not be at the archive root');

const entries = {};
for (const name of files) entries[name] = new Uint8Array(readFileSync(join(EXTENSION, name)));

const zipped = zipSync(entries, { level: 9 });
mkdirSync(OUT_DIR, { recursive: true });
rmSync(OUT, { force: true });
writeFileSync(OUT, zipped);

console.log(`extension ${manifest.name} ${version}`);
console.log(`${OUT} (${zipped.byteLength} bytes, ${files.length} files)`);
