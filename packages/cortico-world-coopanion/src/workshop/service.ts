/**
 * The Workshop as the settings window uses it: the embedding app's `FigureWorkshop` with answers kept for a while,
 * the items here matched to the packs the World loaded, and packs prepared for publishing.
 */
import { createHash } from 'node:crypto';
import { existsSync, renameSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rename, rm, stat, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join } from 'node:path';
import type { Language } from 'cortico/core/language.ts';
import { readTextFile } from 'cortico/core/util.ts';
import { petText } from '../i18n/index.ts';
import { packInfo, type PackInfo } from '../pack-info.ts';
import { MANIFEST_FILE, nameIn, readManifest, type FigureManifest, type FigurePack, type Names, type PackProblem, type PackScan } from '../packs.ts';
import type { PublishDraft, PublishPack, SavedDraft, WorkshopBrowse, WorkshopItemPage, WorkshopItemState, WorkshopListing, WorkshopPublishing, WorkshopStatus } from './api.ts';
import { afterFavorite, afterVote, type Standing } from './attitude.ts';
import { discoverShelves, votesRank, type WorkshopShelf } from './shelves.ts';
import { WORKSHOP_PAGE, type FigureWorkshop, type WorkshopAttitude, type WorkshopItem, type WorkshopQuery, type WorkshopSubscription, type WorkshopVisibility } from './source.ts';
import { readSummary, writeSummary } from './summary.ts';
import { TAG_GROUPS, TAG_LIMITS, tagSets, tagsIn, type TagGroup, type WorkshopTag } from './tags.ts';

/** How long an answer of the Workshop is shown again without asking. */
const KEEP_MS = 15 * 60_000;
/** Steam's limits: a title and a description in bytes of UTF-8, and the size and types of a card's picture. */
const TITLE_MAX = 128;
const DESCRIPTION_MAX = 8000;
const COVER_MAX = 1024 * 1024;
const COVER_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif' };

interface WorkshopServiceOptions {
  source: FigureWorkshop;
  /** The packs as the World scans them, those of items not subscribed to included, and why packs did not load. */
  scan(): PackScan;
  /** The figure the pet wears. */
  worn(): string;
  language(): Language;
  /** Where what the person last saw of each item, which item each pack was published as, and the license given to it then, is kept; their drafts are in a file beside it. */
  stateFile?: string;
  now?(): number;
}

/** `licenses`: by `licenseKey`, what was published in place of what the manifest says. */
interface Saved { told: Record<string, string>; published: Record<string, string>; licenses: Record<string, string> }

const VISIBILITIES: readonly WorkshopVisibility[] = ['public', 'unlisted', 'friends', 'private'];
const PICTURE = /^data:image\/(png|jpeg|gif);base64,([A-Za-z0-9+/=]+)$/;

/** The Workshop's feature tags of a pack. */
export function featureTags(m: FigureManifest): WorkshopTag[] {
  const choice = m.axes.filter((a) => a.options.length > 1);
  // an axis that does not say what it changes: colour when its options are given by a colour and no picture
  const colour = (a: typeof choice[number]) => (a.kind ? a.kind === 'color' : a.options.every((o) => o.accent && !o.thumb));
  return [
    ...(choice.some((a) => !colour(a)) ? ['Outfits' as const] : []),
    ...(choice.some(colour) ? ['Colours' as const] : []),
    ...(Object.keys(m.sounds).length ? ['Sounds' as const] : []),
    ...(m.moves.length ? ['Special Moves' as const] : []),
    ...(m.needs.includes('windows') ? ['Window Play' as const] : []),
  ];
}

export class WorkshopService {
  private readonly answers = new Map<string, { at: number; value: Promise<unknown> }>();
  private publishing: WorkshopPublishing | null = null;
  /** The account the kept answers were given to. */
  private asked: string | undefined;
  /** Whether Steam's terms were to be accepted when last asked. */
  private termsWanted = false;
  /** What `publishing` uploads, kept so that a failed upload can be tried again. */
  private draft: PublishDraft | null = null;
  private saved: Saved | null = null;
  private drafts: Record<string, SavedDraft> | null = null;

  constructor(private readonly opts: WorkshopServiceOptions) {}

  private get source(): FigureWorkshop { return this.opts.source; }
  private get t() { return petText(this.opts.language()).workshop; }
  private now(): number { return this.opts.now?.() ?? Date.now(); }

  /** Whether a pack in the Workshop's directories is the person's: the files of an item only looked at, or unsubscribed from, stay there until Steam deletes them. */
  isTheirs(item: string): boolean {
    return this.source.isSubscribed(item);
  }

  /** `ask`'s answer, or the one it gave under `key` within KEEP_MS; a failure is not kept. */
  private keep<T>(key: string, ask: () => Promise<T>): Promise<T> {
    for (const [old, { at }] of this.answers) if (this.now() - at >= KEEP_MS) this.answers.delete(old);
    const had = this.answers.get(key);
    if (had) return had.value as Promise<T>;
    const value = ask();
    const entry = { at: this.now(), value };
    this.answers.set(key, entry);
    value.catch(() => { if (this.answers.get(key) === entry) this.answers.delete(key); });
    return value;
  }

  /** Forgets the kept answers: the person asked for the list again, or changed what is in it. */
  refresh(): void { this.answers.clear(); }

  private query(q: WorkshopQuery, mature: boolean): Promise<WorkshopListing> {
    const asked: WorkshopQuery = { ...q, tags: [...(q.tags ?? []), ...(mature ? [] : [['Everyone']])] };
    return this.keep(JSON.stringify(asked), () => this.source.query(asked));
  }

  /** The shelves of 发现, of items for everyone only. */
  async discover(): Promise<{ shelves: WorkshopShelf[] }> {
    return { shelves: await discoverShelves((q) => this.query(q, false), this.now()) };
  }

  async browse({ mature = false, subscribed, tags = [], page = 1, size = WORKSHOP_PAGE, ...q }: WorkshopBrowse): Promise<WorkshopListing> {
    const sets = tagSets(tags), most = Math.min(WORKSHOP_PAGE, Math.max(1, Math.trunc(size)));
    const from = (Math.max(1, Math.trunc(page)) - 1) * most, to = from + most;
    /** The items `from` to `to`, out of the one or two pages of the Workshop's that hold them. */
    const slice = async (): Promise<WorkshopListing> => {
      const ask = (n: number) => this.query({ ...q, tags: sets, page: n + 1 }, mature);
      const first = Math.floor(from / WORKSHOP_PAGE), start = first * WORKSHOP_PAGE, end = start + WORKSHOP_PAGE;
      const { items, total } = await ask(first);
      const next = to > end && total > end ? (await ask(first + 1)).items.slice(0, to - end) : [];
      return { items: [...items.slice(from - start, to - start), ...next], total };
    };
    if (subscribed === undefined) return slice();
    const ids = (await this.source.subscriptions()).map((s) => s.id);
    if (!subscribed) {
      const found = await slice();
      return { ...found, items: found.items.filter((i) => !ids.includes(i.id)) };
    }
    const text = q.text?.trim().toLowerCase();
    const items = (ids.length ? await this.keep(`items ${[...ids].sort().join(' ')}`, () => this.source.items(ids)) : [])
      .filter((i) => sets.every((set) => set.some((t) => i.tags.includes(t))) && (!text || `${i.title}\n${i.description}\n${i.author.name}`.toLowerCase().includes(text)));
    // the Workshop does not sort this list: the numbers of the items do
    const value: Record<string, (i: WorkshopItem) => number> = {
      newest: (i) => i.created, updated: (i) => i.updated, rating: (i) => votesRank(i.votesUp, i.votesDown),
    };
    const by = value[q.sort] ?? ((i: WorkshopItem) => i.subscribers);
    return { items: [...items].sort((a, b) => by(b) - by(a)).slice(from, to), total: items.length };
  }

  /** Null: Steam has no such item, or no longer. */
  async item(id: string): Promise<WorkshopItemPage | null> {
    const found = await this.oneItem(id);
    if (!found) return null;
    const { summary, ...item } = found;
    return { ...item, described: readSummary(summary, this.opts.language(), id) !== null };
  }

  private async oneItem(id: string): Promise<WorkshopItem | undefined> {
    return (await this.keep(`items ${id}`, () => this.source.items([id])))[0];
  }

  mine(): Promise<WorkshopItem[]> {
    return this.keep('mine', () => this.source.mine());
  }

  async status(): Promise<WorkshopStatus> {
    const { packs, problems } = this.opts.scan(), worn = this.opts.worn();
    const items: WorkshopStatus['items'] = {}, account = this.source.account();
    if (account.person && account.person.id !== this.asked) {
      if (this.asked !== undefined) this.refresh();
      this.asked = account.person.id;
    }
    for (const sub of await this.source.subscriptions()) {
      items[sub.id] = this.stateOf(sub, packs, problems, worn);
    }
    const termsWanted = this.source.termsWanted();
    if (this.termsWanted && !termsWanted && this.publishing?.state === 'done') delete this.publishing.agreementUrl;
    this.termsWanted = termsWanted;
    return { account, items, publishing: this.publishing, termsWanted };
  }

  private stateOf(sub: WorkshopSubscription, packs: FigurePack[], problems: PackProblem[], worn: string): WorkshopItemState {
    const { id: _, ...state } = sub;
    if (sub.state !== 'ready') return state;
    const pack = packs.find((p) => p.item === sub.id);
    if (!pack) return { ...state, state: 'failed', problem: problems.find((p) => p.item === sub.id)?.reason ?? this.t.noPack };
    const hash = toldHash(pack.manifest), seen = this.memory().told[sub.id];
    if (seen === undefined) this.remember((s) => { s.told[sub.id] = hash; });
    return { ...state, pack: pack.id, ...(pack.id === worn ? { worn: true } : {}), ...(seen !== undefined && seen !== hash ? { changed: true } : {}) };
  }

  /** The public items of the same author as `id`'s, mature ones only beside a mature one. */
  async others(id: string): Promise<WorkshopItem[]> {
    const item = await this.oneItem(id);
    if (!item) return [];
    const all = await this.keep(`by ${item.author.id}`, () => this.source.by(item.author.id));
    return all.filter((i) => i.id !== id && i.visibility === 'public' && (i.tags.includes('Everyone') || item.tags.includes('Mature')));
  }

  attitude(id: string): Promise<WorkshopAttitude> {
    return this.keep(`attitude ${id}`, () => this.source.attitude(id));
  }

  vote(id: string, up: boolean): Promise<void> {
    return this.say(id, () => this.source.vote(id, up), (s) => afterVote(s, up));
  }

  favorite(id: string, on: boolean): Promise<void> {
    return this.say(id, () => this.source.favorite(id, on), (s) => afterFavorite(s, on));
  }

  /** Tells Steam, and then keeps its answers about the item as they would be now: Steam itself counts later. */
  private async say(id: string, tell: () => Promise<void>, then: (s: Standing) => Standing): Promise<void> {
    const [item, attitude] = await Promise.all([this.oneItem(id), this.attitude(id)]);
    await tell();
    if (!item) return;
    const { vote, favorite, ...counts } = then({ ...attitude, votesUp: item.votesUp, votesDown: item.votesDown, favorites: item.favorites });
    Object.assign(attitude, { vote, favorite });
    Object.assign(item, counts);
  }

  /** Deletes an item of the person's from the Workshop, and forgets that its pack was published and the draft of its update. */
  async remove(id: string): Promise<void> {
    if (this.publishing?.state === 'uploading' && this.draft?.item === id) throw new Error(this.t.busy);
    await this.source.remove(id);
    this.refresh();
    this.remember((s) => {
      delete s.told[id];
      for (const [pack, item] of Object.entries(s.published)) if (item === id) delete s.published[pack];
    });
    await this.dropDraft(draftKey({ item: id }));
  }

  connect(): void { this.source.connect(); }

  disconnect(): void { this.source.disconnect(); }

  async subscribe(id: string): Promise<void> {
    await this.source.subscribe(id);
  }

  async unsubscribe(id: string): Promise<void> {
    await this.source.unsubscribe(id);
    this.remember((s) => { delete s.told[id]; });
  }

  /**
   * What the item's pack holds: of one subscribed to and here read from its own files, and the person has then seen what it
   * tells the bot; of another as its summary says, or from its files, downloaded for that, when it has none.
   */
  async info(id: string): Promise<PackInfo> {
    if (!(await this.source.subscriptions()).some((s) => s.id === id && s.state === 'ready')) {
      // without an answer the files may still be had
      const told = readSummary((await this.oneItem(id).catch(() => undefined))?.summary, this.opts.language(), id);
      if (told) return told;
    }
    const read = readManifest(await this.source.contents(id), false, [], petText(this.opts.language()).packs);
    if (typeof read === 'string') throw new Error(read);
    if (this.memory().told[id] !== undefined) this.remember((s) => { s.told[id] = toldHash(read); });
    return packInfo(read, this.opts.language(), id);
  }

  /* ---------- publishing ---------- */

  /** The packs the person may publish: imported ones, not built-in ones and not other people's items. */
  async publishable(): Promise<PublishPack[]> {
    return Promise.all(this.theirPacks().map(async (p): Promise<PublishPack> => {
      const m = p.manifest, language = this.opts.language();
      const skipped: string[] = [];
      readManifest(p.dir, false, skipped, petText(language).packs);
      const every = (n: Names | undefined) => [...new Set(Object.values(n ?? {}))].join(' / ');
      const found = [every(m.series), every(m.character)].filter(Boolean);
      const cover = await this.coverOf(p);
      const item = this.memory().published[p.id];
      return {
        id: p.id, name: nameIn(m.name, language), version: m.version, bytes: await sizeOf(p.dir),
        title: nameIn(m.name, language),
        description: [m.summary ? nameIn(m.summary, language) : '', ...found].filter(Boolean).join('\n\n'),
        tags: Object.values(m.tags ?? {}).flat(), features: featureTags(m),
        cover, license: this.licenseOf(p),
        notes: [
          ...(m.about.zh && m.about.en ? [] : [this.t.oneLanguage]),
          ...skipped,
        ],
        ...(item === undefined ? {} : { item }),
      };
    }));
  }

  private licenseOf(p: FigurePack): string {
    return this.memory().licenses[licenseKey(p)] ?? p.manifest.license ?? '';
  }

  private theirPacks(): FigurePack[] {
    return this.opts.scan().packs.filter((p) => !p.builtin && p.item === undefined);
  }

  private async coverOf(p: FigurePack): Promise<string | null> {
    for (const file of [p.manifest.cover, p.manifest.thumb]) {
      const type = file ? COVER_TYPES[extname(file).toLowerCase()] : undefined;
      if (!file || !type) continue;
      const bytes = await readFile(join(p.dir, file)).catch(() => null);
      if (bytes && bytes.length < COVER_MAX) return `data:${type};base64,${bytes.toString('base64')}`;
    }
    return null;
  }

  /** Checks `draft` and starts the upload; `status` tells how it goes. */
  async publish(draft: PublishDraft): Promise<void> {
    if (this.publishing?.state === 'uploading') throw new Error(this.t.busy);
    const pack = this.theirPacks().find((p) => p.id === draft.pack);
    if (!pack && (draft.pack || !draft.item)) throw new Error(this.t.gone);
    const title = draft.title.trim(), description = draft.description.trim();
    if (!title) throw new Error(this.t.noTitle);
    if (Buffer.byteLength(title) > TITLE_MAX) throw new Error(this.t.longTitle);
    if (Buffer.byteLength(description) > DESCRIPTION_MAX) throw new Error(this.t.longDescription);
    const tags = (Object.keys(TAG_LIMITS) as Array<Exclude<TagGroup, 'feature'>>).flatMap((group) => {
      const picked = tagsIn(group, draft.tags), { min, max } = TAG_LIMITS[group];
      if (picked.length < min || picked.length > max) throw new Error(this.t.badTags);
      return picked;
    });
    const picture = PICTURE.exec(draft.cover ?? '');
    const bytes = picture ? Buffer.from(picture[2]!, 'base64') : null;
    // an update without a picture leaves the item the one it has
    if (bytes ? bytes.length >= COVER_MAX : draft.item === undefined || draft.cover !== undefined) throw new Error(this.t.noCover);
    const shots = draft.screenshots?.map((shot) => {
      const own = PICTURE.exec(shot), data = own && Buffer.from(own[2]!, 'base64');
      if (data ? data.length >= COVER_MAX : !shot.startsWith('https://')) throw new Error(this.t.badScreenshot);
      return data ? { data, type: own![1]! } : { url: shot };
    });

    const license = pack && (draft.license?.trim() ?? this.licenseOf(pack));
    const state: WorkshopPublishing = { title, draft: draftKey(draft), state: 'uploading', share: 0 };
    this.publishing = state;
    this.draft = draft;
    // kept until Steam has it all; one that cannot be written does not hold up the upload
    await this.saveDraft(draft).catch(() => {});
    const kept = this.kept()[state.draft];
    void (async () => {
      const dir = await mkdtemp(join(tmpdir(), 'figure-publish-'));
      try {
        const contentDir = pack && join(dir, 'content'), previewFile = picture && join(dir, `preview.${picture[1] === 'jpeg' ? 'jpg' : picture[1]}`);
        if (contentDir) {
          // hidden files (.git, .DS_Store, an editor's folder) are the author's own business
          await mkdir(contentDir);
          await cp(pack.dir, contentDir, { recursive: true, filter: (from) => from === pack.dir || !basename(from).startsWith('.') });
          if (license !== (pack.manifest.license ?? '')) {
            const file = join(contentDir, MANIFEST_FILE), { license: _, ...raw } = JSON.parse(readTextFile(file)) as Record<string, unknown>;
            await writeFile(file, JSON.stringify({ ...raw, ...(license ? { license } : {}) }, null, 2) + '\n');
          }
        }
        // the files that stay have the features they had
        const features = pack ? featureTags(pack.manifest) : tagsIn('feature', (await this.mine()).find((i) => i.id === draft.item)?.tags ?? []);
        if (previewFile) await writeFile(previewFile, bytes!);
        const screenshots = shots && await Promise.all(shots.map(async (shot, i) => {
          if (!shot.data) return { url: shot.url! };
          const file = join(dir, `screenshot-${i + 1}.${shot.type === 'jpeg' ? 'jpg' : shot.type}`);
          await writeFile(file, shot.data);
          return { file };
        }));
        const done = await this.source.publish({
          ...(draft.item === undefined ? {} : { item: draft.item }), ...(contentDir ? { contentDir } : {}), ...(previewFile ? { previewFile } : {}), ...(screenshots ? { screenshots } : {}),
          ...(pack ? { summary: writeSummary({ ...pack.manifest, license: license || undefined }) } : {}), title, description,
          tags: [...tags, ...features], visibility: draft.visibility, ...(draft.changeNote?.trim() ? { changeNote: draft.changeNote.trim() } : {}),
        }, (share) => { state.share = share; }, (id) => {
          if (pack) this.remember((s) => { s.published[pack.id] = id; });
          this.refresh();
          // from here on it is an update of that item
          const from = state.draft, now = this.kept()[from];
          this.draft = { ...draft, item: id };
          state.draft = draftKey(this.draft);
          if (now) { delete this.kept()[from]; void this.saveDraft({ ...now, item: id }).catch(() => {}); }
        });
        if (pack) this.remember((s) => { s.published[pack.id] = done.id; s.licenses[licenseKey(pack)] = license!; });
        this.refresh();
        // one changed while it uploaded stays
        const now = this.kept()[state.draft];
        if (now && sameDraft(now, kept)) await this.dropDraft(state.draft).catch(() => {});
        Object.assign(state, done, { state: 'done', share: 1 });
      } catch (err) {
        Object.assign(state, { state: 'failed', problem: (err as Error).message });
      } finally {
        await rm(dir, { recursive: true, force: true }).catch(() => {});
      }
    })();
  }

  /** Uploads again what failed, with what the person changed in it since. */
  async retryPublishing(): Promise<void> {
    if (this.publishing?.state !== 'failed' || !this.draft) return;
    const { at: _, key: __, ...changed } = this.kept()[this.publishing.draft] ?? { ...this.draft, at: 0, key: '' };
    await this.publish({ ...(this.draft.cover ? { cover: this.draft.cover } : {}), ...changed });
  }

  /** The person has read how the last upload ended. */
  dismissPublishing(): void {
    if (this.publishing?.state !== 'uploading') this.publishing = this.draft = null;
  }

  /** The drafts, except one of a new item whose pack is gone. */
  savedDrafts(): SavedDraft[] {
    const packs = this.theirPacks();
    return Object.values(this.kept()).filter((d) => d.item || packs.some((p) => p.id === d.pack));
  }

  /** Keeps what the publishing form holds; what is not of the right kind is left out. */
  async saveDraft(raw: PublishDraft): Promise<void> {
    if (raw.pack ? !this.theirPacks().some((p) => p.id === raw.pack) : !raw.item) throw new Error(this.t.gone);
    const key = draftKey(raw);
    const text = (v: unknown) => (typeof v === 'string' ? v : ''), tags = Array.isArray(raw.tags) ? raw.tags : [];
    this.kept()[key] = {
      key, ...(raw.pack ? { pack: text(raw.pack) } : {}), ...(raw.item ? { item: text(raw.item) } : {}), title: text(raw.title), description: text(raw.description),
      tags: TAG_GROUPS.flatMap((g) => tagsIn(g, tags)), visibility: VISIBILITIES.includes(raw.visibility) ? raw.visibility : 'private',
      ...(raw.pack && typeof raw.license === 'string' ? { license: raw.license } : {}), ...(raw.changeNote ? { changeNote: text(raw.changeNote) } : {}), ...(PICTURE.test(raw.cover ?? '') ? { cover: raw.cover } : {}),
      ...(Array.isArray(raw.screenshots) ? { screenshots: raw.screenshots.filter((s) => typeof s === 'string' && (PICTURE.test(s) || s.startsWith('https://'))) } : {}), at: this.now(),
    };
    await this.writeDrafts();
  }

  /** Forgets a draft, and with it why its upload failed. */
  async dropDraft(key: string): Promise<void> {
    if (this.publishing?.state === 'failed' && this.publishing.draft === key) this.publishing = this.draft = null;
    if (!this.kept()[key]) return;
    delete this.kept()[key];
    await this.writeDrafts();
  }

  /* ---------- what is remembered ---------- */

  private get draftsFile(): string | undefined { return this.opts.stateFile?.replace(/(\.json)?$/, '-drafts.json'); }

  private kept(): Record<string, SavedDraft> {
    if (this.drafts) return this.drafts;
    let raw: unknown = {};
    const file = this.draftsFile;
    if (file && existsSync(file)) {
      // drafts are the person's work: a file that cannot be read is put aside, not written over
      try { raw = JSON.parse(readTextFile(file)); } catch { try { renameSync(file, `${file}.unreadable`); } catch { /* it stays where it is */ } }
    }
    const drafts = Object.entries(raw && typeof raw === 'object' ? raw : {}).filter((e): e is [string, SavedDraft] => (e[1] as SavedDraft | null)?.key === e[0]);
    return this.drafts = Object.fromEntries(drafts);
  }

  private draftWrites: Promise<unknown> = Promise.resolve();
  private writeDrafts(): Promise<void> {
    const file = this.draftsFile;
    if (!file) return Promise.resolve();
    const text = JSON.stringify(this.kept(), null, 2) + '\n';
    const done = this.draftWrites.then(async () => {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(`${file}.tmp`, text);
      await rename(`${file}.tmp`, file);
    });
    this.draftWrites = done.catch(() => {});
    return done;
  }

  private memory(): Saved {
    if (this.saved) return this.saved;
    let raw: Partial<Saved> = {};
    const file = this.opts.stateFile;
    // nothing here is the person's work: a file that cannot be read starts over
    if (file && existsSync(file)) try { raw = JSON.parse(readTextFile(file)) as Partial<Saved>; } catch { raw = {}; }
    const texts = (v: unknown) => Object.fromEntries(Object.entries(v && typeof v === 'object' ? v : {}).filter((e): e is [string, string] => typeof e[1] === 'string'));
    return this.saved = { told: texts(raw?.told), published: texts(raw?.published), licenses: texts(raw?.licenses) };
  }

  private writes: Promise<unknown> = Promise.resolve();
  private remember(change: (saved: Saved) => void): void {
    const saved = this.memory();
    change(saved);
    const file = this.opts.stateFile;
    if (!file) return;
    const text = JSON.stringify(saved, null, 2) + '\n';
    this.writes = this.writes.then(() => mkdir(dirname(file), { recursive: true })).then(() => writeFile(file, text)).catch(() => {});
  }
}

/** A license given while publishing counts for as long as the pack's manifest says what it said then. */
const licenseKey = (p: FigurePack): string => `${p.id} ${p.manifest.license ?? ''}`;

const draftKey = (d: Pick<PublishDraft, 'item' | 'pack'>): string => (d.item ? `item:${d.item}` : `pack:${d.pack}`);

/** Whether two drafts say the same, whichever item they go to. */
const sameDraft = (a: SavedDraft, b: SavedDraft | undefined): boolean => {
  const said = ({ item: _, key: __, at: ___, ...rest }: SavedDraft) => JSON.stringify(rest);
  return !!b && said(a) === said(b);
};

/** A digest of everything `m` tells the bot. */
const toldHash = (m: FigureManifest): string =>
  createHash('sha256').update(JSON.stringify([m.name, m.about, m.vocab, m.moves, m.parts, m.axes.map((a) => [a.name, a.options.map((o) => o.name)])])).digest('hex').slice(0, 16);

async function sizeOf(dir: string): Promise<number> {
  let sum = 0;
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const full = join(dir, e.name);
    sum += e.isDirectory() ? await sizeOf(full) : (await stat(full)).size;
  }
  return sum;
}
