/** How long a bubble stays: 自动, saved as 0, or 固定 with its seconds beside it; 固定 starts from the seconds shown last. */
import type { WebUi } from 'cortico/web/shared/client-panel.ts';
import { S } from './strings.ts';

/** The longest fixed hold in seconds, as BUBBLE_HOLD_MAX in the World's config.ts; 固定 first shows HOLD_START, about the automatic hold of a 50-character line at bubble speed 1 (1.6 + 50 × .07). */
const BUBBLE_HOLD_MAX = 60, HOLD_START = 5;

export function holdPicker(ui: WebUi, label: string, signal: AbortSignal, onChange: (seconds: number, control: HTMLElement) => void) {
  const num = ui.input({ type: 'number' });
  num.min = '1'; num.max = String(BUBBLE_HOLD_MAX); num.step = '1'; num.value = String(HOLD_START);
  num.setAttribute('aria-label', label);
  const numBox = ui.h('div', 'companion-rangebox');
  numBox.append(num, ui.h('span', 'companion-rangeval', S.secondsUnit));
  numBox.hidden = true;
  const mode = ui.select({
    options: [{ value: 'auto', label: S.bubbleHoldAuto }, { value: 'fixed', label: S.bubbleHoldFixed }],
    onChange: (v) => {
      numBox.hidden = v === 'auto';
      if (v === 'fixed') num.dataset.saved = num.value;
      onChange(value(), mode);
    },
  });
  mode.setAttribute('aria-label', label);
  num.addEventListener('change', () => {
    const n = Math.round(Number(num.value));
    if (num.value === '' || !Number.isFinite(n) || n < 1 || n > BUBBLE_HOLD_MAX) { num.value = num.dataset.saved ?? String(HOLD_START); return; }
    num.value = String(n);
    if (num.value !== num.dataset.saved) { num.dataset.saved = num.value; onChange(n, num); }
  }, { signal });
  num.addEventListener('keydown', (e) => { if (e.key === 'Enter') num.blur(); }, { signal });
  const box = ui.h('div', 'companion-switchbox companion-steps companion-inline');
  box.append(mode, numBox);
  const sync = (v: unknown, all = false) => {
    if (typeof v !== 'number') return;
    const active = box.ownerDocument.activeElement;
    if (all || active !== mode) { mode.value = v ? 'fixed' : 'auto'; numBox.hidden = !v; }
    if (v && (all || active !== num)) num.value = num.dataset.saved = String(v);
  };
  const setEnabled = (on: boolean) => { mode.disabled = num.disabled = !on; };
  /** The hold shown: 0 for 自动, else the seconds last saved. */
  function value(): number { return mode.value === 'auto' ? 0 : Number(num.dataset.saved ?? num.value) || 0; }
  return { box, sync, setEnabled, value };
}
