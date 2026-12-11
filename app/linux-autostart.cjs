const { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } = require('node:fs');
const { basename, dirname } = require('node:path');
const { readTextFile } = require('./read-text.cjs');

const entryFor = (executable) => `[Desktop Entry]\nType=Application\nName=Coopanion\nExec="${executable}" --background\nX-GNOME-Autostart-enabled=true\n`;

function readAutostart(file) {
  try { return readTextFile(file); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function writeAutostart(file, executable) {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(temporary, entryFor(executable));
    renameSync(temporary, file);
  } finally {
    rmSync(temporary, { force: true });
  }
}

function moveAppImageAutostart(file, previous, next) {
  if (readAutostart(file) === entryFor(previous)) writeAutostart(file, next);
}

/** 旧版安装更新时可能留下失效入口。只修复同目录下已不存在的官方 AppImage。 */
function repairAppImageAutostart(file, executable, version) {
  if (basename(executable) !== `Coopanion-${version}-linux-x64.AppImage`) return;
  const entry = readAutostart(file);
  const previous = entry?.match(/^Exec="([^"\r\n]+)" --background$/m)?.[1];
  if (!previous || entry !== entryFor(previous) || dirname(previous) !== dirname(executable)
    || !/^Coopanion-\d+\.\d+\.\d+-linux-x64\.AppImage$/.test(basename(previous)) || existsSync(previous)) return;
  writeAutostart(file, executable);
}

module.exports = { writeAutostart, moveAppImageAutostart, repairAppImageAutostart };
