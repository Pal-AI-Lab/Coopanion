/** The connection to Steam on this page: what stands in for the Workshop without one, and the account at the tabs' right end. */
import { errText } from '../../../../shared/ui/errors.ts';
import { popMenu } from '../../../base/ui/menu.ts';
import { nothing, type Kit } from './parts.ts';
import { S } from './strings.ts';

/** What is missing, or why that cannot be told, and the button for it: it leads to where that is done, and has the app connect as soon as it is. */
export function gate(kit: Kit): HTMLElement {
  const { ui, shop, problem } = kit, box = ui.h('div', 'ws-gate');
  let shown = '';
  shop.follow(box, () => {
    const state = shop.account?.state ?? 'connected', link = shop.account?.link, now = shop.trouble || state;
    if (now === shown) return;
    shown = now;
    if (state === 'connected') { box.replaceChildren(...shop.trouble ? [nothing(kit, shop.trouble)] : []); return; }
    const { line, note, action } = S.connecting[state];
    const go = ui.button(action, {
      variant: 'primary',
      onClick: () => {
        if (link) box.ownerDocument.defaultView!.open(link, '_blank', 'noopener');
        go.disabled = true;
        shop.act('connect').catch((err) => problem(go, errText(err))).finally(() => { go.disabled = false; });
      },
    });
    box.replaceChildren(nothing(kit, line, ui.h('p', 'extension-empty-note', note), go));
  });
  return box;
}

/** The account's picture and name, whose menu opens its page on Steam and ends the connection. */
export function accountButton(kit: Kit): HTMLButtonElement {
  const { ui, signal, shop, problem } = kit;
  const button = ui.h('button', 'ws-account'), face = ui.h('span', 'ws-account-face'), name = ui.h('span', 'ws-account-name');
  button.type = 'button';
  face.setAttribute('aria-hidden', 'true');
  button.append(face, name);
  const menu = popMenu(button, signal, () => {
    leave.hidden = !shop.account?.optional;
    // an upload goes through the connection
    leave.disabled = shop.status.publishing?.state === 'uploading';
    leave.title = leave.disabled ? S.stillUploading : '';
  });
  menu.add('external', S.profile, () => { const url = shop.account?.person?.url; if (url) button.ownerDocument.defaultView!.open(url, '_blank', 'noopener'); });
  const leave = menu.add('close', S.disconnect, () => { shop.act('disconnect').catch((err) => problem(button, errText(err))); });
  let shown = '';
  shop.follow(button, () => {
    const person = shop.account?.person, now = JSON.stringify(person ?? null);
    if (!person) menu.close();
    if (now === shown) return;
    shown = now;
    name.textContent = person?.name ?? '';
    button.title = person ? S.connectedAs(person.name) : '';
    button.setAttribute('aria-label', button.title);
    if (person?.picture) {
      const picture = ui.h('img');
      picture.alt = '';
      picture.src = person.picture;
      face.replaceChildren(picture);
    } else face.textContent = [...person?.name ?? ''][0]?.toUpperCase() ?? '';
  });
  return button;
}
