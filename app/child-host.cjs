/**
 * A Node child process of the app, started again when it exits on its own: the Core (`core-host.cjs`), or the Hub that
 * connects to one elsewhere (`hub-host.cjs`), and the desktop pet (`pet-host.cjs`) each have one. It writes the child's output to a log file, answers the child's
 * questions about the system proxy, and stops restarting a child that keeps exiting.
 *
 * Emits `state` (`starting` / `running` / `restarting` / `stopped` / `failed`), with why when the child exited on
 * its own or will not be started again.
 */
const { fork } = require('node:child_process');
const { EventEmitter } = require('node:events');
const { appendFileSync, createWriteStream, existsSync, mkdirSync, renameSync, statSync } = require('node:fs');
const { basename, join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { coreEnvironment, lookupProxy, proxySource } = require('./core-env.cjs');
const { logScrub } = require('./log-scrub.cjs');

const CRASH_WINDOW_MS = 5 * 60_000;
const MAX_CRASHES = 5;
/**
 * The waits before starting again after a child that exited before it was ready with ERR_MODULE_NOT_FOUND, which is
 * what a start meets while the runtime's files are still being written. These exits do not count toward MAX_CRASHES;
 * after the last wait the next one is `failed`. Together they wait 223 s, so the exits stay within the 5 minutes
 * coreFailed reports.
 */
const MISSING_MODULE_DELAYS_MS = [3_000, 10_000, 30_000, 30_000, 30_000, 30_000, 30_000, 30_000, 30_000];
const RESTART_MS = 3000;
/** The file `--import tsx` loads: tsx's `exports['.']`. */
const TSX_ENTRY = ['node_modules', 'tsx', 'dist', 'loader.mjs'];
/** What scripts/pack.ts compiles the modules of both processes into; a run from source has none and compiles them as they load. */
const CORE_MODULES = ['build', 'core-modules.json'];
const LOG_ROTATE_BYTES = 5 * 1024 * 1024;

/** The entry of both processes and the file `--import tsx` loads. */
const startFiles = (appRoot) => [join(appRoot, 'core', 'boot.ts'), join(appRoot, ...TSX_ENTRY)];

/** The app process's arguments and parent PID, and whether the entry and tsx exist, as a line for the log. */
function startDiagnostics(appRoot) {
  const on = (file) => `${file} ${existsSync(file) ? 'exists' : 'missing'}`;
  return `exited before ready; app argv ${JSON.stringify(process.argv.slice(1))}, ppid ${process.ppid}; ${startFiles(appRoot).map(on).join('; ')}\n`;
}

class ChildHost extends EventEmitter {
  /**
   * @param {{ appRoot: string, env: NodeJS.ProcessEnv, logDir: string, resolveProxy: (url: string) => Promise<string> }} opts
   * @param {{ args: string[], execArgv: string[], log: string }} child its arguments to core/boot.ts, Node's own, and its log file's name
   */
  constructor(opts, child) {
    super();
    this.opts = opts;
    this.kind = child;
    this.child = null;
    this.stopping = false;
    this.crashes = [];
    /** ERR_MODULE_NOT_FOUND exits before ready since the last ready child: the index into MISSING_MODULE_DELAYS_MS. */
    this.missingModuleExits = 0;
    /** The log while a child writes to it. */
    this.log = null;
    this.state = 'stopped';
  }

  get logFile() { return join(this.opts.logDir, this.kind.log); }

  setState(state, why) {
    this.state = state;
    this.emit('state', state, ...why ? [why] : []);
  }

  /** The child said it is up. */
  ready() {
    this.missingModuleExits = 0;
    this.setState('running');
  }

  /** A message of the child besides its proxy questions; the subclass's. */
  onMessage() {}
  /** What to do about a child that exited by itself: `restart` at once, a reason not to start it again, `ended` for an exit someone asked for, or nothing, which counts it as a crash. */
  judgeExit() {}
  /** More environment for the next child. */
  nextEnv() { return {}; }

  async start() {
    if (this.child || this.stopping) return;
    if (this.state === 'failed') { this.crashes = []; this.missingModuleExits = 0; }
    const { appRoot, logDir, env, resolveProxy } = this.opts;
    mkdirSync(logDir, { recursive: true });
    if (existsSync(this.logFile) && statSync(this.logFile).size > LOG_ROTATE_BYTES) renameSync(this.logFile, join(logDir, `${basename(this.kind.log, '.log')}.old.log`));
    const log = createWriteStream(this.logFile, { flags: 'a' });
    this.log = log;
    log.write(`\n===== ${new Date().toISOString()} start =====\n${proxySource(env)}\n`);
    const child = fork(join(appRoot, 'core', 'boot.ts'), this.kind.args, {
      cwd: appRoot,
      // --use-system-ca: TLS trusts the operating system's certificate store as well as Node's bundled one
      execArgv: ['--use-env-proxy', '--use-system-ca', ...this.kind.execArgv, '--import', 'tsx',
        ...existsSync(join(appRoot, ...CORE_MODULES)) ? ['--import', pathToFileURL(join(appRoot, 'core', 'modules.mjs')).href] : []],
      env: coreEnvironment({ ...env, ...this.nextEnv() }),
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    child.stdout.pipe(logScrub()).pipe(log, { end: false });
    child.stderr.pipe(logScrub()).pipe(log, { end: false });
    let missingModule = false;
    let tail = '';
    child.stderr.on('data', (chunk) => {
      const text = tail + chunk;
      if (text.includes('ERR_MODULE_NOT_FOUND')) missingModule = true;
      tail = text.slice(-32);
    });
    this.child = child;
    this.setState('starting');
    child.on('message', (msg) => {
      if (msg?.type === 'companion:proxy' && typeof msg.url === 'string') {
        void lookupProxy(msg.url, resolveProxy).then(({ proxy, rule }) => {
          try { child.send({ type: 'companion:proxy', id: msg.id, proxy, rule }); } catch { /* channel closing */ }
        });
      } else if (this.child === child) this.onMessage(msg);
    });
    const exited = (code, signal, startFailed) => {
      if (startFailed) log.write(startDiagnostics(appRoot));
      log.end(`===== exit ${code} =====\n`);
      if (this.child !== child) return;
      this.child = null;
      this.gone(code, signal, startFailed && missingModule);
    };
    child.on('exit', (code, signal) => {
      const startFailed = this.child === child && this.state === 'starting' && !this.stopping;
      if (!startFailed || child.stderr.readableEnded) { exited(code, signal, startFailed); return; }
      // the last stderr lines can be read after the exit, and a failed start is judged on all of them
      let settled = false;
      const settle = () => { if (!settled) { settled = true; exited(code, signal, startFailed); } };
      child.stderr.once('end', settle);
      setTimeout(settle, 1000);
    });
  }

  /** The child is gone: started again, now or in a moment, unless it was stopped, or keeps exiting. */
  gone(code, signal, missingModule) {
    if (this.stopping) { this.setState('stopped'); return; }
    const judged = this.judgeExit(code, signal);
    if (judged === 'ended') { this.setState('stopped'); return; }
    if (judged === 'restart') {
      this.setState('restarting');
      void this.start();
      return;
    }
    if (judged) { this.setState('failed', judged); return; }
    const again = (ms) => { setTimeout(() => { if (!this.stopping) void this.start(); }, ms); };
    if (missingModule) {
      if (this.missingModuleExits < MISSING_MODULE_DELAYS_MS.length) {
        this.setState('restarting');
        again(MISSING_MODULE_DELAYS_MS[this.missingModuleExits++]);
        return;
      }
      // app files still missing after every wait: the install was cut short, and only installing again restores them
      const incomplete = startFiles(this.opts.appRoot).some((file) => !existsSync(file));
      this.setState('failed', incomplete ? { kind: 'incomplete', logFile: this.logFile } : { kind: 'failed', times: this.missingModuleExits + 1, code, logFile: this.logFile });
      return;
    }
    const now = Date.now();
    this.crashes = this.crashes.filter((t) => now - t < CRASH_WINDOW_MS);
    this.crashes.push(now);
    if (this.crashes.length > MAX_CRASHES) {
      this.setState('failed', { kind: 'failed', times: this.crashes.length, code, logFile: this.logFile });
      return;
    }
    this.setState('restarting', { kind: 'restarting', code });
    again(RESTART_MS);
  }

  /** Writes a warning of the app process into the log, between the child's lines while one runs. */
  warn(line) {
    const now = new Date();
    const text = `[${now.toTimeString().slice(0, 8)}.${String(now.getMilliseconds()).padStart(3, '0')}] WARN  app: ${line}\n`;
    if (this.log?.writable) this.log.write(text);
    else {
      mkdirSync(this.opts.logDir, { recursive: true });
      appendFileSync(this.logFile, text);
    }
  }

  /** Sends a message to the running child; dropped while there is none. */
  send(msg) {
    try { this.child?.send(msg); } catch { /* channel closing */ }
  }

  /**
   * Asks the child to stop and waits `graceMs` for it, then up to 5 s for a forced exit. `hold(rearm)` may put
   * the deadline off: it calls `rearm(ms)` and returns what undoes it.
   */
  async stop(graceMs, hold) {
    this.stopping = true;
    const child = this.child;
    if (!child) return;
    const exited = new Promise((r) => child.once('exit', r));
    const within = (ms, holding) => {
      let timer;
      let expired;
      const arm = (delay) => { clearTimeout(timer); timer = setTimeout(() => expired(false), delay); };
      const undo = holding?.(child, arm);
      return Promise.race([
        exited.then(() => true),
        new Promise((r) => { expired = r; if (!timer) arm(ms); }),
      ]).finally(() => { clearTimeout(timer); undo?.(); });
    };
    const stopping = within(graceMs, hold);
    try { child.send({ type: 'companion:shutdown' }); } catch { /* channel already closed */ }
    if (await stopping) return;
    // a child under way with its shutdown ignores SIGTERM
    child.kill('SIGKILL');
    if (await within(5000)) return;
    if (this.child === child) {
      this.child = null;
      this.setState('stopped');
    }
  }

  /** Stops the child and starts another. */
  async restart() {
    await this.stop();
    this.stopping = false;
    await this.start();
  }
}

module.exports = { ChildHost };
