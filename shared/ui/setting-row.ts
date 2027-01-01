/** The row a setting has on the settings window's pages and in its panels, and its on/off switch. */
import './setting-row.css';

/** Draws a checkbox as an on/off switch, and names it one. */
export function asSwitch(input: HTMLInputElement): HTMLInputElement {
  input.classList.add('switch');
  input.setAttribute('role', 'switch');
  return input;
}

export interface OptionRow { row: HTMLElement; name: HTMLLabelElement; notes: HTMLElement; control: HTMLElement }

/**
 * A setting with its name and notes at the left edge and what sets it at the right edge. With `wide`, for a control that
 * needs the whole line, the control stands under them.
 */
export function optionRow(doc: Document, name: string, control: readonly Node[], notes: readonly Node[] = [], wide = false): OptionRow {
  const el = (cls: string) => { const d = doc.createElement('div'); d.className = cls; return d; };
  const row = el(wide ? 'option-row is-wide' : 'option-row'), text = el('option-text'), notesEl = el('option-notes'), controlEl = el('option-control');
  const nameEl = doc.createElement('label');
  nameEl.className = 'option-name';
  nameEl.textContent = name;
  notesEl.append(...notes);
  controlEl.append(...control);
  text.append(nameEl, notesEl);
  row.append(text, controlEl);
  return { row, name: nameEl, notes: notesEl, control: controlEl };
}
