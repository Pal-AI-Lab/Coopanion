/**
 * 我发布的: the way to the publishing form, the drafts and the person's own items, private ones included, as
 * cards, the newest first. A draft being uploaded shows how far it is, or why it failed, on its card; what Steam asks for
 * after an upload stands over the cards.
 */
import type { PublishPack, SavedDraft } from '../../../../packages/cortico-world-desktop-pet/src/workshop/api.ts';
import type { WorkshopItem } from '../../../../packages/cortico-world-desktop-pet/src/workshop/source.ts';
import { fold } from '../../../base/motion.ts';
import { errText } from '../../../../shared/ui/errors.ts';
import { icon, type ConsoleIconName } from '../../../base/ui/icons.ts';
import { readFeedback } from '../../../base/ui/problem.ts';
import { S as COMMON } from '../../../base/ui/strings.ts';
import type { Listing } from './index.ts';
import { cardBones, nothing, tile, type Kit } from './parts.ts';
import { S } from './strings.ts';

/** `publish` opens the form for a pack; empty for one to be chosen there. */
export function published(kit: Kit, el: HTMLElement, publish: (pack: string) => void): Listing {
  const { ui, signal, shop, problem } = kit, doc = el.ownerDocument;
  const asks = ui.h('div', 'ws-asks'), list = ui.h('div', 'ws-grid');
  asks.setAttribute('role', 'status');
  asks.hidden = true;
  const reading = readFeedback(doc, { signal, body: list, retry: () => read() });
  el.append(asks, reading.el, list);

  let uploading = false;
  shop.follow(asks, () => {
    const now = shop.status.publishing;
    if (uploading && now?.state !== 'uploading') void read();
    uploading = now?.state === 'uploading';
    const done = () => void shop.act('dismissPublishing').catch(() => {});
    if (now?.state !== 'done') { if (!asks.hidden) fold(asks, false); return; }
    // the item is among the cards: nothing more to say unless Steam wants its terms accepted
    if (!now.agreementUrl) { done(); return; }
    const acts = ui.h('div', 'rowbar'), link = ui.h('a', null, S.agreement);
    link.href = now.agreementUrl; link.target = '_blank'; link.rel = 'noreferrer';
    acts.append(link, ui.button(S.dismiss, { size: 'sm', onClick: done }));
    asks.replaceChildren(ui.msgline(S.needsAgreement(now.title)), acts);
    if (asks.hidden) fold(asks, true);
  });

  const round = (name: ConsoleIconName, label: string, title: string, go: (button: HTMLButtonElement) => void, cls = 'extension-get ws-act') => {
    const button = ui.h('button', cls);
    button.type = 'button';
    button.append(icon(doc, name));
    button.title = label;
    button.setAttribute('aria-label', `${label} · ${title}`);
    button.addEventListener('click', () => go(button), { signal });
    return button;
  };

  function newCard(): HTMLElement {
    const card = ui.h('button', 'ws-new'), mark = ui.h('span', 'ws-new-mark');
    card.type = 'button';
    mark.append(icon(doc, 'plus'));
    card.append(mark, ui.h('span', 'sf-lockup-name', S.publishNew));
    card.addEventListener('click', () => publish(''), { signal });
    return card;
  }

  function draftCard(pack: PublishPack, draft: SavedDraft, item: WorkshopItem | undefined): HTMLElement {
    const title = draft.title.trim() || pack.name, kind = draft.item ? S.draftUpdate : S.draft;
    const retry = round('refresh', COMMON.retry, title, (button) => {
      button.disabled = true;
      shop.act('retryPublishing').catch((err) => problem(button, errText(err))).finally(() => { button.disabled = false; });
    });
    const card = tile(kit, { title, preview: draft.cover ?? item?.preview ?? pack.cover }, kind, () => publish(pack.id));
    card.classList.add('ws-draft');
    const over = ui.h('span', 'ws-sending'), plate = ui.h('span', 'ws-plate'), ring = ui.h('span', 'ws-share'), sub = card.querySelector<HTMLElement>('.sf-lockup-sub')!;
    plate.append(ring, retry);
    over.append(plate);
    const drop = round('trash', S.dropDraft, title, async (button) => {
      if (!await ui.confirm({ title: S.dropDraftTitle(title), body: S.dropDraftBody, danger: true })) return;
      try { await shop.act('dropDraft', { pack: pack.id }); } catch (err) { problem(button, errText(err)); return; }
      void read();
    }, 'ws-drop');
    card.append(over, drop);
    const open = card.querySelector<HTMLButtonElement>('.sf-tile-open')!;
    shop.follow(card, () => {
      const now = shop.status.publishing, own = now?.pack === pack.id ? now : null;
      const sending = own?.state === 'uploading', failed = own?.state === 'failed';
      over.hidden = !own || own.state === 'done';
      ring.hidden = !sending;
      open.disabled = drop.hidden = sending;
      retry.hidden = !failed;
      card.classList.toggle('is-failed', failed);
      if (sending) ring.style.setProperty('--ws-share', `${own.share * 100}%`);
      sub.textContent = sending ? S.uploadingShare(Math.floor(own.share * 100)) : failed ? own.problem || S.uploadFailed(title) : kind;
    });
    return card;
  }

  function itemCard(item: WorkshopItem, pack: string | undefined): HTMLElement {
    const note = `${S.visibilities[item.visibility]} · ${S.subscribers(ui.fmt.count(item.subscribers))}`;
    return tile(kit, item, note, () => kit.open(item.id), ...(pack === undefined ? [] : [round('pencil', S.update, item.title, () => publish(pack))]));
  }

  /** Counts the readings: an answer to an earlier one is dropped. */
  let reads = 0;
  async function read(): Promise<void> {
    const mine = ++reads;
    if (!list.childElementCount) list.append(...cardBones(kit, 4));
    try {
      const [items, packs] = await Promise.all([shop.call<WorkshopItem[]>('mine'), shop.call<PublishPack[]>('publishable')]);
      if (mine !== reads || signal.aborted) return;
      const started = packs.filter((p) => p.draft).sort((a, b) => b.draft!.at - a.draft!.at);
      const cards = [
        ...started.map((p) => draftCard(p, p.draft!, items.find((i) => i.id === p.draft!.item))),
        ...[...items].sort((a, b) => b.created - a.created).map((item) => itemCard(item, packs.find((p) => p.item === item.id)?.id)),
      ];
      list.replaceChildren(...cards.length ? [newCard(), ...cards] : [nothing(kit, S.nonePublished, ui.button(S.publishNew, { variant: 'primary', onClick: () => publish('') }))]);
      reading.ok();
    } catch (err) { if (mine === reads) reading.failed(err); }
  }
  let form = false;
  return {
    show(query, entered) {
      const closed = form && query.publish === undefined;
      form = query.publish !== undefined;
      if (entered || closed) void read();
    },
  };
}
