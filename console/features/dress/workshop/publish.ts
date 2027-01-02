/**
 * The publishing form: an imported pack becomes a new Workshop item, or one of the person's items is updated, its files
 * replaced by a pack's or left as they are. What is filled in can be kept as a draft, which the form takes up again.
 */
import type { PackInfo } from '../../../../packages/cortico-world-coopanion/src/pack-info.ts';
import type { PublishDraft, PublishPack, SavedDraft, WorkshopItemPage } from '../../../../packages/cortico-world-coopanion/src/workshop/api.ts';
import { AGREEMENT_URL, type WorkshopItem, type WorkshopVisibility } from '../../../../packages/cortico-world-coopanion/src/workshop/source.ts';
import { TAG_GROUPS, TAG_LIMITS, WORKSHOP_TAGS, tagsIn, type TagGroup, type WorkshopTag } from '../../../../packages/cortico-world-coopanion/src/workshop/tags.ts';
import type { PageContext } from '../../../base/page.ts';
import { dragGrid } from 'cortico-world-coopanion/web/drag-grid.js';
import { icon } from '../../../base/ui/icons.ts';
import { openLightbox } from '../../../base/ui/lightbox.ts';
import { normalizeImage } from '../../../base/ui/images.ts';
import { readFeedback } from '../../../base/ui/problem.ts';
import { errText } from '../../../../shared/ui/errors.ts';
import { scrollerOf } from '../../../../shared/ui/problem.ts';
import { S as DRESS } from '../strings.ts';
import { readsUnasked } from './detail.ts';
import { cardBones, nothing, picture, type Kit } from './parts.ts';
import { named, noted } from '../../../base/ui/punctuation.ts';
import { S } from './strings.ts';

type Picked = Exclude<TagGroup, 'feature'>;
const VISIBILITIES: readonly WorkshopVisibility[] = ['private', 'unlisted', 'friends', 'public'];
/** Steam takes a card picture under 1 MB, as PNG, JPEG or GIF. */
const COVER = { maxEdge: 1280, maxBytes: 1048575 };
const COVER_TYPES = ['image/png', 'image/jpeg', 'image/gif'];

/** The tags of `from` the person picks, no more than a group takes, and one that says who it is for. */
function withRating(from: readonly string[]): WorkshopTag[] {
  const tags = (Object.keys(TAG_LIMITS) as Picked[]).flatMap((g) => tagsIn(g, from).slice(0, TAG_LIMITS[g].max));
  return tagsIn('rating', tags).length ? tags : [...tags, 'Everyone'];
}

/** What the form is for, as the address says it: a new item from the pack of that id (empty: the one last worked on, or the first), or an update of the item of that id. */
export type PublishGoal = { publish: string } | { update: string };

/** `sent` is called once an upload has started or a draft is kept. */
export function publishForm(kit: Kit, goal: PublishGoal, router: PageContext['router'], sent: () => void): HTMLElement {
  const { ui, signal, shop } = kit;
  const page = ui.h('div', 'ws-form'), doc = page.ownerDocument;
  /** Whether something filled in is neither sent nor kept. */
  let unsaved = false;
  const guard = router.addLeaveGuard(() => (unsaved ? S.leaveForm : null));
  signal.addEventListener('abort', () => guard.dispose(), { once: true });

  const reading = readFeedback(doc, { signal, retry: () => read() });
  async function read(): Promise<void> {
    const heading = ui.h('h1', 'sf-page-title', S.publishNew);
    const bones = ui.h('div', 'ws-form-layout'), fields = ui.h('div', 'ws-form'), side = ui.h('div', 'ws-form-side');
    fields.append(...['ws-bone-field', 'ws-bone-field', 'ws-bone-block'].map((cls) => ui.h('span', `sf-bone ${cls}`)));
    side.append(...cardBones(kit, 1));
    bones.append(fields, side);
    page.replaceChildren(heading, bones);
    let packs: PublishPack[] = [], items: WorkshopItem[] = [], drafts: SavedDraft[] = [];
    const load = async () => { [packs, items, drafts] = await Promise.all([shop.call<PublishPack[]>('publishable'), shop.call<WorkshopItem[]>('mine'), shop.call<SavedDraft[]>('drafts')]); };
    try { await load(); } catch (err) {
      if (reading.failed(err)) page.replaceChildren(heading, reading.el);
      return;
    }
    if (signal.aborted) return;
    /** The item a pack was published as, unless it was taken down on Steam. */
    const itemOf = (pack: PublishPack | undefined) => items.find((i) => i.id === pack?.item);
    const importInto = (button: HTMLElement, done: (pack: string) => void) => {
      const up = kit.importPacks((ids) => {
        if (signal.aborted || !ids[0]) return;
        void load().then(() => { if (!signal.aborted) done(ids[0]!); }).catch((err) => kit.problem(button, errText(err)));
      });
      if (!up) kit.problem(button, DRESS.noPet);
    };

    /** An update of `item`; `pack` and `filled`: what the form held, for a redraw. */
    const update = (item: WorkshopItem, pack?: string, filled?: PublishDraft) => {
      const draft = drafts.find((d) => d.item === item.id);
      const own = packs.filter((p) => { const as = itemOf(p); return !as || as.id === item.id; });
      const linked = draft ? draft.pack : own.find((p) => p.item === item.id)?.id;
      const chosen = own.find((p) => p.id === (pack ?? linked));
      page.replaceChildren(...form(chosen, item, draft, filled, {
        options: [{ value: '', label: S.keepFiles }, ...own.map(option)], started: own.some((p) => p.id === linked) ? linked : undefined,
        choose: (id, now) => update(item, id, now),
        add: (button, now) => importInto(button, (id) => update(item, id, now())),
      }));
    };
    /** A new item from `pack`; one that was published already is updated instead. `typed`: what was filled in before there was a pack. */
    const start = (pack: string, typed?: PublishDraft) => {
      const free = packs.filter((p) => !itemOf(p)), draftOf = (p: PublishPack) => drafts.find((d) => !d.item && d.pack === p.id);
      const named = packs.find((p) => p.id === pack), as = itemOf(named);
      const picked = (tags: string[]) => tags.filter((t) => !tagsIn('rating', [t]).length);
      const filled = (own: Pick<PublishDraft, 'title' | 'description' | 'tags'>): PublishDraft | undefined => typed && {
        ...typed, title: typed.title.trim() ? typed.title : own.title, description: typed.description.trim() ? typed.description : own.description,
        tags: [...picked(typed.tags).length ? picked(typed.tags) : picked(own.tags), [...typed.tags, ...own.tags].includes('Mature') ? 'Mature' : 'Everyone'],
      };
      if (as) { update(as, pack, filled(as)); return; }
      const chosen = named ?? [...free].sort((a, b) => (draftOf(b)?.at ?? 0) - (draftOf(a)?.at ?? 0))[0];
      const leave = async () => !unsaved || await ui.confirm({ title: S.leaveForm });
      if (!chosen) {
        page.replaceChildren(...form(undefined, undefined, undefined, undefined, {
          options: [{ value: '', label: S.noPacks }], started: undefined, choose: () => {},
          add: (button, now) => importInto(button, (id) => start(id, now())),
        }));
        return;
      }
      const add = async (button: HTMLElement) => { if (await leave()) importInto(button, start); };
      page.replaceChildren(...form(chosen, undefined, draftOf(chosen), filled(chosen), {
        options: free.map(option), started: chosen.id, add,
        choose: async (id) => { if (await leave()) { start(id); return true; } return false; },
      }));
    };
    if ('publish' in goal) { start(goal.publish); return; }
    const item = items.find((i) => i.id === goal.update);
    if (item) update(item); else page.replaceChildren(heading, nothing(kit, S.itemGone));
  }
  /** What the item's files say of their license; undefined where that takes a large download. */
  async function licenseOf(id: string): Promise<string | undefined> {
    const found = await shop.call<WorkshopItemPage | null>('item', { id });
    if (!found || !readsUnasked(shop, found)) return undefined;
    return (await shop.call<PackInfo>('info', { id })).facts.find((f) => f.id === 'license')?.value;
  }
  const option = (p: PublishPack) => ({ value: p.id, label: noted(`${p.name} ${p.version}`, ui.fmt.bytes(p.bytes)) });

  interface Packs {
    options: Array<{ value: string; label: string }>;
    /** The pack the form has before the person picks one. */
    started: string | undefined;
    /** Draws the form for the pack picked; false when the person chose to stay with the one before. */
    choose(id: string, now: PublishDraft): unknown;
    add(button: HTMLElement, now: () => PublishDraft): unknown;
  }
  /** Without a `pack` or an `item` it can be filled in, and neither sent nor kept. */
  function form(pack: PublishPack | undefined, item: WorkshopItem | undefined, draft: SavedDraft | undefined, filled: PublishDraft | undefined, from: Packs): HTMLElement[] {
    const own = item ?? pack ?? { title: '', description: '', tags: [] }, bare = !item && !pack, held = filled ?? draft, start = held ?? own;
    /** The person's own picture. */
    let chosenCover = held?.cover;
    /** The picture to send; null keeps the item's. */
    const cover = () => chosenCover ?? (item?.preview ? null : pack?.cover ?? null);
    const theirs = item?.screenshots ?? [];
    /** The item's other pictures as they stand in the form. */
    let shots = [...held?.screenshots ?? theirs];
    const tags = new Set(withRating(start.tags));

    const which = ui.select({ value: pack?.id ?? '', options: from.options, onChange: async (id) => { if (await from.choose(id, current()) === false) which.value = pack!.id; } });
    const add = ui.button(S.importPack, { onClick: () => void from.add(add, current) });
    which.disabled = bare;
    const source = ui.h('div', 'ws-source');
    source.append(which, add);
    const title = ui.input({ value: start.title }), description = ui.textarea({ value: start.description, rows: 6 });
    // written into the pack, so it changes only with the files: where those stay, it shows what they say
    const license = ui.input({ value: held?.license ?? pack?.license ?? '', placeholder: S.licenseHint }), licenses = ui.h('datalist');
    licenses.id = 'ws-licenses';
    license.setAttribute('list', licenses.id);
    licenses.append(...S.licenses.map(({ name, means }) => { const o = ui.h('option'); o.value = name; o.label = named(name, means); return o; }));
    if (item && !pack) {
      license.disabled = true;
      license.removeAttribute('list');
      license.title = S.licenseFixed;
      license.value = '';
      license.placeholder = S.reading;
      void licenseOf(item.id).catch(() => undefined).then((said) => { license.value = said ?? '—'; });
    }
    const visibility = ui.select({ value: held?.visibility ?? item?.visibility ?? 'private', options: VISIBILITIES.map((v) => ({ value: v, label: S.visibilities[v] })) });
    const note = ui.textarea({ value: held?.changeNote ?? '', rows: 2, placeholder: S.changeNoteHint });

    const current = (): PublishDraft => ({
      ...(pack ? { pack: pack.id } : {}), ...(pack && license.value !== pack.license ? { license: license.value } : {}), ...(item ? { item: item.id } : {}), ...(item && note.value ? { changeNote: note.value } : {}), title: title.value, description: description.value,
      tags: [...tags], visibility: visibility.value as WorkshopVisibility, ...(chosenCover ? { cover: chosenCover } : {}),
      ...(shots.join('\n') === theirs.join('\n') ? {} : { screenshots: [...shots] }),
    });
    const says = (d: Pick<PublishDraft, 'title' | 'description' | 'tags' | 'pack' | 'license' | 'visibility' | 'changeNote' | 'cover' | 'screenshots'>) =>
      JSON.stringify([d.pack ?? '', d.title, d.description, TAG_GROUPS.flatMap((g) => (g === 'feature' ? [] : tagsIn(g, d.tags))), d.visibility, d.changeNote ?? '', d.license ?? null, d.cover ?? '', d.screenshots ?? theirs]);
    /** What leaving the form gives back: the draft, or what the item or the pack says. */
    const before = draft ?? own;
    const kept = says({ ...draft, pack: from.started, title: before.title, description: before.description, tags: withRating(before.tags), visibility: draft?.visibility ?? item?.visibility ?? 'private' });
    const edited = () => { unsaved = says(current()) !== kept; };

    const card = ui.h('article', 'sf-tile ws-card'), foot = ui.h('div', 'sf-tile-foot'), text = ui.h('span', 'sf-lockup-text');
    const name = ui.h('span', 'sf-lockup-name'), sub = ui.h('span', 'sf-lockup-sub', S.subscribers(ui.fmt.count(item?.subscribers ?? 0)));
    text.append(name, sub);
    foot.append(text);
    const drawCard = () => { name.textContent = title.value; card.classList.toggle('is-bare', !cover() && !item?.preview); card.replaceChildren(picture(kit, cover() ?? item?.preview ?? null, 'sf-tile-img'), foot, pickCover); };
    title.addEventListener('input', drawCard, { signal });
    const file = ui.h('input');
    file.type = 'file'; file.accept = COVER_TYPES.join(','); file.hidden = true;
    file.addEventListener('change', async () => {
      const chosen = file.files?.[0];
      file.value = '';
      if (!chosen) return;
      try {
        if (!COVER_TYPES.includes(chosen.type)) throw new Error(S.coverType);
        const image = await normalizeImage(chosen, COVER);
        chosenCover = `data:${image.mime};base64,${image.base64}`;
        drawCard(); check(); edited();
      } catch (err) { kit.problem(pickCover, errText(err)); }
    }, { signal });
    const pickCover = ui.h('button', 'ws-corner');
    pickCover.type = 'button';
    pickCover.title = S.changeCover;
    pickCover.setAttribute('aria-label', S.changeCover);
    pickCover.append(icon(doc, 'image'));
    pickCover.addEventListener('click', () => file.click(), { signal });

    /** Under the card: the other pictures in order, each replaced or removed in place or dragged to another, and a dashed place that adds more. */
    const grid = ui.h('div', 'ws-shots'), tiles = ui.h('div', 'ws-shot-tiles'), shotFile = ui.h('input');
    shotFile.type = 'file'; shotFile.accept = COVER_TYPES.join(','); shotFile.hidden = true;
    let replaced: HTMLElement | null = null;
    const pickShots = (tile: HTMLElement | null) => { replaced = tile; shotFile.multiple = !tile; shotFile.click(); };
    const place = (tile: HTMLElement) => [...tiles.children].indexOf(tile);
    /** The tiles say which picture each is, in the order they stand in. */
    const number = () => [...tiles.children].forEach((tile, i) => {
      (tile as HTMLElement).dataset.at = String(i);
      tile.querySelector('.ws-shot-open')!.setAttribute('aria-label', S.screenshotAt(i + 1));
    });
    const shotTile = (src: string): HTMLElement => {
      const tile = ui.h('div', 'ws-shot'), look = ui.h('button', 'ws-shot-open'), img = ui.h('img'), tools = ui.h('div', 'ws-shot-tools');
      img.src = src; img.alt = ''; img.referrerPolicy = 'no-referrer';
      look.type = 'button';
      look.append(img);
      look.addEventListener('click', () => openLightbox(doc, shots.map((s) => ({ src: s, alt: '' })), place(tile), signal), { signal });
      const tool = (name: 'image' | 'trash', label: string, run: () => void) => {
        const b = ui.h('button', `ws-shot-tool${name === 'trash' ? ' is-danger' : ''}`);
        b.type = 'button'; b.title = label; b.setAttribute('aria-label', label);
        b.append(icon(doc, name));
        b.addEventListener('click', run, { signal });
        return b;
      };
      tools.append(tool('image', S.changeScreenshot, () => pickShots(tile)), tool('trash', S.dropScreenshot, () => {
        shots.splice(place(tile), 1);
        tile.remove(); number(); edited();
      }));
      tile.append(look, tools);
      return tile;
    };
    const addShot = ui.h('button', 'ws-new ws-shot-add');
    addShot.type = 'button'; addShot.title = S.addScreenshot; addShot.setAttribute('aria-label', S.addScreenshot);
    addShot.append(icon(doc, 'plus'));
    addShot.addEventListener('click', () => pickShots(null), { signal });
    shotFile.addEventListener('change', async () => {
      const files = [...shotFile.files ?? []], tile = replaced;
      shotFile.value = '';
      try {
        for (const chosen of files) {
          if (!COVER_TYPES.includes(chosen.type)) throw new Error(S.screenshotType);
          const image = await normalizeImage(chosen, COVER), src = `data:${image.mime};base64,${image.base64}`;
          if (!tile) { shots.push(src); tiles.append(shotTile(src)); }
          // one removed while its new picture was read stays removed
          else if (tile.isConnected) { shots[place(tile)] = src; tile.querySelector('img')!.src = src; }
        }
      } catch (err) { kit.problem(addShot, errText(err)); }
      number(); edited();
    }, { signal });
    dragGrid(grid, {
      item: (target) => (target.closest('.ws-shot-tools') ? null : target.closest<HTMLElement>('.ws-shot')),
      key: (tile) => tile.dataset.at!,
      scroller: () => scrollerOf(grid) ?? doc.documentElement,
      copyClass: 'ws-shot-copy',
      drop: (order) => { shots = order.map((at) => shots[Number(at)]!); number(); edited(); },
    }, signal);
    tiles.append(...shots.map(shotTile));
    number();
    grid.append(tiles, addShot);

    const group = (g: Picked) => {
      const one = TAG_LIMITS[g].max === 1, box = ui.h('fieldset', 'fieldrow ws-pick'), row = ui.h('div', 'world-catalog-categories');
      const buttons = WORKSHOP_TAGS[g].map((tag) => {
        const b = ui.h('button', 'btn', S.tags[tag]);
        b.type = 'button';
        b.addEventListener('click', () => {
          if (one) for (const t of tagsIn(g, [...tags])) tags.delete(t);
          if (!one && tags.has(tag)) tags.delete(tag); else tags.add(tag);
          draw(); check(); edited();
        }, { signal });
        return { b, tag };
      });
      const draw = () => { for (const { b, tag } of buttons) b.setAttribute('aria-pressed', String(tags.has(tag))); };
      draw();
      row.append(...buttons.map(({ b }) => b));
      box.append(ui.h('legend', 'fieldlabel', S.groups[g]), row);
      return box;
    };

    /** The feature tags, worked out from the pack, or the item's where its files stay: on, and not the person's to take off. */
    const features = pack?.features ?? item?.tags ?? [];
    const fixed = () => {
      const box = ui.h('fieldset', 'fieldrow ws-pick'), row = ui.h('div', 'world-catalog-categories');
      row.append(...tagsIn('feature', features).map((tag) => {
        const b = ui.h('button', 'btn is-fixed', S.tags[tag]);
        b.type = 'button'; b.disabled = true; b.title = S.autoTags; b.setAttribute('aria-pressed', 'true');
        return b;
      }));
      box.append(ui.h('legend', 'fieldlabel', S.groups.feature), row);
      return box;
    };

    const send = ui.button(item ? S.sendUpdate : S.send, { variant: 'primary', onClick: () => void submit() });
    /** What is still missing; the World checks again. */
    const check = () => {
      // a pack brings a title, a picture and tags of its own
      const lacks = bare ? [S.pack] : (Object.keys(TAG_LIMITS) as Picked[]).filter((g) => tagsIn(g, [...tags]).length < TAG_LIMITS[g].min).map((g) => S.groups[g]);
      if (!bare && !title.value.trim()) lacks.unshift(S.title);
      if (!bare && !cover() && !item) lacks.unshift(S.cover);
      if (!bare && shop.status.termsWanted) lacks.push(S.acceptance);
      send.title = lacks.length ? S.lacks(lacks) : '';
      send.disabled = lacks.length > 0;
    };
    title.addEventListener('input', check, { signal });
    async function submit(): Promise<void> {
      send.disabled = true;
      const image = cover();
      try {
        await shop.act('publish', { ...current(), ...(image ? { cover: image } : {}) });
      } catch (err) {
        if (signal.aborted) return;
        check();
        kit.problem(send, errText(err));
        return;
      }
      unsaved = false;
      sent();
    }
    const keep = ui.button(S.saveDraft, { onClick: async () => {
      keep.disabled = true;
      try { await shop.call('saveDraft', current()); } catch (err) {
        if (signal.aborted) return;
        keep.disabled = false;
        kit.problem(keep, errText(err));
        return;
      }
      unsaved = false;
      sent();
    } });

    keep.disabled = bare;
    if (bare) keep.title = S.lacks([S.pack]);

    const left = ui.h('div', 'ws-form-fields'), right = ui.h('aside', 'ws-form-side'), layout = ui.h('div', 'ws-form-layout');
    const terms = ui.h('p', 'ws-note ws-terms'), link = ui.h('a', null, S.agreement);
    link.href = AGREEMENT_URL; link.target = '_blank'; link.rel = 'noreferrer';
    terms.append(`${S.terms} `, link);
    const accept = ui.h('a', 'ws-accept', S.accept);
    accept.href = AGREEMENT_URL; accept.target = '_blank'; accept.rel = 'noreferrer';
    accept.append(icon(doc, 'external'));
    terms.append(accept);
    shop.follow(terms, () => { link.hidden = shop.status.termsWanted; accept.hidden = !link.hidden; check(); });
    const act = ui.h('div', 'ws-form-act');
    act.append(send, keep);
    // not a <label> around both: the button would take its clicks
    const packs = ui.h('div', 'fieldrow');
    const packLabel = ui.h('span', 'fieldlabel', S.pack);
    if (pack?.notes.length) {
      const care = ui.h('span', 'ws-care');
      care.tabIndex = 0;
      care.setAttribute('role', 'img');
      care.title = pack.notes.join('\n');
      care.setAttribute('aria-label', care.title);
      care.append(icon(doc, 'warning'));
      packLabel.append(care);
    }
    packs.append(packLabel, source);
    which.setAttribute('aria-label', S.pack);
    left.append(
      packs,
      ui.field(S.title, title), ui.field(S.description, description),
      group('character'), group('style'), group('source'), group('theme'), ...(tagsIn('feature', features).length ? [fixed()] : []), group('rating'),
      ...(bare ? [] : [ui.field(S.license, license), licenses]),
      ui.field(S.visibility, visibility),
      ...(item ? [ui.field(S.changeNote, note)] : []),
      terms, act,
    );
    const preview = ui.h('div', 'fieldrow');
    preview.append(ui.h('span', 'fieldlabel', S.preview), card);
    const shotRow = ui.h('div', 'fieldrow');
    shotRow.append(ui.h('span', 'fieldlabel', S.screenshots), grid);
    right.append(preview, shotRow, file, shotFile);
    layout.append(left, right);
    for (const el of [title, description, license, visibility, note]) el.addEventListener('input', edited, { signal });
    drawCard(); check(); edited();
    return [ui.h('h1', 'sf-page-title', item ? S.updateTitle(item.title) : S.publishNew), layout];
  }
  void read();
  return page;
}
