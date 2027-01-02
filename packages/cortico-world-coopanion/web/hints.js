/**
 * Hover hints, one script for the settings window (console/base/ui/hover-hint.ts) and the pet's pages. A plain `title`
 * would bring up the system's own tooltip; instead the hint moves to `data-tip` the first time the pointer reaches it
 * and shows a moment later in one box: under the element, or above it when there is no room below, its line breaks
 * kept. A title set again later replaces the hint the next time, or at once while it shows. A hint of more than
 * `MAX_LINES` lines is cut where a line ends, with an ellipsis. A press, a key or a scroll hides a hint at once.
 *
 * A hint has one of two forms in the same box: text alone (`title`), or a heading over an explanation (`explain`), which
 * may hold links; the pointer can then move into the box.
 *
 * The keyboard's focus shows a hint too, and so does a tap on something a tap does nothing else to. On an element,
 * `data-tip-side` (`above`, `right`) says where its hint goes, `data-tip-now` shows it without the wait, and
 * `data-tip-stay` keeps it up while the pointer rests there, `autoClose` or not.
 */
import { cssMs } from './motion-frames.js';
import { placeNear } from './place.js';
import { showHide } from './show-hide.js';

export const DELAY_MS = 450;
/** How long a hint stays up while the pointer rests on its element, with `autoClose`. */
export const SHOW_MS = 1000;
/** How long a hint takes to fade out where the stylesheet does not say. */
export const LEAVE_MS = 150;
const MAX_LINES = 10;
/** How long a hint with links waits for the pointer to cross from its element into the box. */
const CROSS_MS = 150;
/** What a tap already does something to. */
const PRESSED = 'a, button, input, select, textarea, summary, label, [role="button"]';
const LINK = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;

/** The headings and the texts with their links, by element; `data-tip` holds the plain text. */
const explained = new WeakMap();

/** The text of an explanation with its links as plain words. */
export const plainHint = (text) => text.replace(LINK, '$1');

/** Gives `el` a hint of `text` under `heading` ('' for none). `[words](https://…)` in the text becomes a link. */
export function explain(el, heading, text) {
  const plain = plainHint(text);
  el.removeAttribute('title');
  el.dataset.tip = plain;
  el.setAttribute('aria-description', plain);
  explained.set(el, { heading, text });
}

/** A button's hint from its label: the first line, its name and where it stands; the second says what a click does. */
export const tipOf = (label) => label.split('\n')[0].trim();
/** `tipOf` without the note in brackets that closes the label. */
export const tipWithoutNote = (label) => tipOf(label).replace(/\s*[（(][^（(]*[）)]$/, '');

/** What a title gave an element's name or description for a screen reader, by element; a later title replaces it. */
const told = new WeakMap();

/** Moves the element's title into `data-tip`, keeping what it told a screen reader; returns the hint. */
export function takeTitle(el) {
  const title = el.getAttribute('title');
  if (title !== null) {
    el.removeAttribute('title');
    explained.delete(el);
    const before = told.get(el), free = (name) => !el.hasAttribute(name) || (before?.name === name && before.text === el.getAttribute(name));
    if (title) {
      el.dataset.tip = title;
      // A title named an element with nothing else to name it, and described one that had.
      const name = free('aria-label') && !el.textContent?.trim() ? 'aria-label'
        : free('aria-description') && el.getAttribute('aria-label') !== title ? 'aria-description' : null;
      if (name) el.setAttribute(name, title);
      told.set(el, { name, text: title });
    } else {
      delete el.dataset.tip;
      if (before?.name === 'aria-description' && free('aria-description')) el.removeAttribute('aria-description');
    }
  }
  return el.dataset.tip ?? '';
}

/** The text of an element that an ellipsis or a line clamp cuts short; empty for any other. */
export function cutTextOf(el) {
  const style = el.ownerDocument.defaultView.getComputedStyle(el);
  if (style.textOverflow !== 'ellipsis' && (style.webkitLineClamp || 'none') === 'none') return '';
  return el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1 ? el.textContent?.trim() ?? '' : '';
}

/**
 * Puts `text` in the shown box; when it runs past `MAX_LINES` lines, as much of it as fits with an ellipsis after it.
 * Measured rather than clamped in CSS: a line clamp lets the next line show through the box's padding.
 */
function fill(box, text) {
  box.textContent = text;
  const style = box.ownerDocument.defaultView.getComputedStyle(box);
  const line = parseFloat(style.lineHeight);
  if (!line) return;
  const frame = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((sum, key) => sum + (parseFloat(style[key]) || 0), 0);
  const max = line * MAX_LINES + frame + 1;
  if (box.offsetHeight <= max) return;
  const chars = Array.from(text);
  const cut = (n) => `${chars.slice(0, n).join('').trimEnd()}…`;
  let fits = 0, over = chars.length;
  while (over - fits > 1) {
    const mid = (fits + over) >> 1;
    box.textContent = cut(mid);
    if (box.offsetHeight <= max) fits = mid; else over = mid;
  }
  box.textContent = cut(fits);
}

/** Puts a heading over an explanation in the box. */
function fillExplained(box, { heading, text }) {
  const doc = box.ownerDocument, body = doc.createElement('span');
  let last = 0;
  for (const match of text.matchAll(LINK)) {
    const link = doc.createElement('a');
    link.textContent = match[1]; link.href = match[2]; link.target = '_blank'; link.rel = 'noopener noreferrer';
    body.append(text.slice(last, match.index), link);
    last = match.index + match[0].length;
  }
  body.append(text.slice(last));
  box.replaceChildren(body);
  if (heading) { const top = doc.createElement('b'); top.textContent = heading; box.prepend(top); }
}

/**
 * @param {Document} doc
 * @param {object} [opts]
 * @param {boolean} [opts.autoClose] The hint closes on its own after SHOW_MS and does not come back until the pointer
 *   has left the element (the desktop pet's own window, where the hints name its hover buttons).
 * @param {boolean} [opts.cutText] Text an ellipsis or a line clamp cuts short, with no title over it, is shown whole.
 * @param {string} [opts.className] The box's classes. @param {string | null} [opts.hiddenClass] Hides the box by a class.
 * @param {string} [opts.outVar] The stylesheet's length of the fade out.
 * @param {(target: Element) => { el: HTMLElement, text: string, over?: Element, side?: string, now?: boolean } | null | undefined} [opts.pick]
 *   A page's own rule for some elements: a hint (`over` is the element the pointer may move about in), null for
 *   none, undefined to leave it to the rules above.
 * @param {(el: Element) => { left: number, right: number } | undefined} [opts.within] The edges a hint of `el` stays between; the window's by default.
 * @param {(el: Element, event: WheelEvent) => void} [opts.wheel] The wheel over a box with links, which hides it: scrolls what `el` is in.
 * @param {AbortSignal} [opts.signal]
 */
export function mountHints(doc, { autoClose = false, cutText = false, className = 'hint', hiddenClass = null, outVar = '--hint-out', pick, within, wheel, signal } = {}) {
  const win = doc.defaultView;
  const box = doc.createElement('div');
  box.className = className;
  if (hiddenClass) box.classList.add(hiddenClass); else box.hidden = true;
  box.setAttribute('aria-hidden', 'true');
  doc.body.append(box);
  let current = null, timer = 0, crossing = 0, pressing = false;
  const shown = showHide(box, { hiddenClass });
  /** Fades the hint out; `current` is kept, so a hint closed on its own does not come back while the pointer stays. */
  const fade = () => {
    if (shown.hidden || shown.leaving) return;
    shown.hide(cssMs(box, outVar, LEAVE_MS));
  };
  const watch = win.MutationObserver ? new win.MutationObserver(() => {
    if (!current || shown.hidden) return;
    const text = takeTitle(current.el);
    if (!text || text === current.text) return;
    current.text = text;
    draw(current);
  }) : null;
  // a title changed later is told at once, not when the pointer comes again
  const retold = win.MutationObserver ? new win.MutationObserver((changes) => {
    for (const { target } of changes) if (told.has(target)) takeTitle(target);
  }) : null;
  retold?.observe(doc.documentElement, { attributes: true, attributeFilter: ['title'], subtree: true });
  const hide = (soft) => { win.clearTimeout(timer); win.clearTimeout(crossing); current = null; watch?.disconnect(); if (soft) fade(); else shown.hideNow(); };
  const linked = () => !shown.hidden && !shown.leaving && !!box.querySelector('a');
  /** The pointer left the element: a box with links stays long enough to be reached. */
  const leave = () => {
    if (!linked()) { hide(true); return; }
    win.clearTimeout(crossing);
    crossing = win.setTimeout(() => hide(true), CROSS_MS);
  };
  const draw = ({ el, text, side }) => {
    const told = el.dataset.tip === text ? explained.get(el) : undefined;
    if (told) fillExplained(box, told); else fill(box, text);
    box.classList.toggle('has-links', !!box.querySelector('a'));
    placeNear(box, el, { side: side ?? el.dataset.tipSide ?? 'below', align: 'center', within: within?.(el) });
  };
  const show = (hint) => {
    // an element hidden or fading out since the pointer reached it has no place to show a hint beside
    if (!hint.el.isConnected || hint.el.closest('[hidden], .leaving')) return;
    // nor over the menu that the element opened
    if (hint.el.matches('[aria-haspopup="menu"][aria-expanded="true"]')) return;
    shown.show();
    draw(hint);
    if (hint.el.dataset.tip === hint.text) watch?.observe(hint.el, { attributes: true, attributeFilter: ['title', 'data-tip'] });
    // `current` stays the element, so moving within it does not bring the hint back
    if (autoClose && !hint.el.hasAttribute('data-tip-stay')) timer = win.setTimeout(fade, SHOW_MS);
  };
  const find = (target) => {
    const own = pick?.(target);
    if (own !== undefined) return own;
    const titled = target.closest?.('[title], [data-tip]'), text = titled ? takeTitle(titled) : '';
    const cut = text || !cutText || titled?.dataset.tip === '' ? '' : cutTextOf(target), el = cut ? target : titled;
    return el ? { el, text: text || cut, now: el.hasAttribute('data-tip-now') } : null;
  };
  const enter = (hint) => {
    if (hint?.el === current?.el) { win.clearTimeout(crossing); return; }
    if (!hint?.text && current && linked()) { leave(); return; }
    hide(true);
    if (!hint?.text) return;
    current = hint;
    if (hint.now) show(hint); else timer = win.setTimeout(() => show(hint), DELAY_MS);
  };
  doc.addEventListener('pointerover', (e) => { if (box.contains(e.target)) win.clearTimeout(crossing); else enter(find(e.target)); }, { signal });
  doc.addEventListener('pointerout', (e) => { if (current && !(current.over ?? current.el).contains(e.relatedTarget)) leave(); }, { signal });
  doc.addEventListener('focusin', (e) => {
    if (pressing || !e.target.closest) return;
    const hint = find(e.target);
    if (hint?.now || (hint?.el === e.target && e.target.matches(':focus-visible'))) enter({ ...hint, focus: true });
  }, { signal });
  doc.addEventListener('focusout', () => { if (current?.focus) hide(true); }, { signal });
  doc.addEventListener('click', (e) => {
    if (e.pointerType !== 'touch' || !e.target.closest || box.contains(e.target) || e.target.closest(PRESSED)) return;
    const hint = find(e.target);
    if (hint?.text) enter({ ...hint, now: true });
  }, { signal });
  // the page changed and took the element away: no pointerout comes from it
  win.addEventListener('hashchange', () => hide(false), { signal });
  for (const type of ['keydown', 'scroll']) doc.addEventListener(type, () => hide(false), { capture: true, passive: true, signal });
  doc.addEventListener('pointerdown', (e) => { if (!box.contains(e.target)) hide(false); }, { capture: true, passive: true, signal });
  doc.addEventListener('wheel', (e) => {
    const el = box.contains(e.target) ? current?.el : null;
    hide(false);
    if (el) wheel?.(el, e);
  }, { capture: true, passive: !wheel, signal });
  doc.addEventListener('pointerdown', () => { pressing = true; }, { capture: true, signal });
  for (const type of ['pointerup', 'pointercancel']) doc.addEventListener(type, () => { pressing = false; }, { capture: true, signal });
  win.addEventListener('blur', () => hide(false), { signal });
  signal?.addEventListener('abort', () => { hide(false); retold?.disconnect(); box.remove(); }, { once: true });
}
