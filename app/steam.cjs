/** Where Steam keeps this app's Workshop items: a folder per item, `steamapps/workshop/content/<app id>/<item id>/`. */
const { dirname, join } = require('node:path');

/**
 * The Workshop content folder of the Steam library this app runs from. The library's
 * `steamapps/common/<install dir>/` holds the executable on Windows and Linux, and on macOS the app bundle with the
 * executable in its `Contents/MacOS/`.
 */
function workshopContentDir(appId, execPath, platform) {
  const installDir = platform === 'darwin' ? join(dirname(execPath), '..', '..', '..') : dirname(execPath);
  return join(installDir, '..', '..', 'workshop', 'content', String(appId));
}

module.exports = { workshopContentDir };
