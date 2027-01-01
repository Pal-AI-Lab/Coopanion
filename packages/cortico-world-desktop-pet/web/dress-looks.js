/**
 * The favourites on the dressing page: a row of saved looks (looks.js) to put on with a click, rename with the pen
 * beside the name or a double click on it, or drag to another place; the star that made one takes it back (`drop`).
 * As in the look wheel over the pet, the last look put together that is no favourite leads the row, dashed, so putting
 * a favourite on loses nothing; it is kept in localStorage until it becomes a favourite or another takes its place.
 */
import { button, node, quietButton } from './dress-parts.js';
import { dragGrid } from './drag-grid.js';
import { t } from './i18n.js';
import { fetchLooks, lookAvailable, lookPicture, sameLook, writeLooks } from './looks.js';
import { ICONS } from './ui.js';

const NAME_MAX = 40;
const STASH_KEY = 'cortico-pet.dress-stash.v1';
/** Whether the favourite `look` is `other`: a favourite without a size is it at any. */
const holds = (look, other) => sameLook(look.skin, other.skin) && (look.scale ?? other.scale) === other.scale;
const lookId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/**
 * `page`: { box (what the grid is drawn in), scroller, packs(), dark(), draft(), nameLook(skin), say(text), wear(look),
 * resume(look) (the look kept aside becomes the draft again), confirm(view, go), changed() (the list changed) }.
 */
export function createFavourites(page) {
  let looks = [];
  /** Whether the saved looks were ever read: a write replaces the whole list, so nothing is written before. */
  let read = false;
  /** The look kept aside: a draft, or null. */
  let stash = null;
  try { stash = JSON.parse(localStorage.getItem(STASH_KEY) ?? 'null'); } catch { /* nothing usable was kept */ }
  function keep(look) {
    if (JSON.stringify(look) === JSON.stringify(stash)) return;
    stash = look;
    try { if (look) localStorage.setItem(STASH_KEY, JSON.stringify(look)); else localStorage.removeItem(STASH_KEY); } catch { /* without storage it lives as long as the page */ }
  }
  /** Keeps up with the draft: one with changes that is no favourite is the look kept aside. */
  function follow() {
    if (!read) return;
    if (stash && looks.some((l) => holds(l, stash))) keep(null);
    if (page.draft().dirty && !saved()) keep(page.draft().now);
  }

  const load = async () => {
    const list = await fetchLooks();
    if (list) { looks = list; read = true; }
    page.changed();
  };
  /** Writes the list `next` makes of the one kept; false when it was not saved. */
  const write = async (next) => {
    if (!read) await load();
    const kept = read ? await writeLooks(next(looks)) : null;
    if (kept) looks = kept;
    page.say(kept ? '' : t('dress.notSaved'));
    page.changed();
    return !!kept;
  };
  const isDraft = (look) => holds(look, page.draft().now);
  /** The favourite the draft is; of several alike, the one it was put on from. */
  const saved = () => looks.find((l) => l.id === page.draft().now.from && isDraft(l)) ?? looks.find(isDraft) ?? null;
  /** The favourite the draft is an edit of, still the same figure; null for none. */
  const edited = () => {
    const { skin, from } = page.draft().now;
    return saved() ? null : looks.find((l) => l.id === from && (l.skin.figure ?? 'coo') === (skin.figure ?? 'coo')) ?? null;
  };

  function rename(tile, look) {
    const input = node('input', 'look-name');
    input.value = look.name;
    input.maxLength = NAME_MAX;
    input.setAttribute('aria-label', t('looks.rename'));
    tile.append(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (keep) => {
      if (done) return;
      done = true;
      input.remove();
      const name = input.value.trim();
      if (keep && name && name !== look.name) void write((list) => list.map((l) => (l.id === look.id ? { ...l, name } : l)));
      else page.changed();
    };
    input.addEventListener('keydown', (e) => {
      // Enter while an input method is composing takes its text
      if (e.key === 'Enter' && !e.isComposing) finish(true);
      else if (e.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true));
  }

  /** The tile of the look kept aside. */
  function stashTile(packs) {
    const tile = node('div', 'look-tile is-stash');
    const b = quietButton('tile look', `${page.nameLook(stash.skin)} · ${t('looks.unsaved')}`, () => page.resume(stash));
    b.innerHTML = lookPicture(stash.skin, packs, page.dark(), stash.scale);
    b.append(node('span', 'tile-name', t('looks.unsaved')));
    b.dataset.key = 'look:stash';
    b.setAttribute('aria-pressed', String(isDraft(stash)));
    tile.append(b);
    return tile;
  }

  function tileOf(look) {
    const tile = node('div', 'look-tile');
    tile.dataset.id = look.id;
    const packs = page.packs(), gone = packs.length > 0 && !lookAvailable(look.skin, packs);
    const b = quietButton('tile look', look.name, (e) => {
      // the name is for renaming: a double click there must not change what the pet wears
      if (gone || e.target.closest('.tile-name')) return;
      if (read && !saved()) keep(page.draft().now);
      page.wear(look);
    });
    b.innerHTML = gone ? '<span class="look-pic"></span>' : lookPicture(look.skin, packs, page.dark(), look.scale);
    const name = node('span', 'tile-name', look.name);
    name.addEventListener('dblclick', () => rename(tile, look));
    b.addEventListener('keydown', (e) => { if (e.key === 'F2') rename(tile, look); });
    b.append(name);
    if (gone) b.title = t('looks.missing');
    b.dataset.key = `look:${look.id}`;
    if (gone) b.setAttribute('aria-disabled', 'true');
    b.setAttribute('aria-pressed', String(!gone && isDraft(look)));
    const pen = quietButton('tile-act look-pen', t('looks.rename'), () => rename(tile, look));
    pen.innerHTML = ICONS.pencil;
    tile.append(b, pen);
    if (gone) {
      // it cannot be put on, so the star never stands for it
      const away = button('tile-act at-foot danger', t('looks.delete', { name: look.name }), () => drop(look));
      away.innerHTML = ICONS.trash;
      tile.append(away);
    }
    return tile;
  }

  /** Takes a favourite off the list, once that is confirmed. */
  function drop(look) {
    page.confirm(
      { title: t('looks.deleteTitle', { name: look.name }), body: t('looks.deleteLead'), go: t('looks.deleteGo') },
      () => void write((list) => list.filter((l) => l.id !== look.id)),
    );
  }

  dragGrid(page.box, {
    item: (target) => (target.closest('.tile-act, .look-name, .is-stash') ? null : target.closest('.look-tile')),
    key: (tile) => tile.dataset.id,
    scroller: () => page.scroller,
    copyClass: 'look-drag-copy',
    drop: (order) => void write((list) => [...order.map((id) => list.find((l) => l.id === id)).filter(Boolean), ...list.filter((l) => !order.includes(l.id))]),
  });

  return {
    load, saved, edited, drop,
    /** Saves the draft as a new favourite; false when it was not saved. */
    add() {
      const { skin, scale } = page.draft().now, id = lookId();
      return write((list) => [...list, { id, name: page.nameLook(skin), skin, scale }]);
    },
    /** Writes the draft over the favourite it is an edit of. */
    update() {
      const look = edited(), { skin, scale } = page.draft().now;
      return look ? write((list) => list.map((l) => (l.id === look.id ? { ...l, skin, scale } : l))) : Promise.resolve(false);
    },
    view() {
      follow();
      const packs = page.packs(), aside = stash && lookAvailable(stash.skin, packs) ? [stashTile(packs)] : [];
      if (!looks.length) return [...aside, node('p', 'empty', t('looks.empty'))];
      const grid = node('div', 'tiles looks');
      grid.append(...looks.map(tileOf));
      return [...aside, grid];
    },
  };
}
