/** An item's page: its pictures, numbers and description, its button, and all that its pack tells the bot. */
import type { PackInfo } from '../../../../packages/cortico-world-coopanion/src/pack-info.ts';
import { afterFavorite, afterVote, type Standing } from '../../../../packages/cortico-world-coopanion/src/workshop/attitude.ts';
import type { WorkshopAttitude, WorkshopItem } from '../../../../packages/cortico-world-coopanion/src/workshop/source.ts';
import type { WorkshopItemPage } from '../../../../packages/cortico-world-coopanion/src/workshop/api.ts';
import { TAG_GROUPS, tagsIn } from '../../../../packages/cortico-world-coopanion/src/workshop/tags.ts';
import { cssMs } from 'cortico-world-coopanion/web/motion-frames.js';
import { gallery } from '../../../advanced/features/extensions/gallery.ts';
import { longText } from '../../../advanced/features/extensions/long-text.ts';
import { edgeArrows, STRIP_FADE } from '../../../advanced/features/extensions/storefront/edges.ts';
import { foldTo, motionLevel, resize } from '../../../base/motion.ts';
import { icon, type ConsoleIconName } from '../../../base/ui/icons.ts';
import { actionMenu } from '../../../base/ui/menu.ts';
import { shelfOf } from '../../../advanced/features/extensions/storefront/shelf.ts';
import { listProblem, readFeedback } from '../../../base/ui/problem.ts';
import { S as COMMON } from '../../../base/ui/strings.ts';
import { errText } from '../../../../shared/ui/errors.ts';
import { day, itemButton, itemCard, nothing, picture, type Kit } from './parts.ts';
import type { Shop } from './shop.ts';
import { S } from './strings.ts';

/** A pack not on this computer and not described on Steam is downloaded to be read: above this size, or when Steam does not say, a button asks first. */
const READ_UNASKED = 10 * 1048576;
export const readsUnasked = (shop: Shop, item: WorkshopItemPage): boolean =>
  shop.status.items[item.id]?.state === 'ready' || item.described || (item.bytes !== null && item.bytes <= READ_UNASKED);

/** Steam's descriptions carry BBCode; the words alone are shown. */
const plain = (text: string): string => text.replace(/\[\/?(?:b|i|u|strike|spoiler|h[1-3]|hr|list|olist|\*|url|img|quote|code|noparse|table|tr|td|th)(?:=[^\]]*)?\]/gi, '').trim();

export function detail(kit: Kit, id: string): HTMLElement {
  const { ui, signal, shop } = kit, doc = ui.h('div').ownerDocument;
  const page = ui.h('article', 'extension-detail extension-detail-page ws-detail'), box = ui.h('div');
  const reading = readFeedback(doc, { signal, body: page, retry: () => read() });
  box.append(reading.el, page);
  async function read(): Promise<void> {
    const head = ui.h('header', 'ws-detail-head extension-page-hero'), name = ui.h('div');
    name.append(ui.h('span', 'sf-bone sf-bone-title'));
    head.append(ui.h('span', 'sf-bone ws-detail-img'), name);
    page.replaceChildren(head, ui.h('span', 'sf-bone ws-bone-block'));
    try {
      const item = await shop.call<WorkshopItemPage | null>('item', { id });
      if (signal.aborted) return;
      page.replaceChildren(...item ? drawn(kit, item) : [nothing(kit, S.itemGone)]);
      reading.ok();
    } catch (err) { reading.failed(err); }
  }
  void read();
  return box;
}

function drawn(kit: Kit, item: WorkshopItemPage): HTMLElement[] {
  const { ui, signal, shop } = kit, doc = ui.h('div').ownerDocument;
  const head = ui.h('header', 'ws-detail-head extension-page-hero'), text = ui.h('div', 'ws-detail-text');
  const acts = ui.h('div', 'extension-detail-control'), problem = ui.msgline('', true);
  const leave = ui.h('button', 'extension-get extension-erase');
  leave.type = 'button'; leave.title = S.unsubscribe; leave.setAttribute('aria-label', S.unsubscribe);
  leave.append(icon(doc, 'trash'));
  leave.addEventListener('click', () => void unsubscribe(), { signal });
  const more = moreButton(kit, item);
  acts.append(itemButton(kit, item), leave, more);
  text.append(ui.h('h1', 'extension-detail-name', item.title), ui.h('p', 'ws-author', item.author.name), opinions(kit, item), problem);
  head.append(picture(kit, item.preview, 'ws-detail-img'), text, acts);

  async function unsubscribe(): Promise<void> {
    const worn = shop.status.items[item.id]?.worn;
    if (worn && !await ui.confirm({ title: S.unsubscribeTitle(item.title), body: S.unsubscribeBody })) return;
    leave.disabled = true;
    await shop.act('unsubscribe', { id: item.id }).catch((err) => { kit.problem(leave, errText(err)); });
    leave.disabled = false;
  }

  const facts: Array<[label: string, value: string]> = [
    [S.subscribersLabel, ui.fmt.count(item.subscribers)],
    [S.visitors, ui.fmt.count(item.visitors)],
    ...(item.bytes === null ? [] : [[S.size, ui.fmt.bytes(item.bytes)] as [string, string]]),
    [S.updated, day(item.updated)],
  ];
  const strip = ui.h('dl', 'extension-page-facts');
  for (const [label, value] of facts) {
    const cell = ui.h('div', 'extension-fact');
    cell.append(ui.h('dt', 'extension-fact-label', label), ui.h('dd', 'extension-fact-value', value));
    strip.append(cell);
  }
  // a tag opens the others that carry it; the ratings are no such list
  const row = ui.h('div', 'extension-tag-row extension-strip-list'), tags = ui.h('div', 'extension-strip extension-page-tags');
  for (const tag of TAG_GROUPS.flatMap((g) => tagsIn(g, item.tags))) {
    if (tag === 'Everyone') continue;
    if (tag === 'Mature') { row.append(ui.h('span', 'extension-tag is-notice', S.tags[tag])); continue; }
    const chip = ui.h('button', 'extension-tag', S.tags[tag]);
    chip.type = 'button';
    chip.addEventListener('click', () => kit.browse({ tag }), { signal });
    row.append(chip);
  }
  tags.append(row);
  edgeArrows(row, tags, signal, STRIP_FADE);

  shop.follow(head, () => {
    const at = shop.status.items[item.id];
    leave.hidden = !at;
    if (at?.state === 'failed') { problem.textContent = S.failed; problem.title = at.problem ?? ''; }
    foldTo(problem, at?.state === 'failed');
  });
  // there without a description too: it holds the way to the item on Steam
  const about = ui.h('section', 'extension-page-section'), aboutHead = ui.h('div', 'extension-page-heading-row'), link = ui.h('a', 'ws-on-steam', S.onSteam);
  link.href = item.url; link.target = '_blank'; link.rel = 'noreferrer';
  aboutHead.append(ui.h('h3', 'extension-page-heading', S.description), link);
  about.append(aboutHead, ...longText(ui, signal, ui.h('p', 'extension-intro ws-description', plain(item.description) || '—')));
  return [
    head,
    ...(row.childElementCount ? [tags] : []),
    strip,
    ...(item.screenshots.length ? [gallery(doc, item.screenshots.map((src) => ({ src, alt: '' })), signal)] : []),
    about,
    technical(kit, item),
    others(kit, item),
  ];
}

/** 更多: the item's address, and what only its page on Steam can do; the person's own item is deleted here too. */
function moreButton({ ui, signal, shop, problem, gone }: Kit, item: WorkshopItemPage): HTMLButtonElement {
  const button = ui.h('button', 'extension-get extension-erase ws-more'), doc = button.ownerDocument;
  button.type = 'button'; button.title = S.more; button.setAttribute('aria-label', S.more);
  button.append(icon(doc, 'more'));
  const own = item.author.id === shop.account?.person?.id, menu = actionMenu(doc, signal, button, { align: 'end' });
  menu.action(S.copyLink, () => void navigator.clipboard.writeText(item.url).then(() => ui.toast(S.linkCopied, 'ok'), () => {
    const box = ui.h('div');
    box.append(listProblem(doc, COMMON.copyFailed), ui.h('pre', 'mono', item.url));
    ui.drawer(S.copyLink, box);
  }));
  menu.link(S.shareOnSteam, item.url);
  menu.divide();
  if (!own) menu.link(S.award, item.url);
  menu.link(S.collect, item.url);
  menu.divide();
  if (own) menu.action(S.remove, () => void remove()); else menu.link(S.report, item.url);
  async function remove(): Promise<void> {
    if (!await ui.confirm({ title: S.removeTitle(item.title), body: S.removeBody, danger: true })) return;
    button.disabled = true;
    try { await shop.act('remove', { id: item.id }); gone(); } catch (err) { button.disabled = false; problem(button, errText(err)); }
  }
  return button;
}

/** 赞, 踩 and 收藏 with their numbers, and the comments, which are on Steam. A press shows at once and is taken back when Steam refuses it. */
function opinions({ ui, signal, shop, problem }: Kit, item: WorkshopItemPage): HTMLElement {
  const row = ui.h('div', 'ws-social'), doc = row.ownerDocument;
  let now: Standing = { vote: null, favorite: false, votesUp: item.votesUp, votesDown: item.votesDown, favorites: item.favorites };
  const ask = () => shop.call<WorkshopAttitude>('attitude', { id: item.id }).then((said) => { now = { ...now, ...said }; draw(); });
  /** Settled once Steam said how the person stands to the item; a press waits for it, and asks again when that failed. */
  let known: Promise<void> | null = ask();
  known.catch(() => { known = null; });
  let telling = false;
  const button = (name: ConsoleIconName, label: () => string, count: () => number, on: () => boolean, press: () => [method: string, arg: object, next: Standing] | null) => {
    const el = ui.h('button', 'extension-stat extension-vote'), number = ui.h('span');
    el.type = 'button';
    el.append(icon(doc, name), number);
    el.addEventListener('click', () => void (async () => {
      if (telling) return;
      telling = true;
      let before = now;
      try {
        await (known ??= ask());
        before = now;
        const told = press();
        if (!told) return;
        now = told[2];
        draw();
        await shop.call(told[0], { id: item.id, ...told[1] });
      } catch (err) {
        now = before;
        if (signal.aborted) return;
        draw();
        problem(el, errText(err));
      } finally { telling = false; }
    })(), { signal });
    return { el, draw() {
      number.textContent = ui.fmt.count(count());
      el.title = label();
      el.setAttribute('aria-label', label());
      el.setAttribute('aria-pressed', String(on()));
      el.classList.toggle('is-mine', on());
    } };
  };
  const vote = (up: boolean) => (now.vote === (up ? 'up' : 'down') ? null : ['vote', { up }, afterVote(now, up)] as [string, object, Standing]);
  const buttons = [
    button('vote-up', () => S.like, () => now.votesUp, () => now.vote === 'up', () => vote(true)),
    button('vote-down', () => S.dislike, () => now.votesDown, () => now.vote === 'down', () => vote(false)),
    button('heart', () => (now.favorite ? S.unfavorite : S.favorite), () => now.favorites, () => now.favorite, () => ['favorite', { on: !now.favorite }, afterFavorite(now, !now.favorite)]),
  ];
  const draw = () => { for (const b of buttons) b.draw(); };
  const talk = ui.h('a', 'extension-stat ws-talk');
  talk.href = item.url; talk.target = '_blank'; talk.rel = 'noreferrer'; talk.title = S.commentsOnSteam; talk.setAttribute('aria-label', S.commentsOnSteam);
  talk.append(icon(doc, 'message'), ui.h('span', null, ui.fmt.count(item.comments)));
  row.append(...buttons.map((b) => b.el), talk);
  draw();
  return row;
}

/** The author's other items; nothing while there are none, or when they could not be had: the page is whole without them. */
function others(kit: Kit, item: WorkshopItemPage): HTMLElement {
  const box = kit.ui.h('section', 'extension-page-section ws-others');
  box.hidden = true;
  kit.shop.call<WorkshopItem[]>('others', { id: item.id }).then((items) => {
    if (kit.signal.aborted || !items.length) return;
    box.append(shelfOf(kit.ui, kit.signal, S.others, items.map((i) => itemCard(kit, i))));
    box.hidden = false;
  }, () => {});
  return box;
}

/** 技术信息: what the pack's own files say, all of it as written; a switch beside the heading picks the part shown. */
function technical({ ui, signal, shop }: Kit, item: WorkshopItemPage): HTMLElement {
  const box = ui.h('section', 'extension-page-section extension-page-technical'), head = ui.h('div', 'extension-page-heading-row');
  const title = ui.h('h3', 'extension-page-heading ws-tech-title', S.tech), mark = ui.pill(S.changed, 'on'), body = ui.h('div');
  const note = ui.h('span', 'ws-tech-about');
  note.setAttribute('role', 'img');
  note.append(icon(box.ownerDocument, 'info'));
  note.hidden = true;
  title.append(note, mark);
  head.append(title);
  box.append(head, body);
  /** What comes in eases the section to its height. */
  const swap = (change: () => void, ...arriving: HTMLElement[]) => resize(box, change, { duration: cssMs(box, '--motion-slow', 280), arriving });
  const reading = readFeedback(box.ownerDocument, { signal, retry: () => read() });
  async function read(): Promise<void> {
    swap(() => body.replaceChildren(ui.h('p', 'empty-line', S.reading)));
    try {
      const info = await shop.call<PackInfo>('info', { id: item.id });
      if (!signal.aborted) draw(info);
    } catch (err) {
      if (!signal.aborted) swap(() => { reading.failed(err); body.replaceChildren(reading.el); });
    }
  }
  function draw(info: PackInfo): void {
    // the day of publishing is the item's, and stands after the pack's version
    const facts = info.facts.flatMap(({ id, label, value }) => [{ k: label, v: value }, ...(id === 'version' ? [{ k: S.published, v: day(item.created) }] : [])]);
    const parts = [
      { label: S.techFacts, el: ui.kv(facts) as HTMLElement },
      ...info.told.map(({ title: label, lines }) => {
        const el = ui.h('ul');
        el.append(...lines.map((line) => ui.h('li', null, line)));
        return { label, el };
      }),
    ];
    const frame = ui.h('div', 'ws-tech-frame');
    const show = (at: number) => parts.forEach(({ el }, i) => { el.hidden = i !== at; });
    const tabs = ui.segmented(parts.map(({ label }, i) => ({ value: String(i), label })), { value: '0', onSelect: (at) => {
      resize(frame, () => show(+at), { duration: cssMs(frame, '--motion-slow', 280), arriving: [parts[+at]!.el] });
      tabs.el.querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: motionLevel(box.ownerDocument.defaultView) === 'low' ? 'instant' : 'smooth' });
    } });
    // one line whatever the language: longer than the page, it scrolls sideways as the tags do
    const strip = ui.h('div', 'extension-strip ws-tech-tabs');
    tabs.el.classList.add('extension-strip-list');
    strip.append(tabs.el);
    edgeArrows(tabs.el, strip, signal, STRIP_FADE);
    show(0);
    frame.append(...parts.map(({ el }) => el));
    note.title = `${S.techNote} ${S.chars(info.chars)}`;
    note.setAttribute('aria-label', note.title);
    note.hidden = false;
    swap(() => { head.append(strip); body.replaceChildren(frame); }, strip, frame);
  }
  if (readsUnasked(shop, item)) void read();
  else body.replaceChildren(ui.button(item.bytes === null ? S.readUnknown : S.readSize(ui.fmt.bytes(item.bytes)), { size: 'sm', onClick: () => void read() }));
  // reading it takes the mark away for the next visit, not from this one
  mark.hidden = true;
  shop.follow(box, () => { if (shop.status.items[item.id]?.changed) mark.hidden = false; });
  return box;
}
