/**
 * The Core's process: `core/boot.ts`, which prepares the data directory and becomes Cortico's own launcher
 * (`src/launcher.ts`). It says over IPC when it is up (`cortico:started`, with the console's port and, in a
 * deployment with a password, the token this machine's programs use), and why it cannot start
 * (`cortico:start-failed`), asks for a restart (`cortico:restart`), and says how far a shutdown is
 * (`cortico:shutdown`). It stops on `companion:shutdown`, which works before the console listens too.
 *
 * Emits `state` (child-host.cjs), `ready` once the console listens, and `exit` with the code or signal of a Core
 * that exited unasked.
 */
const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { ChildHost } = require('./child-host.cjs');

/**
 * How long stop() waits while Core reports `waiting-extensions`: Core pauses delivery for up to 2 s and waits up to
 * 60 s for an extension install or uninstall, plus 3 s to spare. After it the shutdown countdown starts.
 */
const EXTENSIONS_WAIT_MS = 65_000;

class CoreHost extends ChildHost {
  /** @param {ConstructorParameters<typeof ChildHost>[0]} opts */
  constructor(opts) {
    super(opts, { args: [], execArgv: [], log: 'core.log' });
    this.port = null;
    /** The token this machine's programs send Core; null in a deployment without a password. */
    this.token = null;
    this.dataDir = null;
    this.restartAsked = false;
    /** The console asked for a shutdown through the WebUI: the child's exit is intentional. */
    this.shutdownAsked = false;
    this.shutdownPhase = null;
    /**
     * What the child said keeps it from starting, so its exit is not restarted: another process holds the data
     * directory's lock (its PID and the lock file), or every console port is taken.
     */
    this.blocked = null;
  }

  /** Where this machine's programs reach the Core, with the token it asks for; null while it is not up. */
  get address() { return this.port ? { url: `http://127.0.0.1:${this.port}`, token: this.token } : null; }

  async start() {
    if (this.child || this.stopping) return;
    this.restartAsked = false;
    this.shutdownAsked = false;
    this.shutdownPhase = null;
    this.blocked = null;
    await super.start();
  }

  onMessage(msg) {
    if (msg?.type === 'cortico:ready') this.dataDir = msg.dataDir;
    else if (msg?.type === 'cortico:started' && Number.isInteger(msg.port)) {
      this.port = msg.port;
      this.token = typeof msg.token === 'string' ? msg.token : null;
      this.ready();
      this.emit('ready');
    } else if (msg?.type === 'cortico:start-failed') {
      if (msg.kind === 'locked') this.blocked = { kind: 'locked', pid: Number.isInteger(msg.pid) ? msg.pid : null, file: String(msg.file ?? '') };
      else if (msg.kind === 'ports-busy') this.blocked = { kind: 'ports-busy', from: msg.from, to: msg.to };
    } else if (msg?.type === 'cortico:restart') this.restartAsked = true;
    else if (msg?.type === 'cortico:shutdown' && ['waiting-extensions', 'stopping'].includes(msg.phase)) this.shutdownPhase = msg.phase;
  }

  gone(code, signal, missingModule) {
    this.port = null;
    this.token = null;
    super.gone(code, signal, missingModule);
  }

  judgeExit(code, signal) {
    if (this.shutdownAsked) { this.shutdownAsked = false; return 'ended'; }
    if (this.restartAsked || (this.dataDir && existsSync(join(this.dataDir, '.restart-request')))) return 'restart';
    // starting again would meet the same lock or ports: the person frees them, then restarts from the tray
    if (this.blocked) return this.blocked;
    this.emit('exit', code, signal);
    return undefined;
  }

  /** The console's power button asked the running child to shut down; its exit is not a crash. */
  expectStop() {
    if (this.child) this.shutdownAsked = true;
  }

  /** The shutdown request did not reach the child, so a later exit is a crash again. */
  forgetStop() {
    this.shutdownAsked = false;
  }

  /**
   * Waits up to `extensionsMs` while Core reports an extension install or uninstall, then allows `graceMs` for
   * shutdown and up to 5 s for forced exit.
   */
  async stop(graceMs = 35_000, extensionsMs = EXTENSIONS_WAIT_MS) {
    await super.stop(graceMs, (child, arm) => {
      const follow = () => arm(this.shutdownPhase === 'waiting-extensions' ? extensionsMs + graceMs : graceMs);
      const phase = (msg) => { if (msg?.type === 'cortico:shutdown') follow(); };
      follow();
      child.on('message', phase);
      return () => child.off('message', phase);
    });
    if (!this.child) this.port = null;
  }
}

module.exports = { CoreHost };
