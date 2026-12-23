/**
 * 我的装扮: the desktop-pet World's dressing page (packages/cortico-world-desktop-pet/web/dress.js), in a frame as wide
 * as the page's content and its margins. Its dialogs are drawn here.
 */
import { hostDressFrame } from '../../../packages/cortico-world-desktop-pet/src/webui/dress-frame.ts';
import type { PageContext } from '../../base/page.ts';
import { dialogEnvironment } from '../../base/ui/index.ts';
import { listProblem } from '../../base/ui/problem.ts';
import { S as COMMON } from '../../base/ui/strings.ts';
import { revealWhenPainted } from '../frame-reveal.ts';
import { S } from './strings.ts';

export function mountMine(ctx: Pick<PageContext, 'ui' | 'signal' | 'lifecycle'>, box: HTMLElement, retry: () => Promise<void>) {
  const { ui, signal } = ctx, doc = box.ownerDocument;
  const frame = ui.h('iframe', 'companion-dressframe');
  const reveal = revealWhenPainted(frame, signal);
  frame.title = S.nav;
  frame.hidden = true;
  const problem = ui.h('div', 'read-feedback');
  box.append(problem, frame);

  hostDressFrame(dialogEnvironment(ui), frame);
  return {
    /** The World's state could not be read. */
    fail(text: string) { if (frame.hidden) problem.replaceChildren(listProblem(doc, text, COMMON.retry, retry)); },
    /** The page's address, null until the pet's server is up. */
    show(url: string | null) {
      problem.replaceChildren(...url ? [] : [listProblem(doc, S.noPet, COMMON.retry, retry)]);
      frame.hidden = !url;
      if (!url || frame.dataset.src === url) return;
      frame.dataset.src = url;
      frame.dataset.origin = new URL(url).origin;
      reveal.pend();
      frame.src = url;
    },
  };
}
