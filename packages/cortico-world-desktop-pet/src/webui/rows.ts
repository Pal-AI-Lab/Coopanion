/**
 * The voice panel's rows, laid out as the settings window's 习惯 page: the setting's name in the left
 * column, the controls on one line to its right, what it means or why it fails in small text under
 * them. A row without a name only refines the row above it. Styles in style.css (`.pet-row`).
 */
import type { WebUiPanelContext } from 'cortico/web/shared/client-panel.ts';

type Ui = WebUiPanelContext['ui'];
export type Tone = 'on' | 'off' | 'busy' | 'bad';

export interface SettingRow {
  row: HTMLElement;
  /** Puts controls on the row's one line, which wraps on a narrow page; a field or a switch without words of its own is named after the row. */
  add(...els: HTMLElement[]): void;
  /** The text under the controls; empty hides it */
  note(text: string, bad?: boolean): void;
}

export function settingRow(ui: Ui, name: string): SettingRow {
  const row = ui.h('div', 'pet-row');
  const control = ui.h('div', 'pet-control');
  const line = ui.h('div', 'pet-line');
  const note = ui.h('p', 'pet-note');
  note.hidden = true;
  control.append(line, note);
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
    note(text, bad = false) {
      note.textContent = text;
      note.hidden = !text;
      note.classList.toggle('bad', bad);
    },
  };
}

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
      dot.className = `navdot ${tone === 'on' ? 'ok' : tone === 'bad' ? 'bad' : tone === 'busy' ? 'warn' : ''}`;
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
