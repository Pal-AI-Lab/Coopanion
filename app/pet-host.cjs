/**
 * The desktop pet's process: `core/boot.ts --pet`, which runs the desktop-pet World and connects it to the Core
 * (Cortico Link). It keeps running, its window with it, while the Core restarts, and connects again by itself.
 *
 * It gets `companion:core` with the Core's address and token, or null while there is none, `companion:update` with the
 * updater's step, `companion:click-through`, and `companion:core-exit`, for the statistics, when the Core exited unasked. What it
 * asks of the app is emitted: `open` (show the settings window at a console route), `hide` (put it away), `language` when
 * the app language changes, `pet-shown` when the pet window comes onto the desktop or leaves it, `click-through` when that
 * is turned on or off, `browse` (open the ChatGPT sign-in page in the system browser), `quit`, `update-install`,
 * `releases` and `auto-update` (the saved boolean preference). `online`: it is connected to the Core, for the first time or again; `refused`: the Core turned it away, with why, and it exits.
 */
const { ChildHost } = require('./child-host.cjs');

/** How long the pet gets to save its position, send its last report and close its window. */
const STOP_MS = 15_000;

class PetHost extends ChildHost {
  /** @param {ConstructorParameters<typeof ChildHost>[0]} opts */
  constructor(opts) {
    // --expose-gc: the World frees a speech model as soon as it stops it (its src/asr/sherpa.ts)
    super(opts, { args: ['--pet'], execArgv: ['--expose-gc'], log: 'pet.log' });
    /** What a new process has to know, by message type. */
    this.told = new Map();
    /** Exit code or signal of the last process that exited unasked, not yet handed to a new one. */
    this.unexpectedExit = null;
  }

  /** Tells the process now, and each one started after it. */
  tell(msg) {
    this.told.set(msg.type, msg);
    this.send(msg);
  }

  nextEnv() {
    const exit = this.unexpectedExit;
    this.unexpectedExit = null;
    return exit === null ? {} : { COOPANION_PET_EXIT: String(exit) };
  }

  judgeExit(code, signal) { this.unexpectedExit = code ?? signal; }

  onMessage(msg) {
    switch (msg?.type) {
      case 'companion:pet-up':
        this.ready();
        for (const told of this.told.values()) this.send(told);
        return;
      case 'companion:online': this.emit('online'); return;
      case 'companion:refused': this.emit('refused', String(msg.why)); return;
      case 'companion:language': this.emit('language', msg.language); return;
      case 'companion:auto-update': if (typeof msg.enabled === 'boolean') this.emit('auto-update', msg.enabled); return;
      case 'companion:open': this.emit('open', typeof msg.path === 'string' ? msg.path : ''); return;
      case 'companion:hide': this.emit('hide'); return;
      case 'companion:pet-shown': if (typeof msg.shown === 'boolean') this.emit('pet-shown', msg.shown); return;
      case 'companion:click-through': if (typeof msg.on === 'boolean') this.emit('click-through', msg.on); return;
      case 'companion:quit': this.emit('quit'); return;
      case 'companion:update-install': this.emit('update-install'); return;
      case 'companion:releases': this.emit('releases'); return;
      case 'companion:browse': if (typeof msg.url === 'string') this.emit('browse', msg.url); return;
    }
  }

  async stop(graceMs = STOP_MS) { await super.stop(graceMs); }
}

module.exports = { PetHost };
