import { describe, expect, it } from 'vitest';
import { DOTS_SHOWN, dotSizes, shuffled } from '../console/advanced/features/extensions/storefront/editorial.ts';

describe('storefront hero helpers', () => {
  it('shuffles a copy and keeps every item', () => {
    const list = [1, 2, 3, 4, 5, 6];
    let n = 0;
    const out = shuffled(list, () => [0.1, 0.9, 0.5, 0.3, 0.7][n++ % 5]!);
    expect(out).not.toBe(list);
    expect([...out].sort()).toEqual(list);
    expect(list).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('shows every dot full size up to five', () => {
    expect(dotSizes(5, 4, 0)).toEqual({ start: 0, sizes: [0, 0, 0, 0, 0] });
    expect(DOTS_SHOWN).toBe(5);
  });

  it('keeps five full dots around the current one and shrinks two on each side that has more', () => {
    // at the start: more on the right only
    expect(dotSizes(10, 0, 0)).toEqual({ start: 0, sizes: [0, 0, 0, 0, 0, 1, 2, 3, 3, 3] });
    // moving inside the window does not move it
    expect(dotSizes(10, 4, 0).start).toBe(0);
    // stepping past the right edge moves the window by one: one dot shrinks on the left
    expect(dotSizes(10, 5, 0)).toEqual({ start: 1, sizes: [1, 0, 0, 0, 0, 0, 1, 2, 3, 3] });
    expect(dotSizes(10, 6, 1)).toEqual({ start: 2, sizes: [2, 1, 0, 0, 0, 0, 0, 1, 2, 3] });
    // wrapping from the last to the first jumps back to the start
    expect(dotSizes(10, 9, 5)).toEqual({ start: 5, sizes: [3, 3, 3, 2, 1, 0, 0, 0, 0, 0] });
    expect(dotSizes(10, 0, 5).start).toBe(0);
  });
});
