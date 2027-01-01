/** The title bar's menu: the app's documents, where to get help, and 「关于 Coopanion」. */
import { APP_CHANNEL, APP_VERSION, STEAM_APP_ID } from '../app-version.ts';
import { LANGUAGE } from '../base/language.ts';
import { brandMark } from '../base/ui/icons.ts';
import { actionMenu } from '../base/ui/menu.ts';
import { dialog } from '../base/ui/overlay.ts';
import { S } from './strings.ts';

export const REPO_URL = 'https://github.com/Pal-AI-Lab/Coopanion';
const SITE_URL = 'https://coo.palailab.org';

/** The README in the window's language (Chinese, or English for every other one) at the heading named in both. */
function readme(zh = '', en = ''): string {
  return LANGUAGE === 'zh' || LANGUAGE === 'zh-Hant' ? `${REPO_URL}/blob/main/README_zh.md${zh}` : `${REPO_URL}/blob/main/README.md${en}`;
}

export function mountAppMenu(doc: Document, button: HTMLButtonElement, signal: AbortSignal): void {
  const menu = actionMenu(doc, signal, button);
  menu.link(S.menuGuide, readme());
  menu.link(S.menuChanges, `${REPO_URL}/releases`);
  menu.link(S.menuCommunity, readme('#社区', '#community'));
  menu.link(S.menuFeedback, `${REPO_URL}/issues`);
  menu.divide();
  // Steam keeps the agreement its customers accept; the other builds have the licence alone
  if (APP_CHANNEL === 'steam') menu.link(S.menuAgreement, `https://store.steampowered.com/eula/${STEAM_APP_ID}_eula_0`);
  menu.link(S.menuPrivacy, readme('#费用与隐私', '#cost-and-privacy'));
  menu.link(S.menuLicense, readme('#许可', '#license'));
  menu.divide();
  menu.action(S.menuAbout, () => about(doc, signal));
}

function about(doc: Document, signal: AbortSignal): void {
  const body = doc.createElement('div');
  body.className = 'about-app';
  const version = doc.createElement('div');
  version.className = 'about-version';
  version.textContent = `v${APP_VERSION}`;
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
  body.append(brandMark(doc, 'brandmark about-mark'), version, links);
  dialog({ doc, host: doc.body, signal }, { title: S.menuAbout, body });
}
