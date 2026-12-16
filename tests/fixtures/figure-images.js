/** A pack that uploads its textures in sequence after returning the body. */
export function createBody(base, { loadImage, host }) {
  let loaded = false;
  void (async () => {
    await loadImage(new URL('first.png', base));
    await loadImage(new URL('second.png', base));
    loaded = true;
  })();
  return {
    do() {},
    step(dt, draw) {
      if (loaded && draw) host.root.textContent = 'drawn';
    },
    layout: () => ({ x: 120, box: { w: 60, h: 80 } }),
  };
}
