/**
 * What an app that ships the pet lends it: its windows, its tray and its updates. Without one (the World
 * installed in a plain Cortico) the pet opens the settings window itself (`settings-host.ts`), has nothing to
 * update, and quitting it puts it away.
 */
import type { Language } from 'cortico/core/language.ts';
import type { CrashFields } from './telemetry.ts';

/** One step of the app's updater. */
export interface UpdateStep { phase: 'downloading' | 'ready' | 'failed'; version: string; reason?: string }

/** A crash or an unasked exit of one of the app's processes, as the statistics report it: an error's fields, or an exit's. */
export type ReportedCrash = { where: string } & (CrashFields | { exitCode: number | null; signal: string | null });

/** An installed extension as the statistics report it. */
export interface ReportedExtension { name: string; version: string | null; kind: string | null }

/** The settings window and the system browser, an app's or the World's own. */
export interface PetWindows {
  /** Shows the settings window at a route of it (`#/chat`), or as it was for an empty one. */
  open(route: string): void;
  /** Puts the settings window away: the introduction runs on the desktop. */
  hideSettings(): void;
  /** Opens a page in the system browser. */
  browse(url: string): void;
}

export interface PetApp extends PetWindows {
  /** The running version, `dev` outside a packaged app. */
  version: string;
  /** The directory of the app's release notes. */
  notesDir: string;
  /** Where the files of this directory are kept (`CompanionOptions.stateDir`). */
  stateDir: string;
  /** The app language as the app has it, until Core says it. */
  language(): Language;
  /** Quits the whole app. */
  quit(): void;
  /** The app language changed. */
  onLanguage(language: Language): void;
  /** The build installs its own updates: the automatic-update setting exists, and `onAutoUpdate` hears it at the start and on every change. */
  selfUpdate: boolean;
  onAutoUpdate(enabled: boolean): void;
  installUpdate(): void;
  showReleases(): void;
  /** For the statistics, down to `telemetryUrl`, which is where the reports go when not to the project's server: whether the app starts at login, and the extensions installed. */
  autostart(): boolean;
  extensions(): ReportedExtension[];
  /** The crashes since it was last asked. */
  crashes(): ReportedCrash[];
  telemetryUrl?: string;
}
