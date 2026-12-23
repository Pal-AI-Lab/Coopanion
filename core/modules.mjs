/**
 * Serves the modules of the app's two Node processes from `build/core-modules.json`, which `scripts/core-modules.ts` writes when the app is
 * packed: the compiled source of every module the Core and the desktop pet load, by path in the app directory. A start then reads one file
 * instead of opening and compiling some five hundred. The modules keep their files' URLs, so `import.meta.url` and the
 * module instances extensions share stay what they are. A module the file does not hold is loaded as before.
 *
 * Loaded with `--import` after tsx (app/child-host.cjs): the hook registered last is asked first.
 */
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

const APP = new URL('../', import.meta.url).href;
/** @type {{ sources: Record<string, string>, packages: Record<string, string> }} */
const { sources, packages } = JSON.parse(readFileSync(new URL('build/core-modules.json', APP), 'utf8'));
const held = (url) => (url.startsWith(APP) ? sources[decodeURIComponent(url.slice(APP.length))] : undefined);

registerHooks({
  resolve(specifier, context, next) {
    const from = context.parentURL;
    let url;
    if (/^\.\.?\//.test(specifier) && from) url = new URL(specifier, from).href;
    else if (specifier.startsWith(APP)) url = specifier;
    else if (from && held(from) !== undefined && packages[specifier]) url = APP + packages[specifier];
    return url && held(url) !== undefined ? { url, format: 'module', shortCircuit: true } : next(specifier, context);
  },
  load(url, context, next) {
    const source = held(url);
    return source === undefined ? next(url, context) : { format: 'module', source, shortCircuit: true };
  },
});
