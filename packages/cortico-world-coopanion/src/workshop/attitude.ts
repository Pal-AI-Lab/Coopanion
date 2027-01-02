/** What a vote or a favourite of the person's does to an item's numbers; the page shows it before Steam counts it. */
import type { WorkshopAttitude, WorkshopItem } from './source.ts';

/** An item's numbers with what the person said of it. */
export type Standing = WorkshopAttitude & Pick<WorkshopItem, 'votesUp' | 'votesDown' | 'favorites'>;

export function afterVote(s: Standing, up: boolean): Standing {
  const votes = (to: 'up' | 'down', now: number) => Math.max(0, now - Number(s.vote === to)) + Number((up ? 'up' : 'down') === to);
  return { ...s, vote: up ? 'up' : 'down', votesUp: votes('up', s.votesUp), votesDown: votes('down', s.votesDown) };
}

export const afterFavorite = (s: Standing, on: boolean): Standing =>
  ({ ...s, favorite: on, favorites: Math.max(0, s.favorites + Number(on) - Number(s.favorite)) });
