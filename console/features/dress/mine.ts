/**
 * 我的装扮: the desktop-pet World's dressing page (packages/cortico-world-desktop-pet/web/dress.js), in a frame as wide
 * as the page's content and its margins. Its dialogs are drawn here, those of an import another page asks for too, and it asks to have a Workshop item shown or a figure published.
 */
import { petFrame } from '../../../packages/cortico-world-desktop-pet/src/webui/pet-frame.ts';
import type { PageContext } from '../../base/page.ts';
import { dialogEnvironment } from '../../base/ui/index.ts';
import { readFeedback } from '../../base/ui/problem.ts';
import { S } from './strings.ts';

interface Hooks { retry(): Promise<void>; openItem(item: string): void; publish(pack: string): void }

export function mountMine(ctx: Pick<PageContext, 'ui' | 'signal' | 'lifecycle'>, box: HTMLElement, hooks: Hooks) {
  const { ui, signal } = ctx, doc = box.ownerDocument, win = doc.defaultView!;
  const frame = ui.h('iframe', 'companion-dressframe');
  frame.title = S.nav;
  frame.hidden = true;
  const reading = readFeedback(doc, { signal, retry: hooks.retry });
  box.append(reading.el, frame);

  /** Settles once the page takes messages. */
  const loaded = new Promise<void>((done) => frame.addEventListener('load', () => done(), { signal }));
  let imported: (packs: string[]) => void = () => {};
  const page = petFrame(dialogEnvironment(ui), frame, { dialogs: true });
  win.addEventListener('message', (e) => {
    if (e.source !== frame.contentWindow || e.origin !== frame.dataset.origin) return;
    if (e.data?.type === 'companion:workshop-item' && typeof e.data.item === 'string') hooks.openItem(e.data.item);
    if (e.data?.type === 'companion:workshop-publish' && typeof e.data.pack === 'string') hooks.publish(e.data.pack);
    if (e.data?.type === 'companion:imported' && Array.isArray(e.data.packs)) { imported(e.data.packs.filter((id: unknown) => typeof id === 'string')); imported = () => {}; }
  }, { signal });

  return {
    /** Lets the person pick packs to import and calls `done` with the ids of the installed ones; false while the page is not up. */
    import(done: (packs: string[]) => void): boolean {
      if (!frame.dataset.origin) return false;
      imported = done;
      void loaded.then(() => frame.contentWindow?.postMessage({ type: 'companion:import' }, frame.dataset.origin!));
      return true;
    },
    /** The World's state could not be read. */
    fail(err: unknown) { if (frame.hidden) reading.failed(err); },
    /** The page's address, null until the pet's server is up; `workshop`: the page may ask for the Workshop's pages. */
    show(url: string | null, workshop: boolean) {
      if (url) reading.ok(); else reading.say(S.noPet);
      frame.hidden = !url;
      if (!url) return;
      const target = new URL(url);
      if (workshop) target.searchParams.set('workshop', '1');
      page.open(target.href);
    },
  };
}
