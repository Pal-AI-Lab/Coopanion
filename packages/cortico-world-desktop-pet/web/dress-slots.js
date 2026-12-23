/**
 * The parts of the figure being dressed: a bubble each beside the figure, showing the piece worn, and the pieces of
 * the part picked to choose from.
 * The parts are the axes of its manifest, Coo's as any other's; Coo's body is one more, and its accessories also have
 * their colours, under the pieces, and the head piece its size.
 */
import { colourPicker } from './colour-picker.js';
import { ACC_COLORS, HEAD_SCALE, LINKED, NO_BODY, PALETTES, ROLES, colorOf, mini } from './coo/coo.js';
import { button, node, textButton } from './dress-parts.js';
import { nameIn, t } from './i18n.js';
import { NOTHING, slotsOf } from './picks.js';
import { scaleSlider } from './scale-slider.js';
import { ICONS } from './ui.js';

/** What of Coo a part's tiles show. */
const CROP = { palette: '18 18 220 220', head: '18 -72 220 220', side: '-52 -4 220 220', glasses: '28 7 220 220', neck: '32 84 220 220' };
const BARE = { head: 'none', side: 'none', glasses: 'none', neck: 'none' };

/** The part of Coo's body, which is no axis of its manifest: the bot does not pick it (src/packs.ts). */
const BODY = 'slot:body';

/** Coo wearing `skin`, palette included and the head piece at its plain size, cut to what `part` shows (dress.css `.coo-pic` takes the colours of the page's light or dark). */
export function cooPicture(skin, part = 'palette') {
  const { l, d } = PALETTES.find((p) => p.id === skin.palette) ?? PALETTES[0];
  return `<svg class="coo-pic" viewBox="${CROP[part]}" aria-hidden="true" style="--sl-ink:${l[0]};--sl-eye:${l[1]};--sd-ink:${d[0]};--sd-eye:${d[1]}">${mini('neutral', { ...skin, headScale: 1 })}</svg>`;
}

/**
 * `page`: { pack() (null until the packs are read), skin(), dark(), pick(skin), adjust(skin, drag) (a change while a control
 * of the panel is held, which leaves the panel's elements in place; then `refresh`), reshape(change) (eases the panel to its
 * height after `change`), reveal(selector) (draws the panel anew
 * and brings that into view) }.
 */
export function createSlots(page) {
  const slotList = () => { const pack = page.pack(); return pack ? slotsOf(pack, page.skin()) : []; };

  /** What a colour picker is open for, `<part>:<channel>`, and what follows a change while the panel stays as it is. */
  let open = null, live = [];

  /** Fills `pic` with what option `o` looks like; false when the pack shows nothing for it. */
  function draw(pic, pack, slot, o) {
    if (pack.id === 'coo') {
      const show = () => { pic.innerHTML = cooPicture({ ...fresh(slot).pick(o.id), ...(slot.id === 'palette' ? BARE : {}) }, slot.id); };
      show();
      live.push(show);
    }
    else if (o.thumb) pic.append(Object.assign(node('img'), { src: pack.base + o.thumb, alt: '' }));
    else if (o.accent) { pic.classList.add('swatch'); pic.style.setProperty('--swatch', o.accent); }
    else return false;
    return true;
  }

  /** `slot` as the skin is now: a change made while the panel stayed as it is may have come after it was drawn. */
  const fresh = (slot) => slotList().find((one) => one.id === slot.id) ?? slot;

  function optionTile(pack, slot, o) {
    const on = slot.picked === o.id;
    // the picked piece clicked again comes off, where the part can be left empty
    const b = textButton('tile', '', () => page.pick(fresh(slot).pick(on && slot.options.some((x) => x.id === NOTHING) ? NOTHING : o.id)));
    b.dataset.key = `option:${slot.id}:${o.id}`;
    b.setAttribute('aria-pressed', String(on));
    const pic = b.appendChild(node('span', 'tile-pic'));
    if (!draw(pic, pack, slot, o)) {
      if (o.id === NOTHING) { pic.classList.add('is-nothing'); pic.innerHTML = ICONS.nothing; } else pic.remove();
    }
    b.append(node('span', 'tile-name', nameIn(o.name)));
    return b;
  }

  /**
   * One row of colours: those that follow another (`linked`), the set ones, and the picker's cell last, with the picker
   * under the row while it is open. `value(skin)` is the one picked and `set(skin, v)` the skin with another.
   */
  function colourRow({ key, name, linked, value, set }) {
    const row = node('div', 'colour-row');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', name);
    row.append(node('span', 'colour-label', name));
    const dot = (id, cls, go) => {
      const colour = t(`color.${id}`), b = button(`dot ${cls}`, t('dress.colorOf', { channel: name, color: colour }), go);
      b.title = colour;
      b.dataset.key = `colour:${key}:${id}`;
      const press = () => {
        const v = value(page.skin()), own = v.startsWith('#');
        b.setAttribute('aria-pressed', String(id === 'custom' ? own : v === id));
        if (id === 'custom') b.style.setProperty('--own', own ? v : 'transparent');
      };
      press();
      live.push(press);
      row.append(b);
      return b;
    };
    for (const id of linked) dot(id, `linked ${id}`, () => page.pick(set(page.skin(), id))).style.cssText = [false, true].map((dark) => `--d${dark ? 'd' : 'l'}:${colorOf(page.skin(), id, dark)}`).join(';');
    for (const src of ACC_COLORS) dot(src.id, '', () => page.pick(set(page.skin(), src.id))).style.cssText = `--dl:${src.l};--dd:${src.d}`;
    const custom = dot('custom', 'custom', () => { open = open === key ? null : key; page.reveal(open ? '.picker' : '.colours'); });
    custom.setAttribute('aria-expanded', String(open === key));
    if (open !== key) return [row];
    return [row, colourPicker({
      hex: colorOf(page.skin(), value(page.skin()), page.dark()), label: t('color.custom'),
      onInput: (hex) => page.adjust(set(page.skin(), hex), `colour:${key}`), reshape: page.reshape,
    })];
  }

  /** The colours of the accessory worn on `slot`, one row per colour it has. */
  const accessoryRows = (slot, skin) => ROLES[skin[slot]].flatMap((ch) => colourRow({
    key: `${slot}:${ch}`, name: t(ch === 'main' ? 'dress.main' : 'dress.accent'),
    linked: LINKED.map((l) => l.id).filter((id) => !(id === 'body' && NO_BODY[slot])),
    value: (s) => s.colors[slot][ch],
    set: (s, v) => ({ ...s, colors: { ...s.colors, [slot]: { ...s.colors[slot], [ch]: v } } }),
  }));
  const bodyRow = () => colourRow({ key: 'body:body', name: t('dress.bodyColour'), linked: ['palette'], value: (s) => s.body, set: (s, body) => ({ ...s, body }) });
  function colours(rows) {
    const box = node('div', 'colours');
    box.append(...rows);
    return box;
  }

  /** How large the head piece is worn. */
  function headSize() {
    const row = node('div', 'colour-row head-size'), value = node('span', 'size-value');
    const show = () => { value.textContent = `${Math.round(page.skin().headScale * 100)}%`; };
    const slider = scaleSlider(document, {
      ...HEAD_SCALE, soft: HEAD_SCALE.max, label: t('dress.size'), widths: { collapsed: { width: 280 }, expanded: { width: 280 } },
      room: () => row.clientWidth - value.offsetWidth - 26,
      onInput: (headScale) => page.adjust({ ...page.skin(), headScale }, 'head-size'),
      onChange: () => {},
    });
    slider.el.dataset.key = 'head-size';
    slider.set(page.skin().headScale);
    row.append(node('span', 'colour-label', t('dress.size')), slider.el, value);
    new ResizeObserver(() => slider.relayout()).observe(row);
    show();
    live.push(show);
    return row;
  }

  return {
    /** The bubbles of the parts, for dress.js `bubble`: { key, label, hint, pic, faint (the picture is not of what is worn) }. */
    bubbles() {
      const pack = page.pack();
      live = [];
      const all = slotList().map((slot) => {
        const o = slot.options.find((one) => one.id === slot.picked) ?? slot.options[0], pic = node('span', 'bubble-pic');
        // an option without a picture is shown by the first of its part that has one, then by the figure
        const own = draw(pic, pack, slot, o);
        if (!own && !slot.options.some((one) => draw(pic, pack, slot, one)) && !draw(pic, pack, slot, pack)) pic.innerHTML = ICONS.boxes;
        return { key: `slot:${slot.id}`, label: nameIn(slot.name), hint: nameIn(o.name), pic, faint: !own };
      });
      if (pack?.id !== 'coo') return all;
      const pic = node('span', 'bubble-pic swatch'), show = () => pic.style.setProperty('--swatch', colorOf(page.skin(), 'body', page.dark()));
      show();
      live.push(show);
      const { body } = page.skin();
      return [all[0], { key: BODY, label: t('dress.body'), hint: t(`color.${body.startsWith('#') ? 'custom' : body}`), pic, faint: false }, ...all.slice(1)];
    },
    /** Shows a change made while the panel stays as it is (`page.adjust`). */
    refresh() { for (const show of live) show(); },
    /** The part of the bubble `key` with its pieces. */
    view(key) {
      const pack = page.pack();
      if (!pack) return [];
      // a picker left open closes with its part
      if (open && !key?.startsWith(`slot:${open.split(':')[0]}`)) open = null;
      if (key === BODY && pack.id === 'coo') {
        const box = node('section', 'part');
        box.append(colours(bodyRow()));
        return [box];
      }
      const slot = slotList().find((one) => `slot:${one.id}` === key);
      if (!slot) return [node('p', 'empty', t('dress.noOptions'))];
      const box = node('section', 'part'), tiles = node('div', 'tiles');
      tiles.setAttribute('role', 'group');
      tiles.setAttribute('aria-label', nameIn(slot.name));
      tiles.append(...slot.options.map((o) => optionTile(pack, slot, o)));
      box.append(tiles);
      if (pack.id === 'coo' && slot.id !== 'palette' && slot.picked !== NOTHING) {
        const rows = accessoryRows(slot.id, page.skin());
        if (slot.id === 'head') rows.push(headSize());
        box.append(colours(rows));
      }
      return [box];
    },
  };
}
