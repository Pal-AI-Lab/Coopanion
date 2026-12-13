/**
 * Preload of the browser guide window (`openBrowserGuide` in app/main.cjs): only the two buttons of the
 * settings window's browser channel card — the extension's folder, and Edge's extensions page — through
 * the same `settings:extension` IPC the console uses (app/settings-preload.cjs). The page itself reads the
 * token and the connection count from the Core's API, as the card does.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('coopanionWindow', {
  platform: process.platform,
  extension: {
    openFolder: () => ipcRenderer.send('settings:extension', 'folder'),
    openExtensionsPage: () => ipcRenderer.send('settings:extension', 'extensions'),
    // what to do instead when the app could not open that page or folder: the value is on the clipboard
    // (the same `settings:extension-copied` channel the settings window's card listens on)
    onCopied: (listener) => {
      const handler = (_e, message) => listener(message);
      ipcRenderer.on('settings:extension-copied', handler);
      return () => ipcRenderer.removeListener('settings:extension-copied', handler);
    },
  },
});
