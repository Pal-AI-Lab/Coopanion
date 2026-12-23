/**
 * The settings window without an app: Coopanion's own front end, which the package carries in `dist/console`, in an
 * Electron process of its own (`host/settings-main.cjs`), started when the window is asked for. It is the Electron that
 * runs the pet window (`electronExecutable`).
 *
 * The process does not end with this one: Core restarting ends the World's process, and the window goes on where it is.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Language } from 'cortico/core/language.ts';
import type { PetWindows } from './companion/app.ts';

export interface SettingsFiles {
  /** The page's directory: `scripts/pack-extensions.ts` builds it into the package, a checkout has none until then. */
  page: string;
  /** The process's main script. */
  main: string;
}
const FILES: SettingsFiles = {
  page: fileURLToPath(new URL('../dist/console', import.meta.url)),
  main: fileURLToPath(new URL('../host/settings-main.cjs', import.meta.url)),
};

export interface SettingsHostOptions {
  /** The process's profile. */
  dir: string;
  /** The Electron program, null while there is none. */
  electron(): string | null;
  /** Where Core is and what a request to it carries; null while the World does not run, or Core's WebUI is off. */
  core(): { url: string; headers: Record<string, string> } | null;
  language(): Language;
  warn(line: string): void;
}

/** Why the window cannot be opened now: the package came without the page, there is no Electron, or the World does not run. */
export type SettingsNeed = 'page' | 'runtime' | 'world';

export class SettingsHost implements PetWindows {
  private child: ChildProcess | null = null;
  /** What the process was last told, without the asks to show or hide. */
  private told = '';
  /** The route the window showed when it was last closed, where it opens next unless asked for another. */
  private last = '';
  private readonly built: boolean;

  constructor(private readonly options: SettingsHostOptions, private readonly files: SettingsFiles = FILES) {
    this.built = existsSync(join(files.page, 'index.html'));
  }

  need(): SettingsNeed | null {
    const { electron, core } = this.options;
    return !this.built ? 'page' : !electron() ? 'runtime' : !core() ? 'world' : null;
  }

  open(route: string): void { this.tell({ route }); }

  hideSettings(): void { if (this.running()) this.tell({ hide: true }); }

  browse(url: string): void {
    if (!url.startsWith('https://')) return;
    const [command, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] as const
      : process.platform === 'darwin' ? ['open', [url]] as const : ['xdg-open', [url]] as const;
    spawn(command, args, { detached: true, stdio: 'ignore' }).on('error', (err) => this.options.warn(`浏览器没有打开:${err.message}`)).unref();
  }

  /** Tells an open window where Core is and the app language, when either is not what it was told. */
  sync(): void {
    const now = JSON.stringify([this.options.core(), this.options.language()]);
    if (now === this.told) return;
    this.told = now;
    if (this.running()) this.tell({});
  }

  /** The World stops: the window stays, and hears from the next one. */
  release(): void {
    if (this.child?.connected) this.child.disconnect();
    this.child = null;
  }

  /** A window is open, from this World or one before it. */
  private running(): boolean { return this.child !== null || existsSync(join(this.options.dir, 'open')); }

  private tell(ask: { route?: string; hide?: true }): void {
    const { dir, electron, core, language, warn } = this.options;
    const program = electron(), at = core();
    if (!program || !at) return;
    const message = { core: at, language: language(), ...ask };
    if (this.child?.connected) { this.child.send(message); return; }
    if (message.route === '') message.route = this.last;
    mkdirSync(dir, { recursive: true });
    const env = { ...process.env };
    // Core may run on an Electron as Node; this process is Electron's own
    delete env.ELECTRON_RUN_AS_NODE;
    // detached: Windows ends the other children of a process with it
    const child = this.child = spawn(program, [this.files.main, `--data=${dir}`, `--page=${this.files.page}`], { env, detached: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    const gone = () => { if (this.child === child) this.child = null; };
    child.on('error', (err) => { gone(); warn(`设置窗口没有打开:${err.message}`); });
    child.on('exit', gone);
    child.on('message', (said: { warning?: string; route?: string }) => {
      if (said.warning) warn(said.warning);
      if (said.route !== undefined) this.last = said.route;
    });
    child.unref();
    child.channel?.unref();
    child.send(message);
  }
}
