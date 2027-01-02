/**
 * What the desktop-pet World needs from a Workshop: finding figure packs others published, subscribing to them,
 * and publishing one. The embedding app lends it (`DesktopPetAssembly.workshop`); without one the settings window has
 * no Workshop. The Steam build's is `core/steam/workshop.ts`.
 *
 * A method rejects with a sentence for the person when the Workshop cannot be reached or refuses. This module holds
 * types only: the settings window reads them too.
 */

export type WorkshopVisibility = 'public' | 'friends' | 'unlisted' | 'private';

export interface WorkshopItem {
  id: string;
  title: string;
  description: string;
  author: { id: string; name: string };
  /** Image addresses: the card's, then the author's other pictures. */
  preview: string | null;
  screenshots: string[];
  tags: string[];
  /** Milliseconds since the epoch. */
  created: number;
  updated: number;
  subscribers: number;
  votesUp: number;
  votesDown: number;
  favorites: number;
  /** People who looked at its page on Steam. */
  visitors: number;
  comments: number;
  /** The download's size; null when the Workshop does not say. */
  bytes: number | null;
  /** The item's page on Steam. */
  url: string;
  visibility: WorkshopVisibility;
  /** The `summary` it was published with; only `items` brings it. */
  summary?: string;
}

export type WorkshopSort = 'trend' | 'subscribed' | 'rating' | 'newest' | 'updated' | 'relevance';

export interface WorkshopQuery {
  sort: WorkshopSort;
  /** An item has at least one tag of every set. */
  tags?: string[][];
  text?: string;
  /** Only items the person's friends favourited, or those of the authors they follow. */
  from?: 'friends' | 'followed';
  /** Counted from 1, `WORKSHOP_PAGE` items each. */
  page?: number;
}
export const WORKSHOP_PAGE = 50;
export const SUMMARY_MAX = 4999;
/** The terms Steam asks a publisher to accept. */
export const AGREEMENT_URL = 'https://steamcommunity.com/sharedfiles/workshoplegalagreement';

export interface WorkshopPage { items: WorkshopItem[]; total: number }

/** An item the person subscribes to: on its way (`done` of `total` bytes, 0 of 0 before it starts), here, or not coming (`problem`). */
export interface WorkshopSubscription {
  id: string;
  state: 'downloading' | 'ready' | 'failed';
  done: number;
  total: number;
  problem?: string;
}

/** What is published: a new item, or with `item` an update of that one. */
export interface WorkshopSubmission {
  item?: string;
  /** The directory whose files become the item's, `figure.json` at its root; an update may leave it out to keep the item's. */
  contentDir?: string;
  /** The card's picture, a file under 1 MB; an update may leave it out to keep the item's. */
  previewFile?: string;
  /** All of the item's other pictures in order: an address it has, or a file under 1 MB. Left out, the item keeps its own. */
  screenshots?: Array<{ url: string } | { file: string }>;
  /** Kept with the item and given back by `items` without a download, in place of the one before; an update may leave it out. Up to `SUMMARY_MAX` ASCII characters. */
  summary?: string;
  title: string;
  description: string;
  tags: string[];
  visibility: WorkshopVisibility;
  changeNote?: string;
}

/**
 * Where the connection to Steam stands. `missing`: Steam is not on this computer; `closed`: it does not run; `refused`: it lets
 * the app in for no account, because nobody is signed in or the account does not have the app, which Steam does not tell apart; `off`:
 * the person has not connected, or has disconnected.
 */
export interface WorkshopAccount {
  state: 'connected' | 'missing' | 'closed' | 'refused' | 'off';
  /** The person may disconnect; otherwise the app always connects. */
  optional: boolean;
  /** Where the person does what is missing. */
  link?: string;
  /** While connected. `picture`: a data address. */
  person?: { id: string; name: string; picture: string | null; url: string };
}

/** What the person said of an item. */
export interface WorkshopAttitude { vote: 'up' | 'down' | null; favorite: boolean }

export interface FigureWorkshop {
  account(): WorkshopAccount;
  /** Connects now if it can, and otherwise as soon as Steam is there; kept for the next start. */
  connect(): void;
  /** Stays away from Steam until `connect`, also after a restart. */
  disconnect(): void;
  /** The directories that hold items' files: a directory per item, named by the item's id, with a pack at its root. */
  roots(): string[];
  /** False for an item whose files are here though the person does not subscribe to it: it was only looked at, or unsubscribed from. */
  isSubscribed(id: string): boolean;
  query(query: WorkshopQuery): Promise<WorkshopPage>;
  /** The items with these ids, those that are gone left out. */
  items(ids: readonly string[]): Promise<WorkshopItem[]>;
  /** Does not reject: without a connection these are the items whose files are here. */
  subscriptions(): Promise<WorkshopSubscription[]>;
  /** Up to `WORKSHOP_PAGE` of the newest items of one author. */
  by(author: string): Promise<WorkshopItem[]>;
  attitude(id: string): Promise<WorkshopAttitude>;
  /** A vote can be changed, not taken back. */
  vote(id: string, up: boolean): Promise<void>;
  favorite(id: string, on: boolean): Promise<void>;
  subscribe(id: string): Promise<void>;
  unsubscribe(id: string): Promise<void>;
  /** The directory with an item's files, downloaded first when they are not here; subscribing is not needed. */
  contents(id: string): Promise<string>;
  /** The items the person published, private ones included. */
  mine(): Promise<WorkshopItem[]>;
  /** Deletes an item of the person's for everybody. */
  remove(id: string): Promise<void>;
  /** Steam waits for the person to accept its terms (`AGREEMENT_URL`): until then nobody else sees what they publish. False while that is not known. */
  termsWanted(): boolean;
  /**
   * `progress` hears 0–1 while the files upload, `created` the id of a new item as soon as it has one: an upload that then
   * fails is tried again as an update of it. `agreementUrl`: Steam's terms are to be accepted there before others see the item.
   */
  publish(submission: WorkshopSubmission, progress: (share: number) => void, created: (id: string) => void): Promise<{ id: string; agreementUrl?: string }>;
}
