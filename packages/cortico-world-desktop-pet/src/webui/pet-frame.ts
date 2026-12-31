/**
 * One of the pet's pages in a frame on a console page: the 开始 preview and the dressing page. web/appearance.js has the
 * page's side.
 */
import type { OverlayEnv } from '../../../../shared/ui/modal.ts';
import './pet-frame.css';
import { hostFrameDressDialogs } from './dress-dialog.ts';

/** A page that never says it has drawn itself shows after this many milliseconds. */
const FALLBACK_MS = 2500;

/**
 * Lends `frame` the window's colours and keeps it hidden until its page says it has drawn itself in its own
 * (stage.js `announcePainted`), then fades it in: otherwise the browser's white, or the page's starting theme, flashes each
 * time. `open(url)` loads a page, once for each address. `dialogs`: the dressing page's dialogs are drawn here. Everything
 * ends with `env.signal`.
 */
export function petFrame(env: OverlayEnv, frame: HTMLIFrameElement, opts: { dialogs?: boolean } = {}): { open(url: string): void } {
  const { doc, signal } = env, root = doc.documentElement, win = doc.defaultView!;
  let shown = '';
  if (opts.dialogs) hostFrameDressDialogs(env, frame);

  const lend = () => {
    if (!frame.dataset.origin) return;
    // Cortico's own WebUI has one accent, whatever is light or dark
    const style = win.getComputedStyle(root), of = (name: string, other = name) => (style.getPropertyValue(name) || style.getPropertyValue(other)).trim();
    frame.contentWindow?.postMessage({
      type: 'companion:appearance', mode: root.dataset.colorMode === 'dark' ? 'dark' : 'light', accent: { light: of('--accent-in-light', '--accent'), dark: of('--accent-in-dark', '--accent') },
      colours: { 'on-accent': of('--on-accent-in-dark', '--on-accent'), surface: of('--sheet'), text: of('--ink'), muted: of('--ink-soft'), line: of('--line'), danger: of('--danger') },
    }, frame.dataset.origin);
  };
  const watch = new win.MutationObserver(lend);
  watch.observe(root, { attributes: true, attributeFilter: ['data-color-mode', 'data-theme-scheme', 'style'] });

  let fallback: ReturnType<typeof setTimeout> | undefined;
  const show = () => { clearTimeout(fallback); frame.classList.remove('is-pending'); };
  frame.classList.add('pet-frame', 'is-pending');
  win.addEventListener('message', (e) => {
    if (e.source === frame.contentWindow && (e.data as { type?: unknown } | null)?.type === 'companion:painted') show();
  }, { signal });
  frame.addEventListener('load', () => {
    lend();
    clearTimeout(fallback);
    fallback = setTimeout(show, FALLBACK_MS);
  }, { signal });
  signal.addEventListener('abort', () => { clearTimeout(fallback); watch.disconnect(); }, { once: true });
  return {
    open(url) {
      if (url === shown) return;
      shown = url;
      frame.dataset.origin = new URL(url).origin;
      frame.classList.add('is-pending');
      frame.src = url;
    },
  };
}
