/**
 * 「装扮」: two tabs. 我的装扮 is the desktop-pet World's dressing page in a frame (mine.ts); 创意工坊 (workshop/)
 * finds, installs and publishes figures, and is there only when the World says its app lends it a Workshop (the Steam
 * build). The tab, and where one is in the Workshop, are in the address. Saving a look recolours the settings window
 * (core/console-theme.ts writes the deployment's theme.json); while this page is open it reads that record every
 * `THEME_POLL_MS` and applies it when the scheme or mode differs from what the window shows.
 */
import { invokePanel } from '../../base/api.ts';
import type { Page, PageContext } from '../../base/page.ts';
import { applyStoredTheme, disposeThemeStudio, getThemeStudio } from '../../base/theme/studio.ts';
import { fetchTheme } from '../../base/theme/storage.ts';
import { pageTabs } from '../../base/ui/page-tabs.ts';
import { intro } from '../intro.ts';
import { mountMine } from './mine.ts';
import { S } from './strings.ts';
import { mountWorkshop, type WorkshopView } from './workshop/index.ts';
import { messageOf } from './workshop/parts.ts';
import { PET_PAGE } from './workshop/shop.ts';

/** How often the open page reads the theme record, one local request each time. */
const THEME_POLL_MS = 1000;
/** How often the World's state is asked for until it answers. */
const STATE_POLL_MS = 3000;

interface PetState { dressUrl: string | null; workshop: boolean }

async function mount(ctx: PageContext): Promise<void> {
  const { ui, root, signal, router } = ctx;
  const doc = root.ownerDocument;
  const tabs = pageTabs(doc, signal, [{ value: 'mine', label: S.mine }, { value: 'workshop', label: S.workshop }], {
    onSelect: (value) => router.navigate(value === 'workshop' ? ['dress', 'workshop'] : ['dress']),
  });
  tabs.el.hidden = true;
  const head = intro(ui, S.nav);
  head.append(tabs.el);
  const mineBox = ui.h('div', 'dress-mine'), shopBox = ui.h('div', 'dress-workshop');
  shopBox.hidden = true;
  root.append(head, mineBox, shopBox);

  const openWorkshop = (query: Record<string, string>) => router.navigate(['dress', 'workshop'], query);
  const mine = mountMine(ctx, mineBox, {
    retry: () => refresh(),
    openItem: (item) => openWorkshop({ item }),
    publish: (pack) => openWorkshop({ section: 'mine', publish: pack }),
  });
  let state: PetState | null = null, workshop: WorkshopView | null = null;

  const show = () => {
    if (router.route.segments[0] !== 'dress') return;
    const inWorkshop = router.route.segments[1] === 'workshop' && !!state?.workshop;
    tabs.setValue(inWorkshop ? 'workshop' : 'mine');
    mineBox.hidden = inWorkshop;
    shopBox.hidden = !inWorkshop;
    if (inWorkshop) workshop ??= mountWorkshop(ctx, shopBox, tabs.el);
    workshop?.show(inWorkshop ? router.route.query : null);
  };
  ctx.lifecycle.own(router.onChange(show));

  async function refresh(): Promise<void> {
    try {
      state = await invokePanel<PetState>(PET_PAGE, 'pet', 'state', [], { signal });
    } catch (err) {
      mine.fail(err);
      return;
    }
    if (signal.aborted) return;
    tabs.el.hidden = !state.workshop;
    mine.show(state.dressUrl, state.workshop);
    show();
  }

  /** The record as last read: one that has not changed since is not taken over a choice made in this window, whose save may still be on its way. */
  let read = '';
  const followTheme = async () => {
    const injected = await fetchTheme(signal).catch(() => null);
    const theme = injected?.theme;
    if (!injected || !theme || signal.aborted) return;
    const now = JSON.stringify([theme.selectedId, theme.mode]);
    if (now === read) return;
    read = now;
    const shown = getThemeStudio().snapshot();
    if (theme.selectedId === shown.selectedId && theme.mode === shown.mode) return;
    // the studio holds the record it started with: a fresh one reads the new schemes and selection
    disposeThemeStudio();
    applyStoredTheme(doc, { injected });
  };

  await refresh();
  ctx.lifecycle.interval(() => { if (!state?.dressUrl) void refresh(); }, STATE_POLL_MS);
  ctx.lifecycle.interval(() => void followTheme(), THEME_POLL_MS);
}

export const dressPage: Page = {
  route: 'dress',
  label: S.nav,
  icon: 'shirt',
  mount,
};
