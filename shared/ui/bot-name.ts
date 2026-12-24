/**
 * The bot's name (`displayName` in Core's config) in the settings window and its panels. UI text is written with
 * `Coo`; `named` shows it with the name in use. The name is kept in localStorage, so a page has it before Core answers.
 */
export const DEFAULT_NAME = 'Coo';

const STORAGE_KEY = 'companion.bot-name';
const SAVED = 'companion-name-saved';

export function botName(): string {
  try { return localStorage.getItem(STORAGE_KEY) || DEFAULT_NAME; } catch { return DEFAULT_NAME; }
}

/** Keeps the name Core reported. */
export function rememberName(name: string): void {
  try { localStorage.setItem(STORAGE_KEY, name); } catch { /* no storage: text keeps the default name */ }
}

/** The name was changed: the rail and the page showing it follow. */
export function announceName(name: string): void {
  rememberName(name);
  window.dispatchEvent(new CustomEvent<string>(SAVED, { detail: name }));
}

export function onNameSaved(cb: (name: string) => void, signal: AbortSignal): void {
  window.addEventListener(SAVED, (e) => cb((e as CustomEvent<string>).detail), { signal });
}

/** `Coo` as a word of its own; German writes the genitive `Coos`. */
const WORD = /\bCoo(?=s?\b)/g;
const HELD = '\uE000';

/** `text` with the name in use. */
export function withName(text: string): string {
  const name = botName();
  return name === DEFAULT_NAME ? text : text.replace(WORD, () => name);
}

/** A table of UI text read with the name in use, apart from the keys in `keep`; what a caller passes into a text stays as it is. */
export function named<T extends object>(table: T, keep: ReadonlyArray<keyof T> = []): T {
  return new Proxy(table, {
    get(target, key, receiver) {
      const value: unknown = Reflect.get(target, key, receiver);
      if ((keep as readonly unknown[]).includes(key)) return value;
      if (typeof value === 'string') return withName(value);
      if (typeof value === 'function' && Object.hasOwn(target, key)) {
        return (...args: unknown[]) => {
          const out: unknown = value(...args.map((arg) => (typeof arg === 'string' ? arg.replace(WORD, HELD) : arg)));
          return typeof out === 'string' ? withName(out).replaceAll(HELD, DEFAULT_NAME) : out;
        };
      }
      return typeof value === 'object' && value !== null ? named(value) : value;
    },
  });
}

/** Writes `to` for the name `from` in what `root` already shows: its text, hover names and labels. */
export function renameShown(root: Element, from: string, to: string): void {
  if (!from || from === to) return;
  const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const word = /^[\w ]+$/.test(from) ? new RegExp(`\\b${escaped}(?=s?\\b)`, 'g') : new RegExp(escaped, 'g');
  const walker = root.ownerDocument.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (node.data.includes(from)) node.data = node.data.replace(word, () => to);
  }
  for (const el of root.querySelectorAll('[title], [aria-label]')) {
    for (const attr of ['title', 'aria-label']) {
      const text = el.getAttribute(attr);
      if (text?.includes(from)) el.setAttribute(attr, text.replace(word, () => to));
    }
  }
}
