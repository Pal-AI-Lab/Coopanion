import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nullLogger } from 'cortico/core/util.ts';
import { HOST_ENV, resolveHostCommand, startWindowEarly, WindowHost } from '../src/window-host.ts';

const URL = 'http://127.0.0.1:7797/pet#key=k';

describe('which command runs the pet window', () => {
  let dir: string;
  let electron: string;
  let saved: string | undefined;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'pet-host-'));
    electron = join(dir, 'electron.exe');
    writeFileSync(electron, '');
    saved = process.env[HOST_ENV];
    delete process.env[HOST_ENV];
  });
  afterEach(() => {
    if (saved === undefined) delete process.env[HOST_ENV];
    else process.env[HOST_ENV] = saved;
    rmSync(dir, { recursive: true, force: true });
  });

  it("uses the embedding app's command over a configured Electron program", () => {
    process.env[HOST_ENV] = JSON.stringify(['C:\\App\\Coopanion.exe', '--no-sandbox', '--pet-host']);
    expect(resolveHostCommand(electron, null)).toEqual({
      command: 'C:\\App\\Coopanion.exe', args: ['--no-sandbox', '--pet-host'], source: HOST_ENV,
    });
  });

  it('uses the configured Electron program without the embedding command, over the managed runtime', () => {
    expect(resolveHostCommand(electron, join(dir, 'managed.exe'))).toMatchObject({ command: electron, source: electron });
  });

  it('hands the page to the process started early once, and starts one of its own after that', async () => {
    const main = join(dir, 'main.cjs');
    // writes the page it gets into a file named after its process, as a window would load it
    writeFileSync(main, `
      const say = (url) => require('node:fs').writeFileSync(__dirname + '/' + process.pid + '.url', url);
      const given = process.argv.find((a) => a.startsWith('--pet-url=')).slice('--pet-url='.length);
      if (given === 'later') process.once('message', ({ petUrl }) => say('early ' + petUrl)); else say(given);
      setInterval(() => {}, 1000);
    `);
    process.env[HOST_ENV] = JSON.stringify([process.execPath, main]);
    const host = new WindowHost(nullLogger());
    const pages = () => readdirSync(dir).filter((f) => f.endsWith('.url')).map((f) => readFileSync(join(dir, f), 'utf8')).sort();
    try {
      startWindowEarly();
      host.start(resolveHostCommand('', null), URL);
      await expect.poll(pages).toEqual([`early ${URL}`]);
      expect(host.state().phase).toBe('running');
      await host.stop();
      host.start(resolveHostCommand('', null), URL);
      await expect.poll(pages).toEqual([`early ${URL}`, URL]);
    } finally { await host.stop(); }
  });

  it('reports a configured Electron program that is not there', () => {
    const missing = join(dir, 'gone.exe');
    expect(resolveHostCommand(missing, null)).toEqual({ missing: { kind: 'noElectronFile', file: missing } });
  });
});
