/**
 * Preload of the browser guide window (`openBrowserGuide` in app/main.cjs): the buttons of the settings window's
 * browser channel card — the extension's folder, Edge's extensions page, and the install page the channel serves
 * itself — through the same `settings:extension` IPC the console uses (app/settings-preload.cjs). The page itself
 * reads the token and the connection count from the Core's API, as the card does.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('coopanionWindow', {
  platform: process.platform,
  extension: {
    openFolder: () => ipcRenderer.send('settings:extension', 'folder'),
    openExtensionsPage: () => ipcRenderer.send('settings:extension', 'extensions'),
    // the install page the browser channel serves itself (`/install` on its own port): opened in the system browser,
    // and when that fails the app hands back the address so the window can copy it instead
    openInstallPage: () => ipcRenderer.invoke('settings:extension', 'install-page'),
    // what to do instead when the app could not open that page or folder: the value is on the clipboard
    // (the same `settings:extension-copied` channel the settings window's card listens on)
    onCopied: (listener) => {
      const handler = (_e, message) => listener(message);
      ipcRenderer.on('settings:extension-copied', handler);
      return () => ipcRenderer.removeListener('settings:extension-copied', handler);
    },
  },
});
