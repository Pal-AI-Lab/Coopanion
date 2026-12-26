/** The menu a button opens: a short list of things to do, walked with the arrow keys. */
import { icon, type ConsoleIconName } from './icons.ts';
import { dismissable, placeNear } from './popover.ts';

/** Makes `button` open a menu under its right end. `opening` runs before it shows, to say what can be done now. */
export function popMenu(button: HTMLButtonElement, signal: AbortSignal, opening?: () => void): {
  el: HTMLElement;
  add(name: ConsoleIconName, label: string, run: () => void): HTMLButtonElement;
  close(): void;
} {
  const doc = button.ownerDocument;
  const el = doc.createElement('div');
  el.className = 'combo-list pop-menu';
  el.setAttribute('role', 'menu');
  el.hidden = true;
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  doc.body.append(el);
  signal.addEventListener('abort', () => el.remove(), { once: true });
  const items = () => [...el.querySelectorAll<HTMLButtonElement>('button:not(:disabled):not([hidden])')];
  const close = (refocus = false): void => {
    if (el.hidden) return;
    el.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (refocus) button.focus();
  };
  button.addEventListener('click', () => {
    if (!el.hidden) { close(); return; }
    opening?.();
    el.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    placeNear(el, button, { align: 'end' });
    items()[0]?.focus();
  }, { signal });
  dismissable(doc, signal, { box: () => (el.hidden ? null : el), trigger: () => button, close: () => close() });
  el.addEventListener('focusout', (event) => {
    const next = event.relatedTarget as Node | null;
    if (next && !el.contains(next) && !button.contains(next)) close();
  }, { signal });
  el.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const list = items(), at = list.indexOf(doc.activeElement as HTMLButtonElement);
    list.at(event.key === 'ArrowDown' ? (at + 1) % list.length : Math.max(at, 0) - 1)?.focus();
    event.preventDefault();
    event.stopPropagation();
  }, { signal });
  return {
    el,
    add(name, label, run) {
      const item = doc.createElement('button'), text = doc.createElement('span');
      item.type = 'button';
      item.className = 'combo-option';
      item.setAttribute('role', 'menuitem');
      text.className = 'combo-label';
      text.textContent = label;
      item.append(icon(doc, name), text);
      item.addEventListener('click', () => { close(true); run(); }, { signal });
      el.append(item);
      return item;
    },
    close: () => close(),
  };
}
