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

/** Texts of the tables with the name in them, as they were last shown: what each says for `Coo`. */
const shown = new Map<string, string>();
/** `raw` with the name in use, kept for a change of the name; words of a caller are held back from it. */
function show(raw: string): string {
  const text = withName(raw).replaceAll(HELD, DEFAULT_NAME);
  if (raw.search(WORD) >= 0) shown.set(text, raw);
  return text;
}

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
      if (typeof value === 'string') return show(value);
      if (typeof value === 'function' && Object.hasOwn(target, key)) {
        return (...args: unknown[]) => {
          const out: unknown = value(...args.map((arg) => (typeof arg === 'string' ? arg.replace(WORD, HELD) : arg)));
          return typeof out === 'string' ? show(out) : out;
        };
      }
      return typeof value === 'object' && value !== null ? named(value) : value;
    },
  });
}

/** Writes the name in use into what `root` shows from the tables: its text, hover names and labels. Other words that look like the old name stay. */
export function renameShown(root: Element): void {
  const texts = [...shown].map(([was, raw]) => ({ was, now: withName(raw).replaceAll(HELD, DEFAULT_NAME), raw }))
    .filter(({ was, now }) => was !== now).sort((a, b) => b.was.length - a.was.length);
  if (!texts.length) return;
  const renamed = (text: string): string => {
    const found = texts.find(({ was }) => text.includes(was));
    return found ? text.split(found.was).map(renamed).join(found.now) : text;
  };
  const walker = root.ownerDocument.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  while (walker.nextNode()) {
    const node = walker.currentNode as Text, text = renamed(node.data);
    if (text !== node.data) node.data = text;
  }
  for (const attr of ['title', 'aria-label', 'data-tip', 'placeholder']) {
    for (const el of root.querySelectorAll(`[${attr}]`)) {
      const was = el.getAttribute(attr)!, text = renamed(was);
      if (text !== was) el.setAttribute(attr, text);
    }
  }
  for (const { was, now, raw } of texts) { shown.delete(was); shown.set(now, raw); }
}
