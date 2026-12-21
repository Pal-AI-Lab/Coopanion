/**
 * Panel bundles of the packages bundled with the app: its Worlds, and Coo Pet Provider while the app
 * registers its own copy. They are assembled as definitions, so the extension loader never reads their
 * `cortico.webUiClient`; these entries join the extension asset table, which is where the WebUI
 * server serves page bundles from.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extensionPackageFile } from 'cortico/extensions.ts';
import { parseExtensionManifest, type ExtensionWebUiAsset, type ExtensionPackageJson } from 'cortico/extensions/manifest.ts';
import { pageIdFor } from 'cortico/web/shared/webui-protocol.ts';
import { readTextFile } from 'cortico/core/util.ts';

const NODE_MODULES = fileURLToPath(new URL('../node_modules/', import.meta.url));

export function bundledWebUiAssets(packages: ReadonlyArray<{ kind: 'world' | 'llm'; id: string; packageName: string }>): ExtensionWebUiAsset[] {
  const out: ExtensionWebUiAsset[] = [];
  for (const { kind, id, packageName } of packages) {
    const dir = join(NODE_MODULES, packageName);
    const pkg = JSON.parse(readTextFile(join(dir, 'package.json'))) as ExtensionPackageJson & { version: string };
    const parsed = parseExtensionManifest(pkg);
    if (!parsed.ok || parsed.manifest.webUiClient === undefined) continue;
    // a missing file leaves the page without a bundle; the WebUI manifest names the page and the fix
    const jsFile = extensionPackageFile(dir, parsed.manifest.webUiClient);
    if (!jsFile) continue;
    const cssFile = parsed.manifest.webUiStyle === undefined ? null : extensionPackageFile(dir, parsed.manifest.webUiStyle);
    out.push(asset(pageIdFor(kind, id), packageName, pkg.version, jsFile, cssFile));
  }
  return out;
}

/**
 * One asset table entry. The server sends the bytes read here until the process restarts; the
 * browser caches them by URL for a year, so the version carries the bundle's hash.
 */
function asset(pageId: string, packageName: string, version: string, jsFile: string, cssFile: string | null): ExtensionWebUiAsset {
  const jsBytes = readFileSync(jsFile);
  const cssBytes = cssFile ? readFileSync(cssFile) : null;
  const hash = createHash('sha256').update(jsBytes);
  if (cssBytes) hash.update(cssBytes);
  return {
    pageId, packageName, version: `${version}-${hash.digest('hex').slice(0, 10)}`, jsFile, jsBytes,
    ...(cssFile && cssBytes ? { cssFile, cssBytes } : {}),
  };
}
