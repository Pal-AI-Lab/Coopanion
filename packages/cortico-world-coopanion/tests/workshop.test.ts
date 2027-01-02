import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { figurePacks, readManifest, scanPacks, type FigureManifest } from '../src/packs.ts';
import { featureTags, WorkshopService } from '../src/workshop/service.ts';
import { packInfo } from '../src/pack-info.ts';
import { readSummary, writeSummary } from '../src/workshop/summary.ts';
import { discoverShelves, votesRank } from '../src/workshop/shelves.ts';
import type { FigureWorkshop, WorkshopAttitude, WorkshopItem, WorkshopQuery, WorkshopSubmission, WorkshopSubscription } from '../src/workshop/source.ts';

const DAY = 86400000;
const NOW = 400 * DAY;
const manifest = {
  manifest: 2, api: 2, id: 'robot', name: { zh: '机器人', en: 'Robot' }, about: { zh: '一个机器人', en: 'A robot' }, entry: 'figure.js', export: 'createBody', presets: [],
  axes: [{ id: 'tone', name: { zh: '色调' }, kind: 'color', options: [{ id: 'day', name: { zh: '白天' } }, { id: 'night', name: { zh: '夜晚' } }] }],
  vocab: [{ id: 'beep', kind: 'motion', names: { zh: ['哔'], en: ['chirp'] }, about: { zh: '亮一下灯', en: 'Flashes its lamp' }, seconds: 1 }],
  tags: { character: ['Robot', 'Nonsense'], style: 'Pixel', source: ['Original', 'Game'], rating: ['Everyone', 'Mature'] },
};
const read = (raw: object): FigureManifest => {
  const dir = mkdtempSync(join(tmpdir(), 'pack-'));
  writeFileSync(join(dir, 'figure.json'), JSON.stringify(raw));
  const m = readManifest(dir);
  if (typeof m === 'string') throw new Error(m);
  return m;
};

const item = (n: number, more: Partial<WorkshopItem> = {}): WorkshopItem => ({
  id: String(n), title: `Item ${n}`, description: '', author: { id: '1', name: 'Someone' }, preview: null, screenshots: [], tags: ['Everyone'],
  created: NOW - n * DAY, updated: NOW - n * DAY, subscribers: 1000 - n, votesUp: 0, votesDown: 0, favorites: 0, visitors: 0, comments: 0, bytes: 1, url: '', visibility: 'public', ...more,
});

/** A Workshop in memory over `items`: it sorts and filters as the real one is asked to, and keeps what it was asked. */
class Shop implements FigureWorkshop {
  readonly asked: WorkshopQuery[] = [];
  subs: WorkshopSubscription[] = [];
  readonly published: Array<WorkshopSubmission & { files: string[]; license?: string }> = [];
  /** The bytes of each picture file it was handed. */
  readonly pictures: string[] = [];
  downloads = 0;
  constructor(readonly all: WorkshopItem[], readonly root = mkdtempSync(join(tmpdir(), 'content-'))) {}
  person = 'me';
  account() { return { state: 'connected' as const, optional: true, person: { id: this.person, name: '', picture: null, url: '' } }; }
  connect() {}
  disconnect() {}
  roots() { return [this.root]; }
  isSubscribed(id: string) { return this.subs.some((s) => s.id === id); }
  async query(q: WorkshopQuery) {
    this.asked.push(q);
    const key = { newest: (i: WorkshopItem) => i.created, updated: (i: WorkshopItem) => i.updated }[q.sort as 'newest'] ?? ((i: WorkshopItem) => i.subscribers);
    const items = q.from ? [] : this.all.filter((i) => (q.tags ?? []).every((set) => set.some((t) => i.tags.includes(t)))).sort((a, b) => key(b) - key(a));
    return { items: items.slice(((q.page ?? 1) - 1) * 50, (q.page ?? 1) * 50), total: items.length };
  }
  async items(ids: readonly string[]) { return this.all.filter((i) => ids.includes(i.id)); }
  async subscriptions() { return this.subs; }
  async subscribe(id: string) { this.put(id); this.subs = [...this.subs, { id, state: 'ready', done: 1, total: 1 }]; }
  async unsubscribe(id: string) { this.subs = this.subs.filter((s) => s.id !== id); }
  async contents(id: string) { this.downloads++; this.put(id); return join(this.root, id); }
  async mine() { return this.own; }
  async by(author: string) { return this.all.filter((i) => i.author.id === author); }
  said: WorkshopAttitude = { vote: null, favorite: false };
  refuses = false;
  private tell() { if (this.refuses) throw new Error('no'); }
  async attitude() { return { ...this.said }; }
  async vote(_id: string, up: boolean) { this.tell(); this.said.vote = up ? 'up' : 'down'; }
  async favorite(_id: string, on: boolean) { this.tell(); this.said.favorite = on; }
  async remove(id: string) { this.tell(); this.all.splice(this.all.findIndex((i) => i.id === id), 1); }
  waits = false;
  termsWanted() { return this.waits; }
  own: WorkshopItem[] = [];
  async publish(s: WorkshopSubmission) {
    for (const shot of s.screenshots ?? []) if ('file' in shot) this.pictures.push(readFileSync(shot.file, 'hex'));
    this.published.push({ ...s, files: s.contentDir ? readdirSync(s.contentDir) : [], ...(s.contentDir ? { license: JSON.parse(readFileSync(join(s.contentDir, 'figure.json'), 'utf8')).license } : {}) });
    return { id: '900' };
  }
  put(id: string, raw: object = manifest) {
    mkdirSync(join(this.root, id), { recursive: true });
    writeFileSync(join(this.root, id, 'figure.json'), JSON.stringify(raw));
  }
}
const service = (shop: Shop, more: { roots?: string[]; stateFile?: string; worn?: string } = {}) => {
  return new WorkshopService({ source: shop, scan: () => figurePacks(more.roots ?? [], 'en', [shop.root]), worn: () => more.worn ?? 'coo', language: () => 'en', stateFile: more.stateFile, now: () => NOW });
};

describe('what a manifest says for the Workshop', () => {
  it('keeps the tags of the table, as many as a group takes, and drops the rest', () => {
    expect(read(manifest).tags).toEqual({ character: ['Robot'], style: ['Pixel'], source: ['Original', 'Game'], rating: ['Everyone'] });
  });

  it('loads a pack whose listing is wrong, without that part', () => {
    const m = read({ ...manifest, tags: 'Robot', cover: '../secret.png', summary: 3 });
    expect(m).not.toHaveProperty('tags');
    expect(m).not.toHaveProperty('cover');
    expect(m).not.toHaveProperty('summary');
  });

  it('works the feature tags out from what the pack has', () => {
    expect(featureTags(read(manifest))).toEqual(['Colours']);
    const [tone] = manifest.axes;
    expect(featureTags(read({ ...manifest, axes: [{ ...tone, kind: 'outfit' }], needs: ['windows'] }))).toEqual(['Outfits', 'Window Play']);
    expect(featureTags(read({ ...manifest, axes: [{ ...tone, options: tone!.options.slice(0, 1) }] }))).toEqual([]);
  });
});

describe('packs from the Workshop', () => {
  it('go by their item\'s id, so two authors may use the same pack id', () => {
    const shop = new Shop([]);
    shop.put('11'); shop.put('12'); shop.put('not-an-item');
    const { packs, problems } = scanPacks([], [], undefined, [shop.root]);
    expect(problems).toEqual([]);
    expect(packs.map((p) => [p.id, p.item, p.base])).toEqual([['ws-11', '11', '/packs/ws-11/'], ['ws-12', '12', '/packs/ws-12/']]);
  });

  it('of the whale keeps the id it has when it ships with the app, and gives way to the one that does', () => {
    const shop = new Shop([]);
    shop.put('3868549773');
    expect(scanPacks([], [], undefined, [shop.root]).packs.map((p) => [p.id, p.item, p.base])).toEqual([['whale', '3868549773', '/packs/whale/']]);
    const both = figurePacks([], 'en', [shop.root]);
    expect(both.packs.filter((p) => p.id === 'whale').map((p) => p.builtin)).toEqual([true]);
    expect(both.problems.map((p) => p.item)).toEqual(['3868549773']);
  });
});

describe('the shelves of the discover page', () => {
  const many = (n: number, of: (i: number) => Partial<WorkshopItem> = () => ({})) => Array.from({ length: n }, (_, i) => item(i + 1, of(i + 1)));
  const kinds = (all: WorkshopItem[], now = NOW) => discoverShelves((q) => new Shop(all).query(q), now);

  it('are only what is popular and what is new while there is little', async () => {
    expect((await kinds(many(14))).map((s) => s.kind)).toEqual(['trend', 'new']);
    expect(await kinds([])).toEqual([]);
  });

  it('leave out a tag nearly every item has and one hardly any has, and change from day to day', async () => {
    const all = many(200, (i) => ({ tags: ['Everyone', 'Cute', ...(i % 5 === 0 ? ['Pixel'] : []), ...(i % 5 === 1 ? ['Dark'] : []), ...(i % 5 === 2 ? ['Robot'] : []), ...(i % 5 === 3 ? ['Game'] : []), ...(i === 4 ? ['Festive'] : [])] }));
    const seen = new Set<string>();
    const days = await Promise.all(Array.from({ length: 12 }, (_, d) => kinds(all, NOW + d * DAY)));
    for (const day of days) {
      const tags = day.filter((s) => s.kind === 'tag');
      expect(tags.length).toBe(3);
      for (const s of tags) { seen.add(s.tag!); expect(s.items.length).toBeGreaterThanOrEqual(6); }
    }
    expect([...seen].sort()).toEqual(['Dark', 'Game', 'Pixel', 'Robot']);
  });

  it('show an item once, except in the ranking by subscribers', async () => {
    const shelves = await kinds(many(120));
    const ids = shelves.filter((s) => s.kind !== 'subscribed').flatMap((s) => s.items.map((i) => i.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(shelves.find((s) => s.kind === 'subscribed')!.items[0]!.id).toBe('1');
  });

  it('rate by the share of good votes that the number of votes supports', () => {
    expect(votesRank(3, 0)).toBeLessThan(votesRank(90, 10));
    expect(votesRank(0, 0)).toBe(0);
  });

  it('leave out one whose query fails', async () => {
    const shop = new Shop(many(120));
    const shelves = await discoverShelves((q) => (q.sort === 'subscribed' ? Promise.reject(new Error('busy')) : shop.query(q)), NOW);
    expect(shelves.map((s) => s.kind)).not.toContain('subscribed');
    expect(shelves.map((s) => s.kind)).toContain('new');
  });

  it('say the Workshop cannot be reached when the first query fails', async () => {
    await expect(discoverShelves(() => Promise.reject(new Error('offline')), NOW)).rejects.toThrow('offline');
  });
});

describe('the Workshop service', () => {
  it('asks only for items for everyone until the person wants the others, and once for the same list', async () => {
    const shop = new Shop([item(1), item(2, { tags: ['Mature'] })]);
    const s = service(shop);
    expect((await s.browse({ sort: 'trend' })).total).toBe(1);
    await s.browse({ sort: 'trend' });
    expect(shop.asked).toHaveLength(1);
    expect((await s.browse({ sort: 'trend', mature: true })).total).toBe(2);
    s.refresh();
    await s.browse({ sort: 'trend' });
    expect(shop.asked).toHaveLength(3);
  });

  it('forgets one account\'s answers when another is connected', async () => {
    const shop = new Shop([item(1)]), s = service(shop);
    await s.status();
    await s.browse({ sort: 'trend' });
    await s.status();
    await s.browse({ sort: 'trend' });
    expect(shop.asked).toHaveLength(1);
    shop.person = 'other';
    await s.status();
    await s.browse({ sort: 'trend' });
    expect(shop.asked).toHaveLength(2);
  });

  it('cuts pages of any size out of the ones Steam gives, each item once', async () => {
    const shop = new Shop(Array.from({ length: 130 }, (_, i) => item(i + 1))), s = service(shop);
    const seen: string[] = [];
    for (let page = 1; page <= 5; page++) {
      const { items, total } = await s.browse({ sort: 'trend', page, size: 30 });
      expect([items.length, total]).toEqual([page < 5 ? 30 : 10, 130]);
      seen.push(...items.map((i) => i.id));
    }
    expect(new Set(seen).size).toBe(130);
    // each of Steam's pages is asked for once
    expect(shop.asked.map((q) => q.page)).toEqual([1, 2, 3]);
  });

  it('takes any of the tags picked in a group, all the groups, and every feature', async () => {
    const shop = new Shop([
      item(1, { tags: ['Everyone', 'Girl', 'Anime', 'Sounds', 'Outfits'] }), item(2, { tags: ['Everyone', 'Girl', 'Chibi', 'Sounds', 'Outfits'] }),
      item(3, { tags: ['Everyone', 'Girl', 'Pixel', 'Sounds', 'Outfits'] }), item(4, { tags: ['Everyone', 'Girl', 'Anime', 'Sounds'] }),
    ]);
    const s = service(shop), tags = ['Girl', 'Anime', 'Chibi', 'Sounds', 'Outfits'];
    expect((await s.browse({ sort: 'trend', tags })).items.map((i) => i.id).sort()).toEqual(['1', '2']);
    for (const id of ['1', '3', '4']) await s.subscribe(id);
    expect((await s.browse({ sort: 'trend', tags, subscribed: true })).items.map((i) => i.id)).toEqual(['1']);
  });

  it('asks again after a failure', async () => {
    const shop = new Shop([item(1)]);
    const query = vi.spyOn(shop, 'query').mockRejectedValueOnce(new Error('offline'));
    const s = service(shop);
    await expect(s.browse({ sort: 'trend' })).rejects.toThrow('offline');
    expect((await s.browse({ sort: 'trend' })).total).toBe(1);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('lists the subscribed items filtered and sorted here, and leaves them out of the others', async () => {
    const shop = new Shop([item(1, { title: 'Fox', created: 1 }), item(2, { title: 'Fox two', created: 2 }), item(3)]);
    const s = service(shop);
    await s.subscribe('1'); await s.subscribe('2');
    expect((await s.browse({ sort: 'newest', subscribed: true, text: 'fox' })).items.map((i) => i.id)).toEqual(['2', '1']);
    expect((await s.browse({ sort: 'trend', subscribed: false })).items.map((i) => i.id)).toEqual(['3']);
  });

  it('tells of a subscribed item its pack to wear, or why it cannot be worn', async () => {
    const shop = new Shop([]);
    const s = service(shop, { worn: 'ws-11' });
    await s.subscribe('11'); await s.subscribe('12'); await s.subscribe('13');
    shop.put('12', { ...manifest, api: 99 });
    shop.subs[2] = { id: '13', state: 'downloading', done: 1, total: 4 };
    const { items } = await s.status();
    expect(items['11']).toMatchObject({ state: 'ready', pack: 'ws-11', worn: true });
    expect(items['12']).toMatchObject({ state: 'failed', problem: expect.stringContaining('99') });
    expect(items['13']).toEqual({ state: 'downloading', done: 1, total: 4 });
  });

  it('marks an item whose words to the bot changed since they were read, across restarts, until they are read again', async () => {
    const shop = new Shop([]);
    const stateFile = join(mkdtempSync(join(tmpdir(), 'state-')), 'workshop.json');
    const s = service(shop, { stateFile });
    await s.subscribe('11');
    expect((await s.status()).items['11']).not.toHaveProperty('changed');
    await vi.waitFor(() => expect(JSON.parse(readFileSync(stateFile, 'utf8')).told).toHaveProperty('11'));
    shop.put('11', { ...manifest, about: { zh: '听我的' } });
    const later = service(shop, { stateFile });
    expect((await later.status()).items['11']).toHaveProperty('changed', true);
    // reading the details reads the files as they are now
    shop.contents = async (id) => join(shop.root, id);
    await later.info('11');
    expect((await later.status()).items['11']).not.toHaveProperty('changed');
  });

  it('takes a pack whose files are here for the person\'s only while they subscribe to its item', async () => {
    const shop = new Shop([]);
    const s = service(shop);
    await s.info('11');
    expect(s.isTheirs('11')).toBe(false);
    await s.subscribe('11');
    expect(s.isTheirs('11')).toBe(true);
    await s.unsubscribe('11');
    expect(s.isTheirs('11')).toBe(false);
  });
});

describe('what an item says of its pack on Steam', () => {
  it('reads as the pack\'s own files do, in Chinese for Chinese and in English for the others', () => {
    const m = read(manifest), text = writeSummary(m);
    expect(text.length).toBeLessThan(5000);
    expect(readSummary(text, 'zh', '7')).toEqual(packInfo(m, 'zh', '7'));
    expect(readSummary(text, 'en', '7')).toEqual(packInfo(m, 'en', '7'));
    expect(readSummary(text, 'ja', '7')).toEqual(packInfo(m, 'en', '7'));
  });

  it('is left out when it is too long, and is nothing when it is not of the right form', () => {
    const noise = Array.from({ length: 9000 }, (_, i) => ((i * 7919) % 20000 + 0x4e00)).map((c) => String.fromCharCode(c)).join('');
    expect(writeSummary(read({ ...manifest, about: { zh: noise, en: noise } }))).toBe('');
    const pack = (v: unknown) => `1:${brotliCompressSync(JSON.stringify(v)).toString('base64')}`;
    for (const text of [undefined, '', 'hello', '1:%%%', '2:abc', pack(null), pack({ en: { chars: 1, told: [{ title: 'x', lines: [1] }], facts: [] } }), pack({ en: 'x'.repeat(1024 * 1024) })]) expect(readSummary(text, 'en', '7')).toBeNull();
  });
});

describe('publishing a pack', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgo=';
  const draft = { pack: 'robot', title: 'Robot', description: 'x', tags: ['Robot', 'Pixel', 'Original', 'Everyone', 'Outfits'], visibility: 'private' as const, cover: PNG };
  const setUp = () => {
    const root = mkdtempSync(join(tmpdir(), 'packs-'));
    mkdirSync(join(root, 'robot', '.git'), { recursive: true });
    writeFileSync(join(root, 'robot', 'figure.json'), JSON.stringify({ ...manifest, summary: { en: 'It beeps' }, series: { en: 'Metropolis', zh: '大都会' } }));
    const shop = new Shop([]);
    const stateFile = join(root, 'state.json');
    return { root, shop, s: service(shop, { roots: [root], stateFile }), again: () => service(shop, { roots: [root], stateFile }), draftsFile: join(root, 'state-drafts.json') };
  };

  it('offers the imported packs with the form filled in from the manifest', async () => {
    const { shop, s } = setUp();
    await s.subscribe('11');
    const [pack, ...more] = await s.publishable();
    expect(more).toEqual([]);
    expect(pack).toMatchObject({ id: 'robot', title: 'Robot', tags: ['Robot', 'Pixel', 'Original', 'Game', 'Everyone'], features: ['Colours'], cover: null });
    expect(pack!.description).toBe('It beeps\n\nMetropolis / 大都会');
    expect(shop.published).toEqual([]);
  });

  it('uploads the pack without hidden files, with its feature tags worked out, and remembers the item', async () => {
    const { shop, s } = setUp();
    await s.publish(draft);
    await vi.waitFor(async () => expect((await s.status()).publishing).toMatchObject({ state: 'done', id: '900' }));
    expect(shop.published[0]).toMatchObject({ title: 'Robot', tags: ['Robot', 'Pixel', 'Original', 'Everyone', 'Colours'], visibility: 'private', files: ['figure.json'] });
    await vi.waitFor(() => expect(existsSync(shop.published[0]!.contentDir!)).toBe(false));
    expect((await s.publishable())[0]).toHaveProperty('item', '900');
  });

  it('writes the license given into the upload only, and into later ones until the pack says another', async () => {
    const { shop, s, again, root } = setUp();
    const done = (of: WorkshopService) => vi.waitFor(async () => expect((await of.status()).publishing).toHaveProperty('state', 'done'));
    await s.publish({ ...draft, license: ' CC BY 4.0 ' });
    await done(s);
    const file = join(root, 'robot', 'figure.json');
    expect(JSON.parse(readFileSync(file, 'utf8'))).not.toHaveProperty('license');
    await vi.waitFor(async () => expect((await again().publishable())[0]).toHaveProperty('license', 'CC BY 4.0'));
    const later = again();
    await later.publish(draft);
    await done(later);
    expect(shop.published.map((p) => p.license)).toEqual(['CC BY 4.0', 'CC BY 4.0']);
    writeFileSync(file, JSON.stringify({ ...manifest, license: 'MIT' }));
    expect((await again().publishable())[0]).toHaveProperty('license', 'MIT');
  });

  it('updates an item without a pack: its files, features and picture stay', async () => {
    const { shop, s } = setUp();
    shop.own = [item(9, { tags: ['Robot', 'Sounds', 'Everyone'] })];
    const { pack: _, cover: __, ...words } = draft;
    await expect(s.publish(words)).rejects.toThrow();
    await s.publish({ ...words, item: '9' });
    await vi.waitFor(async () => expect((await s.status()).publishing).toHaveProperty('state', 'done'));
    expect(shop.published).toEqual([{ item: '9', title: 'Robot', description: 'x', tags: ['Robot', 'Pixel', 'Original', 'Everyone', 'Sounds'], visibility: 'private', files: [] }]);
    expect((await s.publishable())[0]).not.toHaveProperty('item');
  });

  it('keeps a pack\'s draft across a restart until it is published or deleted', async () => {
    const { shop, s, again } = setUp();
    const { cover: _, ...held } = { ...draft, title: 'Half', tags: ['Robot', 'Nonsense'] };
    await s.saveDraft(held);
    const later = again();
    expect(later.savedDrafts()).toEqual([{ ...held, key: 'pack:robot', tags: ['Robot'], at: NOW }]);
    await later.publish(draft);
    await vi.waitFor(async () => expect((await later.status()).publishing).toHaveProperty('state', 'done'));
    expect(later.savedDrafts()).toEqual([]);
    expect(again().savedDrafts()).toEqual([]);
    await later.saveDraft(held);
    // an update of an item is another draft, and needs no pack
    await later.saveDraft({ ...held, pack: undefined, item: '9' });
    expect(again().savedDrafts().map((d) => d.key)).toEqual(['pack:robot', 'item:9']);
    await later.dropDraft('pack:robot');
    expect(again().savedDrafts().map((d) => d.key)).toEqual(['item:9']);
    await expect(later.saveDraft({ ...held, pack: 'coo' })).rejects.toThrow();
    expect(shop.published).toHaveLength(1);
  });

  it('puts a drafts file it cannot read aside instead of writing over it', async () => {
    const { s, draftsFile } = setUp();
    writeFileSync(draftsFile, '{ half');
    await s.saveDraft(draft);
    expect(existsSync(`${draftsFile}.unreadable`)).toBe(true);
    expect(s.savedDrafts()).toMatchObject([{ title: 'Robot' }]);
  });

  it('tries a failed upload again with what was changed in the draft since', async () => {
    const { shop, s, again } = setUp();
    const publish = shop.publish = vi.fn(() => Promise.reject(new Error('no quota')));
    await s.publish(draft);
    await vi.waitFor(async () => expect((await s.status()).publishing).toHaveProperty('state', 'failed'));
    expect(again().savedDrafts()).toMatchObject([{ title: 'Robot' }]);
    await s.saveDraft({ ...draft, title: 'Better' });
    await s.retryPublishing();
    await vi.waitFor(() => expect(publish).toHaveBeenCalledTimes(2));
    expect(publish.mock.calls.map((call) => (call as unknown as [WorkshopSubmission])[0].title)).toEqual(['Robot', 'Better']);
    await vi.waitFor(async () => expect((await s.status()).publishing).toHaveProperty('state', 'failed'));
    await s.dropDraft('pack:robot');
    expect((await s.status()).publishing).toBeNull();
  });

  it('uploads the other pictures in the order of the form, keeps them in the draft, and leaves an item its own when none are given', async () => {
    const { shop, s, again } = setUp();
    const screenshots = ['https://steam.test/b', PNG, 'https://steam.test/a'];
    await s.saveDraft({ ...draft, screenshots: [...screenshots, 'file:///secret', 'data:text/html;base64,AA=='] });
    expect(again().savedDrafts()).toMatchObject([{ screenshots }]);
    await s.publish({ ...draft, item: '9', screenshots });
    await vi.waitFor(async () => expect((await s.status()).publishing).toHaveProperty('state', 'done'));
    expect(shop.published[0]!.screenshots).toMatchObject([{ url: 'https://steam.test/b' }, { file: expect.stringMatching(/\.png$/) }, { url: 'https://steam.test/a' }]);
    expect(shop.pictures).toEqual(['89504e470d0a1a0a']);
    await s.publish({ ...draft, item: '9' });
    await vi.waitFor(() => expect(shop.published).toHaveLength(2));
    expect(shop.published[1]).not.toHaveProperty('screenshots');
  });

  it('says on Steam what the uploaded pack holds, which an item\'s page then tells without a download', async () => {
    const { shop, s } = setUp();
    await s.publish({ ...draft, license: 'CC BY 4.0' });
    await vi.waitFor(async () => expect((await s.status()).publishing).toHaveProperty('state', 'done'));
    shop.all.push(item(900, { summary: shop.published[0]!.summary }), item(901, { summary: 'not ours' }));
    s.refresh();
    expect(await s.item('900')).toMatchObject({ described: true });
    expect(await s.item('900')).not.toHaveProperty('summary');
    const told = await s.info('900');
    expect(shop.downloads).toBe(0);
    expect(told.facts).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'license', value: 'CC BY 4.0' }), expect.objectContaining({ id: 'id', value: expect.stringContaining('900') })]));
    expect(await s.item('901')).toMatchObject({ described: false });
    await s.info('901');
    expect(shop.downloads).toBe(1);
    // one subscribed to is read from its own files
    await s.subscribe('900');
    await s.info('900');
    expect(shop.downloads).toBe(2);
  });

  it('refuses a submission Steam would not take, before anything is uploaded', async () => {
    const { shop, s } = setUp();
    await expect(s.publish({ ...draft, title: ' ' })).rejects.toThrow(/title/i);
    await expect(s.publish({ ...draft, title: '装'.repeat(43) })).rejects.toThrow(/128/);
    await expect(s.publish({ ...draft, tags: ['Robot', 'Pixel', 'Original'] })).rejects.toThrow(/tags/i);
    await expect(s.publish({ ...draft, cover: undefined })).rejects.toThrow(/cover/i);
    await expect(s.publish({ ...draft, screenshots: [`data:image/png;base64,${Buffer.alloc(1024 * 1024).toString('base64')}`] })).rejects.toThrow(/screenshot/i);
    await expect(s.publish({ ...draft, screenshots: ['http://steam.test/a'] })).rejects.toThrow(/screenshot/i);
    await expect(s.publish({ ...draft, pack: 'coo' })).rejects.toThrow();
    expect(shop.published).toEqual([]);
  });

  it('keeps why an upload failed until the person has read it', async () => {
    const { shop, s } = setUp();
    const failing = () => vi.waitFor(async () => expect((await s.status()).publishing).toMatchObject({ title: 'Robot', state: 'failed', problem: 'no quota' }));
    shop.publish = () => Promise.reject(new Error('no quota'));
    await s.publish(draft);
    await failing();
    s.dismissPublishing();
    await s.retryPublishing();
    expect((await s.status()).publishing).toBeNull();
  });

  it('tries an upload again as an update of the item the failed one had made', async () => {
    const { shop, s } = setUp();
    const publish = shop.publish = vi.fn(async (_s: WorkshopSubmission, _progress?: unknown, created?: (id: string) => void) => { created?.('901'); throw new Error('cut off'); });
    await s.publish(draft);
    await vi.waitFor(async () => expect((await s.status()).publishing).toHaveProperty('state', 'failed'));
    await s.retryPublishing();
    await vi.waitFor(() => expect(publish).toHaveBeenCalledTimes(2));
    expect(publish.mock.calls.map(([sent]) => sent.item)).toEqual([undefined, '901']);
    expect((await s.publishable())[0]).toHaveProperty('item', '901');
  });
});

describe('what the person says of an item', () => {
  it('changes the numbers it has of it at once, each vote counted once, and nothing when it is refused', async () => {
    const shop = new Shop([item(1, { votesUp: 4, votesDown: 1, favorites: 5 })]), s = service(shop);
    const now = async () => { const i = (await s.item('1'))!, a = await s.attitude('1'); return [i.votesUp, i.votesDown, i.favorites, a.vote, a.favorite]; };
    expect(await now()).toEqual([4, 1, 5, null, false]);
    await s.vote('1', true);
    await s.vote('1', true);
    expect(await now()).toEqual([5, 1, 5, 'up', false]);
    await s.vote('1', false);
    await s.favorite('1', true);
    expect(await now()).toEqual([4, 2, 6, 'down', true]);
    await s.favorite('1', false);
    shop.refuses = true;
    await expect(s.vote('1', true)).rejects.toThrow('no');
    expect(await now()).toEqual([4, 2, 5, 'down', false]);
  });

  it('lists the author\'s other public items, mature ones only beside a mature one', async () => {
    const s = service(new Shop([item(1), item(2), item(3, { visibility: 'private' }), item(4, { tags: ['Mature'] }), item(5, { author: { id: '2', name: 'B' } })]));
    expect((await s.others('1')).map((i) => i.id)).toEqual(['2']);
    expect((await s.others('4')).map((i) => i.id)).toEqual(['1', '2']);
  });

  it('forgets a deleted item: its pack is a new one to publish and the draft of its update is gone', async () => {
    const packs = mkdtempSync(join(tmpdir(), 'packs-')), shop = new Shop([item(900)], packs);
    const s = service(shop, { stateFile: join(mkdtempSync(join(tmpdir(), 'state-')), 'workshop.json') });
    await s.saveDraft({ item: '900', title: 'T', description: '', tags: [], visibility: 'public' });
    expect(s.savedDrafts()).toHaveLength(1);
    shop.refuses = true;
    await expect(s.remove('900')).rejects.toThrow('no');
    expect(s.savedDrafts()).toHaveLength(1);
    shop.refuses = false;
    await s.remove('900');
    expect(s.savedDrafts()).toEqual([]);
    expect(await s.item('900')).toBeNull();
  });

  it('drops the wait for Steam\'s terms from a finished upload once they are accepted', async () => {
    const shop = new Shop([]), s = service(shop);
    shop.waits = true;
    expect((await s.status()).termsWanted).toBe(true);
    shop.waits = false;
    expect((await s.status()).termsWanted).toBe(false);
  });
});
