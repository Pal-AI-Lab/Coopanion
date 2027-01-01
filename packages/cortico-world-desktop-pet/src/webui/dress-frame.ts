/** What a console page around the dressing page's frame does for it (web/appearance.js has the page's side). */
import type { OverlayEnv } from '../../../../shared/ui/modal.ts';
import { hostFrameDressDialogs } from './dress-dialog.ts';

/** Shows the frame's dialogs and lends it the window's colours, until `env.signal` aborts. `frame.dataset.origin` is the page's origin. */
export function hostDressFrame(env: OverlayEnv, frame: HTMLIFrameElement): void {
  const root = env.doc.documentElement, win = env.doc.defaultView!;
  hostFrameDressDialogs(env, frame);
  const lend = () => {
    if (!frame.dataset.origin) return;
    const style = win.getComputedStyle(root), of = (name: string) => style.getPropertyValue(name).trim();
    frame.contentWindow?.postMessage({
      type: 'companion:appearance', mode: root.dataset.colorMode === 'dark' ? 'dark' : 'light', accent: of('--accent'),
      colours: { surface: of('--sheet'), text: of('--ink'), muted: of('--ink-soft'), line: of('--line'), danger: of('--danger') },
    }, frame.dataset.origin);
  };
  frame.addEventListener('load', lend, { signal: env.signal });
  const watch = new win.MutationObserver(lend);
  watch.observe(root, { attributes: true, attributeFilter: ['data-color-mode', 'data-theme-scheme', 'style'] });
  env.signal.addEventListener('abort', () => watch.disconnect(), { once: true });
}
