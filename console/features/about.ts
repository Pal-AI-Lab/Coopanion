/** The title bar's menu: the app's documents, where to get help, and 「关于 Coopanion」. */
import { APP_CHANNEL, APP_VERSION, STEAM_APP_ID } from '../app-version.ts';
import { LANGUAGE } from '../base/language.ts';
import { brandMark } from '../base/ui/icons.ts';
import { actionMenu } from '../base/ui/menu.ts';
import { dialog } from '../base/ui/overlay.ts';
import { S } from './strings.ts';

export const REPO_URL = 'https://github.com/Pal-AI-Lab/Coopanion';
const SITE_URL = 'https://coo.palailab.org';

const CHINESE = LANGUAGE === 'zh' || LANGUAGE === 'zh-Hant';
/** A page of the guide on the website, in Chinese, or in English for every other language. */
const guide = (page = ''): string => `${SITE_URL}/guide/${CHINESE ? '' : 'en/'}${page}`;

export function mountAppMenu(doc: Document, button: HTMLButtonElement, signal: AbortSignal): void {
  const menu = actionMenu(doc, signal, button);
  menu.link(S.menuGuide, guide());
  menu.link(S.menuChanges, `${REPO_URL}/releases`);
  menu.link(S.menuCommunity, guide('community/'));
  menu.link(S.menuFeedback, guide('feedback/'));
  menu.divide();
  // Steam keeps the agreement its customers accept; the other builds have the licence alone
  if (APP_CHANNEL === 'steam') menu.link(S.menuAgreement, `https://store.steampowered.com/eula/${STEAM_APP_ID}_eula_0`);
  menu.link(S.menuPrivacy, guide('privacy/'));
  menu.link(S.menuLicense, `${REPO_URL}/blob/main/${CHINESE ? 'README_zh.md#许可' : 'README.md#license'}`);
  menu.divide();
  menu.action(S.menuAbout, () => about(doc, signal));
}

function about(doc: Document, signal: AbortSignal): void {
  const body = doc.createElement('div');
  body.className = 'about-app';
  const info = doc.createElement('div');
  info.className = 'about-info';
  for (const text of ['Pal AI Lab', `v${APP_VERSION}`]) {
    const line = doc.createElement('div');
    line.textContent = text;
    info.append(line);
  }
  const links = doc.createElement('div');
  links.className = 'about-links';
  for (const [text, href] of [[S.aboutSite, SITE_URL], ['GitHub', REPO_URL]] as const) {
    const a = doc.createElement('a');
    a.textContent = text;
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    links.append(a);
  }
  body.append(brandMark(doc, 'brandmark about-mark'), info, links);
  dialog({ doc, host: doc.body, signal }, { title: S.menuAbout, body });
}
