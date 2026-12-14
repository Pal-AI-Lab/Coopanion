#!/usr/bin/env node
// Self-healing verification entry point:
//   1. probe node_modules health with the shared repair probe (files + package resolutions)
//   2. if anything is missing, repair with `pnpm install --force`, then re-probe
//   3. run vitest and tsc through the local node_modules scripts
//   4. print the vitest summary lines (Test Files / Tests / Start at / Duration)
//
//   node scripts/verify.mjs                  run the checks (repairs if needed)
//   node scripts/verify.mjs --check-only     report what would happen, change nothing
//   NM_HEALTH_SENTINEL=<path>                override the file sentinel list (useful for tests)
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { probeNodeModules, ROOT } from './repair.mjs';

const VITEST = resolve(ROOT, 'node_modules/vitest/vitest.mjs');
const TSC = resolve(ROOT, 'node_modules/typescript/bin/tsc');
const checkOnly = process.argv.includes('--check-only');

function runNode(args, options) {
  const result = spawnSync(process.execPath, args, { cwd: ROOT, ...options });
  if (result.error) {
    console.error(`failed to start node ${args.join(' ')}: ${result.error.message}`);
    process.exit(1);
  }
  return result;
}

function extractVitestSummary(output) {
  const ansi = /\u001b\[[0-9;]*m/g;
  const summaryLine = /^\s*(Test Files|Tests|Start at|Duration)\b/;
  return output
    .replace(ansi, '')
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => summaryLine.test(line));
}

const probeBefore = probeNodeModules(ROOT);

if (probeBefore.ok) {
  console.log(`node_modules healthy (${probeBefore.checked.join(', ')})`);
} else {
  console.log(`node_modules missing: ${probeBefore.missing.join(', ')}`);
  if (checkOnly) {
    console.log('check-only: would run `pnpm install --force`, re-probe node_modules health, then run vitest and tsc');
    process.exit(1);
  }
  console.log('$ pnpm install --force');
  const repair = spawnSync('pnpm install --force', { cwd: ROOT, stdio: 'inherit', shell: true });
  if (repair.error) {
    console.error(`failed to run pnpm install --force: ${repair.error.message}`);
    process.exit(1);
  }
  if (repair.status !== 0) {
    const code = repair.status ?? 1;
    console.error(`pnpm install --force failed with exit code ${code}`);
    process.exit(code);
  }
  const probeAfter = probeNodeModules(ROOT);
  if (!probeAfter.ok) {
    console.error(
      `node_modules is still incomplete after pnpm install --force; missing: ${probeAfter.missing.join(', ')}`,
    );
    process.exit(1);
  }
  console.log('node_modules repaired');
}

if (checkOnly) {
  console.log('check-only: would run `node ./node_modules/vitest/vitest.mjs run` and `node ./node_modules/typescript/bin/tsc --noEmit`');
  process.exit(0);
}

const vitest = runNode([VITEST, 'run'], { encoding: 'utf8' });
const vitestOutput = `${vitest.stdout ?? ''}\n${vitest.stderr ?? ''}`;
if (vitest.status !== 0) {
  if (vitest.stdout) process.stdout.write(vitest.stdout);
  if (vitest.stderr) process.stderr.write(vitest.stderr);
}
const summary = extractVitestSummary(vitestOutput);
if (summary.length > 0) {
  console.log('vitest summary:');
  for (const line of summary) console.log(line);
}
if (vitest.status !== 0) {
  const code = vitest.status ?? 1;
  console.error(`vitest failed with exit code ${code}`);
  process.exit(code);
}

const tsc = runNode([TSC, '--noEmit'], { stdio: 'inherit' });
if (tsc.status !== 0) {
  const code = tsc.status ?? 1;
  console.error(`tsc --noEmit failed with exit code ${code}`);
  process.exit(code);
}
console.log('tsc --noEmit clean');
