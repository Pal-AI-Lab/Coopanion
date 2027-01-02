import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, posix, win32 } from 'node:path';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import type { WorkshopItem } from 'cortico-world-coopanion';
import { openSteam, steamStruct, STRUCTS, type SteamApi, type SteamEvent, type SteamItem, type SteamPicture, type SteamQuery, type SteamUpdate } from '../core/steam/api.ts';
import { pictureChanges, SteamWorkshop } from '../core/steam/workshop.ts';

const require = createRequire(import.meta.url);
const { workshopContentDir } = require('../app/steam.cjs') as {
  workshopContentDir(appId: number, execPath: string, platform: NodeJS.Platform): string;
};

describe('the Workshop content folder of the Steam library the app is installed in', () => {
  const APP_ID = 480;

  it('is two levels above the install directory that holds the executable on Linux', () => {
    const library = '/home/me/.local/share/Steam';
    const dir = workshopContentDir(APP_ID, `${library}/steamapps/common/Coopanion/coopanion`, 'linux');
    expect(posix.normalize(dir.replaceAll('\\', '/'))).toBe(`${library}/steamapps/workshop/content/${APP_ID}`);
  });

  it('is counted from the app bundle on macOS, whose executable is in Contents/MacOS', () => {
    const library = '/Users/me/Library/Application Support/Steam';
    const dir = workshopContentDir(APP_ID, `${library}/steamapps/common/Coopanion/Coopanion.app/Contents/MacOS/Coopanion`, 'darwin');
    expect(posix.normalize(dir.replaceAll('\\', '/'))).toBe(`${library}/steamapps/workshop/content/${APP_ID}`);
  });

  it.runIf(process.platform === 'win32')('is two levels above the install directory on Windows', () => {
    const library = 'D:\\SteamLibrary';
    const dir = workshopContentDir(APP_ID, `${library}\\steamapps\\common\\Coopanion\\Coopanion.exe`, 'win32');
    expect(win32.normalize(dir)).toBe(`${library}\\steamapps\\workshop\\content\\${APP_ID}`);
  });
});

const koffi = require('koffi') as typeof import('koffi');

describe('the structs Steam sends', () => {
  const sizes = (platform: NodeJS.Platform) => Object.fromEntries(Object.entries(STRUCTS).map(([name, members]) => [name, koffi.sizeof(steamStruct(koffi, members, platform))]));

  it('are packed to 8 bytes on Windows and to 4 elsewhere', () => {
    expect(sizes('win32')).toEqual({ Message: 24, Strings: 16, Details: 9784, 304: 16, 703: 16, 1313: 16, 1315: 16, 3401: 280, 3403: 24, 3404: 16, 3406: 24, 3407: 16, 3408: 16, 3409: 16, 3417: 16, 3420: 20 });
    const small = { Message: 20, Strings: 12, Details: 9772, 304: 12, 703: 16, 1313: 12, 1315: 12, 3401: 280, 3403: 16, 3404: 16, 3406: 16, 3407: 16, 3408: 16, 3409: 16, 3417: 12, 3420: 20 };
    expect(sizes('linux')).toEqual(small);
    expect(sizes('darwin')).toEqual(small);
  });
});

const APP = 1234560;
const ALICE = '76561198000000123';
const ITEM = '18446744073709551000';

/** The strings Steam is handed in a SteamParamStringArray_t. */
const readStrings = (list: unknown): unknown => {
  const { strings, count } = koffi.decode(list as never, steamStruct(koffi, { ...STRUCTS.Strings, strings: 'void *' }) as never) as { strings: unknown; count: number };
  return koffi.decode(strings as never, koffi.array('char *', count) as never);
};

const IN_REGISTERS = 8;

/**
 * koffi with a Steam library made of JavaScript functions: every call goes through native memory both ways, with
 * the argument types api.ts declares, as with Steam's own. Only the first eight arguments do: on arm64 the rest are
 * passed on the stack, where a koffi callback reads them from the wrong place (calls into a real library are right).
 */
function fakeLibrary(functions: Record<string, (...args: any[]) => unknown>) {
  const called: Array<[string, ...unknown[]]> = [];
  const load = () => ({
    func: (name: string, returns: string, args: unknown[]) => {
      const proto = koffi.proto(returns as never, args.slice(0, IN_REGISTERS) as never);
      let others: unknown[] = [];
      const pointer = koffi.register((...registers: unknown[]) => {
        const got = [...registers, ...others];
        called.push([name, ...got]);
        return functions[name]?.(...got) ?? (returns === 'str' ? '' : returns === 'bool' ? true : returns === 'void' ? undefined : returns === 'void *' ? 1n : 0);
      }, koffi.pointer(proto) as never);
      onTestFinished(() => { koffi.unregister(pointer); });
      return (...given: unknown[]) => {
        others = given.slice(IN_REGISTERS);
        return koffi.call(pointer as never, proto as never, ...given.slice(0, IN_REGISTERS));
      };
    },
  });
  return { koffi: { ...koffi, load } as unknown as typeof koffi, called };
}
const put = (to: unknown, name: keyof typeof STRUCTS, value: object) => koffi.encode(to as never, steamStruct(koffi, STRUCTS[name]) as never, value as never);
const putText = (to: unknown, text: string) => koffi.encode(to as never, koffi.array('char', Buffer.byteLength(text) + 1) as never, `${text}\0` as never);

describe('calling the Steam library', () => {
  it('reads an item as Steam lays it out, with 64-bit ids whole and Chinese text intact', () => {
    const { koffi: k, called } = fakeLibrary({
      SteamAPI_ISteamUGC_CreateQueryUGCDetailsRequest: () => 9007199254740995n,
      SteamAPI_ISteamUGC_SendQueryUGCRequest: () => 77n,
      SteamAPI_ISteamUGC_GetQueryUGCResult: (_s, _h, _i, out) => {
        put(out, 'Details', {
          ...Object.fromEntries(Object.entries(STRUCTS.Details).map(([key, type]) => [key, type === 'bool' ? false : type.startsWith('char') ? '' : 0])),
          id: BigInt(ITEM), result: 1, consumerApp: APP, title: '雨天小猫', description: '第一行\n第二行', owner: BigInt(ALICE), created: 1700000000, updated: 1700000001,
          visibility: 3, tags: 'Girl,Anime', votesUp: 12, votesDown: 3, fileSize: 5, totalSize: 6_000_000_000n,
        });
        return true;
      },
      SteamAPI_ISteamUGC_GetQueryUGCPreviewURL: (_s, _h, _i, out) => { putText(out, 'https://images.steamusercontent.com/a'); return true; },
      SteamAPI_ISteamUGC_GetQueryUGCStatistic: (_s, _h, _i, kind, out) => { koffi.encode(out, 'uint64_t', BigInt(4320 + kind) as never); return true; },
      SteamAPI_ISteamUGC_GetQueryUGCMetadata: (_s, _h, _i, out) => { putText(out, '1:附加'); return true; },
      SteamAPI_ISteamUGC_GetQueryUGCNumAdditionalPreviews: () => 2,
      // the second one is a video
      SteamAPI_ISteamUGC_GetQueryUGCAdditionalPreview: (_s, _h, _i, n, url, _l, _name, _nl, kind) => { putText(url, `https://images.steamusercontent.com/${n}`); koffi.encode(kind, 'int32_t', n); return true; },
    });
    const steam = openSteam('', APP, k);
    expect(steam.query({ kind: 'items', ids: [ITEM], language: 'schinese' })).toEqual({ handle: '9007199254740995', call: '77' });
    expect(steam.results('9007199254740995', 1)).toEqual([{
      id: ITEM, result: 1, app: APP, title: '雨天小猫', description: '第一行\n第二行', owner: ALICE, created: 1700000000, updated: 1700000001, visibility: 3,
      tags: 'Girl,Anime', votesUp: 12, votesDown: 3, bytes: 6_000_000_000, subscribers: 4323, favorites: 4321, visitors: 4326, comments: 4330, preview: 'https://images.steamusercontent.com/a', pictures: [{ at: 0, url: 'https://images.steamusercontent.com/0' }], metadata: '1:附加',
    }]);
    expect(called.find(([name]) => name.endsWith('SetLanguage'))?.slice(2)).toEqual([9007199254740995n, 'schinese']);
  });

  it('reads the picture of the account signed in, and none while Steam has none', () => {
    let image = -1;
    const { koffi: k } = fakeLibrary({
      SteamAPI_InitFlat: () => 0,
      SteamAPI_ISteamUser_GetSteamID: () => BigInt(ALICE),
      SteamAPI_ISteamFriends_GetMediumFriendAvatar: () => image,
      SteamAPI_ISteamUtils_GetImageSize: (_s, _i, width, height) => { koffi.encode(width, 'uint32_t', 2); koffi.encode(height, 'uint32_t', 1); return true; },
      SteamAPI_ISteamUtils_GetImageRGBA: (_s, _i, out, size) => { koffi.encode(out, koffi.array('uint8_t', size), [1, 2, 3, 4, 5, 6, 7, 8] as never); return true; },
    });
    const steam = openSteam('', APP, k);
    steam.init();
    expect(steam.self()).toBe(ALICE);
    expect(steam.selfPicture()).toBeNull();
    image = 7;
    expect(steam.selfPicture()).toEqual({ width: 2, height: 1, rgba: Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]) });
  });

  it('asks for one tag by itself, and for any of several as a group', () => {
    const groups: unknown[] = [];
    const { koffi: k, called } = fakeLibrary({
      SteamAPI_ISteamUGC_CreateQueryAllUGCRequestPage: () => 5n,
      SteamAPI_ISteamUGC_SendQueryUGCRequest: () => 6n,
      SteamAPI_ISteamUGC_AddRequiredTagGroup: (_s, _h, list) => { groups.push(readStrings(list)); return true; },
    });
    openSteam('', APP, k).query({ kind: 'all', order: 3, page: 1, tags: [['Girl'], ['Anime', 'Chibi']], language: 'english' });
    expect(called.filter(([name]) => name.endsWith('AddRequiredTag')).map((c) => c.at(-1))).toEqual(['Girl']);
    expect(groups).toEqual([['Anime', 'Chibi']]);
  });

  it('hands over the tags of an upload as one list, and does not upload when Steam refuses a value', () => {
    const tags: unknown[] = [];
    let taken = true;
    const { koffi: k, called } = fakeLibrary({
      SteamAPI_ISteamUGC_StartItemUpdate: () => 5n,
      SteamAPI_ISteamUGC_SetItemTags: (_s, _h, list) => { tags.push(readStrings(list)); return true; },
      SteamAPI_ISteamUGC_SetItemContent: () => taken,
      SteamAPI_ISteamUGC_SubmitItemUpdate: () => 6n,
    });
    const steam = openSteam('', APP, k);
    const update = { item: '9', title: '标题', description: '', visibility: 0, tags: ['Girl', 'Anime and Manga'], contentDir: 'C:\\包' };
    expect(steam.submit(update)).toEqual({ handle: '5', call: '6' });
    expect(tags).toEqual([['Girl', 'Anime and Manga']]);
    expect(called.find(([name]) => name.endsWith('SetItemContent'))?.at(-1)).toBe('C:\\包');
    steam.submit({ ...update, metadata: '1:x', pictures: { replace: [{ at: 1, file: 'C:\\b.png' }], remove: [0, 3, 2], add: ['C:\\图.png', 'C:\\d.png'] } });
    const last = called.slice(called.map(([name]) => name).lastIndexOf('SteamAPI_ISteamUGC_StartItemUpdate'));
    expect(last.find(([name]) => name.endsWith('SetItemMetadata'))?.at(-1)).toBe('1:x');
    expect(last.filter(([name]) => name.includes('ItemPreview') && !name.endsWith('SetItemPreview')).map(([name, , , ...given]) => [name.split('_').at(-1), ...given])).toEqual([
      ['UpdateItemPreviewFile', 1, 'C:\\b.png'], ['RemoveItemPreview', 3], ['RemoveItemPreview', 2], ['RemoveItemPreview', 0], ['AddItemPreviewFile', 'C:\\图.png', 0], ['AddItemPreviewFile', 'C:\\d.png', 0],
    ]);
    const sent = called.filter(([name]) => name.endsWith('SubmitItemUpdate')).length;
    taken = false;
    expect(steam.submit(update)).toBeNull();
    expect(called.filter(([name]) => name.endsWith('SubmitItemUpdate'))).toHaveLength(sent);
  });

  it('takes the messages one by one and frees each, and reads the answer a finished call points to', () => {
    const bytes = (name: keyof typeof STRUCTS, value: object) => { const b = Buffer.alloc(koffi.sizeof(steamStruct(koffi, STRUCTS[name]))); put(b, name, value); return b; };
    const queue = [
      { callback: 703, data: bytes(703, { call: 77n, callback: 3403, size: koffi.sizeof(steamStruct(koffi, STRUCTS[3403])) }) },
      { callback: 703, data: bytes(703, { call: 78n, callback: 3403, size: koffi.sizeof(steamStruct(koffi, STRUCTS[3403])) }) },
      { callback: 3406, data: bytes(3406, { app: APP, item: BigInt(ITEM), result: 1 }) },
      { callback: 3406, data: bytes(3406, { app: 480, item: 1n, result: 1 }) },
      { callback: 304, data: bytes(304, { person: BigInt(ALICE), change: 1 }) },
      { callback: 999, data: null },
      { callback: 704, data: null },
    ];
    let freed = 0;
    const { koffi: k } = fakeLibrary({
      SteamAPI_InitFlat: () => 0,
      SteamAPI_ManualDispatch_GetNextCallback: (_p, out) => {
        const next = queue[freed];
        if (next) put(out, 'Message', { user: 1, callback: next.callback, data: next.data, size: next.data?.length ?? 0 });
        return !!next;
      },
      SteamAPI_ManualDispatch_FreeLastCallback: () => { freed++; },
      SteamAPI_ManualDispatch_GetAPICallResult: (_p, call, out, _size, _callback, failed) => {
        put(out, 3403, { result: 1, item: BigInt(ITEM), agreement: true });
        koffi.encode(failed, 'bool', Number(call) === 78);
        return true;
      },
    });
    const steam = openSteam('', APP, k);
    expect(steam.init()).toBeNull();
    expect(steam.poll()).toMatchObject([
      { kind: 'answer', call: '77', result: 1, item: ITEM, agreement: true }, { kind: 'lost', call: '78' },
      { kind: 'downloaded', item: ITEM, result: 1 }, { kind: 'person', person: ALICE }, { kind: 'closing' },
    ]);
    expect(freed).toBe(queue.length);
  });
});

/** Steam in memory: calls are answered at the next `poll`. */
class FakeSteam implements SteamApi {
  on = true;
  here = true;
  picture: SteamPicture | null = null;
  refuses: string | null = null;
  inits = 0;
  events: SteamEvent[] = [];
  mine = new Map<string, number>();
  folder = 'C:\\Steam\\content';
  asked: SteamQuery[] = [];
  updates: SteamUpdate[] = [];
  requested: string[] = [];
  released: string[] = [];
  found: SteamItem[] = [];
  /** The next answer to a call, by default a success. */
  next: Array<Partial<Extract<SteamEvent, { kind: 'answer' }>> | 'lost' | 'never'> = [];
  strangers = new Set<string>();
  private calls = 0;
  private call(more: object = {}): string {
    const call = String(++this.calls), next = this.next.shift();
    if (next === 'lost') this.events.push({ kind: 'lost', call });
    else if (next !== 'never') this.events.push({ kind: 'answer', call, result: 1, ...more, ...next });
    return call;
  }
  installed() { return this.here; }
  running() { return this.on; }
  self() { return ALICE; }
  selfPicture() { return this.picture; }
  init() { this.inits++; return this.refuses; }
  shutdown() { this.events = []; }
  poll() { return this.events.splice(0); }
  personName(p: string) { return `name of ${p}`; }
  askPerson(p: string) { return this.strangers.has(p); }
  query(q: SteamQuery) { this.asked.push(q); return { handle: `h${this.asked.length}`, call: this.call({ count: this.found.length, total: this.found.length }) }; }
  results() { return this.found; }
  release(h: string) { this.released.push(h); }
  /** How long after its answer Steam lists a change of subscription, in ms; 0: before it. */
  lag = 0;
  private list(id: string, state: number) { if (this.lag) setTimeout(() => { this.mine.set(id, state); }, this.lag); else this.mine.set(id, state); }
  subscribe(id: string) { this.list(id, this.itemState(id) | 1); return this.call(); }
  unsubscribe(id: string) { this.list(id, this.itemState(id) & ~1); return this.call(); }
  subscribed() { return [...this.mine].filter(([, state]) => state & 1).map(([id]) => id); }
  itemState(id: string) { return this.mine.get(id) ?? 0; }
  installFolder(id: string) { return this.itemState(id) & 4 ? `${this.folder}\\${id}` : null; }
  /** When the installed version of each item was published; one not in it has the newest. */
  versions = new Map<string, number>();
  installedFrom(id: string) { return this.versions.get(id) ?? Number.MAX_SAFE_INTEGER; }
  downloaded() { return { done: 3, total: 9 }; }
  download(id: string) { this.requested.push(id); return true; }
  votes = new Map<string, boolean>();
  vote(id: string, up: boolean) { this.votes.set(id, up); return this.call(); }
  voted(id: string) { const up = this.votes.get(id); return this.call({ item: id, up: up === true, down: up === false }); }
  favorites: string[] = [];
  favorite(id: string, on: boolean) { this.favorites = on ? [...this.favorites, id] : this.favorites.filter((i) => i !== id); return this.call(); }
  /** What Steam says of its terms; on connecting it is asked, and that answer is not one of `next`. */
  accepted = { accepted: true, needed: false };
  private termsAsked = 0;
  terms() { const call = `terms ${this.termsAsked++}`; this.events.push({ kind: 'answer', call, result: 1, ...this.accepted }); return call; }
  deleted: string[] = [];
  deleteItem(id: string) { this.deleted.push(id); return this.call(); }
  createItem() { return this.call({ item: '900', agreement: true }); }
  submit(u: SteamUpdate) { this.updates.push(u); return { handle: 'u', call: this.call() }; }
  progress() { return { stage: 3, done: 1, total: 2 }; }
  arrive(id: string, result = 1) { if (result === 1) this.mine.set(id, this.itemState(id) | 4); this.events.push({ kind: 'downloaded', item: id, result }); }
}
const steamItem = (id: string, more: Partial<SteamItem> = {}): SteamItem => ({
  id, result: 1, app: APP, title: `Item ${id}`, description: '', owner: ALICE, created: 100, updated: 200, visibility: 0, tags: 'Girl,Anime', votesUp: 1, votesDown: 0, bytes: 5, subscribers: 7, favorites: 2, visitors: 40, comments: 3, preview: '', pictures: [], metadata: '', ...more,
});

describe('the Workshop over Steam', () => {
  const setUp = (steam = new FakeSteam(), contentDir = mkdtempSync(join(tmpdir(), 'steam-content-')), optional = false) => {
    vi.useFakeTimers();
    onTestFinished(() => { vi.useRealTimers(); });
    const log: string[] = [];
    const shop = new SteamWorkshop({ api: steam, appId: APP, language: () => 'en', contentDir, stateFile: join(contentDir, 'steam.json'), optional, log: (line) => { log.push(line); } });
    /** What `asked` comes to, `ms` later. */
    const after = async <T>(asked: Promise<T>, ms = 1000): Promise<T | string> => {
      const end = asked.catch((err: Error) => err.message);
      await vi.advanceTimersByTimeAsync(ms);
      return end;
    };
    return { steam, shop: shop.start(), log, contentDir, after };
  };

  it('asks for items by order, tags and words in the app language, and gives them as the pages have them', async () => {
    const { steam, shop, after } = setUp();
    steam.found = [steamItem('1', { visibility: 3, tags: 'Girl, Anime' }), steamItem('2', { result: 9 }), steamItem('3', { app: 480 })];
    expect(await after(shop.query({ sort: 'relevance', tags: [['Girl'], ['Anime', 'Chibi']], text: ' cat ', page: 2 }))).toEqual({
      total: 3,
      items: [{
        id: '1', title: 'Item 1', description: '', author: { id: ALICE, name: `name of ${ALICE}` }, preview: null, screenshots: [], tags: ['Girl', 'Anime'], created: 100_000, updated: 200_000,
        subscribers: 7, votesUp: 1, votesDown: 0, favorites: 2, visitors: 40, comments: 3, bytes: 5, url: 'https://steamcommunity.com/sharedfiles/filedetails/?id=1', visibility: 'unlisted',
      }],
    });
    await after(shop.query({ sort: 'relevance' }));
    await after(shop.query({ sort: 'trend', from: 'friends' }));
    expect(steam.asked).toEqual([
      { kind: 'all', order: 11, page: 2, tags: [['Girl'], ['Anime', 'Chibi']], text: 'cat', language: 'english' },
      { kind: 'all', order: 3, page: 1, tags: [], text: undefined, language: 'english', trendDays: 7 },
      { kind: 'all', order: 4, page: 1, tags: [], text: undefined, language: 'english' },
    ]);
    expect(steam.released).toEqual(['h1', 'h2', 'h3']);
  });

  it('waits for a stranger\'s name, and goes on without it when it does not come', async () => {
    const { steam, shop, after } = setUp();
    steam.found = [steamItem('1', { owner: '5' }), steamItem('2', { owner: '6' })];
    steam.strangers = new Set(['5', '6']);
    const asked = shop.items(['1', '2']);
    await vi.advanceTimersByTimeAsync(500);
    steam.events.push({ kind: 'person', person: '5' });
    const items = await after(asked, 3000) as WorkshopItem[];
    expect(items.map((i) => i.author.name)).toEqual(['name of 5', '']);
  });

  it('connects once Steam runs, also after Steam was closed, and says meanwhile that it does not run', async () => {
    const steam = new FakeSteam();
    steam.on = false;
    const { shop, after, log } = setUp(steam);
    expect(await after(shop.query({ sort: 'newest' }))).toMatch(/isn’t running/);
    steam.on = true;
    await vi.advanceTimersByTimeAsync(15_000);
    expect(steam.inits).toBe(1);

    steam.next = ['never'];
    const cut = shop.query({ sort: 'newest' });
    steam.on = false;
    expect(await after(cut)).toMatch(/isn’t running/);
    steam.on = true;
    expect(await after(shop.query({ sort: 'newest' }))).toEqual({ items: [], total: 0 });
    expect(steam.inits).toBe(2);
    expect(log.filter((line) => line === 'connected to Steam')).toHaveLength(2);
  });

  it('leaves Steam alone until the person connects, says what is missing for that, and keeps the choice', async () => {
    const steam = Object.assign(new FakeSteam(), { on: false, here: false, mine: new Map([['11', 1 | 4]]) });
    const { shop, contentDir, after } = setUp(steam, undefined, true);
    expect(shop.account()).toMatchObject({ state: 'missing', link: expect.stringMatching(/^https:/) });
    steam.here = true;
    expect(shop.account()).toMatchObject({ state: 'closed', link: 'steam://open/main' });
    steam.on = true;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(shop.account()).toEqual({ state: 'off', optional: true });
    expect(await after(shop.query({ sort: 'newest' }))).toMatch(/Not connected/);
    expect(steam.inits).toBe(0);

    steam.refuses = 'no';
    shop.connect();
    expect(shop.account()).toMatchObject({ state: 'refused', link: `steam://store/${APP}` });
    steam.refuses = null;
    expect(shop.account()).toMatchObject({ state: 'connected', person: { id: ALICE, name: `name of ${ALICE}`, picture: null } });
    steam.picture = { width: 1, height: 2, rgba: Buffer.from([255, 0, 0, 255, 0, 0, 255, 128]) };
    expect(shop.account().person?.picture).toMatch(/^data:image\/png;base64,/);

    const again = (on: boolean) => setUp(Object.assign(new FakeSteam(), { on, mine: steam.mine }), contentDir, true).shop;
    expect(again(true).account().state).toBe('connected');
    mkdirSync(join(contentDir, '11'));
    shop.disconnect();
    expect(shop.account().state).toBe('off');
    expect((await shop.subscriptions()).map((s) => s.id)).toEqual(['11']);
    expect(again(true).account().state).toBe('off');
  });

  it('stays connected in the build Steam starts', () => {
    const { shop } = setUp();
    shop.disconnect();
    expect(shop.account()).toMatchObject({ state: 'connected', optional: false });
  });

  it('says why Steam did not do it', async () => {
    const { steam, shop, after } = setUp();
    steam.next = [{ result: 84 }, { result: 2 }, 'lost', 'never'];
    expect(await after(shop.query({ sort: 'newest' }))).toMatch(/busy/);
    expect(await after(shop.unsubscribe('1'))).toMatch(/error 2/);
    expect(await after(shop.unsubscribe('1'))).toMatch(/servers/);
    expect(await after(shop.unsubscribe('1'), 31_000)).toMatch(/servers/);
  });

  it('asks on connecting for subscribed items that are missing or out of date, and tells how each stands', async () => {
    const steam = new FakeSteam();
    steam.mine = new Map([['1', 1], ['2', 1 | 4 | 8], ['3', 1 | 4]]);
    const { shop, after } = setUp(steam);
    expect(steam.requested).toEqual(['1', '2']);
    const states = async () => Object.fromEntries((await shop.subscriptions()).map((s) => [s.id, s.problem ?? s.state]));
    expect(await states()).toEqual({ 1: 'downloading', 2: 'ready', 3: 'ready' });
    steam.arrive('1', 54);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await states()).toMatchObject({ 1: 'Not enough disk space.' });
    await after(shop.subscribe('1'));
    expect(await states()).toMatchObject({ 1: 'downloading' });
    steam.arrive('1');
    await vi.advanceTimersByTimeAsync(1000);
    expect(await states()).toMatchObject({ 1: 'ready' });
    expect(shop.roots()).toHaveLength(2);
  });

  it('asks for the new version of a subscribed item that an answer tells of, once for each', async () => {
    const steam = new FakeSteam();
    steam.mine = new Map([['1', 1 | 4], ['2', 1 | 4], ['3', 4]]);
    steam.versions = new Map([['1', 150], ['2', 200], ['3', 150]]);
    steam.found = ['1', '2', '3'].map((id) => steamItem(id, { updated: 200 }));
    const { shop, after } = setUp(steam);
    await vi.advanceTimersByTimeAsync(1000);
    expect(steam.requested).toEqual(['1']);
    await after(shop.items(['1']));
    expect(steam.requested).toEqual(['1']);
    steam.arrive('1');
    steam.found = [steamItem('1', { updated: 300 })];
    await after(shop.query({ sort: 'newest' }));
    expect(steam.requested).toEqual(['1', '1']);
  });

  it('has an item as subscribed to or not once it says so, though Steam lists it later than it answers', async () => {
    const { steam, shop } = setUp();
    steam.mine.set('1', 4);
    steam.lag = 300;
    const told: unknown[] = [];
    const tell = async () => { told.push([shop.isSubscribed('1'), (await shop.subscriptions()).map((s) => s.id)]); };
    void shop.subscribe('1').then(tell);
    await vi.advanceTimersByTimeAsync(1000);
    void shop.unsubscribe('1').then(tell);
    await vi.advanceTimersByTimeAsync(1000);
    expect(told).toEqual([[true, ['1']], [false, []]]);
  });

  it('downloads an item to look at without subscribing, once for all who ask, and gives up on one that stands still', async () => {
    const { steam, shop, after } = setUp();
    const both = Promise.all([shop.contents('7'), shop.contents('7')]);
    steam.arrive('7');
    expect(await after(both)).toEqual(['C:\\Steam\\content\\7', 'C:\\Steam\\content\\7']);
    expect(steam.requested).toEqual(['7']);
    expect(shop.isSubscribed('7')).toBe(false);
    expect(await after(shop.contents('7'))).toBe('C:\\Steam\\content\\7');
    expect(await after(shop.contents('8'), 62_000)).toMatch(/hasn’t moved/);
    const again = shop.contents('8');
    steam.arrive('8');
    expect(await after(again)).toBe('C:\\Steam\\content\\8');
    expect(steam.requested).toEqual(['7', '8', '8']);
  });

  it('tells how the person stands to an item, looking for it on every page of their favourites', async () => {
    const { steam, shop, after } = setUp();
    steam.found = Array.from({ length: 50 }, (_, i) => steamItem(String(i + 100)));
    const query = steam.query.bind(steam);
    steam.query = (q) => {
      steam.next = [{ count: 50, total: 60 }];
      if (q.kind === 'list' && q.page === 2) steam.found = [steamItem('7')];
      return query(q);
    };
    expect(await after(shop.attitude('7'))).toEqual({ vote: null, favorite: true });
    await after(shop.vote('7', false));
    expect(await after(shop.attitude('7'))).toEqual({ vote: 'down', favorite: true });
    await after(shop.favorite('7', true));
    expect(steam.favorites).toEqual(['7']);
    steam.next = [{ result: 15 }];
    expect(await after(shop.vote('7', true))).toMatch(/\w/);
  });

  it('asks whether the terms were accepted on connecting, and again while Steam waits for that and someone looks', async () => {
    const steam = new FakeSteam();
    steam.accepted = { accepted: false, needed: true };
    const { shop } = setUp(steam);
    expect(shop.termsWanted()).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(shop.termsWanted()).toBe(true);
    await vi.advanceTimersByTimeAsync(4000);
    steam.accepted = { accepted: true, needed: false };
    expect(shop.termsWanted()).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(shop.termsWanted()).toBe(false);
  });

  it('has the items on disk without Steam', async () => {
    const steam = new FakeSteam();
    steam.on = false;
    const { shop, contentDir } = setUp(steam);
    for (const name of ['11', 'temp']) mkdirSync(join(contentDir, name));
    expect(await shop.subscriptions()).toEqual([{ id: '11', state: 'ready', done: 0, total: 0 }]);
    expect(shop.isSubscribed('11')).toBe(true);
  });

  it('keeps an item only looked at apart from the subscribed ones when started without Steam', async () => {
    const { contentDir } = setUp(Object.assign(new FakeSteam(), { mine: new Map([['11', 1 | 4], ['12', 4]]) }));
    for (const name of ['11', '12']) mkdirSync(join(contentDir, name));
    const { shop } = setUp(Object.assign(new FakeSteam(), { on: false }), contentDir);
    expect((await shop.subscriptions()).map((s) => s.id)).toEqual(['11']);
    expect([shop.isSubscribed('11'), shop.isSubscribed('12')]).toEqual([true, false]);
  });

  it('makes a new item, tells its id before the upload, and points to the terms Steam wants accepted', async () => {
    const { steam, shop, after } = setUp();
    const submission = { contentDir: 'C:\\pack', previewFile: 'C:\\p.png', title: 'T', description: 'D', tags: ['Girl'], visibility: 'unlisted' as const };
    const shares: number[] = [], created: string[] = [];
    steam.next = [{}, { result: 25 }];
    expect(await after(shop.publish(submission, (s) => { shares.push(s); }, (id) => { created.push(id); }))).toMatch(/Steam Cloud/);
    expect(created).toEqual(['900']);
    // a long upload is waited for
    steam.next = ['never'];
    const long = shop.publish({ ...submission, item: '900' }, (s) => { shares.push(s); }, (id) => { created.push(id); });
    await vi.advanceTimersByTimeAsync(600_000);
    steam.events.push({ kind: 'answer', call: '3', result: 1, agreement: false });
    expect(await after(long)).toEqual({ id: '900' });
    expect(created).toHaveLength(1);
    expect(shares.at(-1)).toBeCloseTo(0.475);
    expect(steam.updates[1]).toMatchObject({ item: '900', visibility: 3, previewFile: 'C:\\p.png' });
    expect(await after(shop.publish(submission, () => {}, () => {}))).toHaveProperty('agreementUrl');
  });

  /** What Steam has after `changes`: replaced in place, then removed, then added at the end. */
  const after = (had: string[], changes: ReturnType<typeof pictureChanges>) => {
    const list: Array<string | null> = [...had], name = (w: { url: string } | { file: string }) => ('url' in w ? w.url : w.file);
    for (const { at, file } of changes.replace) list[at] = name(file);
    for (const at of changes.remove) list[at] = null;
    return [...list.filter((p) => p !== null), ...changes.add.map(name)];
  };

  it('brings the pictures into any order asked for, uploading only what has to be', () => {
    const had = ['a', 'b', 'c', 'd'], at = had.map((url, i) => ({ at: i, url }));
    const cases: Array<[wanted: string[], uploads: number]> = [
      [['a', 'b', 'c', 'd'], 0], [['a', 'c', 'd'], 0], [[], 0], [['a', 'b', 'c', 'd', 'X'], 1], [['a', 'X', 'c', 'd'], 1],
      [['b', 'c', 'd', 'X'], 1], [['a', 'X', 'b', 'c', 'd'], 4], [['d', 'a', 'b', 'c'], 3], [['b', 'a', 'c', 'd'], 2], [['a', 'd', 'X'], 1], [['X'], 1],
    ];
    for (const [wanted, uploads] of cases) {
      const changes = pictureChanges(at, wanted.map((w) => (had.includes(w) ? { url: w } : { file: w })));
      expect(after(had, changes), wanted.join()).toEqual(wanted);
      expect(changes.replace.length + changes.add.length, wanted.join()).toBe(uploads);
    }
    expect(pictureChanges([{ at: 1, url: 'a' }, { at: 3, url: 'b' }], [{ url: 'b' }, { url: 'gone' }])).toEqual({ replace: [], remove: [1], add: [] });
  });

  it('fetches a picture that moves from Steam to upload it where it goes, and sends nothing when it cannot', async () => {
    const { steam, shop } = setUp();
    steam.found = [steamItem('9', { pictures: [{ at: 0, url: 'https://steam.test/a' }, { at: 1, url: 'https://steam.test/b' }] })];
    const files: string[] = [], submit = steam.submit.bind(steam);
    steam.submit = (u) => { files.push(...u.pictures!.add.map((file) => readFileSync(file, 'latin1'))); return submit(u); };
    const get = vi.fn(async (url: string) => new Response(`P${url.at(-1)}`));
    vi.stubGlobal('fetch', get);
    onTestFinished(() => { vi.unstubAllGlobals(); });
    const swap = () => shop.publish({ item: '9', title: 'T', description: '', tags: [], visibility: 'public', screenshots: [{ url: 'https://steam.test/b' }, { url: 'https://steam.test/a' }] }, () => {}, () => {});
    const settled = async (asked: Promise<unknown>) => { let end: unknown; asked.then((v) => { end = v; }, (err: Error) => { end = err.message; }); await vi.waitFor(async () => { await vi.advanceTimersByTimeAsync(100); expect(end).toBeDefined(); }); return end; };
    expect(await settled(swap())).toEqual({ id: '9' });
    expect(files).toEqual(['Pa']);
    expect(steam.updates[0]!.pictures).toMatchObject({ replace: [], remove: [0] });
    expect(existsSync(steam.updates[0]!.pictures!.add[0]!)).toBe(false);
    get.mockResolvedValue(new Response('', { status: 404 }));
    expect(await settled(swap())).toMatch(/servers/);
    expect(steam.updates).toHaveLength(1);
  });
});
