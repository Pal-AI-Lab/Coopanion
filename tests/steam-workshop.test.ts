import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { posix, win32 } from 'node:path';

const require = createRequire(import.meta.url);
const { workshopContentDir } = require('../app/steam.cjs') as {
  workshopContentDir(appId: number, execPath: string, platform: NodeJS.Platform): string;
};

describe('the Workshop content folder of the Steam library the app is installed in', () => {
  const APP_ID = 480;

  it('is two levels above the install directory that holds the executable on Linux', () => {
    const library = '/home/me/.local/share/Steam';
    const dir = workshopContentDir(APP_ID, `${library}/steamapps/common/Coopanion/coopanion`, 'linux');
    expect(posix.normalize(dir.replaceAll('\\', '/'))).toBe(`${library}/steamapps/workshop/content/${APP_ID}`);
  });

  it('is counted from the app bundle on macOS, whose executable is in Contents/MacOS', () => {
    const library = '/Users/me/Library/Application Support/Steam';
    const dir = workshopContentDir(APP_ID, `${library}/steamapps/common/Coopanion/Coopanion.app/Contents/MacOS/Coopanion`, 'darwin');
    expect(posix.normalize(dir.replaceAll('\\', '/'))).toBe(`${library}/steamapps/workshop/content/${APP_ID}`);
  });

  it.runIf(process.platform === 'win32')('is two levels above the install directory on Windows', () => {
    const library = 'D:\\SteamLibrary';
    const dir = workshopContentDir(APP_ID, `${library}\\steamapps\\common\\Coopanion\\Coopanion.exe`, 'win32');
    expect(win32.normalize(dir)).toBe(`${library}\\steamapps\\workshop\\content\\${APP_ID}`);
  });
});
