/**
 * The dressing page's dialogs: importing figure packs (src/pack-import.ts), taking one away, and what else asks first.
 * A zip is sent as it is; of a picked or dropped folder, the folders that hold a pack (with figure.json, up to `depth`
 * levels down, not looking inside a pack), framed as the server reads them (`bundle`). The server says what it found
 * and the person picks what to install.
 */
import { GAP } from './punctuation.js';
import { nameIn, t } from './i18n.js';

/** The texts of taking a pack away, by where it came from. */
export const removeWords = (pack) => (pack.source === 'workshop' ? 'unsubscribe' : 'remove');

const MB = (n) => `${Math.round(n / 1048576)} MB`;

/** The page's framing of files for `POST /api/figures/import` (src/pack-import.ts `filesFromBundle`). */
function bundle(files) {
  const enc = new TextEncoder();
  const u32 = (n) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; };
  return new Blob(files.flatMap(({ path, file }) => { const name = enc.encode(path); return [u32(name.length), name, u32(file.size), file]; }));
}

/**
 * The files of the packs among `files` ({ path, file }, each path starting with the folder picked): the folders
 * with a figure.json at most `depth` levels below the picked one, and not inside another of them.
 */
function packFiles(files, depth) {
  const dirs = files.map((f) => f.path.split('/')).filter((p) => p[p.length - 1] === 'figure.json' && p.length - 2 <= depth)
    .map((p) => p.slice(0, -1).join('/')).sort((a, b) => a.length - b.length);
  const roots = dirs.filter((d, i) => !dirs.slice(0, i).some((r) => d.startsWith(r + '/')));
  return files.filter((f) => roots.some((r) => f.path.startsWith(r + '/')));
}

/** The files under a dropped folder (a FileSystemDirectoryEntry), as `packFiles` takes them: only what could be in a pack is read. */
async function droppedFiles(entry, path, depth) {
  const list = [];
  const reader = entry.createReader();
  for (let batch; (batch = await new Promise((ok, bad) => reader.readEntries(ok, bad))).length;) list.push(...batch);
  const inPack = depth === Infinity || list.some((e) => e.isFile && e.name === 'figure.json');
  const out = [];
  for (const e of list) {
    if (e.isFile && inPack) out.push({ path: `${path}/${e.name}`, file: await new Promise((ok, bad) => e.file(ok, bad)) });
    // inside a pack every folder is read; above one, only as deep as a pack is looked for
    else if (e.isDirectory && (inPack || depth > 0)) out.push(...await droppedFiles(e, `${path}/${e.name}`, inPack ? Infinity : depth - 1));
  }
  return out;
}

/**
 * `page`: { dialogs (appearance.js), stop (an AbortController ended with the page), status() (`/api/figures/status`),
 * installed(packs) (called once packs were installed), removed(pack) }.
 */
export function createImporter({ dialogs, stop, status, installed, removed }) {
  let token = '', revision = 0, working = false;
  const cancel = () => ({ key: 'cancel', label: t('import.cancel') });
  const show = (view, answer = () => close()) => {
    const current = ++revision;
    dialogs.show(view, result => { if (current === revision && !stop.signal.aborted) answer(result); });
  };
  const close = () => {
    revision++; dialogs.close();
    if (token) void fetch('/api/figures/import/cancel', { method: 'POST', keepalive: true }).catch(() => {});
    token = '';
  };
  stop.signal.addEventListener('abort', close, { once: true });
  const note = (title, text) => show({ title, body: text, actions: [{ key: 'cancel', label: t('import.ok'), kind: 'primary' }] });
  const none = () => note(t('import.noneTitle'), t('import.noneText', { depth: status().depth }));
  const busy = title => show({ title, busy: true, actions: [] });

  async function send(body, type) {
    if (working || stop.signal.aborted) return;
    working = true; busy(t('import.reading'));
    let res;
    try {
      res = await (await fetch('/api/figures/import', { method: 'POST', headers: { 'content-type': type }, body, signal: stop.signal })).json();
    } catch (err) {
      if (!stop.signal.aborted) note(t('import.failed'), t('import.offline'));
      return;
    } finally { working = false; }
    if (stop.signal.aborted) return;
    if (res.error) return note(t('import.failed'), res.error);
    token = res.token;
    if (!res.packs.length && !res.problems.length) return none();
    confirm(res, body.size);
  }

  function confirm({ packs: found, problems }, size) {
    const warnings = [];
    if (found.length && size > status().large) warnings.push(t('import.large', { size: MB(size) }));
    if (problems.length && found.length) warnings.push(t('import.someBad'));
    for (const p of problems) warnings.push((p.dir || t('import.pickedLevel')) + t('import.reason', { reason: p.reason }));
    show({
      title: found.length ? t('import.found', { n: found.length }) : t('import.allBad'),
      selectable: true,
      items: found.map(p => ({
        key: p.dir, label: nameIn(p.name), image: p.thumb ? new URL(p.thumb, location.href).href : undefined,
        meta: [
          [t('import.version', { version: p.version }), p.author].filter(Boolean).join(GAP),
          t('import.contents', { axes: p.axes, words: p.words, sounds: p.sounds }),
          ...(p.credits.length ? [p.credits.map(c => t('import.credit', c)).join(t('import.creditSep'))] : []),
        ],
        notice: p.installed ? p.installed === p.version ? t('import.reinstall', { version: p.version }) : t('import.upgrade', { installed: p.installed, version: p.version }) : undefined,
        details: p.skipped.length ? { title: t('import.skipped', { n: p.skipped.length }), lines: p.skipped } : undefined,
      })),
      warnings, actions: [cancel(), ...(found.length ? [{ key: 'install', label: t('import.button'), kind: 'primary', selection: true }] : [])],
    }, result => {
      if (result.action !== 'install') { close(); return; }
      const chosen = found.filter(p => result.selected.includes(p.dir));
      if (chosen.length) void install(chosen);
    });
  }

  function replace(chosen, conflicts) {
    show({ title: t('import.replaceTitle'), body: t('import.replaceText'),
      items: chosen.filter(p => conflicts.includes(p.id)).map(p => ({ key: p.id, label: nameIn(p.name), meta: [p.id] })),
      actions: [cancel(), { key: 'replace', label: t('import.replace'), kind: 'danger' }],
    }, result => { if (result.action === 'replace') void install(chosen, conflicts); else close(); });
  }

  async function install(chosen, replaceIds = []) {
    if (working || stop.signal.aborted) return;
    working = true; busy(t('import.button') + '…');
    let res;
    try {
      res = await (await fetch('/api/figures/import/install', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, dirs: chosen.map(p => p.dir), replace: replaceIds }), signal: stop.signal })).json();
    } catch { res = { error: t('import.offline') }; }
    finally { working = false; }
    if (stop.signal.aborted) return;
    if (res.error) return note(t('import.failed'), res.error);
    if (res.conflicts) return replace(chosen, res.conflicts);
    token = ''; close();
    installed(chosen);
  }

  async function uninstall(pack, words) {
    working = true; busy(t(`${words}.go`) + '…');
    let res;
    try {
      res = await (await fetch('/api/figures/remove', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: pack.id }), signal: stop.signal })).json();
    } catch { res = { error: t('import.offline') }; }
    finally { working = false; }
    if (stop.signal.aborted) return;
    if (res.error) return note(t(`${words}.failed`), res.error);
    close();
    removed(pack);
  }

  return {
    /** Asks before something is deleted: `{ title, body, go }`, the last the button that calls `yes`. */
    confirm({ title, body, go }, yes) {
      if (working) return;
      close();
      show({ title, body, actions: [cancel(), { key: 'go', label: go, kind: 'danger' }] }, result => { close(); if (result.action === 'go') yes(); });
    },
    /** Asks before an installed pack is uninstalled, or its Workshop item unsubscribed from. */
    remove(pack) {
      const words = removeWords(pack);
      this.confirm({ title: t(`${words}.title`, { name: nameIn(pack.name) }), body: t(`${words}.lead`), go: t(`${words}.go`) }, () => void uninstall(pack, words));
    },
    choose() {
      if (working) return;
      close();
      show({ title: t('import.title'), body: t('import.lead', { depth: status().depth }),
        actions: [cancel(), { key: 'directory', label: t('import.pickDir'), file: 'directory' }, { key: 'zip', label: t('import.pickZip'), kind: 'primary', file: 'zip' }],
      }, result => {
        if (result.action === 'zip' && result.files?.length === 1) void send(result.files[0].file, 'application/zip');
        else if (result.action === 'directory' && result.files?.length) {
          const found = packFiles(result.files, status().depth);
          if (!found.length) none(); else void send(bundle(found), 'application/x-figure-files');
        } else close();
      });
    },
    async drop(items) {
      if (working) return;
      close();
      const entries = [...items].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
      const zips = entries.filter(e => e.isFile && /\.zip$/i.test(e.name)), dirs = entries.filter(e => e.isDirectory);
      working = true; busy(t('import.reading'));
      let upload;
      try {
        if (zips.length === 1 && !dirs.length) upload = { body: await new Promise((ok, bad) => zips[0].file(ok, bad)), type: 'application/zip' };
        else if (!dirs.length) { note(t('import.cannot'), t('import.dropOne')); return; }
        else {
          const files = [];
          for (const d of dirs) files.push(...await droppedFiles(d, d.name, status().depth));
          const found = packFiles(files, status().depth);
          if (!found.length) { none(); return; }
          upload = { body: bundle(found), type: 'application/x-figure-files' };
        }
      } catch (err) { if (!stop.signal.aborted) note(t('import.readFailed'), String(err?.message ?? err)); return; }
      finally { working = false; }
      return send(upload.body, upload.type);
    },
  };
}

/** A zip or folders dragged onto the page; `hint` shows while they are over it. */
export function acceptDrops(importer, status, hint) {
  const dragging = (e) => status().importable && e.dataTransfer?.types.includes('Files');
  let dragDepth = 0;
  document.addEventListener('dragenter', (e) => { if (!dragging(e)) return; e.preventDefault(); dragDepth++; hint.hidden = false; });
  document.addEventListener('dragover', (e) => { if (dragging(e)) e.preventDefault(); });
  document.addEventListener('dragleave', () => { if (dragDepth && !--dragDepth) hint.hidden = true; });
  document.addEventListener('drop', (e) => {
    if (!dragging(e)) return;
    e.preventDefault();
    dragDepth = 0; hint.hidden = true;
    void importer.drop(e.dataTransfer.items);
  });
}
