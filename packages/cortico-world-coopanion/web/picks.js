/**
 * What a look picks from its figure pack's axes, for the dressing page and the favourites' pictures. Coo's picks are
 * fields of the skin named for its axes; another pack's are in `skin.scheme`: a preset id, or the options joined by `-`
 * in axis order.
 */
import { wear } from './coo/coo.js';

/** The option of each axis that `scheme` picks, the first of an axis it says nothing valid for. */
export function picksOf(pack, scheme) {
  const preset = pack.presets.find((p) => p.id === scheme), parts = (scheme || '').split('-');
  return Object.fromEntries(pack.axes.map((a, i) => {
    const want = preset ? preset.pick[a.id] : parts[i];
    return [a.id, a.options.some((o) => o.id === want) ? want : a.options[0].id];
  }));
}

/** `skin.scheme` for a set of picks: the preset that picks exactly them, else the options joined. */
export function schemeOf(pack, picks) {
  const preset = pack.presets.find((p) => pack.axes.every((a) => p.pick[a.id] === picks[a.id]));
  return preset ? preset.id : pack.axes.map((a) => picks[a.id]).join('-');
}

/** The option an axis has for wearing nothing there, if any. */
export const NOTHING = 'none';

/** Each axis of `pack` with the option `skin` picks (`picked`) and `pick(id)`, the skin with another one. */
export function slotsOf(pack, skin) {
  if (pack.id === 'coo') return pack.axes.map((a) => ({ ...a, picked: skin[a.id], pick: (id) => (a.id === 'palette' ? { ...skin, palette: id } : wear(skin, a.id, id)) }));
  const picks = picksOf(pack, skin.scheme);
  return pack.axes.map((a) => ({ ...a, picked: picks[a.id], pick: (id) => ({ ...skin, scheme: schemeOf(pack, { ...picks, [a.id]: id }) }) }));
}

/** `skin` with an option drawn at random on every axis; an axis that can be left empty is, two times in five. */
export function randomSkin(pack, skin, random = Math.random) {
  for (const { id } of pack.axes) {
    const { options, pick } = slotsOf(pack, skin).find((a) => a.id === id);
    if (options.length < 2) continue;
    const worn = options.filter((o) => o.id !== NOTHING);
    skin = pick(worn.length < options.length && random() < .4 ? NOTHING : worn[Math.floor(random() * worn.length)].id);
  }
  return skin;
}

/** The skin that puts `pack` on with its first options; `skin` keeps Coo's own picks for when Coo is on again. */
export const wearPack = (pack, skin) => ({ ...skin, figure: pack.id, ...(pack.id === 'coo' ? {} : { scheme: schemeOf(pack, picksOf(pack, '')) }) });
