/** 我发布的: how the last upload went, the way to the publishing form, and the person's own items, private ones included. */
import type { PublishPack } from '../../../../packages/cortico-world-desktop-pet/src/workshop/api.ts';
import type { WorkshopItem } from '../../../../packages/cortico-world-desktop-pet/src/workshop/source.ts';
import { fold, resize } from '../../../base/motion.ts';
import { listProblem } from '../../../base/ui/problem.ts';
import { S as COMMON } from '../../../base/ui/strings.ts';
import type { Listing } from './index.ts';
import { cardBones, date, messageOf, nothing, number, picture, type Kit } from './parts.ts';
import { S } from './strings.ts';

/** `publish` opens the form for a pack; empty for one to be chosen there. */
export function published(kit: Kit, el: HTMLElement, publish: (pack: string) => void): Listing {
  const { ui, signal, shop } = kit, doc = el.ownerDocument;
  const upload = ui.h('div', 'ws-upload'), head = ui.h('div', 'rowbar'), total = ui.h('p', 'ws-total grow'), list = ui.h('div', 'ws-mine');
  upload.setAttribute('role', 'status');
  head.append(total, ui.button(S.publishNew, { variant: 'primary', size: 'sm', onClick: () => publish('') }));
  el.append(upload, head, list);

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
    const line = ui.msgline(now.state === 'done' ? S.uploaded(now.title) : `${S.uploadFailed(now.title)} ${now.problem ?? ''}`, now.state === 'failed');
    const acts = ui.h('div', 'rowbar');
    if (now.agreementUrl) {
      const link = ui.h('a', null, S.agreement);
      link.href = now.agreementUrl; link.target = '_blank'; link.rel = 'noreferrer';
      acts.append(link);
    }
    acts.append(ui.button(S.dismiss, { size: 'sm', onClick: () => void shop.act('dismissPublishing').catch(() => {}) }));
    say(line, acts);
    if (before === 'uploading' && now.state === 'done') void read();
  });

  function row(item: WorkshopItem, pack: string | undefined): HTMLElement {
    const box = ui.h('div', 'ws-mine-row'), main = ui.h('button', 'sf-lockup-main'), text = ui.h('span', 'sf-lockup-text');
    main.type = 'button';
    main.addEventListener('click', () => kit.open(item.id), { signal });
    text.append(ui.h('span', 'sf-lockup-name', item.title), ui.h('span', 'sf-lockup-sub', [S.visibilities[item.visibility], S.subscribers(number(item.subscribers)), S.updatedOn(date(item.updated))].join(' · ')));
    main.append(picture(kit, item.preview, 'ws-row-img'), text);
    box.append(main);
    if (pack !== undefined) box.append(ui.button(S.update, { size: 'sm', onClick: () => publish(pack) }));
    return box;
  }

  let reading = 0;
  async function read(): Promise<void> {
    const mine = ++reading;
    if (!list.childElementCount) list.append(...cardBones(kit, 2));
    let rows: HTMLElement[], count = '';
    try {
      const [items, packs] = await Promise.all([shop.call<WorkshopItem[]>('mine'), shop.call<PublishPack[]>('publishable')]);
      rows = items.map((item) => row(item, packs.find((p) => p.item === item.id)?.id));
      if (rows.length) count = S.total(rows.length); else rows = [nothing(kit, S.nonePublished)];
    } catch (err) {
      rows = [listProblem(doc, messageOf(err), COMMON.retry, () => read())];
    }
    if (mine !== reading || signal.aborted) return;
    total.textContent = count;
    list.replaceChildren(...rows);
  }
  return { show(_query, entered) { if (entered) void read(); } };
}
