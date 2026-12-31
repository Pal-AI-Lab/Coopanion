/** The row a setting has on the settings window's pages and in its panels, and its on/off switch. */
import './setting-row.css';

export function settingRow(doc: Document, name: string, ...content: Node[]): { row: HTMLElement; label: HTMLElement; control: HTMLElement } {
  const el = (cls: string) => { const d = doc.createElement('div'); d.className = cls; return d; };
  const row = el('setting-row'), label = el('setting-label'), control = el('setting-control');
  label.textContent = name;
  control.append(...content);
  row.append(label, control);
  return { row, label, control };
}

/** Draws a checkbox as an on/off switch, and names it one. */
export function asSwitch(input: HTMLInputElement): HTMLInputElement {
  input.classList.add('switch');
  input.setAttribute('role', 'switch');
  return input;
}
