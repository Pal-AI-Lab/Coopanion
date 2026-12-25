/** The publishing form: an imported pack becomes a new Workshop item, or an update of the one it was published as. */
import type { PublishDraft, PublishPack } from '../../../../packages/cortico-world-desktop-pet/src/workshop/api.ts';
import { AGREEMENT_URL, type WorkshopItem, type WorkshopVisibility } from '../../../../packages/cortico-world-desktop-pet/src/workshop/source.ts';
import { TAG_LIMITS, WORKSHOP_TAGS, tagsIn, type TagGroup, type WorkshopTag } from '../../../../packages/cortico-world-desktop-pet/src/workshop/tags.ts';
import type { PageContext } from '../../../base/page.ts';
import { normalizeImage } from '../../../base/ui/images.ts';
import { readFeedback } from '../../../base/ui/problem.ts';
import { errText } from '../../../../shared/ui/errors.ts';
import { nothing, picture, type Kit } from './parts.ts';
import { S } from './strings.ts';

type Picked = Exclude<TagGroup, 'feature'>;
const VISIBILITIES: readonly WorkshopVisibility[] = ['private', 'unlisted', 'friends', 'public'];
/** Steam takes a card picture under 1 MB, as PNG, JPEG or GIF. */
const COVER = { maxEdge: 1280, maxBytes: 1048575 };
const COVER_TYPES = ['image/png', 'image/jpeg', 'image/gif'];

/** `wanted`: the pack to start with, or empty. `sent` is called once an upload has started. */
export function publishForm(kit: Kit, wanted: string, router: PageContext['router'], sent: () => void): HTMLElement {
  const { ui, signal, shop } = kit;
  const page = ui.h('div', 'ws-form'), doc = page.ownerDocument;
  let touched = false;
  const guard = router.addLeaveGuard(() => (touched ? S.leaveForm : null));
  signal.addEventListener('abort', () => guard.dispose(), { once: true });
  page.addEventListener('input', () => { touched = true; }, { signal });

  const reading = readFeedback(doc, { signal, retry: () => read() });
  async function read(): Promise<void> {
    const heading = ui.h('h1', 'sf-page-title', S.publishNew);
    page.replaceChildren(heading, ui.placeholder(S.reading));
    let packs: PublishPack[], items: WorkshopItem[];
    try {
      [packs, items] = await Promise.all([shop.call<PublishPack[]>('publishable'), shop.call<WorkshopItem[]>('mine')]);
    } catch (err) {
      if (reading.failed(err)) page.replaceChildren(heading, reading.el);
      return;
    }
    if (signal.aborted) return;
    if (!packs.length) { page.replaceChildren(heading, nothing(kit, S.noPacks)); return; }
    /** `to`: the item to update, null for a new one; left out, the one the pack was published as, unless it was taken down on Steam. */
    const draw = (id: string, to?: string | null) => {
      const pack = packs.find((p) => p.id === id) ?? packs[0]!;
      page.replaceChildren(...form(pack, items.find((i) => i.id === (to === undefined ? pack.item : to)), packs, items, draw));
    };
    draw(wanted);
  }

  function form(pack: PublishPack, item: WorkshopItem | undefined, packs: PublishPack[], items: WorkshopItem[], choose: (id: string, to?: string | null) => void): HTMLElement[] {
    const start = item ?? pack;
    /** The picture to send; null keeps the item's. */
    let cover = item?.preview ? null : pack.cover;
    const tags = new Set<WorkshopTag>((Object.keys(TAG_LIMITS) as Picked[]).flatMap((g) => tagsIn(g, start.tags).slice(0, TAG_LIMITS[g].max)));
    if (!tagsIn('rating', [...tags]).length) tags.add('Everyone');

    /** A choice that starts the form over. */
    const restart = (value: string, options: Array<{ value: string; label: string }>, go: (value: string) => void) => {
      const select = ui.select({ value, options });
      select.addEventListener('change', async () => {
        if (touched && !await ui.confirm({ title: S.leaveForm })) { select.value = value; return; }
        touched = false;
        go(select.value);
      }, { signal });
      // not an edit by itself
      select.addEventListener('input', (e) => e.stopPropagation(), { signal });
      return select;
    };
    const which = restart(pack.id, packs.map((p) => ({ value: p.id, label: `${p.name} ${p.version}` })), choose);
    // on another computer nothing says which item the pack was published as
    const target = restart(item?.id ?? '', [{ value: '', label: S.asNew }, ...items.map((i) => ({ value: i.id, label: S.updateTitle(i.title) }))], (to) => choose(pack.id, to || null));
    const title = ui.input({ value: start.title }), description = ui.textarea({ value: start.description, rows: 6 });
    const visibility = ui.select({ value: item?.visibility ?? 'private', options: VISIBILITIES.map((v) => ({ value: v, label: S.visibilities[v] })) });
    const note = ui.textarea({ rows: 2, placeholder: S.changeNoteHint });

    const card = ui.h('article', 'sf-tile ws-card'), foot = ui.h('div', 'sf-tile-foot'), text = ui.h('span', 'sf-lockup-text');
    const name = ui.h('span', 'sf-lockup-name'), sub = ui.h('span', 'sf-lockup-sub', S.subscribers('0'));
    text.append(name, sub);
    foot.append(text);
    const drawCard = () => { name.textContent = title.value; card.replaceChildren(picture(kit, cover ?? item?.preview ?? null, 'sf-tile-img'), foot); };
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
        cover = `data:${image.mime};base64,${image.base64}`;
        touched = true;
        drawCard(); check();
      } catch (err) { kit.problem(pickCover, errText(err)); }
    }, { signal });
    const pickCover = ui.button(S.changeCover, { size: 'sm', onClick: () => file.click() });

    const group = (g: Picked) => {
      const { min, max } = TAG_LIMITS[g], box = ui.h('fieldset', 'fieldrow ws-pick'), row = ui.h('div', 'world-catalog-categories');
      const buttons = WORKSHOP_TAGS[g].map((tag) => {
        const b = ui.h('button', 'btn', S.tags[tag]);
        b.type = 'button';
        b.addEventListener('click', () => {
          const others = tagsIn(g, [...tags]).filter((t) => t !== tag);
          if (tags.has(tag)) { if (min === 1 && max === 1) return; tags.delete(tag); }
          else { if (max === 1) for (const t of others) tags.delete(t); else if (others.length >= max) return; tags.add(tag); }
          touched = true;
          draw(); check();
        }, { signal });
        return { b, tag };
      });
      const draw = () => {
        const full = max > 1 && tagsIn(g, [...tags]).length >= max;
        for (const { b, tag } of buttons) { b.setAttribute('aria-pressed', String(tags.has(tag))); b.disabled = full && !tags.has(tag); b.title = b.disabled ? S.pickTags(min, max) : ''; }
      };
      draw();
      row.append(...buttons.map(({ b }) => b));
      box.append(ui.h('legend', 'fieldlabel', `${S.groups[g]} · ${S.pickTags(min, max)}`), row);
      return box;
    };

    /** The feature tags, worked out from the pack: on, and not the person's to take off. */
    const features = () => {
      const box = ui.h('fieldset', 'fieldrow ws-pick'), row = ui.h('div', 'world-catalog-categories');
      row.append(...tagsIn('feature', pack.features).map((tag) => {
        const b = ui.h('button', 'btn is-fixed', S.tags[tag]);
        b.type = 'button'; b.disabled = true; b.setAttribute('aria-pressed', 'true');
        return b;
      }));
      box.append(ui.h('legend', 'fieldlabel', `${S.groups.feature} · ${S.autoTags}`), row);
      return box;
    };

    // beside the button, in a line of its own height: what it says moves nothing
    const missing = ui.h('span', 'ws-caution ws-missing');
    missing.setAttribute('role', 'status');
    const send = ui.button(item ? S.sendUpdate : S.send, { variant: 'primary', onClick: () => void submit() });
    /** What is still missing; the World checks again. */
    const check = () => {
      const lacks = (Object.keys(TAG_LIMITS) as Picked[]).filter((g) => tagsIn(g, [...tags]).length < TAG_LIMITS[g].min).map((g) => S.groups[g]);
      if (!title.value.trim()) lacks.unshift(S.title);
      if (!cover && !item) lacks.unshift(S.cover);
      missing.textContent = lacks.length ? S.lacks(lacks) : '';
      send.disabled = lacks.length > 0;
    };
    title.addEventListener('input', check, { signal });
    async function submit(): Promise<void> {
      send.disabled = true;
      const draft: PublishDraft = {
        pack: pack.id, ...(item ? { item: item.id, changeNote: note.value } : {}), title: title.value, description: description.value,
        tags: [...tags], visibility: visibility.value as WorkshopVisibility, ...(cover ? { cover } : {}),
      };
      try {
        await shop.act('publish', draft);
      } catch (err) {
        if (signal.aborted) return;
        check();
        kit.problem(send, errText(err));
        return;
      }
      touched = false;
      sent();
    }

    const notes = ui.h('ul', 'ws-note ws-caution');
    notes.append(...pack.notes.map((line) => ui.h('li', null, line)));
    const left = ui.h('div', 'ws-form-fields'), right = ui.h('aside', 'ws-form-side'), layout = ui.h('div', 'ws-form-layout');
    const terms = ui.h('p', 'ws-note ws-terms'), link = ui.h('a', null, S.agreement);
    link.href = AGREEMENT_URL; link.target = '_blank'; link.rel = 'noreferrer';
    terms.append(`${S.terms} `, link);
    const act = ui.h('div', 'ws-form-act');
    act.append(send, missing);
    left.append(
      ui.field(S.pack, which),
      ...(items.length ? [ui.field(S.target, target)] : []),
      ui.field(S.title, title), ui.field(S.description, description),
      group('character'), group('style'), group('source'), group('theme'), ...(pack.features.length ? [features()] : []), group('rating'),
      ui.field(S.visibility, visibility),
      ...(item ? [ui.field(S.changeNote, note)] : []),
      terms, act,
    );
    const preview = ui.h('div', 'fieldrow');
    preview.append(ui.h('span', 'fieldlabel', S.preview), card);
    right.append(preview, pickCover, file, ui.h('p', 'ws-note', S.packSize(ui.fmt.bytes(pack.bytes))), ...(pack.notes.length ? [notes] : []));
    layout.append(left, right);
    drawCard(); check();
    return [ui.h('h1', 'sf-page-title', item ? S.updateTitle(item.title) : S.publishNew), layout];
  }
  void read();
  return page;
}
