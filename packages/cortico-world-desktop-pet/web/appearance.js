/**
 * What the dressing page and the settings window around it tell each other. The page takes the window's accent, and its
 * other colours and its light or dark (`--host-*` and `data-window` on the page's root) for what lies on the window itself;
 * the rest wears the pet's own.
 */
/** The origin of the settings window that opened the page (its referrer, on this host), or null. */
function hostOrigin(doc, win) {
  try {
    const ref = new URL(doc.referrer);
    return ref.protocol === win.location.protocol && ref.hostname === win.location.hostname ? ref.origin : null;
  } catch { return null; }
}

/** The host renders the same structured dialog as the standalone page. Files retain their relative paths. */
export function hostDressDialogs(doc, win) {
  const origin = win.parent === win ? null : hostOrigin(doc, win);
  if (!origin) return null;
  let sequence = 0, current = null;
  const receive = (e) => {
    if (!current || e.source !== win.parent || e.origin !== origin || e.data?.type !== 'companion:dialog-action' || e.data.id !== current?.id) return;
    const answer = current.answer; current = null; answer(e.data.result);
  };
  win.addEventListener('message', receive);
  win.addEventListener('pagehide', () => { current = null; win.removeEventListener('message', receive); }, { once: true });
  return {
    show(view, answer) {
      current = { id: ++sequence, answer };
      win.parent.postMessage({ type: 'companion:dialog', id: current.id, view }, origin);
    },
    close() { current = null; win.parent.postMessage({ type: 'companion:dialog-close' }, origin); },
  };
}

/**
 * The settings window's Workshop page: `item(id)` shows an item there, `publish(pack)` starts publishing a figure. Null when
 * the page is not embedded there or the app has no Workshop (`?workshop=1` in the page's address says it has). The window
 * asks for an import with `companion:import`, which calls `onImport`; `imported(ids)` tells it the packs installed.
 */
export function hostWorkshop(doc, win, onImport = () => {}) {
  const origin = win.parent === win ? null : hostOrigin(doc, win);
  if (!origin || !new URLSearchParams(win.location.search).has('workshop')) return null;
  const post = (message) => win.parent.postMessage(message, origin);
  win.addEventListener('message', (e) => { if (e.source === win.parent && e.origin === origin && e.data?.type === 'companion:import') onImport(); });
  return { imported: (packs) => post({ type: 'companion:imported', packs }), item: (item) => post({ type: 'companion:workshop-item', item }), publish: (pack) => post({ type: 'companion:workshop-publish', pack }) };
}

/** The colours of the settings window the page can take, each as `--host-<name>`. */
const COLOURS = ['on-accent', 'surface', 'text', 'muted', 'line', 'danger'];

/** `changed()` is called when the window turned light or dark. */
export function bindAppearance(doc, win, changed = () => {}) {
  const parentOrigin = hostOrigin(doc, win);
  const onMessage = (event) => {
    if (!parentOrigin || event.source !== win.parent || event.origin !== parentOrigin) return;
    if (event.data?.type !== 'companion:appearance') return;
    const { mode, accent, colours } = event.data, root = doc.documentElement;
    for (const name of COLOURS) if (/^#[0-9a-f]{6}$/i.test(String(colours?.[name] ?? ''))) root.style.setProperty(`--host-${name}`, colours[name]);
    // the accent goes with the light or dark of what it is drawn on: the pet's on the stage, the window's around it
    if ([accent?.light, accent?.dark].every((c) => /^#[0-9a-f]{6}$/i.test(String(c ?? '')))) root.style.setProperty('--host-accent', `light-dark(${accent.light}, ${accent.dark})`);
    if ((mode === 'light' || mode === 'dark') && mode !== root.dataset.window) { root.dataset.window = mode; changed(); }
  };
  win.addEventListener('message', onMessage);
  return () => win.removeEventListener('message', onMessage);
}
