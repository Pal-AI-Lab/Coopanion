#!/usr/bin/env node
// Claude Code PostToolUse (Bash) hook: fast node_modules health check.
// Checks a few sentinels after every Bash command. If any is missing, appends one line to
// <repo>/probe/hook-nm.log and prints a loud warning to stdout. Always exits 0 so it never
// blocks a tool call.
import { appendFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const NODE_MODULES = join(ROOT, 'node_modules');
const PNPM_DIR = join(NODE_MODULES, '.pnpm');

function pnpmDirsWithPrefix(prefix) {
  try {
    if (!existsSync(PNPM_DIR)) return [];
    return readdirSync(PNPM_DIR, { withFileTypes: true })
      .filter((entry) => (entry.isDirectory() || entry.isSymbolicLink()) && entry.name.startsWith(prefix))
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

function missingSentinels() {
  const missing = [];
  if (!existsSync(join(NODE_MODULES, '.modules.yaml'))) missing.push('node_modules/.modules.yaml');
  if (!existsSync(join(NODE_MODULES, '.bin', 'vitest'))) missing.push('node_modules/.bin/vitest');
  if (!existsSync(join(NODE_MODULES, 'jsdom'))) missing.push('node_modules/jsdom');
  if (pnpmDirsWithPrefix('@asamuzakjp+css-color').length === 0) {
    missing.push('node_modules/.pnpm/@asamuzakjp+css-color*');
  }
  if (pnpmDirsWithPrefix('@anthropic-ai+sdk').length === 0) {
    missing.push('node_modules/.pnpm/@anthropic-ai+sdk*');
  }
  return missing;
}

function main() {
  const missing = missingSentinels();
  if (missing.length === 0) return;
  const at = new Date().toISOString();
  try {
    const probeDir = join(ROOT, 'probe');
    mkdirSync(probeDir, { recursive: true });
    appendFileSync(join(probeDir, 'hook-nm.log'), `${at} missing: ${missing.join(', ')}\n`, 'utf8');
  } catch {
    // Logging must never break the hook; the stdout warning below is the primary signal.
  }
  console.log('');
  console.log('!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!');
  console.log(`!!! node_modules HEALTH CHECK FAILED at ${at}`);
  console.log(`!!! MISSING: ${missing.join(', ')}`);
  console.log('!!! repair with: pnpm install --force');
  console.log('!!! logged to: probe/hook-nm.log');
  console.log('!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!');
  console.log('');
}

try {
  main();
} catch (err) {
  console.log(`!!! node_modules health hook error: ${err instanceof Error ? err.message : String(err)}`);
}
process.exit(0);
