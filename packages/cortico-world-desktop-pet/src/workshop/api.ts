/** What the pet panel's `workshop.*` methods take and return (world.ts `invoke`), for the settings window; types only. */
import type { WorkshopItem, WorkshopQuery, WorkshopVisibility } from './source.ts';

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
  /** The pack it uploads. */
  pack: string;
  state: 'uploading' | 'done' | 'failed';
  /** 0–1. */
  share: number;
  id?: string;
  agreementUrl?: string;
  problem?: string;
}

export interface WorkshopStatus { items: Record<string, WorkshopItemState>; publishing: WorkshopPublishing | null }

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
  /** What to look at before publishing. */
  notes: string[];
  /** The item it was published as from this computer. */
  item?: string;
  /** What the form held when it was left, or what is being uploaded. */
  draft?: SavedDraft;
}

export interface PublishDraft {
  pack: string;
  item?: string;
  title: string;
  description: string;
  tags: string[];
  visibility: WorkshopVisibility;
  changeNote?: string;
  /** The card's picture as a data address; an update may leave it out to keep the item's. */
  cover?: string;
}

/** A draft kept on this computer, one to a pack at most, and when it last changed. `cover` is there only when it is not the pack's own. */
export interface SavedDraft extends PublishDraft { at: number }

export interface WorkshopListing { items: WorkshopItem[]; total: number }
