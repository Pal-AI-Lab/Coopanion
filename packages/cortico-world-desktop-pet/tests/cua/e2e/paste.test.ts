/**
 * Real clipboard, real window: `pasteText` puts text in a WinForms text box and gives the clipboard
 * its text back. Called directly, so the input method on this machine plays no part. Moves the
 * mouse, presses keys and writes the clipboard while it runs; `pnpm test:cua-e2e` only.
 */
import { spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, describe, expect, it } from 'vitest';
import { CUA_DEFAULTS } from '../../../src/cua/config.ts';
import { Target, center, type Rect } from './target.ts';

/** Six lines whose 「」【】《》。——！…… an open Microsoft Bopomofo moved to the end when they were typed as key events. */
const LINES = ['甲乙「丙」丁', '甲乙【丙】丁', '甲乙《丙》丁', '甲乙“丙”丁', '戊，己。庚；辛：壬', '癸——子……丑！？寅'];
const HELD = 'clipboard before the paste';

const powershell = (command: string) => spawnSync('powershell.exe', ['-NoProfile', '-Command', command], { encoding: 'utf8' });

let target: Target | null = null;
afterEach(() => target?.close());

describe.runIf(process.platform === 'win32')('paste', () => {
  const start = async (opts: { multiline: boolean }) => {
    const os = await import('../../../src/cua/engine/win32.ts');
    const click = async (r: Rect) => {
      const p = center(r);
      os.moveTo(p.x, p.y);
      await sleep(40);
      os.buttonDown('left');
      await sleep(15);
      os.buttonUp('left');
      await sleep(250);
    };
    expect(powershell(`Set-Clipboard -Value '${HELD}'`).status).toBe(0);
    const opened = await Target.open(`CUA Paste ${process.pid}`, opts);
    target = opened.target;
    await click(opened.ready.box);
    const paste = () => os.pasteText(LINES.join('\n'), { sent: () => {}, stop: () => null, keyDelayMs: CUA_DEFAULTS.typeChunkDelayMs });
    return { opened, click, paste, submitted: async () => (await opened.target.next((e) => e.event === 'submit')).text };
  };

  it('a multiline text box holds the lines as sent, and the clipboard gets its text back', async () => {
    const { opened, click, paste, submitted } = await start({ multiline: true });

    expect(await paste()).toEqual({ typed: [...LINES.join('\n')].length, rest: '', stoppedBy: null });

    await click(opened.ready.button);
    expect(await submitted()).toBe(LINES.join('\r\n'));
    expect(powershell('Get-Clipboard -Raw').stdout.trimEnd()).toBe(HELD);
  });

  it('each \\n is an Enter key: a one-line text box submits once per line break and holds none', async () => {
    const { opened, click, paste, submitted } = await start({ multiline: false });

    await paste();

    // Enter presses the form's default button, which reports the text so far
    for (let n = 1; n < LINES.length; n++) expect(await submitted()).toBe(LINES.slice(0, n).join(''));
    await click(opened.ready.button);
    expect(await submitted()).toBe(LINES.join(''));
    expect(opened.target.events.filter((e) => e.event === 'submit')).toEqual([]);
  });
});
