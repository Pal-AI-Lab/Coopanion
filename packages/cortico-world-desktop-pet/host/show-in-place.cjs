/**
 * macOS with Stage Manager on moves a window that reaches over the Dock or Stage Manager's strip of
 * app thumbnails off them as the window comes on screen, keeping its size, so a window as wide as the
 * display then reaches past its far edge. The rect set after the window is on screen holds.
 */

/** Shows `win` without focus, then puts it back on `rect` if it came on screen elsewhere. */
function showInPlace(win, rect) {
  win.showInactive();
  const b = win.getBounds();
  if (b.x !== rect.x || b.y !== rect.y || b.width !== rect.width || b.height !== rect.height) win.setBounds(rect);
}

module.exports = { showInPlace };
