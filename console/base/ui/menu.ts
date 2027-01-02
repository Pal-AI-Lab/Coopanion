/** The menu a button opens: a list of actions and of links that open in the browser. */
import { h } from './dom.ts';
import { icon, type ConsoleIconName } from './icons.ts';
import { dismissable, placeNear } from './popover.ts';

export interface ActionMenu {
  /** The list itself, in `body` and hidden while closed. */
  el: HTMLElement;
  action(label: string, run: () => void, mark?: ConsoleIconName): HTMLButtonElement;
  link(label: string, href: string): HTMLAnchorElement;
  /** A line between two groups. */
  divide(): void;
  close(): void;
}

/** `onOpen` runs before the menu shows, to say which entries can be used now. */
export function actionMenu(doc: Document, signal: AbortSignal, button: HTMLButtonElement, opts: { align?: 'start' | 'end'; onOpen?(): void } = {}): ActionMenu {
  const el = h(doc, 'div', 'combo-list action-menu');
  el.setAttribute('role', 'menu');
  el.hidden = true;
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  const entries = (): HTMLElement[] => [...el.querySelectorAll<HTMLElement>('[role=menuitem]:not(:disabled):not([hidden])')];
  const close = (refocus = false): void => {
    if (el.hidden) return;
    el.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (refocus) button.focus();
  };
  const open = (): void => {
    opts.onOpen?.();
    el.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    placeNear(el, button, { align: opts.align ?? 'start' });
    entries()[0]?.focus();
  };
  button.addEventListener('click', () => { if (el.hidden) open(); else close(); }, { signal });
  dismissable(doc, signal, { box: () => (el.hidden ? null : el), trigger: () => button, close: () => close() });
  el.addEventListener('focusout', (event) => {
    const next = event.relatedTarget as Node | null;
    if (next && !el.contains(next) && !button.contains(next)) close();
  }, { signal });
  el.addEventListener('keydown', (event) => {
    const items = entries(), at = items.indexOf(doc.activeElement as HTMLElement);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') items[(at + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
    // a link takes Enter by itself, a menu entry takes Space too
    else if (event.key === ' ' && items[at]?.tagName === 'A') items[at]!.click();
    else return;
    event.preventDefault();
    event.stopPropagation();
  }, { signal });
  doc.body.append(el);
  signal.addEventListener('abort', () => el.remove(), { once: true });

  const add = (item: HTMLElement, label: string): void => {
    item.setAttribute('role', 'menuitem');
    item.append(h(doc, 'span', 'combo-label', label));
    el.append(item);
  };
  return {
    el,
    action(label, run, mark) {
      const item = h(doc, 'button', 'combo-option');
      item.type = 'button';
      if (mark) item.append(icon(doc, mark));
      item.addEventListener('click', () => { close(true); run(); }, { signal });
      add(item, label);
      return item;
    },
    link(label, href) {
      const item = h(doc, 'a', 'combo-option');
      item.href = href;
      item.target = '_blank';
      item.rel = 'noopener noreferrer';
      item.addEventListener('click', () => close(true), { signal });
      add(item, label);
      item.append(icon(doc, 'external'));
      return item;
    },
    divide() {
      const line = h(doc, 'div', 'action-menu-line');
      line.setAttribute('role', 'separator');
      el.append(line);
    },
    close: () => close(),
  };
}
