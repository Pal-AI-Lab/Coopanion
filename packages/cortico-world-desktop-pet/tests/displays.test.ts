import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

type Area = { x: number; y: number; width: number; height: number; below: number };
const { displaysFrom } = createRequire(import.meta.url)('../host/displays.cjs') as {
  displaysFrom: (rows: Array<{ id: number; area: Area }>, currentId: number) => Array<Record<string, unknown>>;
};

describe('the displays a pack gets', () => {
  // the left one has its taskbar at the bottom with the window reaching 45 over it; the right one stands higher
  const rows = [
    { id: 7, area: { x: 1707, y: -173, width: 2560, height: 1440, below: 0 } },
    { id: 3, area: { x: 0, y: 0, width: 1707, height: 1064, below: 45 } },
  ];

  it('places them round the stage of the display the pet is on, left to right', () => {
    expect(displaysFrom(rows, 3)).toEqual([
      { id: '3', x0: 0, y0: 0, x1: 1707, y1: 1064, floorY: 1017, current: true },
      { id: '7', x0: 1707, y0: -173, x1: 4267, y1: 1267, floorY: 1265, current: false },
    ]);
    expect(displaysFrom(rows, 7)).toMatchObject([
      { id: '3', x0: -1707, y0: 173, x1: 0, floorY: 1190, current: false },
      { id: '7', x0: 0, y0: 0, x1: 2560, current: true },
    ]);
  });
});
