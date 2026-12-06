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

function matches(state: EditorState, find: Find | null): Array<{ from: number; to: number }> {
  if (!find?.query.valid) return [];
  const found: Array<{ from: number; to: number }> = [];
  const cursor = find.query.getCursor(state, find.from, find.to);
  for (let step = cursor.next(); !step.done; step = cursor.next()) found.push(step.value);
  return found;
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
  const replaceInput = field(S.replacePlaceholder);
  const count = doc.createElement('span');
  count.className = 'prompt-find-count';
  count.setAttribute('aria-live', 'polite');
  const expand = button('chevron-right', S.findToggleReplace, () => setReplacing(!box.classList.contains('is-replacing')), 'prompt-find-expand');
  const findRow = doc.createElement('div');
  findRow.className = 'prompt-find-row';
  findRow.append(findInput, count, button('arrow-up', S.findPrevious, () => step(-1)), button('arrow-down', S.findNext, () => step(1)), button('close', S.findClose, close));
  const replaceRow = doc.createElement('div');
  replaceRow.className = 'prompt-find-row prompt-find-replace';
  replaceRow.append(replaceInput, button('replace', S.replaceOne, replaceOne), button('replace-all', S.replaceAll, replaceAll));
  const rows = doc.createElement('div');
  rows.className = 'prompt-find-rows';
  rows.append(findRow, replaceRow);
  box.append(expand, rows);
  track.append(box);
  view.dom.append(track);

  findInput.addEventListener('input', () => { if (section) queries.set(section.key, findInput.value); search(); });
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
  /** Applies the typed query to the section the box is in. */
  function search(): void {
    const find = current();
    if (!find) return;
    view.dispatch({ effects: setFind.of({ ...find, query: new SearchQuery({ search: findInput.value, replace: replaceInput.value, literal: true }) }) });
    showCount();
  }
  function showCount(): void {
    const all = matches(view.state, current());
    const { from, to } = view.state.selection.main;
    const at = all.findIndex((m) => m.from === from && m.to === to);
    count.textContent = !findInput.value ? '' : all.length ? S.findCount(at + 1, all.length) : S.findNone;
    count.classList.toggle('is-none', !!findInput.value && !all.length);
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
    const insert = find.query.replace;
    view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, userEvent: 'input.replace' });
    step(1);
  }
  function replaceAll(): void {
    const find = current();
    if (!find || !section?.editable) return;
    const changes = matches(view.state, find).map((m) => ({ from: m.from, to: m.to, insert: find.query.replace }));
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
      view.dispatch({ effects: setFind.of({ from: target.from, to: target.to, query: new SearchQuery({ search: findInput.value, replace: replaceInput.value, literal: true }) }) });
      track.hidden = false;
      this.place();
      showCount();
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
          const offset = view.documentTop - view.dom.getBoundingClientRect().top;
          return { top: offset + text(find.from).top, bottom: offset + text(find.to).bottom };
        },
        write: ({ top, bottom }) => {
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
