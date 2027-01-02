/**
 * 我发布的: the way to the publishing form, the drafts and the person's own items, private ones included, as
 * cards, the newest first. A draft being uploaded shows how far it is, or that it failed, on its card; what Steam asks for
 * after an upload stands on the item's.
 */
import type { PublishPack, SavedDraft } from '../../../../packages/cortico-world-coopanion/src/workshop/api.ts';
import type { WorkshopItem } from '../../../../packages/cortico-world-coopanion/src/workshop/source.ts';
import { errText } from '../../../../shared/ui/errors.ts';
import { icon, type ConsoleIconName } from '../../../base/ui/icons.ts';
import { readFeedback } from '../../../base/ui/problem.ts';
import { S as COMMON } from '../../../base/ui/strings.ts';
import type { Listing } from './index.ts';
import type { PublishGoal } from './publish.ts';
import { cardBones, tile, type Kit } from './parts.ts';
import { joined, named } from '../../../base/ui/punctuation.ts';
import { S } from './strings.ts';

/** `publish` opens the form. */
export function published(kit: Kit, el: HTMLElement, publish: (goal: PublishGoal) => void): Listing {
  const { ui, signal, shop, problem } = kit, doc = el.ownerDocument;
  const list = ui.h('div', 'ws-grid');
  const reading = readFeedback(doc, { signal, body: list, retry: () => read() });
  el.append(reading.el, list);

  let uploading = false;
  shop.follow(list, () => {
    const now = shop.status.publishing;
    if (uploading && now?.state !== 'uploading') void read();
    uploading = now?.state === 'uploading';
    if (now?.state === 'done' && !now.agreementUrl) void shop.act('dismissPublishing').catch(() => {});
  });

  const round = (name: ConsoleIconName, label: string, title: string, go: (button: HTMLButtonElement) => void, cls = 'extension-get ws-act') => {
    const button = ui.h('button', cls);
    button.type = 'button';
    button.append(icon(doc, name));
    button.title = label;
    button.setAttribute('aria-label', named(label, title));
    button.addEventListener('click', () => go(button), { signal });
    return button;
  };

  function newCard(): HTMLElement {
    const card = ui.h('button', 'ws-new'), mark = ui.h('span', 'ws-new-mark');
    card.type = 'button';
    mark.append(icon(doc, 'plus'));
    card.append(mark, ui.h('span', 'sf-lockup-name', S.publishNew));
    card.addEventListener('click', () => publish({ publish: '' }), { signal });
    return card;
  }

  function draftCard(pack: PublishPack | undefined, draft: SavedDraft, item: WorkshopItem | undefined): HTMLElement {
    const title = draft.title.trim() || (item?.title ?? pack?.name ?? ''), kind = draft.item ? S.draftUpdate : S.draft;
    const retry = round('refresh', COMMON.retry, title, (button) => {
      button.disabled = true;
      shop.act('retryPublishing').catch((err) => problem(button, errText(err))).finally(() => { button.disabled = false; });
    });
    const card = tile(kit, { title, preview: draft.cover ?? item?.preview ?? pack?.cover ?? null }, kind, () => publish(draft.item ? { update: draft.item } : { publish: draft.pack! }));
    card.classList.add('ws-draft');
    const over = ui.h('span', 'ws-sending'), plate = ui.h('span', 'ws-plate'), ring = ui.h('span', 'ws-share'), sub = card.querySelector<HTMLElement>('.sf-lockup-sub')!;
    plate.append(ring, retry);
    over.append(plate);
    const drop = round('trash', S.dropDraft, title, async (button) => {
      if (!await ui.confirm({ title: S.dropDraftTitle(title), body: S.dropDraftBody, danger: true })) return;
      try { await shop.act('dropDraft', { key: draft.key }); } catch (err) { problem(button, errText(err)); return; }
      void read();
    }, 'ws-corner is-danger');
    card.append(over, drop);
    const open = card.querySelector<HTMLButtonElement>('.sf-tile-open')!;
    shop.follow(card, () => {
      const now = shop.status.publishing, own = now?.draft === draft.key ? now : null;
      const sending = own?.state === 'uploading', failed = own?.state === 'failed';
      over.hidden = !own || own.state === 'done';
      ring.hidden = !sending;
      open.disabled = drop.hidden = sending;
      retry.hidden = !failed;
      card.classList.toggle('is-failed', failed);
      if (sending) ring.style.setProperty('--ws-share', `${own.share * 100}%`);
      sub.textContent = sending ? S.uploadingShare(Math.floor(own.share * 100)) : failed ? S.uploadFailed : kind;
      sub.title = failed ? own.problem ?? '' : '';
    });
    return card;
  }

  function itemCard(item: WorkshopItem): HTMLElement {
    const note = joined(S.visibilities[item.visibility], S.subscribers(ui.fmt.count(item.subscribers)));
    const terms = round('external', S.agreement, item.title, () => {
      window.open(shop.status.publishing!.agreementUrl, '_blank', 'noreferrer');
      // where Steam tells when they are accepted, that ends it
      if (!shop.status.termsWanted) void shop.act('dismissPublishing').catch(() => {});
    });
    const card = tile(kit, item, note, () => kit.open(item.id), terms), sub = card.querySelector<HTMLElement>('.sf-lockup-sub')!;
    shop.follow(card, () => {
      const now = shop.status.publishing, waits = now?.state === 'done' && !!now.agreementUrl && now.id === item.id;
      terms.hidden = !waits;
      sub.textContent = waits ? S.waitsForTerms : note;
      sub.title = waits ? S.needsAgreement(item.title) : '';
      sub.classList.toggle('ws-caution', waits);
    });
    card.append(round('pencil', S.update, item.title, () => publish({ update: item.id }), 'ws-corner'));
    return card;
  }

  /** Counts the readings: an answer to an earlier one is dropped. */
  let reads = 0;
  async function read(): Promise<void> {
    const mine = ++reads;
    if (!list.childElementCount) list.append(...cardBones(kit, 4));
    try {
      const [items, packs, drafts] = await Promise.all([shop.call<WorkshopItem[]>('mine'), shop.call<PublishPack[]>('publishable'), shop.call<SavedDraft[]>('drafts')]);
      if (mine !== reads || signal.aborted) return;
      const cards = [
        ...drafts.sort((a, b) => b.at - a.at).map((d) => draftCard(packs.find((p) => p.id === d.pack), d, items.find((i) => i.id === d.item))),
        ...items.filter((i) => i.title).sort((a, b) => b.created - a.created).map(itemCard),
      ];
      list.replaceChildren(newCard(), ...cards);
      reading.ok();
    } catch (err) { if (mine === reads) reading.failed(err); }
  }
  let form = false;
  return {
    show(query, entered, again) {
      const shown = query.publish !== undefined || query.update !== undefined, closed = form && !shown;
      form = shown;
      if (entered || closed || again) void read();
    },
  };
}
