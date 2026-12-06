/**
 * Find and replace inside one section of the prompt editor. The box floats at the section's top right and
 * stays in view while the section scrolls; it searches only that section, and each section keeps its own query.
 */
import { StateEffect, StateField, type EditorState, type Range } from '@codemirror/state';
import { BlockType, Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import { SearchQuery } from '@codemirror/search';
import { icon, type ConsoleIconName } from '../../../base/ui/icons.ts';
import { S } from './strings.ts';

/** A section's range at the time the box opened, mapped through later edits like the section itself. */
interface Find { from: number; to: number; query: SearchQuery }
export interface FindSection { key: string; from: number; to: number; editable: boolean }

const setFind = StateEffect.define<Find | null>();
const findField = StateField.define<Find | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setFind)) return e.value;
    return value && tr.docChanged ? { ...value, from: tr.changes.mapPos(value.from, -1), to: tr.changes.mapPos(value.to, 1) } : value;
  },
  provide: (field) => EditorView.decorations.compute([field, 'doc', 'selection'], (state) => highlight(state, state.field(field))),
});
export const findExtension = findField;

/** A match; `match` is the regular expression's result when the query is one. */
interface Match { from: number; to: number; match?: RegExpExecArray }

function matches(state: EditorState, find: Find | null): Match[] {
  if (!find?.query.valid) return [];
  const found: Match[] = [];
  const cursor = find.query.getCursor(state, find.from, find.to);
  for (let step = cursor.next(); !step.done; step = cursor.next()) found.push(step.value as Match);
  return found;
}

/** The replace text for one match, with `$&` and `$1`-style groups filled in for a regular expression. */
function replacement(query: SearchQuery, m: Match): string {
  if (!query.regexp || !m.match) return query.replace;
  const groups = m.match;
  return query.replace.replace(/\$([$&]|\d+)/g, (all, i: string) => {
    if (i === '&') return groups[0];
    if (i === '$') return '$';
    for (let l = i.length; l > 0; l--) {
      const n = +i.slice(0, l);
      if (n > 0 && n < groups.length) return (groups[n] ?? '') + i.slice(l);
    }
    return all;
  });
}

/** Every match in the section, and the current one (the selection) in a stronger color that shows without focus. */
function highlight(state: EditorState, find: Find | null): DecorationSet {
  const { from, to } = state.selection.main;
  return Decoration.set(matches(state, find).map((m): Range<Decoration> =>
    Decoration.mark({ class: m.from === from && m.to === to ? 'cm-searchMatch cm-searchMatch-selected' : 'cm-searchMatch' }).range(m.from, m.to)));
}

export function createFind(view: EditorView, options: { sectionAt(pos: number): FindSection | null; onSave(): void }) {
  const doc = view.dom.ownerDocument;
  const queries = new Map<string, string>();
  let section: FindSection | null = null;

  const track = doc.createElement('div');
  track.className = 'prompt-find-track';
  track.hidden = true;
  const box = doc.createElement('div');
  box.className = 'prompt-find';
  box.setAttribute('role', 'search');
  const button = (name: ConsoleIconName, label: string, run: () => void, cls = ''): HTMLButtonElement => {
    const el = doc.createElement('button');
    el.type = 'button';
    el.className = `prompt-find-button ${cls}`.trim();
    el.title = label;
    el.setAttribute('aria-label', label);
    el.append(icon(doc, name));
    el.addEventListener('click', run);
    return el;
  };
  const field = (placeholder: string): HTMLInputElement => {
    const el = doc.createElement('input');
    el.className = 'field';
    el.placeholder = placeholder;
    el.setAttribute('aria-label', placeholder);
    el.spellcheck = false;
    return el;
  };
  const findInput = field(S.findPlaceholder);
  /** Match case, whole word and regular expression; shared by every section, like the editors people know. */
  const flags = { caseSensitive: false, wholeWord: false, regexp: false };
  const toggle = (name: ConsoleIconName, label: string, key: keyof typeof flags): HTMLButtonElement => {
    const el = button(name, label, () => {
      flags[key] = !flags[key];
      el.setAttribute('aria-pressed', String(flags[key]));
      search();
      seek();
      findInput.focus();
    }, 'prompt-find-toggle');
    el.setAttribute('aria-pressed', 'false');
    return el;
  };
  const findWrap = doc.createElement('div');
  findWrap.className = 'prompt-find-input';
  findWrap.append(findInput, toggle('case-sensitive', S.findMatchCase, 'caseSensitive'), toggle('whole-word', S.findWholeWord, 'wholeWord'), toggle('regex', S.findRegexp, 'regexp'));
  const replaceInput = field(S.replacePlaceholder);
  const count = doc.createElement('span');
  count.className = 'prompt-find-count';
  count.setAttribute('aria-live', 'polite');
  const expand = button('chevron-right', S.findToggleReplace, () => setReplacing(!box.classList.contains('is-replacing')), 'prompt-find-expand');
  const findRow = doc.createElement('div');
  findRow.className = 'prompt-find-row';
  findRow.append(findWrap, count, button('arrow-up', S.findPrevious, () => step(-1)), button('arrow-down', S.findNext, () => step(1)), button('close', S.findClose, close));
  const replaceRow = doc.createElement('div');
  replaceRow.className = 'prompt-find-row prompt-find-replace';
  replaceRow.append(replaceInput, button('replace', S.replaceOne, replaceOne), button('replace-all', S.replaceAll, replaceAll));
  const rows = doc.createElement('div');
  rows.className = 'prompt-find-rows';
  rows.append(findRow, replaceRow);
  box.append(expand, rows);
  track.append(box);
  view.dom.append(track);

  findInput.addEventListener('input', () => { if (section) queries.set(section.key, findInput.value); search(); seek(); });
  replaceInput.addEventListener('input', search);
  box.addEventListener('keydown', (event) => {
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (event.key === 'Escape') close();
    else if (mod && key === 's') options.onSave();
    else if (mod && (key === 'f' || key === 'h')) { if (key === 'h') setReplacing(true); (key === 'h' ? replaceInput : findInput).select(); }
    else if (event.key === 'F3' || (mod && key === 'g')) step(event.shiftKey ? -1 : 1);
    else if (event.key === 'Enter' && event.target === findInput) step(event.shiftKey ? -1 : 1);
    else if (event.key === 'Enter' && event.target === replaceInput) { if (mod && event.altKey) replaceAll(); else replaceOne(); }
    else return;
    event.preventDefault();
    event.stopPropagation();
  });

  function setReplacing(on: boolean): void {
    on &&= !!section?.editable;
    box.classList.toggle('is-replacing', on);
    expand.setAttribute('aria-expanded', String(on));
  }
  function current(): Find | null { return view.state.field(findField); }
  function query(): SearchQuery {
    return new SearchQuery({ search: findInput.value, replace: replaceInput.value, literal: true, ...flags });
  }
  /** Applies the typed query to the section the box is in. */
  function search(): void {
    const find = current();
    if (!find) return;
    view.dispatch({ effects: setFind.of({ ...find, query: query() }) });
    showCount();
  }
  /** Selects the first match from the selection's start on, wrapping to the section's first, so the count reads "n / total" from the first key. */
  function seek(): void {
    const all = matches(view.state, current());
    if (!all.length) { showCount(); return; }
    const start = view.state.selection.main.from;
    select(all.find((m) => m.from >= start) ?? all[0]);
  }
  function showCount(): void {
    const find = current();
    const all = matches(view.state, find);
    const { from, to } = view.state.selection.main;
    const at = all.findIndex((m) => m.from === from && m.to === to);
    const none = !!findInput.value && !all.length;
    const invalid = !!findInput.value && !!find && !find.query.valid;
    // Always "n / total", the same in every language: no match reads "0 / 0" and the words go to the tooltip.
    count.textContent = findInput.value ? S.findCount(at + 1, all.length) : '';
    count.title = invalid ? S.findInvalid : none ? S.findNone : '';
    count.classList.toggle('is-none', none);
    findWrap.classList.toggle('is-none', none);
    findInput.setAttribute('aria-invalid', String(invalid));
  }
  function select(match: { from: number; to: number }): void {
    view.dispatch({ selection: { anchor: match.from, head: match.to }, scrollIntoView: true, userEvent: 'select.search' });
    showCount();
  }
  function step(dir: 1 | -1): void {
    const all = matches(view.state, current());
    if (!all.length) return;
    const { from, to } = view.state.selection.main;
    const next = dir > 0 ? all.find((m) => m.from >= to && !(m.from === from && m.to === to)) ?? all[0]
      : [...all].reverse().find((m) => m.to <= from) ?? all[all.length - 1];
    select(next);
  }
  function replaceOne(): void {
    const find = current();
    if (!find || !section?.editable) return;
    const { from, to } = view.state.selection.main;
    const hit = matches(view.state, find).find((m) => m.from === from && m.to === to);
    if (!hit) { step(1); return; }
    const insert = replacement(find.query, hit);
    view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, userEvent: 'input.replace' });
    step(1);
  }
  function replaceAll(): void {
    const find = current();
    if (!find || !section?.editable) return;
    const changes = matches(view.state, find).map((m) => ({ from: m.from, to: m.to, insert: replacement(find.query, m) }));
    if (changes.length) view.dispatch({ changes, userEvent: 'input.replace.all' });
    showCount();
  }
  function close(): void {
    if (track.hidden) return;
    track.hidden = true;
    section = null;
    view.dispatch({ effects: setFind.of(null) });
    view.focus();
  }

  return {
    /** Opens the box on the caret's section; false when the caret is in no open section. */
    open(replacing: boolean): boolean {
      const { head, from, to } = view.state.selection.main;
      const target = options.sectionAt(head);
      if (!target) return false;
      section = target;
      const selected = view.state.sliceDoc(from, to);
      if (selected && !selected.includes('\n')) queries.set(target.key, selected);
      findInput.value = queries.get(target.key) ?? '';
      box.classList.toggle('is-readonly', !target.editable);
      setReplacing(replacing);
      view.dispatch({ effects: setFind.of({ from: target.from, to: target.to, query: query() }) });
      track.hidden = false;
      this.place();
      seek();
      (replacing && target.editable && findInput.value ? replaceInput : findInput).select();
      return true;
    },
    step(dir: 1 | -1): boolean { if (track.hidden) return false; step(dir); return true; },
    close(): boolean { if (track.hidden) return false; close(); return true; },
    /** Keeps the track over the section's text, below its header line. */
    place(): void {
      const find = current();
      if (!find || track.hidden) return;
      view.requestMeasure({
        read: () => {
          const text = (pos: number) => {
            const block = view.lineBlockAt(pos);
            return Array.isArray(block.type) ? block.type.find((b) => b.type === BlockType.Text) ?? block : block;
          };
          const dom = view.dom.getBoundingClientRect();
          const offset = view.documentTop - dom.top;
          // The left edge is the text's, so a narrow editor squeezes the box instead of covering the line numbers.
          const left = view.contentDOM.getBoundingClientRect().left - dom.left;
          return { top: offset + text(find.from).top, bottom: offset + text(find.to).bottom, left };
        },
        write: ({ top, bottom, left }) => {
          track.style.left = `${left}px`;
          track.style.top = `${top}px`;
          track.style.height = `${Math.max(0, bottom - top)}px`;
        },
      });
    },
    /** Refreshes the count after an edit or a caret move. */
    refresh(): void { if (!track.hidden) showCount(); },
    /** The searched range while the box is open. */
    range(): { from: number; to: number } | null { return track.hidden ? null : current(); },
  };
}
