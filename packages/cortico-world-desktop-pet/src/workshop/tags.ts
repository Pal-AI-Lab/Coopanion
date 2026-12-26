/**
 * The Workshop's tags, by group. They are stored on Steam and in manifests by these English names, which never change:
 * a tag that items carry cannot be taken away, and an item gets a new one only when its author updates it. The pages
 * name them in the app language. This module has no imports: the settings window loads it too.
 */
export const WORKSHOP_TAGS = {
  character: ['Girl', 'Boy', 'Animal Ears', 'Animal', 'Creature', 'Robot', 'Object', 'Other Character'],
  style: ['Anime', 'Chibi', 'Cartoon', 'Pixel', 'Hand-drawn', 'Realistic', 'Minimal', '3D'],
  source: ['Original', 'Game', 'Anime and Manga', 'Virtual Artist', 'Film and TV', 'Meme', 'Other Source'],
  theme: ['Cute', 'Cool', 'Funny', 'Elegant', 'Dark', 'Fantasy', 'Sci-Fi', 'Traditional', 'Everyday', 'Festive'],
  feature: ['Outfits', 'Colours', 'Sounds', 'Special Moves', 'Window Play'],
  rating: ['Everyone', 'Mature'],
} as const;

export type TagGroup = keyof typeof WORKSHOP_TAGS;
export type WorkshopTag = typeof WORKSHOP_TAGS[TagGroup][number];
export const TAG_GROUPS = Object.keys(WORKSHOP_TAGS) as TagGroup[];

/**
 * How many tags of each group an item takes: at least one of what people look for by, and one rating. `feature` is worked
 * out from the manifest and never picked. Steam keeps 1024 characters of tags for an item, more than the whole table has.
 */
export const TAG_LIMITS: Record<Exclude<TagGroup, 'feature'>, { min: number; max: number }> = {
  character: { min: 1, max: Infinity },
  style: { min: 1, max: Infinity },
  source: { min: 1, max: Infinity },
  theme: { min: 0, max: Infinity },
  rating: { min: 1, max: 1 },
};

/** The tags of `group` in `tags`, in the table's order; what is not in the table is left out. */
export function tagsIn(group: TagGroup, tags: readonly unknown[]): WorkshopTag[] {
  return WORKSHOP_TAGS[group].filter((t) => tags.includes(t));
}

/** The picked `tags` as sets an item has one of each of: those of a group together, but every feature on its own. */
export function tagSets(tags: readonly unknown[]): WorkshopTag[][] {
  return TAG_GROUPS.flatMap((g) => { const own = tagsIn(g, tags); return g === 'feature' ? own.map((t) => [t]) : own.length ? [own] : []; });
}
