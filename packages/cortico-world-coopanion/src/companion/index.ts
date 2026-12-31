/**
 * What the pet does beside the bot, for the person: the introduction and the asks for a missing key
 * (`guide.ts`), a run of failed model requests said in the bubble (`failure.ts`), an app update's steps
 * (`updates.ts`), the settings window's colours (`theme.ts`) and the anonymous statistics (`telemetry.ts`); and
 * what the bot is told of it all, with its alarms (`notice.ts`), and of whether someone is at the computer
 * (`presence.ts`).
 *
 * It reaches Core over the public HTTP API at `WorldHost.coreApi()` (`core.ts`) and the bot's workspace through
 * the bot's own panel, so it runs the same in Core's process, in one of its own, and through a restart of Core:
 * a call Core does not answer is asked again or left for the next time.
 *
 * An app that ships the pet lends it `PetApp` (`app.ts`). Without one the settings window is the World's own
 * (`settings-host.ts`), there from the moment an Electron is; no update is told, the statistics are off until someone turns
 * them on, and Cortico's colours, which its WebUI shows too, do not follow the pet.
 */
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTextFile } from 'cortico/core/util.ts';
import type { ConfigGroup } from 'cortico/core/config-schema.ts';
import type { Language } from 'cortico/core/language.ts';
import type { RunPhase, ToolDef, WorldHost } from 'cortico/core/types.ts';
import { vendorOf } from 'cortico-provider-coo';
import type { WebUiCall } from 'cortico-provider-coo/src/connect.ts';
import { DESKTOP_PET_ID, type DesktopPetConfigSection } from '../config.ts';
import type { Answer } from '../cua/engine-ipc.ts';
import type { ModelLanguage } from '../model-text.ts';
import type { FigurePack } from '../packs.ts';
import { SettingsHost, type SettingsFiles, type SettingsNeed } from '../settings-host.ts';
import type { PetBotControls, PetDialog, PetDialogHandle } from '../world.ts';
import type { PetApp, PetWindows, UpdateStep } from './app.ts';
import { CoreAway, coreCall, keySet, providerList, selfDescriptions } from './core.ts';
import { FailureHint } from './failure.ts';
import { askForKey, guideDone, runGuide, type GuideDeps, type GuidePet } from './guide.ts';
import { companionText } from './i18n/index.ts';
import { AppNotices } from './notice.ts';
import { Presence, PRESENCE_EVENT } from './presence.ts';
import { describeEndpoint, Telemetry, type Counter, type ModelUse } from './telemetry.ts';
import { FigureSchemes } from './theme.ts';
import { UpdateNews } from './updates.ts';

/** How long the pet page gets to show up on a first start before the settings window opens instead. */
const PET_WAIT_MS = 60_000;
/** After an introduction where the key was put off, the first ask waits this long (talking to Coo asks sooner). */
const ASK_AFTER_GUIDE_MS = 20 * 60_000;
/** How often a question Core did not answer is asked again. */
const ASK_CORE_MS = 1000;
/** What the statistics read from Core is given up after this long, so a quit is not held up by it. */
const STATS_READ_MS = 3000;

/** Pet events counted for the statistics, and whether they are a message to Coo. */
const EVENT_COUNTERS: Record<string, [Counter, boolean]> = {
  'desktop-pet.message': ['messagesText', true],
  'desktop-pet.speech': ['messagesVoice', true],
  'desktop-pet.touch': ['touches', false],
  'desktop-pet.answer': ['answers', false],
};

const K = `worlds.${DESKTOP_PET_ID}`;
const PACKAGE_JSON = fileURLToPath(new URL('../../package.json', import.meta.url));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The settings of this directory, titled in `language`; automatic updates only in an app that installs its own. */
export function companionConfigGroup(language: Language, app: PetApp | undefined): ConfigGroup {
  const s = companionText(language).settings;
  return {
    id: `world:${DESKTOP_PET_ID}:app`,
    owner: `world:${DESKTOP_PET_ID}`,
    schema: {
      type: 'object',
      title: 'Coopanion',
      properties: {
        [`${K}.telemetry`]: { type: 'boolean', title: s.telemetry.title, description: s.telemetry.description, 'x-hot': true },
        [`${K}.contextRing`]: { type: 'boolean', title: s.contextRing.title, description: s.contextRing.description, 'x-hot': true },
        ...(app?.selfUpdate ? { [`${K}.autoUpdate`]: { type: 'boolean', title: s.autoUpdate.title, description: s.autoUpdate.description, 'x-hot': true } } : {}),
      },
    },
  };
}

export interface CompanionOptions {
  /** Where this directory's files are kept: the notices', the alarms', the introduction's and the statistics'. */
  stateDir: string;
  app?: PetApp;
  /** The files of the World's own settings window; tests pass stand-ins. */
  settings?: SettingsFiles;
}

/** The World as this directory uses it. */
export interface CompanionPet extends GuidePet {
  cfg: DesktopPetConfigSection;
  timezone: () => string;
  language(): Language;
  modelLanguage(): ModelLanguage;
  packs(): FigurePack[];
  /** Has Core rebuild the prompt when the World's tools are no longer the ones it was built with. */
  refreshTools(): Promise<void>;
  /** Takes the pet window off the desktop; it comes back from the pet's panel. */
  closeWindow(): void;
  /** The Electron that runs the World's own windows, null while there is none. */
  electron(): string | null;
}

export class Companion {
  /** The notices to the bot and its alarms; null when the alarms file cannot be read. */
  readonly notices: AppNotices | null;
  private readonly noticesError: unknown;
  /** Whether someone seems to be at the computer. */
  readonly presence: Presence;
  private readonly app: PetApp | undefined;
  /** The World's own settings window, where no app has one. */
  private readonly own: SettingsHost | null;
  private readonly guideFile: string;
  private readonly call: WebUiCall;
  private readonly failure: FailureHint;
  private readonly updates: UpdateNews | null;
  private readonly schemes: FigureSchemes | null;
  private telemetry: Telemetry | null = null;
  private host: WorldHost | null = null;
  /** The introduction is running: the settings it makes are not told as changes. */
  private guiding = false;
  /** The person talked to Coo since it was last asked. */
  private heard = false;
  /** The introduction and the asks for a key are under way. */
  private asking: AbortController | null = null;
  private languageSeen: Language | null = null;
  private autoUpdateSeen: boolean | null = null;
  /** Whether the settings window could be opened at the last look. */
  private openable: boolean | null = null;

  constructor(private readonly options: CompanionOptions, private readonly pet: CompanionPet) {
    const { app, stateDir } = options;
    this.app = app;
    this.guideFile = join(stateDir, 'guide.json');
    this.call = coreCall(() => this.host, () => pet.language());
    this.own = app ? null : new SettingsHost({
      dir: join(stateDir, 'settings-window'),
      electron: () => pet.electron(),
      core: () => this.host?.coreApi?.() ?? null,
      language: () => pet.language(),
      warn: (line) => this.host?.log.warn(line),
    }, options.settings);
    const bubble = (d: PetDialog): PetDialogHandle | null => (pet.petState().connected ? pet.dialog(d) : null);
    const text = () => companionText(pet.language());
    this.failure = new FailureHint({ text: () => text().failure, dialog: bubble, windows: () => this.windows });
    this.updates = app ? new UpdateNews(app, () => text().update, (d) => (this.guiding ? null : bubble(d))) : null;
    this.schemes = app ? new FigureSchemes(this.call, () => ({ skin: pet.cfg.skin, packs: pet.packs(), language: pet.language() }), (err) => this.passed('设置窗口的配色没有跟上', err)) : null;
    this.presence = new Presence({
      call: this.call,
      language: () => pet.modelLanguage(),
      tell: (render) => { this.host?.pushDeferred({ type: PRESENCE_EVENT, origin: 'internal', render }, { trigger: 'piggyback' }); },
    });
    let notices: AppNotices | null = null;
    let error: unknown = null;
    try {
      notices = new AppNotices({
        ...(app ? { app } : {}),
        stateFile: join(stateDir, 'notice.json'),
        alarmsFile: join(stateDir, 'alarms.json'),
        newInstall: async () => !guideDone(this.guideFile) && await this.hasKey() === false,
        cfg: pet.cfg,
        guiding: () => this.guiding,
        refreshTools: () => pet.refreshTools(),
      }, { timezone: pet.timezone, language: () => pet.modelLanguage(), petConnected: () => pet.petState().connected === true });
    } catch (err) { error = err; }
    this.notices = notices;
    this.noticesError = error;
  }

  /** The settings window: the app's, or the World's own while it can be opened. */
  private get windows(): PetWindows | null { return this.app ?? (this.own!.need() === null ? this.own : null); }

  /** Why the World's own settings window cannot be opened now, null when it can; undefined with an app, which has its own. */
  settingsNeed(): SettingsNeed | null | undefined { return this.own?.need(); }

  /** The run controls of the pet's menu as they are now: pause and resume, the settings window's pages while it can be opened, and the app's exit or the pet window's. */
  controls(): PetBotControls {
    const { app, windows } = this;
    return {
      isPaused: () => this.host?.paused?.() ?? false,
      setPaused: (paused) => { this.call(paused ? '/api/run/pause' : '/api/run/resume', {}).catch((err: unknown) => this.passed(paused ? '没能暂停' : '没能继续', err)); },
      ...(windows ? {
        openSettings: () => windows.open(''),
        openChat: () => windows.open('#/chat'),
        openDress: () => windows.open('#/dress'),
        openWorlds: () => windows.open('#/world'),
        openCuaSettings: () => windows.open('#/pet?cua=enable'),
        guide: () => { windows.hideSettings(); void this.guide(); },
      } : {}),
      ...(app ? { quit: () => app.quit(), quitLabel: () => companionText(this.pet.language()).quit } : { quit: () => this.pet.closeWindow() }),
    };
  }

  tools(): ToolDef[] { return this.notices?.tools() ?? []; }

  start(host: WorldHost): void {
    this.host = host;
    if (this.noticesError) host.log.warn(`闹钟文件读不了,这次运行没有闹钟和应用通知:${(this.noticesError as Error).message}`);
    this.notices?.start(host);
    this.telemetry = this.statistics();
    this.telemetry.start();
    this.sync();
    this.coreBack();
  }

  async stop(): Promise<void> {
    this.asking?.abort();
    this.asking = null;
    this.notices?.stop();
    this.countCrashes();
    await this.telemetry?.stop();
    this.telemetry = null;
    this.own?.release();
    this.host = null;
  }

  /** Core (again) answers: after a start, and after Core restarted under a World that kept running. */
  coreBack(): void {
    void this.schemes?.sync(false);
    // Core's WebUI may be off, and what the introduction sets goes through its routes
    if (this.host?.coreApi?.() && !this.asking) {
      const { signal } = this.asking = new AbortController();
      this.introduce(signal).catch((err: unknown) => this.host?.log.error('引导出错', { event: 'guide-error', err }))
        .finally(() => { if (!signal.aborted) this.asking = null; });
    }
  }

  /** Called at each look at the config: tells the app and the settings window what they follow, and says an update's step. */
  sync(): void {
    const { app, pet } = this;
    this.own?.sync();
    // the tool that opens computer use's switch is there only while the window can be opened
    const openable = this.windows !== null;
    if (this.openable !== null && openable !== this.openable) void pet.refreshTools();
    this.openable = openable;
    this.updates?.say();
    this.presence.sync();
    this.countCrashes();
    const language = pet.language();
    if (language !== this.languageSeen) {
      // Core may be on another machine, with a language the app could not read beforehand
      const changed = language !== (this.languageSeen ?? app?.language());
      this.languageSeen = language;
      if (changed) { app?.onLanguage(language); void this.schemes?.sync(false); }
    }
    const autoUpdate = pet.cfg.autoUpdate !== false;
    if (app?.selfUpdate && autoUpdate !== this.autoUpdateSeen) {
      this.autoUpdateSeen = autoUpdate;
      app.onAutoUpdate(autoUpdate);
    }
  }

  /** The dressing page, or the bot, put on another look. */
  onSkin(): void { void this.schemes?.sync(true); }

  onPhase(phase: RunPhase): void {
    if (this.failure.onPhase(phase)) this.telemetry?.count('providerErrors');
  }

  /** An event the World delivers. */
  onEvent(type: string): void {
    const hit = EVENT_COUNTERS[type];
    if (!hit) return;
    if (hit[1]) this.heard = true;
    this.telemetry?.count(hit[0]);
    this.telemetry?.interacted(hit[1]);
  }

  /** The bot called one of the World's tools. */
  onTool(name: string): void {
    if (name === 'pet_say') this.telemetry?.count('petReplies');
    else if (name.startsWith('pet_cua_')) this.telemetry?.count('cuaActions');
  }

  onCuaAnswer(answer: Answer): void {
    this.telemetry?.count('cuaAsked');
    if (answer === 'yes') this.telemetry?.count('cuaGranted');
  }

  /** The app updater's step now, null when there is none any more. */
  updateStep(step: UpdateStep | null): void { this.updates?.set(step); }

  private countCrashes(): void {
    for (const crash of this.telemetry ? this.app?.crashes() ?? [] : []) this.telemetry!.event('crash', { ...crash });
  }

  /** A step that Core's absence or answer kept from happening; an absent Core is no news. */
  private passed(what: string, err: unknown): void {
    if (!(err instanceof CoreAway)) this.host?.log.warn(`${what}:${err instanceof Error ? err.message : String(err)}`);
  }

  /** Whether a key is set, asked until Core answers; null once the World stopped. */
  private async hasKey(): Promise<boolean | null> {
    while (this.host) {
      const set = await keySet(this.call);
      if (set !== null) return set;
      await sleep(ASK_CORE_MS);
    }
    return null;
  }

  private guideDeps(): GuideDeps {
    const { app, pet, call } = this;
    return {
      pet, call,
      doneFile: this.guideFile,
      figures: () => pet.packs().filter((p) => p.builtin).map((p) => p.id),
      open: (route) => this.windows?.open(route),
      browse: (url) => (app ?? this.own!).browse(url),
      tray: app !== undefined,
      onEnd: (end) => this.notices?.guideEnded(end),
      ...(app || pet.cfg.telemetry ? { track: (type, fields) => this.telemetry?.event(type, fields) } : {}),
      language: () => pet.language(),
      modelLanguage: () => pet.modelLanguage(),
    };
  }

  private async guide(): Promise<void> {
    if (this.guiding) return;
    this.guiding = true;
    try { await runGuide(this.guideDeps()); } finally { this.guiding = false; }
  }

  /**
   * The introduction on a first start, then the asks for a key while none is set. When no pet page shows up on a
   * first start, the settings window opens at the home page instead, since nothing else would tell the person why
   * Coo stays silent.
   */
  private async introduce(signal: AbortSignal): Promise<void> {
    this.heard = false;
    const first = !guideDone(this.guideFile);
    if (first) {
      const deadline = Date.now() + PET_WAIT_MS;
      const connected = () => this.pet.petState().connected === true;
      while (!connected() && Date.now() < deadline && !signal.aborted) await sleep(1000);
      if (signal.aborted) return;
      if (connected()) this.telemetry?.event('pet_shown', { ms: Math.round(process.uptime() * 1000) });
      else {
        this.telemetry?.event('pet_missing', {});
        this.windows?.open('#/home');
      }
      await this.guide();
    }
    // the introduction just asked for the key and the person put it off: the next ask waits
    await askForKey(this.guideDeps(), () => keySet(this.call), () => { const was = this.heard; this.heard = false; return was; }, first ? ASK_AFTER_GUIDE_MS : 0, signal);
  }

  private statistics(): Telemetry {
    const { app, pet, options } = this;
    return new Telemetry({
      dir: options.stateDir,
      version: app?.version ?? `world-${(JSON.parse(readTextFile(PACKAGE_JSON)) as { version: string }).version}`,
      ...(app?.telemetryUrl ? { url: app.telemetryUrl } : {}),
      enabled: () => pet.cfg.telemetry === true,
      snapshot: () => this.within(this.snapshot()),
      models: (date) => this.within(this.modelUse(date)),
      extensions: () => app?.extensions() ?? [],
    });
  }

  private within<T>(work: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new CoreAway(`no answer within ${STATS_READ_MS} ms`)), STATS_READ_MS); });
    return Promise.race([work, late]).finally(() => clearTimeout(timer));
  }

  /** The settings and state sent with each day's statistics (Coopanion's docs/TELEMETRY.md, the day record). */
  private async snapshot(): Promise<Record<string, unknown>> {
    const { cfg } = this.pet;
    const { active, providers } = await providerList(this.call);
    const endpoint = providers.find((p) => p.name === active);
    const { vendor, model, endpointKind } = describeEndpoint(endpoint && { kind: endpoint.module, baseUrl: endpoint.baseUrl }, endpoint?.model ?? '', vendorOf);
    const self = await selfDescriptions(this.call).then((panel) => panel?.list()).catch(() => undefined);
    return {
      vendor, model, endpointKind,
      language: this.pet.language(),
      ...(this.app ? { autostart: this.app.autostart() } : {}),
      figure: cfg.skin.figure ?? null,
      scheme: cfg.skin.scheme ?? null,
      roam: cfg.roam,
      voiceInput: cfg.asr.enabled,
      asrEngine: cfg.asr.engine,
      micMode: cfg.asr.mic.mode,
      talkKey: cfg.asr.mic.hotkey,
      sound: cfg.sound,
      sounds: cfg.sounds,
      theme: cfg.theme,
      scale: cfg.window.scale,
      lockFrameRate: cfg.window.lockFrameRate,
      hoverButtons: cfg.hoverButtons,
      doubleClickChat: cfg.doubleClickChat,
      rememberPosition: cfg.rememberPosition,
      // empty is the app language's default; 伙伴 was the default up to 0.1.19
      userNamed: !['', '伙伴'].includes(cfg.user),
      cuaEnabled: cfg.cua.enabled,
      cuaLevel: cfg.cua.permission,
      ...(self ? { persona: self.current ?? 'custom', personaChanged: self.current === null } : {}),
    };
  }

  private async modelUse(date: string): Promise<ModelUse[]> {
    const [{ byInstance }, { providers }] = await Promise.all([
      this.call<{ byInstance?: Array<{ key: string; calls: number; promptTokens: number; completionTokens: number; cacheHitTokens: number }> }>(`/api/usage?bucket=day&from=${date}&to=${date}`),
      providerList(this.call),
    ]);
    return (byInstance ?? []).map((use) => {
      const at = providers.find((p) => p.name === use.key);
      return {
        ...describeEndpoint(at && { kind: at.module, baseUrl: at.baseUrl }, at?.model ?? '', vendorOf),
        calls: use.calls, tokensIn: use.promptTokens, tokensOut: use.completionTokens, tokensCached: use.cacheHitTokens,
      };
    });
  }
}
