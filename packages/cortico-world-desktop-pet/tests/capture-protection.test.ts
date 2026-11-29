import { EventEmitter } from 'node:events';
import Module, { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

const require_ = createRequire(import.meta.url);
const PET_URL = 'http://127.0.0.1:7797/pet#key=test';

interface ProtectionCall {
  on: boolean;
  visible: boolean;
}

interface MenuItemTemplate {
  label?: string;
  type?: string;
  click?: () => void;
}

/**
 * Models a BrowserWindow on Windows where `setContentProtection(true)` only sticks while the
 * window is visible on screen and is lost across hide/show cycles unless reapplied.
 */
class FakeBrowserWindow extends EventEmitter {
  readonly webContents = Object.assign(new EventEmitter(), {
    send: () => {},
    setWindowOpenHandler: () => {},
    setZoomLevel: () => {},
    isCrashed: () => false,
    getURL: () => PET_URL,
  });

  visible: boolean;
  destroyed = false;
  protectedOnScreen = false;
  readonly protectionCalls: ProtectionCall[] = [];
  bounds: { x: number; y: number; width: number; height: number };

  constructor(options: { x?: number; y?: number; width?: number; height?: number; show?: boolean }) {
    super();
    this.visible = options.show ?? true;
    this.bounds = {
      x: options.x ?? 0,
      y: options.y ?? 0,
      width: options.width ?? 1920,
      height: options.height ?? 1040,
    };
  }

  isVisible() { return this.visible; }
  isDestroyed() { return this.destroyed; }
  getBounds() { return { ...this.bounds }; }
  setBounds(rect: { x: number; y: number; width: number; height: number }) { this.bounds = { ...rect }; }
  setAlwaysOnTop() {}
  setVisibleOnAllWorkspaces() {}
  setIgnoreMouseEvents() {}
  hookWindowMessage() {}
  getNativeWindowHandle() { return Buffer.alloc(8); }
  loadURL() {}

  setContentProtection(on: boolean) {
    const flag = !!on;
    this.protectionCalls.push({ on: flag, visible: this.visible });
    if (!flag) this.protectedOnScreen = false;
    else if (this.visible) this.protectedOnScreen = true;
  }

  showInactive() {
    this.visible = true;
    this.emit('show');
  }

  hide() {
    this.visible = false;
    this.protectedOnScreen = false;
    this.emit('hide');
  }

  close() {
    this.visible = false;
    this.destroyed = true;
    this.protectedOnScreen = false;
    this.emit('closed');
  }
}

class FakeTray extends EventEmitter {
  menu: MenuItemTemplate[] | null = null;
  setToolTip() {}
  setContextMenu(menu: MenuItemTemplate[]) { this.menu = menu; }
}

interface HostHarness {
  windows: FakeBrowserWindow[];
  sendHideFromCapture(win: FakeBrowserWindow, on: boolean): void;
  clickTrayShow(): Promise<void>;
  cleanup(): void;
}

async function startPetHost(): Promise<HostHarness> {
  const windows: FakeBrowserWindow[] = [];
  let tray: FakeTray | null = null;

  const display = {
    id: 1,
    scaleFactor: 1,
    bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    workArea: { x: 0, y: 0, width: 1920, height: 1040 },
    nativeOrigin: { x: 0, y: 0 },
  };

  const app = Object.assign(new EventEmitter(), {
    dock: { hide: () => {} },
    whenReady: () => Promise.resolve(),
    quit: () => {},
  });
  const ipcMain = Object.assign(new EventEmitter(), {
    handle: () => {},
  });
  const screen = Object.assign(new EventEmitter(), {
    getAllDisplays: () => [display],
    getPrimaryDisplay: () => display,
    getDisplayMatching: () => display,
    getDisplayNearestPoint: () => display,
    getCursorScreenPoint: () => ({ x: 0, y: 0 }),
  });

  class TestBrowserWindow extends FakeBrowserWindow {
    constructor(opts: { x?: number; y?: number; width?: number; height?: number; show?: boolean }) {
      super(opts);
      windows.push(this);
    }
  }
  class TestTray extends FakeTray {
    constructor() {
      super();
      tray = this;
    }
  }

  const fakeElectron = {
    app,
    BrowserWindow: TestBrowserWindow,
    Menu: { buildFromTemplate: (template: MenuItemTemplate[]) => template },
    Tray: TestTray,
    ipcMain,
    nativeImage: { createFromBitmap: () => ({ setTemplateImage: () => {} }) },
    screen,
    session: {
      defaultSession: {
        setPermissionRequestHandler: () => {},
        setPermissionCheckHandler: () => {},
      },
    },
    shell: { openExternal: () => Promise.resolve() },
    systemPreferences: {
      getMediaAccessStatus: () => 'granted',
      askForMediaAccess: () => Promise.resolve(true),
      subscribeWorkspaceNotification: () => 1,
      unsubscribeWorkspaceNotification: () => {},
    },
  };

  const moduleApi = Module as unknown as {
    _load: (request: string, parent: unknown, isMain: boolean) => unknown;
  };
  const originalLoad = moduleApi._load;
  moduleApi._load = function (request: string, parent: unknown, isMain: boolean) {
    if (request === 'electron') return fakeElectron;
    return originalLoad.call(this, request, parent, isMain);
  };

  const mainPath = require_.resolve('../host/electron-main.cjs');
  const cleanup = () => {
    for (const win of windows) {
      if (!win.isDestroyed()) win.close();
    }
    app.emit('will-quit');
    moduleApi._load = originalLoad;
    delete require_.cache[mainPath];
  };

  try {
    delete require_.cache[mainPath];
    const { runPetHost } = require_(mainPath) as {
      runPetHost(opts: { url: string; parentPid?: number; tray?: boolean }): void;
    };
    runPetHost({ url: PET_URL, tray: true });

    await vi.waitFor(() => {
      expect(windows.length).toBeGreaterThan(0);
      expect(tray?.menu).not.toBeNull();
    });
  } catch (err) {
    cleanup();
    throw err;
  }

  const zhUrl = pathToFileURL(join(dirname(mainPath), '..', 'web', 'i18n', 'zh.js')).href;
  const zh = (await import(zhUrl)).default as Record<string, string>;

  return {
    windows,
    sendHideFromCapture(win: FakeBrowserWindow, on: boolean) {
      ipcMain.emit('pet:hideFromCapture', { sender: win.webContents, senderFrame: { url: PET_URL } }, on);
    },
    async clickTrayShow() {
      const showItem = tray?.menu?.find((item) => item.label === zh['host.show']);
      expect(showItem?.click).toBeTypeOf('function');
      showItem!.click!();
    },
    cleanup,
  };
}

let activeHarness: HostHarness | null = null;
afterEach(() => {
  activeHarness?.cleanup();
  activeHarness = null;
});

describe('desktop pet capture protection', () => {
  it('applies protection on show after receiving pet:hideFromCapture before ready-to-show', async () => {
    activeHarness = await startPetHost();
    const win = activeHarness.windows[0];
    expect(win.isVisible()).toBe(false);

    activeHarness.sendHideFromCapture(win, true);
    expect(win.protectedOnScreen).toBe(false);

    win.emit('ready-to-show');
    expect(win.isVisible()).toBe(true);
    expect(win.protectedOnScreen).toBe(true);
  });

  it('reapplies protection when a hidden window is shown again', async () => {
    activeHarness = await startPetHost();
    const win = activeHarness.windows[0];
    win.emit('ready-to-show');
    activeHarness.sendHideFromCapture(win, true);
    expect(win.protectedOnScreen).toBe(true);

    win.hide();
    expect(win.protectedOnScreen).toBe(false);

    win.showInactive();
    expect(win.protectedOnScreen).toBe(true);
  });

  it('does not re-enable protection on show after pet:hideFromCapture turns it off', async () => {
    activeHarness = await startPetHost();
    const win = activeHarness.windows[0];
    win.emit('ready-to-show');
    activeHarness.sendHideFromCapture(win, true);
    expect(win.protectedOnScreen).toBe(true);

    activeHarness.sendHideFromCapture(win, false);
    expect(win.protectedOnScreen).toBe(false);
    const callsAfterDisable = win.protectionCalls.length;

    win.hide();
    win.showInactive();
    expect(win.protectedOnScreen).toBe(false);
    expect(win.protectionCalls).toHaveLength(callsAfterDisable);
  });

  it('reapplies cached protection when the pet window is recreated after closing', async () => {
    activeHarness = await startPetHost();
    const first = activeHarness.windows[0];
    first.emit('ready-to-show');
    activeHarness.sendHideFromCapture(first, true);
    expect(first.protectedOnScreen).toBe(true);

    first.close();
    await activeHarness.clickTrayShow();
    expect(activeHarness.windows).toHaveLength(2);

    const recreated = activeHarness.windows[1];
    recreated.emit('ready-to-show');
    expect(recreated.isVisible()).toBe(true);
    expect(recreated.protectedOnScreen).toBe(true);
  });

  it('leaves content protection untouched on show when disabled', async () => {
    activeHarness = await startPetHost();
    const win = activeHarness.windows[0];

    win.emit('ready-to-show');
    win.hide();
    win.showInactive();

    expect(win.protectionCalls).toEqual([]);
  });
});
