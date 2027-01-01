/**
 * The pet and voice panels' rows, laid out as the settings window's 习惯 page: the setting's name and its notes at the
 * left edge, the controls on one line at the right edge. A note is plain when it says what the setting does, `warn`
 * when the setting cannot take effect now, `bad` when something failed. Words that come and go with a click (a state's
 * consequence, where a program or a model is) are a side note under the name, one line that is cut and shown whole on
 * hover. A failure is a few words; why it failed is their hint (`explain`). Styles in style.css and
 * shared/ui/setting-row.css.
 */
import type { WebUiPanelContext } from 'cortico/web/shared/client-panel.ts';
import { asSwitch, optionRow } from '../../../../shared/ui/setting-row.ts';
import { easeHeight } from '../../web/fold.js';

type Ui = WebUiPanelContext['ui'];
export type Tone = 'on' | 'off' | 'busy' | 'bad';
export type Note = string | { text: string; tone?: 'warn' | 'bad' };

export interface SettingRow {
  row: HTMLElement;
  /** Puts controls on the row's one line, which wraps on a narrow page; a field or a switch is named after the row, and the name turns the switch. */
  add(...els: HTMLElement[]): void;
  /** Puts a side note under the name, before the notes. */
  side(el: HTMLElement): void;
  /** The notes under the name, in order; empty ones are left out */
  note(...notes: Note[]): void;
}

let switches = 0;

export function settingRow(ui: Ui, name: string): SettingRow {
  const line = ui.h('div', 'pet-line');
  const notes = ui.h('div', 'pet-notes');
  const { row, name: label, notes: text } = optionRow(line.ownerDocument, name, [line], [notes]);
  return {
    row,
    add(...els) {
      line.append(...els);
      for (const el of els) {
        if (el.matches('input, select')) el.setAttribute('aria-label', name);
        const box = el.matches('label') ? el.querySelector('input') : null;
        if (!box) continue;
        label.htmlFor = box.id = `panel-switch-${++switches}`;
        row.classList.add('is-switch');
      }
    },
    side(el) { text.prepend(el); },
    note(...list) {
      const shown = list.map((n) => (typeof n === 'string' ? { text: n } : n)).filter((n) => n.text);
      const key = JSON.stringify(shown);
      if (notes.dataset.shown === key) return;
      const was = notes.dataset.shown === undefined || !notes.getClientRects().length ? undefined : notes.offsetHeight;
      notes.dataset.shown = key;
      notes.replaceChildren(...shown.map((n) => ui.h('p', ['pet-note', n.tone].filter(Boolean).join(' '), n.text)));
      if (was !== undefined) easeHeight(notes, was);
    },
  };
}

/** The console's `.navdot` color for a state. */
const dotClass = (tone: Tone) => `navdot ${tone === 'busy' ? 'warn' : tone === 'off' ? '' : tone}`;

/** Gives `el` the reason of the failure it names as its hint, on hover, on the keyboard's focus and on a tap; an empty `why` takes it away. */
function explain(el: HTMLElement, why: string): void {
  if ((el.dataset.why ?? '') === why) return;
  if (why) {
    el.dataset.why = el.title = why;
    el.dataset.tipNow = '';
    el.tabIndex = 0;
    // the hint comes with the focus: a tap on it while it has the focus gives the focus again
    el.onpointerdown = () => el.blur();
    el.setAttribute('aria-description', why);
  } else {
    el.title = '';
    el.onpointerdown = null;
    for (const name of ['data-why', 'data-tip-now', 'tabindex', 'aria-description']) el.removeAttribute(name);
  }
}

/** A state in words with its colored dot. `why`: the reason of a failure. */
export function stateTag(ui: Ui) {
  const el = ui.h('span', 'pet-state');
  const dot = ui.h('span', 'navdot');
  const text = ui.h('span');
  el.append(dot, text);
  return {
    el,
    set(words: string, tone: Tone, why = '') {
      text.textContent = words;
      el.hidden = !words;
      explain(el, why);
      dot.className = dotClass(tone);
    },
  };
}

/** An on/off switch; the row's name says what it turns on. */
export function switchInput(ui: Ui, change: (on: boolean) => void) {
  const el = ui.h('label', 'pet-check');
  const input = ui.h('input');
  input.type = 'checkbox';
  asSwitch(input);
  input.addEventListener('change', () => change(input.checked));
  el.append(input);
  return { el, input };
}

/** One line under the row's name; empty hides it. `why`: the reason of a failure. */
export function sideNote(ui: Ui) {
  const el = ui.h('p', 'pet-side');
  el.hidden = true;
  // cut short, it is read whole on hover; at `pointerover`, before the page's hints read the title
  const whole = () => { if (!el.dataset.why) el.title = el.scrollWidth > el.clientWidth ? el.textContent ?? '' : ''; };
  el.addEventListener('pointerover', whole);
  return {
    el,
    set(note: Note, why = '') {
      const n = typeof note === 'string' ? { text: note } : note;
      const changed = el.textContent !== n.text;
      if (changed) el.textContent = n.text;
      el.hidden = !n.text;
      el.className = ['pet-side', n.tone].filter(Boolean).join(' ');
      explain(el, why);
      if (changed && el.matches(':hover')) whole();
    },
  };
}
