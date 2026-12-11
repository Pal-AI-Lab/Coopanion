import { afterEach, beforeEach, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';

const require = createRequire(import.meta.url);
const { writeAutostart, moveAppImageAutostart, repairAppImageAutostart } = require('../app/linux-autostart.cjs');

let root, entry, oldImage, newImage;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'coo login-'));
  entry = join(root, 'autostart', 'coopanion.desktop');
  oldImage = join(root, 'Coopanion-0.2.27-linux-x64.AppImage');
  newImage = join(root, 'Coopanion-0.2.28-linux-x64.AppImage');
  writeFileSync(newImage, 'new AppImage');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const readEntry = () => readFileSync(entry, 'utf8');
const command = (image) => `Exec="${image}" --background\n`;
const originalEntry = (image) => `[Desktop Entry]\nType=Application\nName=Coopanion\n${command(image)}X-GNOME-Autostart-enabled=true\n`;

function writeOriginalEntry(image) {
  const content = originalEntry(image);
  mkdirSync(dirname(entry), { recursive: true });
  writeFileSync(entry, content);
  return content;
}

it('points the existing login item at the installed AppImage after a rename', () => {
  writeAutostart(entry, oldImage);
  moveAppImageAutostart(entry, oldImage, newImage);
  expect(readEntry()).toBe(originalEntry(newImage));
});

it('keeps login disabled through both an update and a restart', () => {
  moveAppImageAutostart(entry, oldImage, newImage);
  repairAppImageAutostart(entry, newImage, '0.2.28');
  expect(existsSync(entry)).toBe(false);
});

it('repairs the stale entry left by an old updater when the new AppImage first starts', () => {
  writeOriginalEntry(oldImage);
  repairAppImageAutostart(entry, newImage, '0.2.28');
  expect(readEntry()).toBe(originalEntry(newImage));
});

it('preserves a stale entry when the AppImage filename differs from the running version', () => {
  const content = writeOriginalEntry(oldImage);
  repairAppImageAutostart(entry, newImage, '0.2.29');
  expect(readEntry()).toBe(content);
});

it('preserves a stale entry for an AppImage with a custom filename in the same directory', () => {
  const content = writeOriginalEntry(join(root, 'Coopanion.AppImage'));
  repairAppImageAutostart(entry, newImage, '0.2.28');
  expect(readEntry()).toBe(content);
});

it('preserves a working login entry when a different AppImage starts', () => {
  writeFileSync(oldImage, 'still installed');
  writeAutostart(entry, oldImage);
  repairAppImageAutostart(entry, newImage, '0.2.28');
  expect(readEntry()).toContain(command(oldImage));
});

it('leaves a login entry for a copy in another directory alone', () => {
  const other = join(root, 'other', 'Coopanion-0.2.27-linux-x64.AppImage');
  writeAutostart(entry, other);
  moveAppImageAutostart(entry, oldImage, newImage);
  repairAppImageAutostart(entry, newImage, '0.2.28');
  expect(readEntry()).toContain(command(other));
});

it('keeps a user-edited entry as written', () => {
  writeAutostart(entry, oldImage);
  const content = readEntry() + 'Hidden=true\n';
  writeFileSync(entry, content);
  moveAppImageAutostart(entry, oldImage, newImage);
  repairAppImageAutostart(entry, newImage, '0.2.28');
  expect(readEntry()).toBe(content);
});
