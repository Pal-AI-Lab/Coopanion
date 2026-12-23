/**
 * The voice panel's rows, laid out as the settings window's 习惯 page: the setting's name in the left
 * column, the controls on one line to its right, notes in small text under them. A row without a name
 * only refines the row above it. A note is plain when it says what the setting does, `warn` when the
 * setting cannot take effect now, `bad` when something failed. Words that come and go with a click
 * (a state's consequence, a failure) are a side note beside the controls, so the row keeps its height.
 * Styles in style.css (`.pet-row`).
 */
import type { WebUiPanelContext } from 'cortico/web/shared/client-panel.ts';

type Ui = WebUiPanelContext['ui'];
export type Tone = 'on' | 'off' | 'busy' | 'bad';
/** `clip`: one line, cut with an ellipsis, whole on hover (a path) */
export type Note = string | { text: string; tone?: 'warn' | 'bad'; clip?: boolean };

export interface SettingRow {
  row: HTMLElement;
  /** Puts controls on the row's one line, which wraps on a narrow page; a field or a switch without words of its own is named after the row. */
  add(...els: HTMLElement[]): void;
  /** The notes under the controls, in order; empty ones are left out */
  note(...notes: Note[]): void;
}

export function settingRow(ui: Ui, name: string): SettingRow {
  const row = ui.h('div', 'pet-row');
  const control = ui.h('div', 'pet-control');
  const line = ui.h('div', 'pet-line');
  const notes = ui.h('div', 'pet-notes');
  control.append(line, notes);
  row.append(ui.h('div', 'pet-label', name), control);
  return {
    row,
    add(...els) {
      line.append(...els);
      for (const el of els) {
        const field = el.matches('input, select') ? el : el.matches('label') && !el.textContent ? el.querySelector('input') : null;
        if (name && field) field.setAttribute('aria-label', name);
      }
    },
    note(...list) {
      const shown = list.map((n) => (typeof n === 'string' ? { text: n } : n)).filter((n) => n.text);
      const key = JSON.stringify(shown);
      if (notes.dataset.shown === key) return;
      notes.dataset.shown = key;
      notes.replaceChildren(...shown.map((n) => {
        const p = ui.h('p', ['pet-note', n.tone, n.clip && 'clip'].filter(Boolean).join(' '), n.text);
        if (n.clip) p.title = n.text;
        return p;
      }));
    },
  };
}

/** The console's `.navdot` color for a state. */
export const dotClass = (tone: Tone) => `navdot ${tone === 'on' ? 'ok' : tone === 'bad' ? 'bad' : tone === 'busy' ? 'warn' : ''}`;

/** A state in words with its colored dot. */
export function stateTag(ui: Ui) {
  const el = ui.h('span', 'pet-state');
  const dot = ui.h('span', 'navdot');
  const text = ui.h('span');
  el.append(dot, text);
  return {
    el,
    set(words: string, tone: Tone) {
      text.textContent = words;
      el.hidden = !words;
      dot.className = dotClass(tone);
    },
  };
}

/** An on/off switch, with the words of what it turns on beside it when given. */
export function switchInput(ui: Ui, change: (on: boolean) => void, words = '') {
  const el = ui.h('label', 'pet-check');
  const input = ui.h('input', 'pet-switch');
  input.type = 'checkbox';
  input.setAttribute('role', 'switch');
  input.addEventListener('change', () => change(input.checked));
  el.append(input);
  if (words) el.append(ui.h('span', null, words));
  return { el, input };
}

/** Words beside the controls; empty hides them. */
export function sideNote(ui: Ui) {
  const el = ui.h('span', 'pet-side');
  el.hidden = true;
  return {
    el,
    set(note: Note) {
      const n = typeof note === 'string' ? { text: note } : note;
      el.textContent = n.text;
      el.hidden = !n.text;
      el.className = ['pet-side', n.tone].filter(Boolean).join(' ');
    },
  };
}
