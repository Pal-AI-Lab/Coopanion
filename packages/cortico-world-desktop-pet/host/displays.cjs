/**
 * The displays as a figure pack that `needs` `displays` gets them: `[{ id, x0, y0, x1, y1, floorY, current }]`, in
 * page pixels of the pet window (DIP from the top left of `current`'s area), left to right, then top to bottom.
 * Each rect is the area the pet window covers on that display (screen-bars.cjs `coverArea`), and `floorY` the page's
 * floor there while no hidden bar is out.
 *
 * `rows`: `[{ id, area }]`, a display's id and its `coverArea`; `currentId`: the display the window is on.
 */
function displaysFrom(rows, currentId) {
  const own = rows.find((r) => r.id === currentId)?.area;
  if (!own) return [];
  return rows.map(({ id, area: a }) => {
    const x0 = a.x - own.x, y0 = a.y - own.y, y1 = y0 + a.height;
    // the page's floor (web/pet-app.js floorGap)
    return { id: String(id), x0, y0, x1: x0 + a.width, y1, floorY: y1 - 2 - a.below, current: id === currentId };
  }).sort((a, b) => a.x0 - b.x0 || a.y0 - b.y0);
}

module.exports = { displaysFrom };
