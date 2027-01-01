/** A pack that returns its body at once and loads its two textures after that, one after the other. */
export function createBody(base, { loadImage, host }) {
  let textures = 0;
  void (async () => {
    for (const file of ['first.png', 'second.png']) { await loadImage(new URL(file, base)); textures++; }
  })();
  return {
    do() {},
    step() { host.root.dataset.drawnWith = String(textures); },
    layout: () => ({ x: 120, box: { x: 90, y: 100, w: 60, h: 80 } }),
  };
}
