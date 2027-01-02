/**
 * The Steam build's Workshop: `FigureWorkshop` over the connection to Steam. app/main.cjs names this module in
 * `COOPANION_WORKSHOP_MODULE`, the app in `COOPANION_STEAM_APP_ID` and the content folder of the Steam library the app
 * is installed in, which holds a directory per item, in `COOPANION_WORKSHOP_CONTENT`.
 *
 * Steam downloads what is subscribed to by itself; items missing or out of date are asked for on connecting, which
 * makes it do so at once. Of a new version it learns only at times, and not while the app runs, so one that an answer
 * about the item tells of is asked for as well. Without Steam the items on disk still load, those subscribed to when it was last there: the
 * files of an item only looked at are on disk too.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile as writeFileAsync } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { AGREEMENT_URL, companionText, type FigureWorkshop, type WorkshopAccount, type WorkshopAttitude, type WorkshopItem, type WorkshopQuery, type WorkshopSubmission, type WorkshopSubscription, type WorkshopVisibility } from 'cortico-world-coopanion';
import type { Language } from 'cortico/core/language.ts';
import { openSteam, type PictureChanges, type SteamApi, type SteamItem, type SteamQuery } from './api.ts';
import { png } from './png.ts';
import { SteamConnection, type SteamText } from './connection.ts';

/** EItemState. */
const SUBSCRIBED = 1, INSTALLED = 4, NEEDS_UPDATE = 8;
/** EUGCQuery. `relevance` needs words to search for; without them it is the trend. */
const ORDER = { rating: 0, newest: 1, trend: 3, friends: 4, followed: 7, relevance: 11, subscribed: 12, updated: 19 };
const TREND_DAYS = 7;
/** ERemoteStoragePublishedFileVisibility, by its number. */
const VISIBILITY: WorkshopVisibility[] = ['public', 'friends', 'private', 'unlisted'];
/** The most items Steam returns at once. */
const PAGE = 50;
/** How long authors' names are waited for, and how long a download someone waits for may stand still. */
const NAMES_MS = 3000, STALLED_MS = 60_000;
/** How long fetching a picture from Steam may take. */
const PICTURE_MS = 30_000;
/** How often Steam is asked again whether its terms were accepted, while it waits for that and someone wants to know. */
const TERMS_MS = 3000;
/** Steam's list of what is subscribed to follows its answer some tens of ms later: how often it is looked at, and for how long. */
const LISTED_MS = 20, LISTED_WITHIN_MS = 2000;
/** Steam's names of the app languages. */
const STEAM_LANGUAGE: Record<Language, string> = {
  zh: 'schinese', 'zh-Hant': 'tchinese', en: 'english', ja: 'japanese', ko: 'koreana', fr: 'french', de: 'german', 'es-419': 'latam', 'pt-BR': 'brazilian', it: 'italian', ru: 'russian',
};

/** How far an upload is, 0–1, by its stage (EItemUpdateStatus) and that stage's bytes: the files are nearly all of it. */
function uploadShare({ stage, done, total }: { stage: number; done: number; total: number }): number {
  const files = total > 0 ? Math.min(1, done / total) : 0;
  return [0, 0, 0.02, 0.05 + 0.85 * files, 0.92, 0.96][stage] ?? 0;
}

interface SteamWorkshopOptions {
  api: SteamApi;
  appId: number;
  language(): Language;
  /** The directory with a folder per item. */
  contentDir: string;
  /** The person says whether to connect; otherwise the app always does. */
  optional: boolean;
  /** Where the ids of the subscribed items, for when Steam is not there, and the person's choice to connect are kept. */
  stateFile: string;
  log(line: string): void;
}

export class SteamWorkshop implements FigureWorkshop {
  private readonly steam: SteamConnection;
  private readonly api: SteamApi;
  /** Directories Steam put items into besides the content folder. */
  private readonly elsewhere = new Set<string>();
  /** `subscribed`: the items subscribed to when Steam was last asked; absent when it never was on this computer. */
  private kept: { subscribed?: string[]; connect?: boolean };
  /** The account connected as, from the first time it is asked for. */
  private person: NonNullable<WorkshopAccount['person']> | null = null;
  /** Downloads that failed, with why, until they are asked for again or arrive. */
  private readonly failed = new Map<string, string>();
  private readonly fetching = new Map<string, Promise<string>>();
  /** The version (`updated`) last asked for of each installed item. A new picture or text counts as one too, and brings no files. */
  private readonly renewed = new Map<string, number>();
  /** Whether Steam waits for its terms to be accepted, as it last said, and when it was asked. */
  private terms = { wanted: false, asked: 0 };

  constructor(private readonly opts: SteamWorkshopOptions) {
    this.api = opts.api;
    this.kept = readState(opts.stateFile);
    this.steam = new SteamConnection({ api: opts.api, log: opts.log, text: () => this.text, wanted: !opts.optional || this.kept.connect === true, onConnect: () => { this.person = null; this.terms.wanted = false; this.askTerms(); this.catchUp(); } });
  }

  start(): this { this.steam.start(); return this; }

  private get text(): SteamText { return companionText(this.opts.language()).steam; }

  /* ---------- the connection ---------- */

  account(): WorkshopAccount {
    const { optional, appId } = this.opts;
    try {
      const api = this.steam.reach();
      if (!this.person?.picture) {
        const id = api.self(), picture = api.selfPicture();
        this.person = { id, name: api.personName(id), picture: picture && png(picture), url: `https://steamcommunity.com/profiles/${id}` };
      }
      return { state: 'connected', optional, person: this.person };
    } catch { /* the rest says what is missing */ }
    if (!this.api.running()) return this.api.installed() ? { state: 'closed', optional, link: 'steam://open/main' } : { state: 'missing', optional, link: 'https://store.steampowered.com/about/' };
    return optional && !this.kept.connect ? { state: 'off', optional } : { state: 'refused', optional, link: `steam://store/${appId}` };
  }

  connect(): void {
    this.keep({ connect: true });
    this.steam.connect();
  }

  disconnect(): void {
    if (!this.opts.optional) return;
    this.keep({ connect: false });
    this.steam.disconnect();
  }

  private keep(change: SteamWorkshop['kept']): void {
    this.kept = { ...this.kept, ...change };
    try { writeFileSync(this.opts.stateFile, JSON.stringify(this.kept) + '\n'); } catch (err) { this.opts.log(`${this.opts.stateFile} could not be written: ${(err as Error).message}`); }
  }

  /* ---------- what is here ---------- */

  roots(): string[] { return [...new Set([this.opts.contentDir, ...this.elsewhere].map((dir) => resolve(dir)))]; }

  isSubscribed(id: string): boolean {
    if (this.steam.connected) return (this.api.itemState(id) & SUBSCRIBED) !== 0;
    return this.kept.subscribed?.includes(id) ?? true;
  }

  /** Asks Steam what is subscribed to, and keeps it. */
  private subscribedNow(): string[] {
    const ids = this.api.subscribed();
    if (ids.join() !== this.kept.subscribed?.join()) this.keep({ subscribed: ids });
    return ids;
  }

  async subscriptions(): Promise<WorkshopSubscription[]> {
    let api: SteamApi;
    try { api = this.steam.reach(); } catch {
      // without Steam: what is on disk
      const here = this.onDisk();
      return (this.kept.subscribed ?? here).filter((id) => here.includes(id)).map((id) => ({ id, state: 'ready', done: 0, total: 0 }));
    }
    return this.subscribedNow().map((id) => {
      // an item being updated still has its files
      if (api.itemState(id) & INSTALLED) { this.failed.delete(id); return { id, state: 'ready', done: 0, total: 0 }; }
      const problem = this.failed.get(id), { done, total } = api.downloaded(id);
      return problem === undefined ? { id, state: 'downloading', done, total } : { id, state: 'failed', done, total, problem };
    });
  }

  private onDisk(): string[] {
    return this.roots().flatMap((root) => { try { return readdirSync(root).filter((name) => /^\d+$/.test(name)); } catch { return []; } });
  }

  private catchUp(): void {
    const api = this.api, items = this.subscribedNow();
    let asked = 0;
    for (const id of items) {
      const state = api.itemState(id), folder = api.installFolder(id);
      if (folder) this.elsewhere.add(dirname(folder));
      if (!(state & INSTALLED) || state & NEEDS_UPDATE) { this.request(id); asked++; }
    }
    // the answer tells of new versions
    if (items.length) this.items(items).catch((err: Error) => { this.opts.log(`new versions of the subscribed items could not be asked for: ${err.message}`); });
    this.opts.log(`${items.length} subscribed Workshop items, ${asked} asked for download; folders: ${this.roots().join(', ')}`);
  }

  /* ---------- finding ---------- */

  async query({ sort, tags = [], text, from, page = 1 }: WorkshopQuery): Promise<{ items: WorkshopItem[]; total: number }> {
    const words = text?.trim() || undefined, order = from ?? (sort === 'relevance' && !words ? 'trend' : sort);
    const found = await this.ask({
      kind: 'all', order: ORDER[order], page, tags, text: words, language: STEAM_LANGUAGE[this.opts.language()],
      ...(order === 'trend' ? { trendDays: TREND_DAYS } : {}),
    });
    return { items: await this.told(found.items), total: found.total };
  }

  async items(ids: readonly string[]): Promise<WorkshopItem[]> {
    const pages = Array.from({ length: Math.ceil(ids.length / PAGE) }, (_, i) => ids.slice(i * PAGE, (i + 1) * PAGE));
    const found = await Promise.all(pages.map((some) => this.ask({ kind: 'items', ids: some, language: STEAM_LANGUAGE[this.opts.language()] })));
    return this.told(found.flatMap((f) => f.items));
  }

  async by(author: string): Promise<WorkshopItem[]> {
    const { items } = await this.ask({ kind: 'list', of: 'published', person: author, page: 1, language: STEAM_LANGUAGE[this.opts.language()] });
    return this.told(items);
  }

  async mine(): Promise<WorkshopItem[]> {
    const items: SteamItem[] = [];
    for (let page = 1; ; page++) {
      const found = await this.ask({ kind: 'list', of: 'published', page });
      items.push(...found.items);
      if (found.count === 0 || page * PAGE >= found.total) return this.told(items);
    }
  }

  private async ask(query: SteamQuery): Promise<{ items: SteamItem[]; count: number; total: number }> {
    let handle = '';
    try {
      const { count = 0, total = 0 } = await this.steam.call((api) => {
        const asked = api.query(query);
        handle = asked.handle;
        return asked.call;
      });
      // an item that is gone or another app's comes back with a result of its own
      return { items: this.api.results(handle, count).filter((i) => i.result === 1 && i.app === this.opts.appId), count, total };
    } finally {
      if (handle && this.steam.connected) this.api.release(handle);
    }
  }

  /** Steam's items as the pages have them, with their authors' names, which Steam fetches when they are strangers. */
  private async told(items: SteamItem[]): Promise<WorkshopItem[]> {
    this.renew(items);
    const names = await this.names([...new Set(items.map((i) => i.owner))]);
    return items.map((i) => ({
      id: i.id, title: i.title, description: i.description, author: { id: i.owner, name: names.get(i.owner) ?? '' },
      preview: i.preview || null, screenshots: i.pictures.map((p) => p.url), tags: i.tags.split(',').map((t) => t.trim()).filter(Boolean),
      created: i.created * 1000, updated: i.updated * 1000, subscribers: i.subscribers, votesUp: i.votesUp, votesDown: i.votesDown, favorites: i.favorites, visitors: i.visitors, comments: i.comments, bytes: i.bytes || null,
      url: `https://steamcommunity.com/sharedfiles/filedetails/?id=${i.id}`, visibility: VISIBILITY[i.visibility] ?? 'private',
      ...(i.metadata ? { summary: i.metadata } : {}),
    }));
  }

  /** Asks for the installed items that have a newer version. */
  private renew(items: SteamItem[]): void {
    if (!this.steam.connected) return;
    for (const { id, updated } of items) {
      const state = this.api.itemState(id);
      if (!(state & SUBSCRIBED) || !(state & INSTALLED) || updated <= this.api.installedFrom(id) || this.renewed.get(id) === updated) continue;
      this.renewed.set(id, updated);
      this.request(id);
    }
  }

  private async names(people: string[]): Promise<Map<string, string>> {
    const missing = new Set<string>();
    await new Promise<void>((done) => {
      const stop = this.steam.watch((e) => {
        if (e.kind === 'person' && missing.delete(e.person) && !missing.size) finish();
      }, () => finish());
      const timer = setTimeout(() => finish(), NAMES_MS);
      const finish = () => { clearTimeout(timer); stop(); done(); };
      if (this.steam.connected) for (const person of people) if (this.api.askPerson(person)) missing.add(person);
      if (!missing.size) finish();
    });
    if (!this.steam.connected) return new Map();
    return new Map(people.filter((p) => !missing.has(p)).map((p) => [p, this.api.personName(p)]));
  }

  /* ---------- what the person thinks of an item ---------- */

  async attitude(id: string): Promise<WorkshopAttitude> {
    const [{ up, down }, favorite] = await Promise.all([this.steam.call((api) => api.voted(id)), this.isFavorite(id)]);
    return { vote: up ? 'up' : down ? 'down' : null, favorite };
  }

  /** Steam only tells it by the list of all the person's favourites. */
  private async isFavorite(id: string): Promise<boolean> {
    for (let page = 1; ; page++) {
      const { items, count, total } = await this.ask({ kind: 'list', of: 'favorites', page });
      if (items.some((i) => i.id === id)) return true;
      if (count === 0 || page * PAGE >= total) return false;
    }
  }

  async vote(id: string, up: boolean): Promise<void> { await this.steam.call((api) => api.vote(id, up)); }

  async favorite(id: string, on: boolean): Promise<void> { await this.steam.call((api) => api.favorite(id, on)); }

  /* ---------- subscribing and downloading ---------- */

  async subscribe(id: string): Promise<void> {
    await this.steam.call((api) => api.subscribe(id));
    await this.listed(id, true);
    this.request(id);
  }

  async unsubscribe(id: string): Promise<void> {
    await this.steam.call((api) => api.unsubscribe(id));
    await this.listed(id, false);
    this.failed.delete(id);
  }

  /** Waits until Steam's own list has the item as `subscribed`: `isSubscribed` and `subscriptions` read that. */
  private async listed(id: string, subscribed: boolean): Promise<void> {
    for (let waited = 0; waited < LISTED_WITHIN_MS && this.steam.connected && this.isSubscribed(id) !== subscribed; waited += LISTED_MS) {
      await new Promise((done) => setTimeout(done, LISTED_MS));
    }
  }

  /** Starts a subscribed item's download; `subscriptions` tells how it goes. */
  private request(id: string): void {
    this.failed.delete(id);
    this.fetch(id).catch((err: Error) => { if (this.steam.connected) this.failed.set(id, err.message); });
  }

  async contents(id: string): Promise<string> {
    const api = this.steam.reach(), state = api.itemState(id);
    const here = state & INSTALLED && !(state & NEEDS_UPDATE) ? api.installFolder(id) : null;
    if (here) return here;
    let timer: NodeJS.Timeout | undefined;
    const stalled = new Promise<never>((_, reject) => {
      let last = -1, since = Date.now();
      timer = setInterval(() => {
        const done = this.steam.connected ? api.downloaded(id).done : last;
        if (done !== last) { last = done; since = Date.now(); } else if (Date.now() - since >= STALLED_MS) { this.fetching.delete(id); reject(new Error(this.text.stalled)); }
      }, 1000);
    });
    try { return await Promise.race([this.fetch(id), stalled]); } finally { clearInterval(timer); }
  }

  /** The item's directory once Steam has downloaded it; one download at a time per item. */
  private fetch(id: string): Promise<string> {
    const had = this.fetching.get(id);
    if (had) return had;
    // one that stood still is no longer waited for: asked again, Steam is asked again
    const fetched: Promise<string> = this.download(id).finally(() => { if (this.fetching.get(id) === fetched) this.fetching.delete(id); });
    this.fetching.set(id, fetched);
    return fetched;
  }

  private async download(id: string): Promise<string> {
    const api = this.steam.reach();
    if (!api.download(id)) throw this.steam.refusal(0);
    await new Promise<void>((resolve, reject) => {
      const stop = this.steam.watch((e) => {
        if (e.kind !== 'downloaded' || e.item !== id) return;
        stop();
        if (e.result === 1) resolve(); else reject(this.steam.refusal(e.result));
      }, reject);
    });
    const folder = api.installFolder(id);
    if (!folder) throw this.steam.refusal(9);
    this.elsewhere.add(dirname(folder));
    return folder;
  }

  /* ---------- publishing ---------- */

  termsWanted(): boolean {
    if (this.terms.wanted && this.steam.connected && Date.now() - this.terms.asked >= TERMS_MS) this.askTerms();
    return this.terms.wanted;
  }

  /** Without an answer the terms hold nobody up: an upload says it too when they are still to be accepted. */
  private askTerms(): void {
    this.terms.asked = Date.now();
    this.steam.call((api) => api.terms()).then(
      ({ accepted, needed }) => { this.terms.wanted = !accepted && !!needed; },
      (err: Error) => { this.opts.log(`whether the Workshop's terms were accepted could not be asked for: ${err.message}`); },
    );
  }

  async remove(id: string): Promise<void> { await this.steam.call((api) => api.deleteItem(id)); }

  async publish(s: WorkshopSubmission, progress: (share: number) => void, created: (id: string) => void): Promise<{ id: string; agreementUrl?: string }> {
    let id = s.item, agreement = false;
    if (id === undefined) {
      const made = await this.steam.call((api) => api.createItem());
      id = made.item!;
      agreement = made.agreement ?? false;
      created(id);
    }
    const item = id;
    // read anew: an upload that failed may have changed them
    const had = s.screenshots && s.item !== undefined ? (await this.ask({ kind: 'items', ids: [item], language: STEAM_LANGUAGE[this.opts.language()] })).items[0]?.pictures : undefined;
    const changes = s.screenshots && pictureChanges(had ?? [], s.screenshots);
    const dir = changes && await mkdtemp(join(tmpdir(), 'figure-pictures-'));
    let handle = '';
    const timer = setInterval(() => { if (handle && this.steam.connected) progress(uploadShare(this.api.progress(handle))); }, 200);
    try {
      const pictures = changes && await this.pictureFiles(changes, dir!);
      const done = await this.steam.call((api) => {
        const upload = api.submit({
          item, title: s.title, description: s.description, visibility: VISIBILITY.indexOf(s.visibility), tags: s.tags,
          contentDir: s.contentDir, previewFile: s.previewFile, changeNote: s.changeNote, metadata: s.summary, pictures,
        });
        if (!upload) return '0';
        handle = upload.handle;
        return upload.call;
      }, true);
      agreement ||= done.agreement ?? false;
      if (agreement) this.askTerms();
    } finally {
      clearInterval(timer);
      if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
    return { id: item, ...(agreement ? { agreementUrl: AGREEMENT_URL } : {}) };
  }

  /** `changes` with a file for each picture; those that move are fetched from Steam into `dir`. */
  private async pictureFiles({ replace, remove, add }: PictureChanges<Wanted>, dir: string): Promise<PictureChanges> {
    let fetched = 0;
    const file = async (w: Wanted): Promise<string> => {
      if ('file' in w) return w.file;
      const to = join(dir, `picture-${++fetched}`);
      const bytes = await fetch(w.url, { signal: AbortSignal.timeout(PICTURE_MS) }).then(async (got) => (got.ok ? Buffer.from(await got.arrayBuffer()) : null)).catch(() => null);
      if (!bytes) throw new Error(this.text.offline);
      const named = `${to}.${bytes[0] === 0x89 ? 'png' : bytes[0] === 0x47 ? 'gif' : 'jpg'}`;
      await writeFileAsync(named, bytes);
      return named;
    };
    return { remove, replace: await Promise.all(replace.map(async (r) => ({ at: r.at, file: await file(r.file) }))), add: await Promise.all(add.map(file)) };
  }
}

type Wanted = NonNullable<WorkshopSubmission['screenshots']>[number];

/**
 * How to get from the pictures an item has to those it shall have, in their order, uploading as few as can be. Steam only
 * replaces, removes and adds at the end, so one that moves is uploaded anew where it goes. An address the item does not
 * have is left out.
 */
export function pictureChanges(had: SteamItem['pictures'], asked: readonly Wanted[]): PictureChanges<Wanted> {
  const wanted = asked.filter((w) => 'file' in w || had.some((p) => p.url === w.url));
  const stays = (w: Wanted, place: number) => 'url' in w && w.url === had[place]!.url;
  // uploads[i][k]: the fewest for the wanted ones from `i` on, with the places from `k` on
  const uploads = Array.from({ length: wanted.length + 1 }, (_, i) => Array.from({ length: had.length + 1 }, () => wanted.length - i));
  for (let i = wanted.length - 1; i >= 0; i--) for (let k = had.length - 1; k >= 0; k--) {
    uploads[i]![k] = Math.min(uploads[i]![k + 1]!, uploads[i + 1]![k + 1]! + (stays(wanted[i]!, k) ? 0 : 1));
  }
  const changes: PictureChanges<Wanted> = { replace: [], remove: [], add: [] };
  let i = 0;
  had.forEach(({ at }, k) => {
    const w = wanted[i];
    if (!w || uploads[i]![k + 1]! < uploads[i + 1]![k + 1]! + (stays(w, k) ? 0 : 1)) { changes.remove.push(at); return; }
    if (!stays(w, k)) changes.replace.push({ at, file: w });
    i++;
  });
  changes.add.push(...wanted.slice(i));
  return changes;
}

/** What is kept in `file`, without what cannot be read. */
function readState(file: string): SteamWorkshop['kept'] {
  try {
    const { subscribed, connect } = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    return { ...(Array.isArray(subscribed) ? { subscribed: subscribed.filter((id) => typeof id === 'string') } : {}), ...(typeof connect === 'boolean' ? { connect } : {}) };
  } catch { return {}; }
}

/** The Steam library of this platform, which the build carries in the steamworks.js package (scripts/pack.ts). */
function libraryFile(): string {
  const [dir, file] = process.platform === 'win32' ? ['win64', 'steam_api64.dll'] : process.platform === 'darwin' ? ['osx', 'libsteam_api.dylib'] : ['linux64', 'libsteam_api.so'];
  return join(dirname(createRequire(import.meta.url).resolve('steamworks.js/package.json')), 'dist', dir, file);
}

/** `home`: the app's data directory. */
export function createWorkshop({ language, home }: { language(): Language; home: string }): FigureWorkshop | undefined {
  const appId = Number(process.env.COOPANION_STEAM_APP_ID), log = (line: string) => console.log(`[steam] ${line}`);
  try {
    return new SteamWorkshop({ api: openSteam(libraryFile(), appId), appId, language, contentDir: process.env.COOPANION_WORKSHOP_CONTENT!, stateFile: join(home, 'steam.json'), optional: process.env.COOPANION_CHANNEL !== 'steam', log }).start();
  } catch (err) {
    log(`the Steam library did not load: ${(err as Error).message}`);
    return undefined;
  }
}
