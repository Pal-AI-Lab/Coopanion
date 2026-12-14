#!/usr/bin/env node
// Repairs a broken pnpm node_modules: probes the key files and package resolutions, and if
// anything is missing runs `pnpm install --force` and probes again.
//
//   node scripts/repair.mjs                 probe; repair with pnpm install --force if needed
//   node scripts/repair.mjs --check-only    report what is missing, change nothing
//
// Set NM_HEALTH_SENTINEL (or REPAIR_SENTINEL / VERIFY_SENTINEL) to a path-delimiter separated
// list to override the built-in file sentinels, useful for simulating a missing tree.
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { delimiter, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

/** Files whose presence means pnpm finished linking the tree. */
export const DEFAULT_FILE_SENTINELS = Object.freeze([
  'node_modules/.modules.yaml',
  'node_modules/.bin/vitest',
]);

/** Packages that cover the common partial-break symptoms (jsdom chain, SDK, runtime helpers). */
export const PACKAGE_CHECKS = Object.freeze([
  'jsdom',
  '@asamuzakjp/css-color',
  '@anthropic-ai/sdk',
  '@babel/runtime',
]);

export function displayPath(root, path) {
  const rel = relative(root, path);
  if (rel && !rel.startsWith('..') && !isAbsolute(rel)) return rel.replaceAll('\\', '/');
  return path;
}

/** Resolves a package export; packages without a root export (e.g. @babel/runtime) fall back to package.json. */
function resolveExport(requireFrom, name) {
  try {
    return requireFrom.resolve(name);
  } catch (err) {
    if (err && err.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED') {
      return requireFrom.resolve(`${name}/package.json`);
    }
    throw err;
  }
}

/**
 * Resolves each probe package from where it is actually declared/owned, as pnpm's isolated
 * layout requires: root direct deps from the repo root, transitive deps from the owning package.
 */
function probePackages(root) {
  const missing = [];
  const checked = [];
  const rootRequire = createRequire(join(root, 'package.json'));

  checked.push('resolve:jsdom');
  let jsdomEntry = null;
  try {
    jsdomEntry = rootRequire.resolve('jsdom');
  } catch {
    missing.push('resolve:jsdom');
  }

  // @asamuzakjp/css-color is a transitive dependency of jsdom, not linked at the repo root.
  checked.push('resolve:@asamuzakjp/css-color');
  if (jsdomEntry) {
    try {
      createRequire(jsdomEntry).resolve('@asamuzakjp/css-color');
    } catch {
      missing.push('resolve:@asamuzakjp/css-color');
    }
  } else {
    missing.push('resolve:@asamuzakjp/css-color');
  }

  // @anthropic-ai/sdk is declared by the cortico-provider-coo workspace package, not the root.
  checked.push('resolve:@anthropic-ai/sdk');
  try {
    createRequire(join(root, 'packages', 'cortico-provider-coo', 'package.json')).resolve('@anthropic-ai/sdk');
  } catch {
    missing.push('resolve:@anthropic-ai/sdk');
  }

  // @babel/runtime is a transitive dependency of root's react-textarea-autosize.
  checked.push('resolve:@babel/runtime');
  try {
    const ownerEntry = rootRequire.resolve('react-textarea-autosize');
    resolveExport(createRequire(ownerEntry), '@babel/runtime');
  } catch {
    missing.push('resolve:@babel/runtime');
  }

  return { checked, missing };
}

/**
 * Probes node_modules health. Returns `{ ok, missing, checked }`; does not modify anything.
 */
export function probeNodeModules(root = ROOT, env = process.env) {
  const override = env.NM_HEALTH_SENTINEL ?? env.REPAIR_SENTINEL ?? env.VERIFY_SENTINEL;
  const fileEntries = override
    ? override.split(delimiter).map((entry) => entry.trim()).filter(Boolean)
    : DEFAULT_FILE_SENTINELS;
  const checked = [];
  const missing = [];
  for (const entry of fileEntries) {
    const path = isAbsolute(entry) ? entry : resolve(root, entry);
    const label = displayPath(root, path);
    checked.push(label);
    if (!existsSync(path)) missing.push(label);
  }
  const packages = probePackages(root);
  checked.push(...packages.checked);
  missing.push(...packages.missing);
  return { ok: missing.length === 0, missing, checked };
}

function main() {
  const checkOnly = process.argv.includes('--check-only');
  const before = probeNodeModules(ROOT);
  if (before.ok) {
    console.log('node_modules OK');
    return 0;
  }
  console.log(`node_modules missing: ${before.missing.join(', ')}`);
  if (checkOnly) {
    console.log('check-only: would run `pnpm install --force`, then re-probe');
    return 1;
  }
  console.log('$ pnpm install --force');
  const repair = spawnSync('pnpm install --force', { cwd: ROOT, stdio: 'inherit', shell: true });
  if (repair.error) {
    console.error(`failed to run pnpm install --force: ${repair.error.message}`);
    return 1;
  }
  if (repair.status !== 0) {
    const code = repair.status ?? 1;
    console.error(`pnpm install --force failed with exit code ${code}`);
    return code;
  }
  const after = probeNodeModules(ROOT);
  if (!after.ok) {
    console.error(`repair failed: node_modules is still missing: ${after.missing.join(', ')}`);
    return 1;
  }
  console.log('node_modules repaired: OK');
  return 0;
}

const invoked = process.argv[1] ? resolve(process.argv[1]) : '';
if (invoked === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
