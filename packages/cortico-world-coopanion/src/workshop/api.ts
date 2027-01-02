/** What the pet panel's `workshop.*` methods take and return (world.ts `invoke`), for the settings window; types only. */
import type { WorkshopAccount, WorkshopItem, WorkshopQuery, WorkshopVisibility } from './source.ts';

/** A subscribed item on this computer. */
export interface WorkshopItemState {
  state: 'downloading' | 'ready' | 'failed';
  done: number;
  total: number;
  /** Why it did not come, or why its pack does not load. */
  problem?: string;
  /** The pack to wear, once it is here and loads. */
  pack?: string;
  worn?: boolean;
  /** What it tells the bot is not what it told when the person last looked. */
  changed?: boolean;
}

export interface WorkshopPublishing {
  title: string;
  /** The key of the draft it uploads. */
  draft: string;
  state: 'uploading' | 'done' | 'failed';
  /** 0–1. */
  share: number;
  id?: string;
  agreementUrl?: string;
  problem?: string;
}

export interface WorkshopStatus { account: WorkshopAccount; items: Record<string, WorkshopItemState>; publishing: WorkshopPublishing | null; /** Steam's terms are to be accepted before publishing. */ termsWanted: boolean }

/**
 * 全部's query: `tags` as picked (tags.ts `tagSets`), and `page` of `size` items, up to `WORKSHOP_PAGE`, as many without it. `subscribed`
 * keeps only the items subscribed to, or leaves them out. Without `mature`, only items tagged Everyone.
 */
export interface WorkshopBrowse extends Omit<WorkshopQuery, 'tags'> { tags?: string[]; size?: number; mature?: boolean; subscribed?: boolean }

/** An installed pack the person may publish, with what the form starts from. */
export interface PublishPack {
  id: string;
  name: string;
  version: string;
  bytes: number;
  title: string;
  description: string;
  tags: string[];
  /** Worked out from the manifest and added to the picked tags. */
  features: string[];
  /** The pack's own picture as a data address; null when it has none the Workshop takes. */
  cover: string | null;
  /** What others may do with it, as its manifest says or as it was last published; empty when neither says. */
  license: string;
  /** What to look at before publishing. */
  notes: string[];
  /** The item it was published as from this computer. */
  item?: string;
}

/** A new item made from `pack`, or an update of `item`, whose files stay as they are without a `pack`. */
export interface PublishDraft {
  pack?: string;
  item?: string;
  title: string;
  description: string;
  tags: string[];
  visibility: WorkshopVisibility;
  changeNote?: string;
  /** Written into the uploaded `pack`'s manifest in place of its own; the pack on this computer stays as it is. */
  license?: string;
  /** The card's picture as a data address; an update may leave it out to keep the item's. */
  cover?: string;
  /** The item's other pictures in order: data addresses, and addresses the item has. Left out, an update keeps the item's and a new item has none. */
  screenshots?: string[];
}

/**
 * A draft kept on this computer, one at most for a new item from each pack and for an update of each item, which `key` tells apart;
 * and when it was last kept. `cover` is the picture the person chose, or the one an upload was started with.
 */
export interface SavedDraft extends PublishDraft { key: string; at: number }

/** An item for its own page. `described`: `info` tells what its pack holds without downloading it. */
export interface WorkshopItemPage extends Omit<WorkshopItem, 'summary'> { described: boolean }

export interface WorkshopListing { items: WorkshopItem[]; total: number }
