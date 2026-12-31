/**
 * 我的装扮: the desktop-pet World's dressing page (packages/cortico-world-desktop-pet/web/dress.js), in a frame as wide
 * as the page's content and its margins. Its dialogs are drawn here.
 */
import { petFrame } from '../../../packages/cortico-world-desktop-pet/src/webui/pet-frame.ts';
import type { PageContext } from '../../base/page.ts';
import { dialogEnvironment } from '../../base/ui/index.ts';
import { readFeedback } from '../../base/ui/problem.ts';
import { S } from './strings.ts';

export function mountMine(ctx: Pick<PageContext, 'ui' | 'signal' | 'lifecycle'>, box: HTMLElement, retry: () => Promise<void>) {
  const { ui, signal } = ctx, doc = box.ownerDocument;
  const frame = ui.h('iframe', 'companion-dressframe');
  frame.title = S.nav;
  frame.hidden = true;
  const reading = readFeedback(doc, { signal, retry });
  box.append(reading.el, frame);

  const page = petFrame(dialogEnvironment(ui), frame, { dialogs: true });
  return {
    /** The World's state could not be read. */
    fail(err: unknown) { if (frame.hidden) reading.failed(err); },
    /** The page's address, null until the pet's server is up. */
    show(url: string | null) {
      if (url) reading.ok(); else reading.say(S.noPet);
      frame.hidden = !url;
      if (url) page.open(url);
    },
  };
}
