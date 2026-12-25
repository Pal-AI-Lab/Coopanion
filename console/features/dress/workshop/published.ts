/** 我发布的: an upload under way or what is left to do about the last one, the way to the publishing form, and the person's own items, private ones included. */
import type { PublishPack } from '../../../../packages/cortico-world-desktop-pet/src/workshop/api.ts';
import type { WorkshopItem } from '../../../../packages/cortico-world-desktop-pet/src/workshop/source.ts';
import { fold, resize } from '../../../base/motion.ts';
import { errText } from '../../../../shared/ui/errors.ts';
import { readFeedback } from '../../../base/ui/problem.ts';
import { S as COMMON } from '../../../base/ui/strings.ts';
import type { Listing } from './index.ts';
import { cardBones, day, nothing, picture, type Kit } from './parts.ts';
import { S } from './strings.ts';

/** `publish` opens the form for a pack; empty for one to be chosen there. */
export function published(kit: Kit, el: HTMLElement, publish: (pack: string) => void): Listing {
  const { ui, signal, shop, problem } = kit, doc = el.ownerDocument;
  const upload = ui.h('div', 'ws-upload'), head = ui.h('div', 'rowbar'), total = ui.h('p', 'ws-total grow'), list = ui.h('div', 'ws-mine');
  upload.setAttribute('role', 'status');
  head.append(total, ui.button(S.publishNew, { variant: 'primary', size: 'sm', onClick: () => publish('') }));
  const reading = readFeedback(doc, { signal, body: list, retry: () => read() });
  el.append(upload, head, reading.el, list);

  let state: string | undefined, bar: ReturnType<typeof ui.progress> | null = null;
  upload.hidden = true;
  shop.follow(upload, () => {
    const now = shop.status.publishing, before = state;
    state = now?.state;
    if (!now) { bar = null; if (before) fold(upload, false); return; }
    const say = (...parts: HTMLElement[]) => {
      if (before) { resize(upload, () => upload.replaceChildren(...parts)); return; }
      upload.replaceChildren(...parts);
      fold(upload, true);
    };
    if (now.state === 'uploading') {
      if (bar) { bar.setValue(now.share); return; }
      bar = ui.progress({ label: S.uploading(now.title), value: now.share });
      say(bar.el);
      return;
    }
    bar = null;
    const done = () => void shop.act('dismissPublishing').catch(() => {});
    if (before === 'uploading' && now.state === 'done') void read();
    // the item is in the list below: nothing more to say unless Steam wants its terms accepted
    if (now.state === 'done' && !now.agreementUrl) { done(); return; }
    const line = ui.msgline(now.state === 'done' ? S.needsAgreement(now.title) : `${S.uploadFailed(now.title)} ${now.problem ?? ''}`, now.state === 'failed');
    const acts = ui.h('div', 'rowbar');
    if (now.agreementUrl) {
      const link = ui.h('a', null, S.agreement);
      link.href = now.agreementUrl; link.target = '_blank'; link.rel = 'noreferrer';
      acts.append(link);
    }
    if (now.state === 'failed') {
      const again = ui.button(COMMON.retry, { size: 'sm', onClick: () => void shop.act('retryPublishing').catch((err) => problem(again, errText(err))) });
      acts.append(again);
    }
    acts.append(ui.button(S.dismiss, { size: 'sm', onClick: done }));
    say(line, acts);
  });

  function row(item: WorkshopItem, pack: string | undefined): HTMLElement {
    const box = ui.h('div', 'ws-mine-row'), main = ui.h('button', 'sf-lockup-main'), text = ui.h('span', 'sf-lockup-text');
    main.type = 'button';
    main.addEventListener('click', () => kit.open(item.id), { signal });
    text.append(ui.h('span', 'sf-lockup-name', item.title), ui.h('span', 'sf-lockup-sub', [S.visibilities[item.visibility], S.subscribers(ui.fmt.count(item.subscribers)), S.updatedOn(day(item.updated))].join(' · ')));
    main.append(picture(kit, item.preview, 'ws-row-img'), text);
    box.append(main);
    if (pack !== undefined) box.append(ui.button(S.update, { size: 'sm', onClick: () => publish(pack) }));
    return box;
  }

  /** Counts the readings: an answer to an earlier one is dropped. */
  let reads = 0;
  async function read(): Promise<void> {
    const mine = ++reads;
    if (!list.childElementCount) list.append(...cardBones(kit, 2));
    try {
      const [items, packs] = await Promise.all([shop.call<WorkshopItem[]>('mine'), shop.call<PublishPack[]>('publishable')]);
      if (mine !== reads || signal.aborted) return;
      total.textContent = items.length ? S.total(items.length) : '';
      list.replaceChildren(...items.length ? items.map((item) => row(item, packs.find((p) => p.item === item.id)?.id)) : [nothing(kit, S.nonePublished)]);
      reading.ok();
    } catch (err) { if (mine === reads) reading.failed(err); }
  }
  return { show(_query, entered) { if (entered) void read(); } };
}
