// A body that goes to the display on its right as soon as it is told to, and comes in at that display's left edge.
export function createBody(base, { host }) {
  let x = host.start.x;
  return {
    step(dt, draw) { if (draw) host.root.dataset.drawnAt = String(x); },
    layout: () => ({ x, facing: 1, box: { x: x - 30, y: 300, w: 60, h: 80 }, hit: [] }),
    async do() {
      const next = host.bounds().displays?.find((d) => !d.current);
      const moved = await host.moveToDisplay(next?.id ?? 'none');
      host.root.dataset.moved = JSON.stringify(moved);
      if (moved) x = 40;
    },
  };
}
