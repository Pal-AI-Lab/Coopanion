/**
 * What stands in for the app's own Core with `--core=<address>`, where the app uses a Core on another machine: Cortico's
 * Hub (`core/boot.ts --hub`), paired with that Core by the code in `--pair=<code>`. It keeps the extensions installed on
 * this machine and connects their Worlds to that Core, and answers `/api/extensions*` for both machines (`control`).
 *
 * Same `state`, `ready` and `address` as CoreHost, so main.cjs treats the two alike. `address` changes with a `ready`
 * when the Hub finds the Core at a new address on the network. Emits `refused` with why in words when it is not paired
 * with that Core and cannot pair, and `core-restarted`.
 */
const { existsSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { ChildHost } = require('./child-host.cjs');
const { readTextFile } = require('./read-text.cjs');

const PAIR_TIMEOUT_MS = 20_000;
const ASK_TIMEOUT_MS = 5_000;

class HubHost extends ChildHost {
  /**
   * @param {ConstructorParameters<typeof ChildHost>[0]} opts
   * @param {{ dir: string, core: string, code: string, version: string, language: () => string, text: () => { remoteUnpaired(core: string): string, remoteRefused(core: string, detail: string): string } }} remote
   */
  constructor(opts, remote) {
    super(opts, { args: [], execArgv: [], log: 'hub.log' });
    this.remote = remote;
    /** Which `--core` the pairing in `dir` was made for: the address itself may have changed since. */
    this.madeFor = join(remote.dir, 'paired-core.json');
    this.target = null;
    /** The Hub's own interface on this machine. */
    this.control = null;
    this.bootId = null;
  }

  get address() { return this.state === 'running' ? this.target : null; }

  async start() {
    const { dir, version, language } = this.remote;
    this.kind.args = ['--hub', `--dir=${dir}`, '--app-id=coopanion', '--app-name=Coopanion', `--app-version=${version}`, `--language=${language()}`, '--own-world=desktop-pet'];
    await super.start();
  }

  onMessage(msg) {
    if (msg?.type === 'cortico:hub-target') {
      this.target = msg.target && { url: msg.target.address, token: msg.target.token };
      if (this.target && this.state === 'running') this.emit('ready');
    } else if (msg?.type === 'cortico:hub') {
      this.control = { url: `http://127.0.0.1:${msg.port}`, headers: { authorization: `Bearer ${msg.token}` } };
      void this.join().then((why) => {
        if (!this.control) return;
        if (why) { this.emit('refused', why); return; }
        this.ready();
        this.emit('ready');
      });
    }
  }

  gone(code, signal, missingModule) {
    this.control = null;
    super.gone(code, signal, missingModule);
  }

  /** Makes sure the Hub is paired with the Core asked for; null, or why it is not. */
  async join() {
    const { core, code, language, text } = this.remote;
    const same = existsSync(this.madeFor) && JSON.parse(readTextFile(this.madeFor)).core === core;
    // a Core that is away is connected to once it is back
    if (this.target && same && await this.accepted() !== false) return null;
    if (!code) return text().remoteUnpaired(core);
    try {
      const res = await fetch(`${this.control.url}/api/hub/pair`, {
        method: 'POST', headers: { ...this.control.headers, 'content-type': 'application/json', 'x-cortico-language': language() },
        body: JSON.stringify({ address: core, code }), signal: AbortSignal.timeout(PAIR_TIMEOUT_MS),
      });
      if (!res.ok) return text().remoteRefused(core, (await res.json()).error);
    } catch (err) {
      return text().remoteRefused(core, err.message);
    }
    writeFileSync(this.madeFor, `${JSON.stringify({ core })}\n`);
    return null;
  }

  askCore(path) {
    return fetch(this.target.url + path, { headers: { authorization: `Bearer ${this.target.token}` }, signal: AbortSignal.timeout(ASK_TIMEOUT_MS) });
  }

  /** Whether the Core still knows this device; null when it does not answer. */
  accepted() {
    return this.askCore('/api/run/lifecycle').then((res) => res.status !== 401 && res.status !== 403, () => null);
  }

  /** The pet's connection is back: tells whether the Core restarted meanwhile, so the settings window loads again. */
  async noteOnline() {
    const bootId = await this.askCore('/api/run/lifecycle').then((res) => res.json(), () => null).then((life) => life?.bootId ?? null);
    if (!bootId) return;
    const restarted = this.bootId !== null && this.bootId !== bootId;
    this.bootId = bootId;
    if (restarted) this.emit('core-restarted');
  }

  // the Core is not this app's to watch: a shutdown asked for in the settings window ends it over there
  expectStop() {}
  forgetStop() {}

  async stop(graceMs = 25_000) { await super.stop(graceMs); }
}

module.exports = { HubHost };
