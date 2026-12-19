/**
 * 「语音输入」: the desktop-pet World's own `voice` panel (switch, microphone, talk key, level meter,
 * recognition engine, recording, what it heard), mounted on its own without the World page around it,
 * so the normal mode reaches it without the World tree. The panel's cards carry `data-section`; tabs
 * under the title jump to each, as on 习惯.
 */
import type { Page, PageContext } from '../../base/page.ts';
import { sectionTabs } from '../../base/ui/section-tabs.ts';
import { intro } from '../intro.ts';
import { S } from './strings.ts';

const PET_PAGE = 'world:desktop-pet';

async function mount(ctx: PageContext): Promise<void> {
  const { ui, root, signal } = ctx;
  root.classList.add('home');
  const heading = intro(ui, S.nav);
  const box = ui.h('div');
  root.append(heading, box);
  ctx.lifecycle.own(await ctx.mountPanel(PET_PAGE, 'voice', box));
  const sections = [...box.querySelectorAll<HTMLElement>('.sheet[data-section]')].map((el) => ({
    value: el.dataset.section!,
    label: el.querySelector('h3')?.firstChild?.textContent ?? '',
    el,
  }));
  if (sections.length) heading.append(sectionTabs(root.ownerDocument, signal, root, sections).el);
}

export const voicePage: Page = {
  route: 'voice',
  label: S.nav,
  icon: 'activity',
  mount,
};
