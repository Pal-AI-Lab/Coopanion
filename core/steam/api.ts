/**
 * Steam's own library (`steam_api64.dll`, `libsteam_api.so`, `libsteam_api.dylib`) called through its flat C interface
 * with koffi: the part of it the Workshop needs. Names, argument types and structs are those of `steam_api_flat.h` in
 * the SDK whose library the app carries; the interface versions in `ACCESSORS` belong to that library, and another
 * SDK's has others.
 *
 * Calls here answer at once. What Steam answers later comes out of `poll`, which the caller must keep calling
 * (Steam's "manual dispatch"). Item, account and call ids are 64-bit: BigInt inside, decimal strings outside.
 */
import { createRequire } from 'node:module';

type Koffi = typeof import('koffi');
type KoffiType = ReturnType<Koffi['struct']>;

/** SDK 1.60. */
const ACCESSORS = { ugc: 'SteamAPI_SteamUGC_v020', user: 'SteamAPI_SteamUser_v023', friends: 'SteamAPI_SteamFriends_v017', utils: 'SteamAPI_SteamUtils_v010' };

/** Name → return type and arguments. `@` is the interface pointer, `strings` a SteamParamStringArray_t*, `out` memory the call writes to. */
const FUNCTIONS = {
  SteamAPI_IsSteamRunning: ['bool'],
  SteamAPI_GetSteamInstallPath: ['str'],
  SteamAPI_InitFlat: ['int', 'out'],
  SteamAPI_Shutdown: ['void'],
  SteamAPI_GetHSteamPipe: ['int32_t'],
  SteamAPI_ManualDispatch_Init: ['void'],
  SteamAPI_ManualDispatch_RunFrame: ['void', 'int32_t'],
  SteamAPI_ManualDispatch_GetNextCallback: ['bool', 'int32_t', 'out'],
  SteamAPI_ManualDispatch_FreeLastCallback: ['void', 'int32_t'],
  SteamAPI_ManualDispatch_GetAPICallResult: ['bool', 'int32_t', 'uint64_t', 'out', 'int', 'int', 'out'],

  SteamAPI_ISteamUser_GetSteamID: ['uint64_t', '@'],
  SteamAPI_ISteamFriends_GetFriendPersonaName: ['str', '@', 'uint64_t'],
  SteamAPI_ISteamFriends_RequestUserInformation: ['bool', '@', 'uint64_t', 'bool'],
  SteamAPI_ISteamFriends_GetMediumFriendAvatar: ['int', '@', 'uint64_t'],
  SteamAPI_ISteamUtils_GetImageSize: ['bool', '@', 'int', 'out', 'out'],
  SteamAPI_ISteamUtils_GetImageRGBA: ['bool', '@', 'int', 'out', 'int'],

  SteamAPI_ISteamUGC_CreateQueryAllUGCRequestPage: ['uint64_t', '@', 'int', 'int', 'uint32_t', 'uint32_t', 'uint32_t'],
  SteamAPI_ISteamUGC_CreateQueryUserUGCRequest: ['uint64_t', '@', 'uint32_t', 'int', 'int', 'int', 'uint32_t', 'uint32_t', 'uint32_t'],
  SteamAPI_ISteamUGC_CreateQueryUGCDetailsRequest: ['uint64_t', '@', 'out', 'uint32_t'],
  SteamAPI_ISteamUGC_AddRequiredTag: ['bool', '@', 'uint64_t', 'str'],
  SteamAPI_ISteamUGC_AddRequiredTagGroup: ['bool', '@', 'uint64_t', 'strings'],
  SteamAPI_ISteamUGC_SetSearchText: ['bool', '@', 'uint64_t', 'str'],
  SteamAPI_ISteamUGC_SetRankedByTrendDays: ['bool', '@', 'uint64_t', 'uint32_t'],
  SteamAPI_ISteamUGC_SetLanguage: ['bool', '@', 'uint64_t', 'str'],
  SteamAPI_ISteamUGC_SetReturnLongDescription: ['bool', '@', 'uint64_t', 'bool'],
  SteamAPI_ISteamUGC_SetReturnAdditionalPreviews: ['bool', '@', 'uint64_t', 'bool'],
  SteamAPI_ISteamUGC_SetReturnMetadata: ['bool', '@', 'uint64_t', 'bool'],
  SteamAPI_ISteamUGC_SendQueryUGCRequest: ['uint64_t', '@', 'uint64_t'],
  SteamAPI_ISteamUGC_GetQueryUGCResult: ['bool', '@', 'uint64_t', 'uint32_t', 'out'],
  SteamAPI_ISteamUGC_GetQueryUGCPreviewURL: ['bool', '@', 'uint64_t', 'uint32_t', 'out', 'uint32_t'],
  SteamAPI_ISteamUGC_GetQueryUGCMetadata: ['bool', '@', 'uint64_t', 'uint32_t', 'out', 'uint32_t'],
  SteamAPI_ISteamUGC_GetQueryUGCStatistic: ['bool', '@', 'uint64_t', 'uint32_t', 'int', 'out'],
  SteamAPI_ISteamUGC_GetQueryUGCNumAdditionalPreviews: ['uint32_t', '@', 'uint64_t', 'uint32_t'],
  SteamAPI_ISteamUGC_GetQueryUGCAdditionalPreview: ['bool', '@', 'uint64_t', 'uint32_t', 'uint32_t', 'out', 'uint32_t', 'out', 'uint32_t', 'out'],
  SteamAPI_ISteamUGC_ReleaseQueryUGCRequest: ['bool', '@', 'uint64_t'],

  SteamAPI_ISteamUGC_SubscribeItem: ['uint64_t', '@', 'uint64_t'],
  SteamAPI_ISteamUGC_UnsubscribeItem: ['uint64_t', '@', 'uint64_t'],
  SteamAPI_ISteamUGC_GetNumSubscribedItems: ['uint32_t', '@'],
  SteamAPI_ISteamUGC_GetSubscribedItems: ['uint32_t', '@', 'out', 'uint32_t'],
  SteamAPI_ISteamUGC_GetItemState: ['uint32_t', '@', 'uint64_t'],
  SteamAPI_ISteamUGC_GetItemInstallInfo: ['bool', '@', 'uint64_t', 'out', 'out', 'uint32_t', 'out'],
  SteamAPI_ISteamUGC_GetItemDownloadInfo: ['bool', '@', 'uint64_t', 'out', 'out'],
  SteamAPI_ISteamUGC_DownloadItem: ['bool', '@', 'uint64_t', 'bool'],

  SteamAPI_ISteamUGC_SetUserItemVote: ['uint64_t', '@', 'uint64_t', 'bool'],
  SteamAPI_ISteamUGC_GetUserItemVote: ['uint64_t', '@', 'uint64_t'],
  SteamAPI_ISteamUGC_AddItemToFavorites: ['uint64_t', '@', 'uint32_t', 'uint64_t'],
  SteamAPI_ISteamUGC_RemoveItemFromFavorites: ['uint64_t', '@', 'uint32_t', 'uint64_t'],

  SteamAPI_ISteamUGC_GetWorkshopEULAStatus: ['uint64_t', '@'],
  SteamAPI_ISteamUGC_DeleteItem: ['uint64_t', '@', 'uint64_t'],
  SteamAPI_ISteamUGC_CreateItem: ['uint64_t', '@', 'uint32_t', 'int'],
  SteamAPI_ISteamUGC_StartItemUpdate: ['uint64_t', '@', 'uint32_t', 'uint64_t'],
  SteamAPI_ISteamUGC_SetItemTitle: ['bool', '@', 'uint64_t', 'str'],
  SteamAPI_ISteamUGC_SetItemDescription: ['bool', '@', 'uint64_t', 'str'],
  SteamAPI_ISteamUGC_SetItemVisibility: ['bool', '@', 'uint64_t', 'int'],
  SteamAPI_ISteamUGC_SetItemTags: ['bool', '@', 'uint64_t', 'strings', 'bool'],
  SteamAPI_ISteamUGC_SetItemContent: ['bool', '@', 'uint64_t', 'str'],
  SteamAPI_ISteamUGC_SetItemPreview: ['bool', '@', 'uint64_t', 'str'],
  SteamAPI_ISteamUGC_SetItemMetadata: ['bool', '@', 'uint64_t', 'str'],
  SteamAPI_ISteamUGC_AddItemPreviewFile: ['bool', '@', 'uint64_t', 'str', 'int'],
  SteamAPI_ISteamUGC_UpdateItemPreviewFile: ['bool', '@', 'uint64_t', 'uint32_t', 'str'],
  SteamAPI_ISteamUGC_RemoveItemPreview: ['bool', '@', 'uint64_t', 'uint32_t'],
  SteamAPI_ISteamUGC_SubmitItemUpdate: ['uint64_t', '@', 'uint64_t', 'str'],
  SteamAPI_ISteamUGC_GetItemUpdateProgress: ['int', '@', 'uint64_t', 'out', 'out'],
} as const satisfies Record<string, readonly string[]>;

/** The structs read here, by member. `STRUCTS` with a number are what Steam sends under that callback id. */
export const STRUCTS = {
  Message: { user: 'int32_t', callback: 'int32_t', data: 'void *', size: 'int32_t' },
  Strings: { strings: 'char **', count: 'int32_t' },
  Details: {
    id: 'uint64_t', result: 'int32_t', fileType: 'int32_t', creatorApp: 'uint32_t', consumerApp: 'uint32_t',
    title: 'char[129]', description: 'char[8000]', owner: 'uint64_t', created: 'uint32_t', updated: 'uint32_t', added: 'uint32_t',
    visibility: 'int32_t', banned: 'bool', accepted: 'bool', tagsCut: 'bool', tags: 'char[1025]', file: 'uint64_t', previewFile: 'uint64_t',
    fileName: 'char[260]', fileSize: 'int32_t', previewSize: 'int32_t', url: 'char[256]', votesUp: 'uint32_t', votesDown: 'uint32_t',
    score: 'float', children: 'uint32_t', totalSize: 'uint64_t',
  },
  304: { person: 'uint64_t', change: 'int32_t' },
  703: { call: 'uint64_t', callback: 'int32_t', size: 'uint32_t' },
  1313: { result: 'int32_t', item: 'uint64_t' },
  1315: { result: 'int32_t', item: 'uint64_t' },
  3401: { handle: 'uint64_t', result: 'int32_t', count: 'uint32_t', total: 'uint32_t', cached: 'bool', cursor: 'char[256]' },
  3403: { result: 'int32_t', item: 'uint64_t', agreement: 'bool' },
  3404: { result: 'int32_t', agreement: 'bool', item: 'uint64_t' },
  3406: { app: 'uint32_t', item: 'uint64_t', result: 'int32_t' },
  3407: { item: 'uint64_t', result: 'int32_t', added: 'bool' },
  3408: { item: 'uint64_t', result: 'int32_t', up: 'bool' },
  3409: { item: 'uint64_t', result: 'int32_t', up: 'bool', down: 'bool', skipped: 'bool' },
  3417: { result: 'int32_t', item: 'uint64_t' },
  3420: { result: 'int32_t', app: 'uint32_t', version: 'uint32_t', at: 'uint32_t', accepted: 'bool', needed: 'bool' },
} as const satisfies Record<string | number, Record<string, string>>;

const PERSON = 304, CALL_DONE = 703, SHUTDOWN = 704, DOWNLOADED = 3406;

/** Steam packs its structs to 8 bytes on Windows and to 4 elsewhere. */
export function steamStruct(koffi: Koffi, members: Record<string, string>, platform: NodeJS.Platform = process.platform): KoffiType {
  const pack = platform === 'win32' ? 8 : 4;
  return koffi.struct(Object.fromEntries(Object.entries(members).map(([name, type]) => [name, [Math.min(pack, koffi.alignof(type)), type]])) as never);
}

/** What `poll` brings: the answer to a call, a finished download, a name that arrived, or Steam closing. */
export type SteamEvent =
  | {
    kind: 'answer'; call: string; result: number; count?: number; total?: number; item?: string; agreement?: boolean;
    /** The person's vote on an item; neither while they have not voted. */
    up?: boolean; down?: boolean;
    /** Whether the person accepted the Workshop's terms, and whether Steam waits for that. */
    accepted?: boolean; needed?: boolean;
  }
  /** Steam gave the call up: the connection to it or its servers broke. */
  | { kind: 'lost'; call: string }
  | { kind: 'downloaded'; item: string; result: number }
  | { kind: 'person'; person: string }
  | { kind: 'closing' };

/** One item as a query returned it. */
export interface SteamItem {
  id: string; result: number; app: number; title: string; description: string; owner: string; created: number; updated: number; visibility: number;
  tags: string; votesUp: number; votesDown: number; bytes: number; subscribers: number; favorites: number; visitors: number; comments: number; preview: string;
  /** The pictures besides the card's, by their place in Steam's list, which counts videos too. */
  pictures: Array<{ at: number; url: string }>;
  /** What the item's publisher stored with it; only when asked for by id. */
  metadata: string;
}

export type SteamQuery =
  | { kind: 'all'; order: number; page: number; /** An item has one of every set. */ tags: ReadonlyArray<readonly string[]>; text?: string; trendDays?: number; language: string }
  | { kind: 'items'; ids: readonly string[]; language: string }
  /**
   * The items `person` published, or without one those the person signed in published or favourited, the newest first. Without a
   * language: the texts in the one an update writes them in.
   */
  | { kind: 'list'; of: 'published' | 'favorites'; person?: string; page: number; language?: string };

export interface SteamUpdate {
  item: string; title: string; description: string; visibility: number; tags: readonly string[]; contentDir?: string; previewFile?: string; changeNote?: string;
  metadata?: string;
  pictures?: PictureChanges;
}

/** Changes to the pictures besides the card's, all by the places they have before any of it. */
export interface PictureChanges<F = string> { replace: Array<{ at: number; file: F }>; remove: number[]; add: F[] }

/** A picture as Steam hands it over: four bytes a pixel, from the top left. */
export interface SteamPicture { width: number; height: number; rgba: Buffer }

/** Steam as the connection uses it. Everything but `installed`, `running` and `init` needs `init` to have succeeded. A method that starts a call returns its id. */
export interface SteamApi {
  installed(): boolean;
  running(): boolean;
  /** Connects; null, or why Steam refused, in English. */
  init(): string | null;
  shutdown(): void;
  poll(): SteamEvent[];
  /** The account signed in to Steam. */
  self(): string;
  personName(person: string): string;
  /** The picture of the account signed in, 64 pixels wide; null when it has none or Steam does not have it yet. */
  selfPicture(): SteamPicture | null;
  /** Asks for a stranger's name; false when it is here already. */
  askPerson(person: string): boolean;
  query(query: SteamQuery): { handle: string; call: string };
  /** The `count` items of an answered query. */
  results(handle: string, count: number): SteamItem[];
  release(handle: string): void;
  subscribe(item: string): string;
  unsubscribe(item: string): string;
  subscribed(): string[];
  itemState(item: string): number;
  installFolder(item: string): string | null;
  /** When the version installed was published, in seconds; 0 when it is not installed. */
  installedFrom(item: string): number;
  downloaded(item: string): { done: number; total: number };
  /** False when Steam does not take the request. */
  download(item: string): boolean;
  vote(item: string, up: boolean): string;
  /** Asks how the person voted. */
  voted(item: string): string;
  favorite(item: string, on: boolean): string;
  /** Asks how the person stands to the Workshop's terms. */
  terms(): string;
  deleteItem(item: string): string;
  createItem(): string;
  /** Starts an upload; null when Steam does not take one of the values. */
  submit(update: SteamUpdate): { handle: string; call: string } | null;
  /** The stage of an upload (EItemUpdateStatus) and the bytes of that stage. */
  progress(handle: string): { stage: number; done: number; total: number };
}

const WORKSHOP_FILE = 0, ITEMS = 0, NEWEST_FIRST = 0, IMAGE = 0;
/** EUserUGCList. */
const LIST = { published: 0, favorites: 5 };
/** EItemStatistic. */
const STATISTIC = { favorites: 1, subscribers: 3, visitors: 6, comments: 10 };
const URL_MAX = 1024, PATH_MAX = 4096;
/** The most bytes Steam stores as an item's metadata, the closing zero included. */
export const METADATA_MAX = 5000;

export function openSteam(library: string, appId: number, koffi: Koffi = createRequire(import.meta.url)('koffi') as Koffi): SteamApi {
  // Steam reads the app from here when it did not start the app itself
  process.env.SteamAppId = process.env.SteamGameId = String(appId);
  const type = Object.fromEntries(Object.entries(STRUCTS).map(([name, members]) => [name, steamStruct(koffi, members)])) as Record<keyof typeof STRUCTS, KoffiType>;
  const types: Record<string, unknown> = { '@': 'void *', out: 'void *', strings: koffi.pointer(type.Strings) };
  const lib = koffi.load(library);
  type Call = (...args: unknown[]) => unknown;
  const bind = (name: string, [returns, ...args]: readonly string[]): Call => lib.func(name, returns!, args.map((a) => types[a] ?? a) as never) as Call;
  const fn = Object.fromEntries(Object.entries(FUNCTIONS).map(([name, shape]) => [name, bind(name, shape)])) as Record<keyof typeof FUNCTIONS, Call>;
  const accessor = Object.fromEntries(Object.entries(ACCESSORS).map(([name, symbol]) => [name, bind(symbol, ['void *'])])) as Record<keyof typeof ACCESSORS, Call>;

  let pipe = 0;
  let self: Record<keyof typeof ACCESSORS, unknown> = { ugc: null, user: null, friends: null, utils: null };
  type Method<P extends string> = keyof typeof FUNCTIONS extends infer K ? K extends `SteamAPI_ISteam${P}_${infer M}` ? M : never : never;
  const ugc = (method: Method<'UGC'>, ...args: unknown[]) => fn[`SteamAPI_ISteamUGC_${method}`](self.ugc, ...args);

  const id = (value: unknown) => String(value);
  const big = (value: string) => BigInt(value);
  const read = (name: keyof typeof STRUCTS, from: unknown) => koffi.decode(from as never, type[name]) as Record<string, any>;
  const size = (name: keyof typeof STRUCTS) => koffi.sizeof(type[name]);
  const strings = (list: readonly string[]) => ({ strings: [...list], count: list.length });
  const text = (buffer: Buffer) => buffer.toString('utf8', 0, Math.max(0, buffer.indexOf(0)));
  const long = (buffer: Buffer) => Number(buffer.readBigUInt64LE());

  const message = Buffer.alloc(size('Message')), failed = Buffer.alloc(1);
  /** The answer to a finished call. */
  const answer = (done: Record<string, any>): SteamEvent => {
    const call = id(done.call), name = done.callback as keyof typeof STRUCTS, body = Buffer.alloc(done.size);
    const ok = fn.SteamAPI_ManualDispatch_GetAPICallResult(pipe, done.call, body, body.length, done.callback, failed);
    if (!ok || failed[0] || !(name in STRUCTS) || body.length < size(name)) return { kind: 'lost', call };
    const { result, count, total, item, agreement, up, down, accepted, needed } = read(name, body);
    return { kind: 'answer', call, result, count, total, agreement, up, down, accepted, needed, ...(item === undefined ? {} : { item: id(item) }) };
  };

  /** Removes from the last place on, so that no removal moves one still to be made. */
  const changed = (update: unknown, { replace, remove, add }: PictureChanges): boolean =>
    replace.every(({ at, file }) => ugc('UpdateItemPreviewFile', update, at, file))
    && [...remove].sort((a, b) => b - a).every((at) => ugc('RemoveItemPreview', update, at))
    && add.every((file) => ugc('AddItemPreviewFile', update, file, IMAGE));

  const me = () => fn.SteamAPI_ISteamUser_GetSteamID(self.user) as bigint;

  return {
    installed: () => !!fn.SteamAPI_GetSteamInstallPath(),
    running: () => fn.SteamAPI_IsSteamRunning() as boolean,
    init() {
      const why = Buffer.alloc(1024);
      if (fn.SteamAPI_InitFlat(why) !== 0) return text(why) || 'SteamAPI_InitFlat failed';
      fn.SteamAPI_ManualDispatch_Init();
      pipe = fn.SteamAPI_GetHSteamPipe() as number;
      self = { ugc: accessor.ugc(), user: accessor.user(), friends: accessor.friends(), utils: accessor.utils() };
      return null;
    },
    shutdown() {
      self = { ugc: null, user: null, friends: null, utils: null };
      fn.SteamAPI_Shutdown();
    },
    poll() {
      const events: SteamEvent[] = [];
      fn.SteamAPI_ManualDispatch_RunFrame(pipe);
      while (fn.SteamAPI_ManualDispatch_GetNextCallback(pipe, message)) {
        // Steam gives no next message until this one is freed
        try {
          const { callback, data } = read('Message', message);
          if (callback === CALL_DONE) events.push(answer(read(CALL_DONE, data)));
          else if (callback === PERSON) events.push({ kind: 'person', person: id(read(PERSON, data).person) });
          else if (callback === SHUTDOWN) events.push({ kind: 'closing' });
          else if (callback === DOWNLOADED) {
            const { app, item, result } = read(DOWNLOADED, data);
            if (app === appId) events.push({ kind: 'downloaded', item: id(item), result });
          }
        } finally { fn.SteamAPI_ManualDispatch_FreeLastCallback(pipe); }
      }
      return events;
    },

    self: () => id(me()),
    selfPicture() {
      // 0: none; -1: on its way
      const image = fn.SteamAPI_ISteamFriends_GetMediumFriendAvatar(self.friends, me()) as number;
      const width = Buffer.alloc(4), height = Buffer.alloc(4);
      if (image <= 0 || !fn.SteamAPI_ISteamUtils_GetImageSize(self.utils, image, width, height)) return null;
      const w = width.readUInt32LE(), h = height.readUInt32LE(), rgba = Buffer.alloc(w * h * 4);
      return rgba.length && fn.SteamAPI_ISteamUtils_GetImageRGBA(self.utils, image, rgba, rgba.length) ? { width: w, height: h, rgba } : null;
    },
    personName: (person) => fn.SteamAPI_ISteamFriends_GetFriendPersonaName(self.friends, big(person)) as string,
    askPerson: (person) => fn.SteamAPI_ISteamFriends_RequestUserInformation(self.friends, big(person), true) as boolean,

    query(q) {
      const handle = q.kind === 'all' ? ugc('CreateQueryAllUGCRequestPage', q.order, ITEMS, appId, appId, q.page)
        : q.kind === 'list' ? ugc('CreateQueryUserUGCRequest', Number(BigInt.asUintN(32, q.person === undefined ? BigInt(me()) : big(q.person))), LIST[q.of], ITEMS, NEWEST_FIRST, appId, appId, q.page)
        : ugc('CreateQueryUGCDetailsRequest', Buffer.from(BigUint64Array.from(q.ids, big).buffer), q.ids.length);
      ugc('SetReturnLongDescription', handle, true);
      ugc('SetReturnAdditionalPreviews', handle, true);
      if (q.kind === 'items') ugc('SetReturnMetadata', handle, true);
      if (q.language) ugc('SetLanguage', handle, q.language);
      if (q.kind === 'all') {
        for (const set of q.tags) { if (set.length === 1) ugc('AddRequiredTag', handle, set[0]); else ugc('AddRequiredTagGroup', handle, strings(set)); }
        if (q.text) ugc('SetSearchText', handle, q.text);
        if (q.trendDays) ugc('SetRankedByTrendDays', handle, q.trendDays);
      }
      return { handle: id(handle), call: id(ugc('SendQueryUGCRequest', handle)) };
    },
    results(handle, count) {
      const h = big(handle), items: SteamItem[] = [];
      const counted = (i: number, what: keyof typeof STATISTIC) => (ugc('GetQueryUGCStatistic', h, i, STATISTIC[what], number) ? long(number) : 0);
      const body = Buffer.alloc(size('Details')), url = Buffer.alloc(URL_MAX), name = Buffer.alloc(URL_MAX), number = Buffer.alloc(8), kind = Buffer.alloc(4), metadata = Buffer.alloc(METADATA_MAX + 1);
      for (let i = 0; i < count; i++) {
        if (!ugc('GetQueryUGCResult', h, i, body)) continue;
        const d = read('Details', body), pictures: SteamItem['pictures'] = [];
        const more = ugc('GetQueryUGCNumAdditionalPreviews', h, i) as number;
        for (let k = 0; k < more; k++) {
          if (ugc('GetQueryUGCAdditionalPreview', h, i, k, url, url.length, name, name.length, kind) && kind.readInt32LE() === IMAGE) pictures.push({ at: k, url: text(url) });
        }
        items.push({
          id: id(d.id), result: d.result, app: d.consumerApp, title: d.title, description: d.description, owner: id(d.owner), created: d.created, updated: d.updated,
          visibility: d.visibility, tags: d.tags, votesUp: d.votesUp, votesDown: d.votesDown, bytes: Number(d.totalSize) || d.fileSize,
          subscribers: counted(i, 'subscribers'), favorites: counted(i, 'favorites'), visitors: counted(i, 'visitors'), comments: counted(i, 'comments'),
          preview: ugc('GetQueryUGCPreviewURL', h, i, url, url.length) ? text(url) : '', pictures,
          metadata: ugc('GetQueryUGCMetadata', h, i, metadata, metadata.length) ? text(metadata) : '',
        });
      }
      return items;
    },
    release: (handle) => { ugc('ReleaseQueryUGCRequest', big(handle)); },

    subscribe: (item) => id(ugc('SubscribeItem', big(item))),
    unsubscribe: (item) => id(ugc('UnsubscribeItem', big(item))),
    subscribed() {
      const ids = new BigUint64Array(ugc('GetNumSubscribedItems') as number);
      const count = ids.length ? ugc('GetSubscribedItems', Buffer.from(ids.buffer), ids.length) as number : 0;
      return [...ids.subarray(0, count)].map(String);
    },
    itemState: (item) => ugc('GetItemState', big(item)) as number,
    installFolder(item) {
      const folder = Buffer.alloc(PATH_MAX);
      return ugc('GetItemInstallInfo', big(item), Buffer.alloc(8), folder, folder.length, Buffer.alloc(4)) ? text(folder) || null : null;
    },
    installedFrom(item) {
      const folder = Buffer.alloc(PATH_MAX), at = Buffer.alloc(4);
      return ugc('GetItemInstallInfo', big(item), Buffer.alloc(8), folder, folder.length, at) ? at.readUInt32LE() : 0;
    },
    downloaded(item) {
      const done = Buffer.alloc(8), total = Buffer.alloc(8);
      return ugc('GetItemDownloadInfo', big(item), done, total) ? { done: long(done), total: long(total) } : { done: 0, total: 0 };
    },
    download: (item) => ugc('DownloadItem', big(item), true) as boolean,

    vote: (item, up) => id(ugc('SetUserItemVote', big(item), up)),
    voted: (item) => id(ugc('GetUserItemVote', big(item))),
    favorite: (item, on) => id(ugc(on ? 'AddItemToFavorites' : 'RemoveItemFromFavorites', appId, big(item))),
    terms: () => id(ugc('GetWorkshopEULAStatus')),
    deleteItem: (item) => id(ugc('DeleteItem', big(item))),
    createItem: () => id(ugc('CreateItem', appId, WORKSHOP_FILE)),
    submit(u) {
      const h = ugc('StartItemUpdate', appId, big(u.item));
      const taken = ugc('SetItemTitle', h, u.title) && ugc('SetItemDescription', h, u.description) && ugc('SetItemVisibility', h, u.visibility)
        && ugc('SetItemTags', h, strings(u.tags), false) && (!u.contentDir || ugc('SetItemContent', h, u.contentDir))
        && (!u.previewFile || ugc('SetItemPreview', h, u.previewFile)) && (u.metadata === undefined || ugc('SetItemMetadata', h, u.metadata))
        && (!u.pictures || changed(h, u.pictures));
      return taken ? { handle: id(h), call: id(ugc('SubmitItemUpdate', h, u.changeNote ?? null)) } : null;
    },
    progress(handle) {
      const done = Buffer.alloc(8), total = Buffer.alloc(8);
      return { stage: ugc('GetItemUpdateProgress', big(handle), done, total) as number, done: long(done), total: long(total) };
    },
  };
}
