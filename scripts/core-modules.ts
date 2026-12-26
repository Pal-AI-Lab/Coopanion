/**
 * Writes `build/core-modules.json` into an assembled app directory: the compiled source of the modules the Core loads,
 * which `core/modules.mjs` serves. The list is esbuild's module graph from the Core's entries; CommonJS files and native
 * addons stay on disk.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve, sep } from 'node:path';
import * as esbuild from 'esbuild';

/** The Core's entries: its own, and the modules it imports by path at run time. */
const ENTRIES = [
  'core/boot.ts', 'core/companion.ts', 'core/system-proxy.ts', 'core/steam/workshop.ts', 'build/cortico/src/extensions/runtime.ts',
  'build/cortico/bots/cormini/index.ts', 'build/cortico/bots/cormini/persona/persona.ts', 'build/cortico/bots/cormini/persona/config.ts',
];

export async function writeCoreModules(app: string): Promise<{ modules: number; bytes: number }> {
  const slash = (file: string) => relative(app, resolve(app, file)).split(sep).join('/');
  const { metafile } = await esbuild.build({
    absWorkingDir: app, entryPoints: ENTRIES, outdir: 'graph', write: false, metafile: true, bundle: true, format: 'esm', platform: 'node',
    packages: 'bundle', external: ['*.node'], logLevel: 'error', logOverride: { 'empty-import-meta': 'silent' },
    plugins: [{
      name: 'cortico',
      setup(build) {
        build.onResolve({ filter: /^cortico\// }, ({ path }) => ({ path: join(app, 'build', 'cortico', 'src', path.slice('cortico/'.length)) }));
      },
    }],
  });
  const sources: Record<string, string> = {};
  const packages: Record<string, string> = {};
  const inputs = Object.entries(metafile.inputs).filter(([, input]) => input.format === 'esm');
  const held = new Set(inputs.map(([file]) => slash(file)));
  for (const [file, input] of inputs) {
    const path = slash(file), typescript = path.endsWith('.ts');
    const text = readFileSync(join(app, path), 'utf8');
    sources[path] = typescript
      ? (await esbuild.transform(text, { loader: 'ts', format: 'esm', target: 'node24', platform: 'node', keepNames: true, sourcemap: 'inline', sourcesContent: false, sourcefile: basename(path) })).code
      : text;
    for (const { original, path: to } of input.imports) {
      if (!original || /^(\.|cortico\/|node:)/.test(original) || !held.has(slash(to))) continue;
      if ((packages[original] ??= slash(to)) !== slash(to)) throw new Error(`${original} resolves to both ${packages[original]} and ${slash(to)}`);
    }
  }
  const out = JSON.stringify({ sources, packages });
  writeFileSync(join(app, 'build', 'core-modules.json'), out);
  return { modules: held.size, bytes: out.length };
}
