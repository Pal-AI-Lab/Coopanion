import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';

it.runIf(process.platform === 'win32')('isElevated reads from a process token what Windows says of its administrator role', async () => {
  const { isElevated } = await import('../../src/cua/engine/win32.ts');
  const role = spawnSync('powershell.exe', ['-NoProfile', '-Command', '([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)'], { encoding: 'utf8', windowsHide: true });
  // PowerShell started here runs with this process's token
  expect(isElevated(process.pid)).toBe(role.stdout.trim() === 'True');
});
