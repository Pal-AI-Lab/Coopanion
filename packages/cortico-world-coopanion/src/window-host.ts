/**
 * Starts and stops the process that shows the pet window: an Electron main process running
 * `host/electron-main.cjs`, which opens a transparent, frameless, always-on-top window over
 * the work area of one display (the primary one at start) and loads the pet page.
 *
 * Which Electron, in order:
 * 1. `CORTICO_DESKTOP_PET_HOST`: a JSON array command set by an embedding app; it gets
 *    `--pet-url=<url>` appended and must open the window itself. Such an app may have it started before the
 *    World is (`startWindowEarly`): then the argument is `--pet-url=later`, and the URL comes over IPC.
 * 2. `worlds.desktop-pet.window.electronFile`.
 * 3. The managed runtime installed from the panel.
 * 4. An `electron` package resolvable from this package.
 *
 * Why the window is not there (`HostState.reason`) is kept as data: the bot reads it in its receipts in the
 * model-text language (`model-text.ts`), people read it in the page's language (`i18n/`).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { Logger } from 'cortico/core/types.ts';
import type { HostReason } from './host-reason.ts';

export const HOST_ENV = 'CORTICO_DESKTOP_PET_HOST';
const HOST_MAIN = fileURLToPath(new URL('../host/electron-main.cjs', import.meta.url));

export type HostPhase = 'stopped' | 'running' | 'missing' | 'error';

export interface HostState {
  phase: HostPhase;
  pid: number | null;
  /** Which command runs the window. */
  source: string | null;
  reason: HostReason | null;
}

/** The command, without the page's URL. */
export type HostCommand = { command: string; args: string[]; source: string } | { missing: HostReason };

/** The Electron program of 2 to 4 above. */
export function electronExecutable(electronFile: string, managed: string | null): { file: string } | { missing: HostReason } {
  if (electronFile) return existsSync(electronFile) ? { file: electronFile } : { missing: { kind: 'noElectronFile', file: electronFile } };
  if (managed) return { file: managed };
  try {
    const bin = createRequire(import.meta.url)('electron') as unknown;
    if (typeof bin === 'string' && existsSync(bin)) return { file: bin };
  } catch { /* not installed */ }
  return { missing: { kind: 'noElectron' } };
}

export function resolveHostCommand(electronFile: string, managed: string | null): HostCommand {
  const env = process.env[HOST_ENV];
  if (env) {
    try {
      const argv = JSON.parse(env) as unknown;
      if (Array.isArray(argv) && argv.length > 0 && argv.every((a) => typeof a === 'string')) {
        return { command: argv[0], args: argv.slice(1), source: HOST_ENV };
      }
    } catch { /* fall through to the reason below */ }
    return { missing: { kind: 'badHostEnv', env: HOST_ENV } };
  }
  const found = electronExecutable(electronFile, managed);
  return 'missing' in found ? found : { command: found.file, args: [HOST_MAIN], source: found.file };
}

/** The window closes by itself if this process dies without stopping it. */
function spawnHost(cmd: { command: string; args: string[] }, url: string, ipc: 'ipc'[] = []): ChildProcess {
  const env = { ...process.env };
  // an embedding Electron app may run this process as Node; the window process must not
  delete env.ELECTRON_RUN_AS_NODE;
  return spawn(cmd.command, [...cmd.args, `--pet-url=${url}`, `--parent-pid=${process.pid}`], { env, stdio: ['ignore', 'pipe', 'pipe', ...ipc], windowsHide: false });
}

/** The embedding app's window process while it waits for the World. */
let early: ChildProcess | null = null;

/**
 * Starts the embedding app's window process before the World starts, so the World finds it already up; the first
 * window opened takes it. It shows nothing meanwhile, and closes with this process.
 */
export function startWindowEarly(): void {
  if (early || !process.env[HOST_ENV]) return;
  const cmd = resolveHostCommand('', null);
  if ('missing' in cmd) return;
  const child = early = spawnHost(cmd, 'later', ['ipc']);
  const gone = () => { if (early === child) early = null; };
  child.once('error', gone);
  child.once('exit', gone);
}

function takeEarly(cmd: { source: string }, url: string): ChildProcess | null {
  const child = cmd.source === HOST_ENV ? early : null;
  early = null;
  if (!child?.connected) return null;
  child.send({ petUrl: url });
  return child;
}

export class WindowHost {
  private child: ChildProcess | null = null;
  private st: HostState = { phase: 'stopped', pid: null, source: null, reason: null };

  constructor(private readonly log: Logger) {}

  state(): HostState {
    return { ...this.st, pid: this.child?.pid ?? null };
  }

  start(cmd: HostCommand, url: string): void {
    if (this.child) return;
    if ('missing' in cmd) {
      this.st = { phase: 'missing', pid: null, source: null, reason: cmd.missing };
      return;
    }
    let child: ChildProcess;
    try {
      child = takeEarly(cmd, url) ?? spawnHost(cmd, url);
    } catch (err) {
      this.st = { phase: 'error', pid: null, source: cmd.source, reason: { kind: 'startFailed', why: (err as Error).message } };
      return;
    }
    this.child = child;
    this.st = { phase: 'running', pid: child.pid ?? null, source: cmd.source, reason: null };
    const log = this.log.child('window');
    // a line the window process starts with `[warn] ` (host/electron-main.cjs) is a warning
    const forward = (d: Buffer) => {
      for (const line of d.toString().split(/\r?\n/)) {
        if (line.startsWith('[warn] ')) log.warn(line.slice('[warn] '.length));
        else if (line.trim()) log.debug(line);
      }
    };
    child.stdout?.on('data', forward);
    child.stderr?.on('data', forward);
    child.on('error', (err) => {
      log.warn(`窗口进程出错:${err.message}`);
      this.st = { ...this.st, phase: 'error', reason: { kind: 'error', message: err.message } };
    });
    child.on('exit', (code, signal) => {
      if (this.child !== child) return;
      this.child = null;
      // a window process that ends on its own with a failure is logged; Windows exit codes such as 0x80000003 read in hex
      if (code !== 0) {
        const how = code === null ? signal : process.platform === 'win32' ? `0x${(code >>> 0).toString(16).toUpperCase()}` : code;
        log.warn(`窗口进程退出(退出码 ${how})`);
      }
      this.st = { phase: 'stopped', pid: null, source: cmd.source, reason: code === 0 ? { kind: 'closed' } : { kind: 'exited', code } };
    });
  }

  async stop(): Promise<void> {
    const child = this.child;
    this.child = null;
    this.st = { ...this.st, phase: 'stopped', pid: null, reason: null };
    if (!child || child.exitCode !== null) return;
    const exited = new Promise<void>((r) => child.once('exit', () => r()));
    child.kill();
    await Promise.race([exited, new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null && child.pid) {
      if (process.platform === 'win32') spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
      else child.kill('SIGKILL');
    }
  }
}
