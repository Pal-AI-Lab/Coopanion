/**
 * A picker for any colour: a field of saturation across and brightness up, a strip of hues under it, and the numbers of
 * the colour in one of FORMATS. The colour is kept as hue, saturation and value, so a hue outlives a trip through grey
 * or black. The settings window opens it too, for its colour schemes (colour-picker.css).
 */
import { node, textButton } from './dress-parts.js';
import { hexOf, hslToHsv, hsvToHsl, hsvToRgb, parseHex, rgbOf, rgbToHsv } from './colour.js';

const clamp = (v, max) => Math.min(max, Math.max(0, v));

const DEGREES_AND_SHARES = [360, 100, 100];
/** The numbers of a colour: their names, their largest values, and to and from [hue 0–360, saturation 0–1, value 0–1]. */
const FORMATS = {
  RGB: { names: 'RGB', max: [255, 255, 255], of: hsvToRgb, to: rgbToHsv },
  HSV: { names: 'HSV', max: DEGREES_AND_SHARES, of: ([h, s, v]) => [h, s * 100, v * 100], to: ([h, s, v]) => [h, s / 100, v / 100] },
  HSL: { names: 'HSL', max: DEGREES_AND_SHARES, of: (c) => { const [h, s, l] = hsvToHsl(c); return [h, s * 100, l * 100]; }, to: ([h, s, l]) => hslToHsv([h, s / 100, l / 100]) },
};
/** The one picked last, for the next picker too. */
let format = 'HEX';

/**
 * The picker at `hex`; `onInput(hex)` with every change, `reshape(change)` runs a change that may take more lines. `shadeLabel`
 * and `hueLabel` name the field and the strip to a screen reader.
 */
export function colourPicker({ hex, label, shadeLabel, hueLabel, onInput, reshape = (change) => change() }) {
  let hsv = rgbToHsv(rgbOf(hex));
  /** Takes a colour typed in; a grey has no hue and black no saturation of its own, so what was there stays. */
  const take = ([h, s, v]) => { hsv = [s && v ? h : hsv[0], v ? s : hsv[1], v]; };
  const el = node('div', 'picker');
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', label);

  /** A field the pointer and the arrow keys move a knob in; `move(x, y)` takes shares of its box, `step(x, y)` whole steps. */
  function field(cls, name, move, step) {
    const box = node('div', cls), knob = box.appendChild(node('span', 'picker-knob'));
    box.tabIndex = 0;
    box.setAttribute('role', 'slider');
    box.setAttribute('aria-label', name);
    box.dataset.key = cls;
    let held = false;
    const to = (e) => { const r = box.getBoundingClientRect(); move(clamp((e.clientX - r.left) / r.width, 1), clamp((e.clientY - r.top) / r.height, 1)); changed(); };
    const end = () => { held = false; };
    box.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); box.setPointerCapture(e.pointerId); box.focus({ preventScroll: true }); held = true; to(e); });
    box.addEventListener('pointermove', (e) => { if (!held) return; if (e.buttons) to(e); else end(); });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) box.addEventListener(type, end);
    box.addEventListener('keydown', (e) => {
      const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1], Home: [-1000, 0], End: [1000, 0] }[e.key];
      if (!by) return;
      e.preventDefault();
      const far = e.shiftKey ? 10 : 1;
      step(by[0] * far, by[1] * far);
      changed();
    });
    el.append(box);
    return { box, knob };
  }
  const shade = field('picker-shade', shadeLabel, (x, y) => { hsv = [hsv[0], x, 1 - y]; }, (x, y) => { hsv = [hsv[0], clamp(hsv[1] + x / 100, 1), clamp(hsv[2] + y / 100, 1)]; });
  const hue = field('picker-hue', hueLabel, (x) => { hsv = [x * 360, hsv[1], hsv[2]]; }, (x, y) => { hsv = [clamp(hsv[0] + x + y, 360), hsv[1], hsv[2]]; });
  hue.box.setAttribute('aria-valuemax', '360');

  const row = el.appendChild(node('div', 'picker-row')), chips = row.appendChild(node('div', 'picker-formats')), inputs = row.appendChild(node('div', 'picker-numbers'));
  chips.setAttribute('role', 'group');
  chips.setAttribute('aria-label', label);
  for (const id of ['HEX', ...Object.keys(FORMATS)]) {
    const b = textButton('picker-format', id, () => { format = id; reshape(fields); });
    chips.append(b);
  }
  const now = () => hexOf(hsvToRgb(hsv));

  /** One text field; what is typed counts once `read` can make a colour of it, and leaving the field writes it out. */
  function input(name, cls, read) {
    const i = Object.assign(node('input', `picker-input ${cls}`), { type: 'text', spellcheck: false, autocomplete: 'off' });
    i.setAttribute('aria-label', name);
    i.addEventListener('focus', () => i.select());
    i.addEventListener('input', () => { const next = read(); if (!next) return; take(next); changed(true); });
    i.addEventListener('change', () => show());
    return i;
  }
  function fields() {
    for (const b of chips.children) b.setAttribute('aria-pressed', String(b.textContent === format));
    if (format === 'HEX') {
      const i = input('HEX', 'is-hex', () => { const v = parseHex(i.value); return v && rgbToHsv(rgbOf(v)); });
      inputs.replaceChildren(i);
    } else {
      const { names, max, to } = FORMATS[format], all = [];
      const read = () => {
        const typed = all.map((i) => (/^\d+$/.test(i.value.trim()) ? Number(i.value) : NaN));
        return typed.some(Number.isNaN) ? null : to(typed.map((v, n) => clamp(v, max[n])));
      };
      for (const name of names) {
        const i = input(name, 'is-number', read), n = all.push(i) - 1;
        i.inputMode = 'numeric';
        i.addEventListener('keydown', (e) => {
          const by = { ArrowUp: 1, ArrowDown: -1 }[e.key];
          if (!by || !/^\d+$/.test(i.value.trim())) return;
          e.preventDefault();
          i.value = String(clamp(Number(i.value) + by * (e.shiftKey ? 10 : 1), max[n]));
          i.dispatchEvent(new Event('input'));
        });
      }
      inputs.replaceChildren(...all.map((i, n) => { const cell = node('label', 'picker-number', names[n]); cell.append(i); return cell; }));
    }
    show();
  }

  /** Draws the colour; the fields being typed in keep what was typed. */
  function show(typing = false) {
    const [h, s, v] = hsv, hexNow = now();
    el.style.setProperty('--hue', `hsl(${h} 100% 50%)`);
    el.style.setProperty('--picked', hexNow);
    shade.knob.style.left = `${s * 100}%`;
    shade.knob.style.top = `${(1 - v) * 100}%`;
    hue.knob.style.left = `${h / 3.6}%`;
    shade.box.setAttribute('aria-valuenow', String(Math.round(s * 100)));
    shade.box.setAttribute('aria-valuetext', `${Math.round(s * 100)}%, ${Math.round(v * 100)}%`);
    hue.box.setAttribute('aria-valuenow', String(Math.round(h)));
    if (typing) return;
    const all = [...inputs.querySelectorAll('input')];
    if (format === 'HEX') all[0].value = hexNow.toUpperCase();
    else FORMATS[format].of(hsv).forEach((n, i) => { all[i].value = String(Math.round(n)); });
  }
  function changed(typing = false) { show(typing); onInput(now()); }
  fields();
  return el;
}
