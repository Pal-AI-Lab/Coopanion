/**
 * Copies the repository's `extension/` — the only source — to the Desktop mirror used for
 * loading the unpacked extension. Dev-only files stay in the repository and are not copied:
 * `tools/`, `docs/`, `REVIEW.md` and any `*.bak*`.
 *
 * The mirror may be overridden with `COOPANION_EXTENSION_MIRROR`; the default is this machine's
 * Desktop checkout.
 */
import { cpSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SOURCE = join(ROOT, 'extension');
const MIRROR = process.env.COOPANION_EXTENSION_MIRROR || 'C:\\Users\\29550\\Desktop\\Coopanion-Edge浏览器扩展';

/** Whether a path relative to the source is kept out of the mirror. */
const excluded = (rel) => {
  const parts = rel.split(sep);
  const name = parts[parts.length - 1];
  return parts[0] === 'tools' || parts[0] === 'docs' || name === 'REVIEW.md' || name.includes('.bak');
};

let copied = 0;
cpSync(SOURCE, MIRROR, {
  recursive: true,
  filter: (src) => {
    const rel = relative(SOURCE, src);
    if (!rel) return true;
    if (excluded(rel)) return false;
    if (statSync(src).isFile()) copied += 1;
    return true;
  },
});

console.log(`synced ${copied} files from ${relative(ROOT, SOURCE)} to ${MIRROR}`);
