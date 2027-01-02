/** Window navigation and appearance controls in the draggable title bar. */
import { drawIcon } from '../shared/ui/icon.ts';
import { getThemeStudio } from './base/theme/studio.ts';
import { readThemeColor } from './base/theme/palette.ts';
import { S as THEME } from './base/theme/strings.ts';
import { mountAppMenu } from './features/about.ts';
import { mountRelease } from './features/release.ts';
import { L } from './strings.ts';
import { problemPopover } from './base/ui/problem.ts';
import { S as SCHEMES } from './features/schemes/strings.ts';

declare global {
  interface Window {
    coopanionWindow?: {
      platform: string;
      setTheme(theme: { color: string; symbolColor: string }): void;
      /** Start at login; only in a packaged app. */
      loginItem?: { get(): boolean; set(on: boolean): void };
    };
  }
}

export function createTitlebar(doc: Document, toggle: HTMLButtonElement, signal: AbortSignal): HTMLElement {
  const win = doc.defaultView!;
  const native = win.coopanionWindow;
  const bar = doc.createElement('header');
  bar.className = 'companion-titlebar';
  bar.dataset.platform = native?.platform ?? 'browser';
  const actions = doc.createElement('div');
  actions.className = 'companion-titlebar-actions';
  bar.append(actions);
  const button = (label: string, name: string, action: () => void): HTMLButtonElement => {
    const el = doc.createElement('button');
    el.type = 'button';
    el.title = label;
    el.setAttribute('aria-label', label);
    el.append(drawIcon(doc, name, 1.6));
    el.addEventListener('click', action, { signal });
    return el;
  };
  const back = button(L.goBack, 'chevron-left', () => win.history.back());
  const forward = button(L.goForward, 'chevron-right', () => win.history.forward());
  const menu = button(L.menu, 'menu', () => {});
  mountAppMenu(doc, menu, signal);
  const problem = problemPopover(doc, signal);
  const appearance = button('', 'moon', () => {
    const studio = getThemeStudio();
    studio.setMode(studio.appearance === 'dark' ? 'light' : 'dark', error => { if (error !== null) problem.show(appearance, SCHEMES.saveFailed(error)); });
  });
  actions.append(back, forward, menu, toggle, appearance);
  const release = doc.createElement('div');
  release.className = 'companion-titlebar-release';
  actions.append(release);
  mountRelease(doc, release, signal);
  const navigation = (win as Window & { navigation?: EventTarget & { canGoBack: boolean; canGoForward: boolean } }).navigation;
  const paintHistory = (): void => {
    // Browsers without the Navigation API leave history controls enabled.
    if (!navigation) return;
    back.disabled = !navigation.canGoBack;
    forward.disabled = !navigation.canGoForward;
  };
  navigation?.addEventListener('currententrychange', paintHistory, { signal });
  paintHistory();

  const paintTheme = (): void => {
    const dark = doc.documentElement.dataset.colorMode === 'dark';
    const label = dark ? THEME.appearanceLight : THEME.appearanceDark;
    appearance.title = label;
    appearance.setAttribute('aria-label', label);
    appearance.replaceChildren(drawIcon(doc, dark ? 'sun' : 'moon', 1.6));
    native?.setTheme({ color: readThemeColor(doc, 'paper-2'), symbolColor: readThemeColor(doc, 'ink-soft') });
  };
  // Theme loading replaces the studio instance; the applied document palette remains the source of truth.
  const observer = new win.MutationObserver(paintTheme);
  observer.observe(doc.documentElement, { attributes: true, attributeFilter: ['style', 'data-color-mode'] });
  paintTheme();
  signal.addEventListener('abort', () => { observer.disconnect(); bar.remove(); }, { once: true });
  return bar;
}
