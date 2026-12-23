/**
 * The parts of the figure being dressed: a bubble each beside the figure, showing the piece worn, and the pieces of
 * the part picked to choose from.
 * The parts are the axes of its manifest, Coo's as any other's; Coo's accessories also have their colours, under the pieces.
 */
import { ACC_COLORS, LINKED, NO_BODY, PALETTES, ROLES, mini } from './coo/coo.js';
import { button, node, textButton } from './dress-parts.js';
import { nameIn, t } from './i18n.js';
import { NOTHING, slotsOf } from './picks.js';
import { ICONS } from './ui.js';

/** What of Coo a part's tiles show. */
const CROP = { palette: '18 18 220 220', head: '18 -72 220 220', side: '-52 -4 220 220', glasses: '28 7 220 220', neck: '32 84 220 220' };
const BARE = { head: 'none', side: 'none', glasses: 'none', neck: 'none' };

/** Coo wearing `skin`, palette included, cut to what `part` shows (dress.css `.coo-pic` takes the colours of the page's light or dark). */
export function cooPicture(skin, part = 'palette') {
  const { l, d } = PALETTES.find((p) => p.id === skin.palette) ?? PALETTES[0];
  return `<svg class="coo-pic" viewBox="${CROP[part]}" aria-hidden="true" style="--sl-ink:${l[0]};--sl-eye:${l[1]};--sd-ink:${d[0]};--sd-eye:${d[1]}">${mini('neutral', skin)}</svg>`;
}

/** `page`: { pack() (null until the packs are read), skin(), pick(skin) }. */
export function createSlots(page) {
  const slotList = () => { const pack = page.pack(); return pack ? slotsOf(pack, page.skin()) : []; };

  /** Fills `pic` with what option `o` looks like; false when the pack shows nothing for it. */
  function draw(pic, pack, slot, o) {
    if (pack.id === 'coo') pic.innerHTML = cooPicture({ ...slot.pick(o.id), ...(slot.id === 'palette' ? BARE : {}) }, slot.id);
    else if (o.thumb) pic.append(Object.assign(node('img'), { src: pack.base + o.thumb, alt: '' }));
    else if (o.accent) { pic.classList.add('swatch'); pic.style.setProperty('--swatch', o.accent); }
    else return false;
    return true;
  }

  function optionTile(pack, slot, o) {
    const on = slot.picked === o.id;
    // the picked piece clicked again comes off, where the part can be left empty
    const b = textButton('tile', '', () => page.pick(slot.pick(on && slot.options.some((x) => x.id === NOTHING) ? NOTHING : o.id)));
    b.dataset.key = `option:${slot.id}:${o.id}`;
    b.setAttribute('aria-pressed', String(on));
    const pic = b.appendChild(node('span', 'tile-pic'));
    if (!draw(pic, pack, slot, o)) {
      if (o.id === NOTHING) { pic.classList.add('is-nothing'); pic.innerHTML = ICONS.nothing; } else pic.remove();
    }
    b.append(node('span', 'tile-name', nameIn(o.name)));
    return b;
  }

  /** The colours of the accessory worn on `slot`, one row per colour it has. */
  function colours(slot, skin) {
    const box = node('div', 'colours');
    for (const ch of ROLES[skin[slot]]) {
      const name = t(ch === 'main' ? 'dress.main' : 'dress.accent');
      const row = node('div', 'colour-row');
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', name);
      row.append(node('span', 'colour-label', name));
      for (const src of [...LINKED.filter((l) => !(l.id === 'body' && NO_BODY[slot])), ...ACC_COLORS]) {
        const colour = t(`color.${src.id}`), linked = src.id === 'body' || src.id === 'eye';
        const b = button(`dot${linked ? ` linked ${src.id}` : ''}`, t('dress.colorOf', { channel: name, color: colour }), () => page.pick({ ...skin, colors: { ...skin.colors, [slot]: { ...skin.colors[slot], [ch]: src.id } } }));
        b.title = colour;
        b.dataset.key = `colour:${slot}:${ch}:${src.id}`;
        if (!linked) b.style.cssText = `--dl:${src.l};--dd:${src.d}`;
        b.setAttribute('aria-pressed', String(skin.colors[slot][ch] === src.id));
        row.append(b);
      }
      box.append(row);
    }
    return box;
  }

  return {
    /** The bubbles of the parts, for dress.js `bubble`: { key, label, hint, pic, faint (the picture is not of what is worn) }. */
    bubbles() {
      const pack = page.pack();
      return slotList().map((slot) => {
        const o = slot.options.find((one) => one.id === slot.picked) ?? slot.options[0], pic = node('span', 'bubble-pic');
        // an option without a picture is shown by the first of its part that has one, then by the figure
        const own = draw(pic, pack, slot, o);
        if (!own && !slot.options.some((one) => draw(pic, pack, slot, one)) && !draw(pic, pack, slot, pack)) pic.innerHTML = ICONS.boxes;
        return { key: `slot:${slot.id}`, label: nameIn(slot.name), hint: nameIn(o.name), pic, faint: !own };
      });
    },
    /** The part of the bubble `key` with its pieces. */
    view(key) {
      const pack = page.pack();
      if (!pack) return [];
      const slot = slotList().find((one) => `slot:${one.id}` === key);
      if (!slot) return [node('p', 'empty', t('dress.noOptions'))];
      const box = node('section', 'part'), tiles = node('div', 'tiles');
      tiles.setAttribute('role', 'group');
      tiles.setAttribute('aria-label', nameIn(slot.name));
      tiles.append(...slot.options.map((o) => optionTile(pack, slot, o)));
      box.append(tiles);
      if (pack.id === 'coo' && slot.id !== 'palette' && slot.picked !== NOTHING) box.append(colours(slot.id, page.skin()));
      return [box];
    },
  };
}
