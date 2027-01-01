/**
 * Fails when npm does not hold a built-in extension package (core/builtin-list.ts) at the version and
 * with the files of `build/builtin-packages`. pnpm resolves every package the extensions directory lists
 * again at each install: a version npm lacks makes every later install fail, and other files under the
 * same version replace the app's, which then runs its own copy instead.
 *
 * Run: `pnpm run check:builtin-packages`, after `pnpm run build:cortico`. The release workflow runs it on
 * each build it is about to publish.
 */
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BUILTIN_PACKAGES } from '../core/builtin-list.ts';
import { PAYLOAD_INDEX, readPayload } from '../core/builtin-packages.ts';
import { describeTarball } from './builtin-payload.ts';

const NPM = 'https://registry.npmjs.org';

/** What keeps the payload's built-in packages from being the ones `registry` serves, one line each. */
export async function publishedProblems(payloadDir: string, registry: string, names: readonly string[] = BUILTIN_PACKAGES.map((pkg) => pkg.name)): Promise<string[]> {
  const payload = readPayload(payloadDir);
  if (!payload) throw new Error(`${join(payloadDir, PAYLOAD_INDEX)} is missing; run pnpm run build:cortico first`);
  const problems: string[] = [];
  for (const name of names) {
    const pkg = payload.packages.find((p) => p.name === name);
    if (!pkg) {
      problems.push(`${name} is not in ${payloadDir}`);
      continue;
    }
    const res = await fetch(`${registry}/${name.replace('/', '%2F')}`);
    if (!res.ok && res.status !== 404) throw new Error(`${registry} answered ${res.status} for ${name}`);
    const versions = res.ok ? (await res.json() as { versions: Record<string, { dist: { tarball: string } }> }).versions : {};
    const published = versions[pkg.version];
    if (!published) {
      problems.push(`${name}@${pkg.version} is not on ${registry}`);
      continue;
    }
    const tarball = await fetch(published.dist.tarball);
    if (!tarball.ok) throw new Error(`${published.dist.tarball} answered ${tarball.status}`);
    const { digest } = await describeTarball(Buffer.from(await tarball.arrayBuffer()));
    if (digest !== pkg.digest) problems.push(`${name}@${pkg.version} on ${registry} has other files than ${join(payloadDir, pkg.file)}`);
  }
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const problems = await publishedProblems(fileURLToPath(new URL('../build/builtin-packages', import.meta.url)), NPM);
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exitCode = 1;
  else console.log('npm holds the built-in packages this build carries');
}
