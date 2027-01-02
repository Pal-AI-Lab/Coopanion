/**
 * DesktopPetWorld: the pet on the desktop as a World.
 *
 * Output goes through four tools that drive the pet page (bubble, options, going somewhere,
 * expressions and motions). Input arrives as events: speech heard through the pet window's
 * microphone (transcribed in this process by FunASR's SenseVoice or by Whisper, by Windows' own recognizer, or by an
 * OpenAI-compatible transcription service; the recording goes along when the endpoint takes audio), typed text, answers to `pet_ask`, and touches
 * (poke, petting, being thrown). The page reports what actually happened; receipts and
 * events state only that.
 *
 * Processes owned here: the page server (always, while mounted), the pet window (when
 * `window.enabled`) and the system recognizer's helper (voice input on, engine `system`). FunASR and
 * Whisper run in this process once their model is downloaded.
 *
 * Two languages are read at each use: the model-text language for what the bot reads, and the app
 * language (`DesktopPetWorldOptions.language`) for what the person reads: the pages' text (the
 * snapshot carries it, so the pages follow a change within PREFS_SYNC_MS), status lines, voice
 * hints, the default name for the person, and which recognizer and recognition language voice
 * input uses by default. The console's text follows the console request's language.
 */
import type { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import type {
  BlobInput, EventEnvelope, EventRangeQuery, Logger, OutputTap, RunPhase, ToolCallContext, ToolDef, ToolOutcome, TriggerMode, World, WorldWebUiDecl,
  WorldHost, WorldLamp, WorldPanelDecl, WorldStreamSocket,
} from 'cortico/core/types.ts';
import { nowIso, shortTime } from 'cortico/core/util.ts';
import type { Language } from 'cortico/core/language.ts';
import type { DeepPartial } from 'cortico/world.ts';
import { modelLanguage } from './language.ts';
import {
  DESKTOP_PET_ID, MAX_HOVER_BUTTONS, MAX_LOOK_NAME, MAX_SAVED_LOOKS, PET_ACTIONS, RECORDING_MINUTES_MAX, RECORDING_MINUTES_MIN, SELF_KEYS, THRESHOLD_DB_MAX,
  THRESHOLD_DB_MIN, TOUCH_KINDS, USER_MAX, asrEngineFor,
  desktopPetConfigGroups, directSettings, fadeOf, hoverButtonList, scaleOf, selfAdjustMode, speechFor, touchWakes,
  type AsrEngine, type DesktopPetConfigSection, type MicMode, type PetSkin, type PetTheme, type SavedLook, type RoamMode, type SelfKey,
} from './config.ts';
import { capFor, cutChars, petText, type PetText } from './i18n/index.ts';
import { SpeechText, speechTextSteps } from './speech/index.ts';
import { PetServer, type PageMessage } from './server.ts';
import { StatusTracker, type DescribeTool } from './status.ts';
import { WindowHost, electronExecutable, resolveHostCommand } from './window-host.ts';
import { describeHostReason } from './host-reason.ts';
import { RuntimeStore, type ModelSpec } from './runtime/store.ts';
import { SENSEVOICE, SherpaAsr, WHISPER, type SherpaModelKind, type SherpaModule, type SherpaState } from './asr/sherpa.ts';
import { SystemRecognizer, systemRecognizerSupported, type SystemRecognizerState, type SystemSentence } from './asr/system-recognizer.ts';
import { SAMPLE_RATE, TranscriptionApi, wavFile, type TranscriptionState } from './asr/transcription-api.ts';
import { Packer, SILENT_BELOW_DB, Segmenter, peakDb, rmsDb, type SegmentConfig, type SegmentSink, type Utterance } from './asr/segmenter.ts';
import { comboLabel, hotkeyBadge, hotkeyLabel, parseHotkey, splitTaps, TAP_MAX_MS, watchHotkey, type HotkeyTrigger, type KeyWatcher } from './asr/hotkey.ts';
import { Dictation } from './asr/dictation.ts';
import { joinSpeech, looksHallucinated } from './asr/result.ts';
import { toSimplified } from './asr/simplify.ts';
import { estimateSeconds, parseActions, parseScript, vocabChange, vocabTable, type VocabWord } from './script.ts';
import { Companion, companionConfigGroup, type CompanionOptions } from './companion/index.ts';
import { ActivityGroup, ChatSockets, SELF_TYPE, chatHistory, chatItem, chatRefs, offsetName, tsOffset, zoneOffset, type ChatFigure } from './chat.ts';
import { ASK_OPTION_MAX, petToolDecls } from './tools.ts';
import { COO, figurePacks, lookOf, modelName, nameIn, packFor, workshopPackId, type FigurePack, type MoveTarget, type PackProblem, type PackScan } from './packs.ts';
import { moveChange, moveTable, readMove } from './moves.ts';
import { Cua } from './cua/cua.ts';
import { CUA_OFF_TOOL_DECLS } from './cua/tools.ts';
import type { Answer } from './cua/engine-ipc.ts';
import { PackImporter } from './pack-import.ts';
import { packInfo, type PackInfo } from './pack-info.ts';
import { WorkshopService } from './workshop/service.ts';
import type { FigureWorkshop } from './workshop/source.ts';
import type { PublishDraft, WorkshopBrowse, WorkshopStatus } from './workshop/api.ts';
import { dressTable, planSettings, sayScale, type SettingChange } from './self.ts';
import { FIREWORKS_WORD, MODEL_TEXT, type ModelLanguage, type ModelText, type NoPortrait } from './model-text.ts';

/** The console panels, titled in `language`; `alarms` when there are alarms. */
function desktopPetPanelDecls(language: Language = 'zh', alarms = false): WorldPanelDecl[] {
  const p = petText(language).console.panels;
  return [
    { id: 'pet', ...p.pet, getMethods: ['state'] },
    { id: 'voice', ...p.voice, getMethods: ['state'] },
    ...(alarms ? [{ id: 'alarms', ...p.alarms, getMethods: ['list'] }] : []),
  ];
}

/** The culture of Windows' speech recognizer preferred for each app language, where its language has more than one. */
const SYSTEM_CULTURES: Readonly<Record<string, string>> = {
  zh: 'zh-CN', 'zh-Hant': 'zh-TW', en: 'en-US', fr: 'fr-FR', de: 'de-DE', 'es-419': 'es-MX', 'pt-BR': 'pt-BR', it: 'it-IT', ru: 'ru-RU', ja: 'ja-JP', ko: 'ko-KR',
};

const WEB_DIR = fileURLToPath(new URL('../web/', import.meta.url));
const SPEECH_DATA = fileURLToPath(new URL('./speech/data/', import.meta.url));
/** The environment prompt template of each model-text language; English falls back to Chinese while its file is missing. */
const ENV_PROMPT_FILES: Record<ModelLanguage, string> = {
  zh: fileURLToPath(new URL('./ENV_PROMPT.md', import.meta.url)),
  en: fileURLToPath(new URL('./ENV_PROMPT.en.md', import.meta.url)),
};

/** Longest `pet_quiet`: a quiet that outlasts a day is a setting, which `pet_set` changes. */
const QUIET_MAX_MIN = 24 * 60;
const FRAME_MS = 20;
const WALK_TIMEOUT_MS = 30_000;
/** The longest `pet_set` waits for the figure it put on: as long as the pages wait before they say it takes long (body-host.js SLOW_MS). */
const FIGURE_WAIT_MS = 20_000;
/**
 * How long `pet_see_self` waits for the pet page's picture. The page waits up to 400 ms for its frame and the
 * display's (web/pet-app.js), the window takes about 50 ms to copy a frame (host/overlay.cjs) and less than that
 * to encode a picture of at most a megapixel: ten times the sum.
 */
const PORTRAIT_TIMEOUT_MS = 5000;
/** Touches of one kind closer than this are reported as one event with a count. */
const TOUCH_MERGE_MS = 2500;
/** How long a confirmation bubble waits for an answer, counted from when the page shows it. */
const CONFIRM_TIMEOUT_MS = 60_000;
/** How long a confirmation waits in all, while the page has not shown it (lines ahead of it in the queue). */
const CONFIRM_UNSHOWN_MS = 180_000;
/** History events read per chat page load; the page asks for the ones before by cursor. */
const CHAT_PAGE_EVENTS = 300;
/** Cursors looked through at a time for a page of later history: cursors count every World's events. */
const CHAT_SPAN = 2000;
/** How far past the time asked for a jump looks at a time for the next thing in the chat. */
const CHAT_JUMP_MS = [1, 30].map((days) => days * 86_400_000);
/** A message delivered this long after it was sent gets a `delivered` record even with nothing after it, so the chat page times it by when it arrived. */
const WAITED_MS = 5000;
/** A message from the chat page: text cut to this, up to IMAGES_MAX images of at most IMAGE_MAX_BYTES each, as the console World takes them. */
const CHAT_TEXT_MAX = 4000;
/** Text cut to these: the pet's typing box, and a written answer to `pet_ask` from either page. The pages are told each cap and hold back longer text. */
const BOX_TEXT_MAX = 500;
const ANSWER_TEXT_MAX = 500;
const IMAGES_MAX = 8;
const IMAGE_MAX_BYTES = 8 * 1024 * 1024;
const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
/** How often config edits from the console reach the pages: short enough that the size slider moves the pet with it. */
const PREFS_SYNC_MS = 150;
const ELECTRON_LOOK_MS = 1000;
/** Talk-key polling interval: well under the shortest key tap. */
const HOTKEY_POLL_MS = 30;
/**
 * Longest time from the physical press to hold activation, rounded up to whole audio frames: the
 * press is seen up to one poll late, and TAP_MAX_MS being exceeded up to one more poll late.
 */
const HOLD_PRE_ROLL_FRAMES = Math.ceil((TAP_MAX_MS + 2 * HOTKEY_POLL_MS) / FRAME_MS);
/**
 * A microphone the talk key opened (`asr.mic.openOnPress`) closes this long after the key goes up,
 * so a press right after a release finds it open. The end of speech does not wait on it: the
 * segmenter is flushed when the key goes up, and frames that arrive later are not used.
 */
const MIC_RELEASE_MS = 500;
/** Holidays the bot is told of, by the person's local date: `MM-DD` every year, `YYYY-MM-DD` once. */
const HOLIDAYS: Record<keyof ModelText['holiday'], string> = { christmas: '12-25', newYear2027: '2027-01-01' };
const HOLIDAY_TYPE = 'desktop-pet.holiday';
/** How often the World looks for a holiday that began while the pet is on the desktop. */
const HOLIDAY_CHECK_MS = 60_000;
/** The New Year fireworks as `pet_act` takes them while they are offered; the pet page draws them. */
const FIREWORKS: VocabWord = { id: FIREWORKS_WORD, kind: 'motion', names: {}, about: {}, seconds: 0 };

/**
 * Run controls of the pet's menu, read each time they are used: some come and go with the settings window. Each button shows
 * only while its control is there: pause/resume needs `isPaused` and `setPaused`, settings `openSettings`, the power button
 * `quit`. Without any the menu shows the actions alone.
 */
export interface PetBotControls {
  isPaused?(): boolean;
  setPaused?(paused: boolean): void;
  openSettings?(): void;
  /** Shows the app's computer-use switch together with what turning it on risks; while computer use is off, `pet_cua_open_settings` calls it. */
  openCuaSettings?(): void;
  /** Shows the chat page; the bubble's expand button carries its draft there. */
  openChat?(): void;
  /** Shows the settings window's dress page; the menu's 「装扮」 then opens it instead of the pet's dress window. */
  openDress?(): void;
  /** Shows the settings window's list of Worlds; the hover button 「我的 World」 shows only while this is there. */
  openWorlds?(): void;
  quit?(): void;
  /** The power button's label, e.g. "Quit Coopanion", read when the menu opens. */
  quitLabel?: string | (() => string);
  /** Runs the introduction again (the console's `pet.guide` panel method). */
  guide?(): void;
}

/**
 * One step of a conversation an embedding app holds through the pet's bubble (`dialog`): Coo says
 * `text`, then shows `input`, if any, in the same bubble. `step` (the one it is, of how many) draws progress dots,
 * `closable` a close button.
 */
export interface PetDialog {
  text: string;
  /** Words in `text` drawn in the theme color, such as a name said for the first time. */
  marks?: string[];
  /** Expressions and motions (vocabulary words) played as the line starts. */
  actions?: string[];
  step?: [number, number];
  /** The dots in order, and the arrows either side of them, which can be clicked from the line's first letter on. */
  nav?: { stops: PetDialogStop[]; back: PetDialogStop; forward: PetDialogStop };
  closable?: boolean;
  input?: PetDialogInput;
}
/** `label` shows over it while it is pointed at; a click does something only with `go`. */
export interface PetDialogStop { label: string; go: boolean }

/**
 * - `buttons`: a row of buttons, answered with the index; a button's `hover` is the label it shows while pointed at or
 *   focused. `keys` shows a key cap above them, pressed `taps` times over and over, the last press held (a talk key
 *   tapped, then held). `link` opens a page in the browser and leaves the step as it is.
 * - `choices`: cards to try out before `confirm`, each with an optional level tag, a small `note` under its label, and icon (a web/ui.js
 *   `ICONS` name, or `image`, a `data:image/…` URL such as a service's logo); a card's `line` is typed when it is picked and
 *   its `motion` played (standing still, strolling, running about) until another is picked, and its `actions` (vocabulary
 *   words) once. A card's `skin` dresses the body in it while the card is picked, and stays on when it is the answer;
 *   closing the step puts the body back as the config has it. A card's `tint` (light and dark theme), or else the eye colour of
 *   its skin's Coo palette, colours its icon.
 *   `list` lays the cards out one per row; `hint` is a line beside the confirm button with `mark`, a word in it, drawn
 *   after the `icon` of that name. `more` is a last card that,
 *   clicked, unfolds its `options` after the others in place; the answer's index counts on through them, and a `value`
 *   among them shows them from the start.
 * - `pick`: cards like `choices`, any number of them picked, from `min` (1 when absent) to `max`, answered with
 *   the indices picked (`picked`), in the cards' order; `value` are the ones picked from the start. How many are picked
 *   shows beside the confirm button, which waits for `min`.
 * - `text`: a text box answered with the text; `secret` hides what is typed, `suggestions` are offered
 *   as the person types, `link` opens a page in the browser, `alt` is a second way out, answered as `{ alt: true }`.
 * `choices` without `confirm` has a tick on its button, for a page that is in no language yet.
 * - `progress`: a bar the app moves with `update({ progress })`; it ends when the app closes it.
 */
export type PetDialogInput =
  | { kind: 'buttons'; options: Array<{ label: string; primary?: boolean; hover?: string }>; keys?: string; taps?: number; link?: { label: string; url: string } }
  | { kind: 'choices'; options: PetDialogChoice[]; more?: { label: string; icon?: string; image?: string; options: PetDialogChoice[] }; value?: number; confirm?: string; list?: boolean; hint?: { text: string; mark: string; icon: string } }
  | { kind: 'pick'; options: PetDialogChoice[]; value?: number[]; min?: number; max: number; confirm: string }
  | { kind: 'text'; submit: string; placeholder?: string; value?: string; secret?: boolean; maxLength?: number; suggestions?: string[]; link?: { label: string; url: string }; alt?: string }
  | { kind: 'progress'; label?: string };
export type PetDialogChoice = {
  label: string; level?: string; note?: string; icon?: string; image?: string; line?: string; motion?: 'still' | 'walk' | 'run';
  actions?: string[]; skin?: Partial<PetSkin>; tint?: { light: string; dark: string };
};

/**
 * How a step ended: a button or card (`index`), the cards of a `pick` (`picked`), typed text, the text box's `alt`, the close
 * button, a dot (`goto`, its index), an arrow (`move`), the line read to the end with nothing to answer (`done`, also a progress step the app
 * closed), or no pet page to show it on.
 */
export type PetDialogAnswer =
  | { index: number } | { picked: number[] } | { text: string } | { alt: true } | { closed: true } | { goto: number } | { move: 1 | -1 } | { done: true } | { unavailable: true };

/** What the app changes on a step while it is up: the line, and a progress step's bar (0–1, or null while there is no telling). */
export interface PetDialogUpdate {
  text?: string;
  progress?: number | null;
}

export interface PetDialogHandle {
  readonly answer: Promise<PetDialogAnswer>;
  update(patch: PetDialogUpdate): void;
  /** Takes the step off the bubble; an unanswered one resolves `done`. */
  close(): void;
}

/**
 * How a confirmation ended: one of the choices (`always` only when three were offered), closed, no answer in time,
 * or no pet page to ask on.
 */
export type ConfirmResult = 'yes' | 'always' | 'no' | 'dismissed' | 'timeout' | 'unavailable';

export interface DesktopPetWorldOptions {
  cfg: DesktopPetConfigSection;
  timezone: string;
  persist: (patch: DeepPartial<DesktopPetConfigSection>) => void;
  runtimesRoot: () => string;
  modelsDir: () => string;
  /** Downloads; tests pass a local stand-in. */
  fetchImpl?: typeof fetch;
  /** Loads sherpa-onnx; tests pass a fake recognizer. */
  loadSherpa?: () => SherpaModule;
  /** The speech models to download; tests pass small ones. */
  funasrModel?: ModelSpec;
  whisperModel?: ModelSpec;
  /** The transcription service's API Key, read at each request, and where the voice panel saves a new one; absent, there is none. */
  asrApiKey?: () => string;
  storeAsrApiKey?: (key: string) => void;
  /** The bot's name for the menu header, the chat page and computer use's question; read at each use. */
  botName?: () => string;
  controls?: PetBotControls;
  /** Reads the talk key; tests pass a scripted one. */
  watchHotkey?: typeof watchHotkey;
  /** Starts the system recognizer's helper; tests pass a fake. */
  spawnSystemRecognizer?: typeof spawn;
  /** Directories whose subdirectories are installed figure packs (src/packs.ts). */
  packRoots?: () => string[];
  /** The one of them the dressing page installs packs into (src/pack-import.ts); without it the page offers no import. */
  packDir?: () => string;
  /** The Workshop, and the file its service keeps what it remembers in (src/workshop/). */
  workshop?: FigureWorkshop;
  workshopState?: string;
  /** Called when the pet window comes onto the desktop or leaves it: shown or hidden, opened or closed. */
  onDesktopChange?: (onDesktop: boolean) => void;
  /** Called when click-through is turned on or off, by the pet panel's `setClickThrough` or the pet's own button. */
  onClickThroughChange?: (on: boolean) => void;
  /** What the status bubble shows for a tool call. */
  describeTool?: DescribeTool;
  /** The language of what the bot reads from this World (`model-text.ts`), read at each use; Chinese when absent. */
  modelLanguage?: () => ModelLanguage;
  /** The app language: what the person reads (see the module header). Read at each use; `zh` when absent. */
  language?: () => Language;
  /**
   * The language the bot is to talk to the person in, named in the model-text language, when it is
   * not that language itself; it becomes one line of the environment prompt (`{{pet.reply}}`). Null
   * or absent: no such line.
   */
  replyLanguage?: () => string | null;
  /** What the pet does beside the bot, and the bot's alarms (`companion/`); without it the World has neither. */
  companion?: CompanionOptions;
}

type SherpaEngine = Exclude<AsrEngine, 'system' | 'api'>;
type BackendState = SherpaState | SystemRecognizerState | TranscriptionState;

interface PendingWalk {
  resolve: (text: string) => void;
  timer: NodeJS.Timeout;
  /** The figure's target it goes to, as the bot reads its name; absent for a default target. */
  target?: string;
  /** The call's interrupt asked the page to stop the walk. */
  stopping?: boolean;
}

/** What the pet page answered a `portrait` order with: the PNG and its size in pixels, or why there is none. */
type Portrait = { png: Buffer; width: number; height: number } | NoPortrait;
/** The reasons the page itself gives. */
const PAGE_NO_PORTRAIT: readonly string[] = ['tab', 'hidden', 'no-body', 'capture'] satisfies NoPortrait[];

interface PendingAsk {
  id: string;
  question: string;
  options: string[];
}

interface TouchBatch {
  kind: string;
  part?: string;
  count: number;
  woke: boolean;
  asleep: boolean;
  /** Where a drop or a throw was let go of, in the page's pixels; `y` only from a body that stands off the floor. */
  x: number | null;
  y: number | null;
  crashed: boolean;
  timer: NodeJS.Timeout;
}

interface HeardLine { text: string; at: number; ms: number; dropped?: boolean }

interface PendingConfirm {
  resolve: (result: ConfirmResult) => void;
  /** How many choices the bubble shows: the last one is no. */
  choices: number;
  /** Ends the wait with 'timeout': CONFIRM_UNSHOWN_MS from the ask, then CONFIRM_TIMEOUT_MS from when it was shown. */
  timer: NodeJS.Timeout;
  shown: boolean;
}

/** Characters a step's line is shown for per second (typing, then reading), for its time limit. */
const DIALOG_CPS = 4;

let seq = 0;
const nextId = (p: string) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;
const samplesIn = (parts: readonly Int16Array[]) => parts.reduce((n, p) => n + p.length, 0);
const pct = (fraction: number) => `${Math.round(fraction * 100)}%`;

/** The first expression among a beat's words for the chat page's tag: its id, and its first name in each language of the body's vocabulary. */
function moodOf(actions: readonly string[], vocab: readonly VocabWord[]): { mood?: Record<string, string> } {
  const v = actions.map((a) => vocab.find((e) => e.id === a)).find((e) => e?.kind === 'expression' && e.id !== 'neutral');
  if (!v) return {};
  return { mood: { id: v.id, ...Object.fromEntries(Object.entries(v.names).flatMap(([lang, names]) => (names[0] ? [[lang, names[0]]] : []))) } };
}

/** The records among `events` about messages before `first`. */
function refsBefore(events: readonly EventEnvelope[], first: number): ReturnType<typeof chatRefs> {
  const { withdrawn, delivered, transcripts } = chatRefs(events);
  return { withdrawn: withdrawn.filter((c) => c < first), delivered: delivered.filter(([c]) => c < first), transcripts: transcripts.filter(([c]) => c < first) };
}

/** Images of a chat page message: the whole batch is taken, or the reason it is not. */
function parseChatImages(raw: unknown, user: string, s: PetText['chat'], m: ModelText): { ok: true; blobs: BlobInput[] } | { ok: false; reason: string } {
  if (raw === undefined) return { ok: true, blobs: [] };
  if (!Array.isArray(raw)) return { ok: false, reason: s.badImages };
  if (raw.length > IMAGES_MAX) return { ok: false, reason: s.tooManyImages(IMAGES_MAX) };
  const blobs: BlobInput[] = [];
  for (const [i, item] of raw.entries()) {
    const img = (item ?? {}) as { mime?: unknown; base64?: unknown; name?: unknown };
    if (typeof img.mime !== 'string' || !IMAGE_MIMES.has(img.mime)) return { ok: false, reason: s.badMime(String(img.mime)) };
    const bytes = typeof img.base64 === 'string' ? Buffer.from(img.base64, 'base64') : Buffer.alloc(0);
    if (bytes.length === 0) return { ok: false, reason: s.emptyImage };
    if (bytes.length > IMAGE_MAX_BYTES) return { ok: false, reason: s.bigImage(IMAGE_MAX_BYTES / 1048576) };
    const name = typeof img.name === 'string' && img.name.trim() ? img.name.trim().slice(0, 120) : undefined;
    blobs.push({ bytes, mime: img.mime, ...(name ? { name } : {}), fallbackText: m.image(user, i + 1, raw.length) });
  }
  return { ok: true, blobs };
}

/** A picture the typing box carries to the chat page with its draft, as the page's composer holds it; the page checks it again on send. */
interface DraftImage { name: string; mime: string; base64: string; bytes: number; width: number; height: number }

function draftImages(raw: unknown): DraftImage[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, IMAGES_MAX).flatMap((item) => {
    const i = (item ?? {}) as Partial<Record<keyof DraftImage, unknown>>;
    if (typeof i.mime !== 'string' || !IMAGE_MIMES.has(i.mime) || typeof i.base64 !== 'string' || !i.base64) return [];
    if (i.base64.length > Math.ceil(IMAGE_MAX_BYTES / 3) * 4 || typeof i.width !== 'number' || typeof i.height !== 'number') return [];
    const name = typeof i.name === 'string' && i.name ? i.name.slice(0, 120) : 'image';
    const bytes = typeof i.bytes === 'number' ? i.bytes : Math.floor(i.base64.length * 3 / 4);
    return [{ name, mime: i.mime, base64: i.base64, bytes, width: i.width, height: i.height }];
  });
}

interface AudioSpeechBatch {
  id: string;
  parts: Int16Array[] | null;
  text: string[];
  reports: { text: string; ms: number; error?: string; dropped?: boolean }[];
  pending: number;
  closed: boolean;
  sent: boolean;
  cancels: number;
  trigger: TriggerMode;
  /** Encoded at the capture boundary; earlier text fallbacks may briefly hold delivery. */
  blobs: BlobInput[];
  reported: boolean;
  transcriptShown: boolean;
  /** The delivered recording's event, which the chat page shows the transcript on once it arrives. */
  event: Promise<EventEnvelope | null> | null;
}

interface SpeechJob {
  utterance: Utterance;
  audio?: AudioSpeechBatch;
  generation: number;
  cancels: number;
}

export class DesktopPetWorld implements World {
  readonly id = DESKTOP_PET_ID;
  private host: WorldHost | null = null;
  private log: Logger | null = null;
  private readonly cfg: DesktopPetConfigSection;
  private readonly server: PetServer;
  /** The syllables of the pet page's speech; its dictionaries load the first time a text needs them. */
  private readonly speechText = new SpeechText(SPEECH_DATA, join(WEB_DIR, 'speech', 'zh.json'));
  private windowHost: WindowHost | null = null;
  /** The tray's "click through": every click passes through the pet window. Not saved: it lasts until the Core stops. */
  private clickThrough = false;
  private readonly store: RuntimeStore;
  private funasr: SherpaAsr | null = null;
  private whisper: SherpaAsr | null = null;
  private system: SystemRecognizer | null = null;
  private api: TranscriptionApi | null = null;
  /** The engine the running backend belongs to; a config change starts the other one. */
  private runningEngine: AsrEngine | null = null;
  private voiceGeneration = 0;
  private voiceStopping: Promise<void> | null = null;
  private voiceEnabled = false;
  /** `cua.enabled` as syncPrefs last saw it: switching it off ends the engine process. */
  private cuaSeen = false;
  /** The person asked to send what was heard now, without waiting for the pause that ends a sentence. */
  private committing = false;
  private readonly segmenter: Segmenter;
  private readonly packer = new Packer({ minChars: 1 });
  /**
   * PCM for the pending batch. Null keeps the batch text-only: a sentence was transcribed while its recording could
   * not go along (`recordingGoes`), or the batch's recording ran past `asr.recording.maxMinutes`.
   */
  private heardPcm: Int16Array[] | null = [];
  private readonly queue: SpeechJob[] = [];
  private transcribing = false;
  private activeSpeechJob: SpeechJob | null = null;
  private audioBatch: AudioSpeechBatch | null = null;
  private audioDisplay: AudioSpeechBatch | null = null;
  /** Closed recordings in capture order. Only an earlier text fallback can hold a later WAV. */
  private readonly audioDeliveries: AudioSpeechBatch[] = [];
  private captureEnabled = false;
  private packTimer: NodeJS.Timeout | null = null;
  private audioSettleTimer: NodeJS.Timeout | null = null;
  private wasSpeaking = false;
  private screen: { w: number; h: number } | null = null;
  /** The pet window said it is hidden (its menu's or the tray's 「隐藏」); reset when a page connects. */
  private petHidden = false;
  /** `onDesktop` as last told to `onDesktopChange`, null before the first time. */
  private desktopTold: boolean | null = null;
  /** When each line sent by `pet_say` is estimated to be over, in sending order; the last one is when the bubble is free. */
  private sayEnds: Array<{ id: string; at: number }> = [];
  private readonly walks = new Map<string, PendingWalk>();
  /** The `portrait` orders the page has not answered, by id. */
  private readonly portraits = new Map<string, (portrait: Portrait) => void>();
  private ask: PendingAsk | null = null;
  private touch: TouchBatch | null = null;
  /** A touch has woken the bot and no turn has ended since; touches until then wait for the next wake. */
  private touchWoke = false;
  /** The New Year event reached the bot in this turn and the fireworks are not lit yet. */
  private fireworksOffered = false;
  private holidayTimer: NodeJS.Timeout | null = null;
  /** The holiday and day last told: the store may not have the event yet at the next look. */
  private holidayTold = '';
  /** The local date of the last event's time stamp; the next event on another date names its date again. */
  private stampDay = '';
  /**
   * The person's timezone, which everything Coo is told or asks for in local time is read in: that of
   * the computer the pet is on, as the pet page's `hello` gives it. Until then Core's, which is from
   * when Core started and may be another machine's.
   */
  private zone: string;
  /** The UTC offset of the last time stamp, in minutes: before this run's first, that of the last event stored; null when there is none. */
  private stampOffset: number | null = null;
  private prefsKey = '';
  private prefsTimer: NodeJS.Timeout | null = null;
  /** Where the pet window last said the pet stands, measured as `petX` is; written by `savePosition` on stop. */
  private standX: number | null = null;
  /** How far down it stands, as `petY` is measured, when the body reported one with that position. */
  private standY: number | null = null;
  private readonly voiceSockets = new Set<WorldStreamSocket>();
  /** The recording a chat page is making for its input box; the pet's own microphone is not listened to meanwhile. */
  private dictation: { socket: WorldStreamSocket; take: Dictation } | null = null;
  private lastLevelAt = 0;
  private readonly heard: HeardLine[] = [];
  private readonly counts = { utterances: 0, delivered: 0, dropped: 0 };
  private micState: { state: string; detail: string | null } = { state: 'off', detail: null };
  private devices: Array<{ id: string; label: string }> = [];
  private readonly confirms = new Map<string, PendingConfirm>();
  private readonly dialogs = new Map<string, (a: PetDialogAnswer) => void>();
  /** The talk key is down (hold) or was switched on (toggle). */
  private talking = false;
  /** Recent microphone frames retained until a shared talk key is confirmed as held. */
  private readonly holdPreRoll: Array<{ frame: Int16Array; atMs: number }> = [];
  /** With `micOnPress`: the microphone stays open from talk-key activation until MIC_RELEASE_MS after release. */
  private micHeld = false;
  private micReleaseTimer: NodeJS.Timeout | null = null;
  /** Counts cancelled captures; a transcription begun before a cancel is dropped when it lands. */
  private cancels = 0;
  private keyWatcher: KeyWatcher | null = null;
  /** Why the talk key cannot be read; the gate then stays closed. */
  private hotkeyProblem: string | null = null;
  /** The talk-key problem last delivered to the bot. */
  private hotkeyProblemTold: string | null = null;
  private hotkeyKey = '';
  /** The typing key's watcher while `typeKey.enabled`, and why it cannot be read. */
  private typeWatcher: KeyWatcher | null = null;
  private typeKeyProblem: string | null = null;
  private typeKeyKey = '';
  /** The click-through pause key's watcher while `throughPauseKey.enabled`, why it cannot be read, and whether it is held now. */
  private throughPauseWatcher: KeyWatcher | null = null;
  private throughPauseKeyProblem: string | null = null;
  private throughPauseKeyKey = '';
  private throughPaused = false;
  private level = -100;
  private readonly chat = new ChatSockets();
  private readonly activity = new ActivityGroup();
  /** What the status bubble shows. */
  private readonly status: StatusTracker;
  /** Computer use; its tools and its part of the environment prompt are there while `cua.enabled` is on. */
  private readonly cua: Cua;
  private phase: RunPhase | null = null;
  /** The person's messages (typed, spoken) not yet delivered to the bot, by cursor. */
  private readonly pendingChat = new Set<number>();
  /** The first cursor of this run: Core queues this World's undelivered events from before it again at start. */
  private startCursor = 0;
  /** Text the bubble's expand button carried, until a chat page takes it. */
  private draft: { text: string; images: DraftImage[] } | null = null;
  private pausedShown: boolean | null = null;
  private botShown: string | null = null;

  /** Installs packs the dressing page sends, when the app named a directory for them. */
  private readonly importer: PackImporter | null;
  private readonly workshop: WorkshopService | null;
  /** What the pet does beside the bot. */
  readonly companion: Companion | null;
  /** The menu's run controls: the ones given, else the companion's. */
  private get controls(): PetBotControls | undefined { return this.opts.controls ?? this.companion?.controls(); }
  /** `electron()` as last looked up: each look at the settings asks for it. */
  private electronSeen: { at: number; file: string | null } = { at: 0, file: null };
  /** The names of the tools Core's prompt was last built with. */
  private promptTools = '';

  constructor(private readonly opts: DesktopPetWorldOptions) {
    this.zone = opts.timezone;
    this.cfg = opts.cfg;
    this.sized = { figure: this.cfg.skin.figure ?? COO, scale: this.cfg.window.scale };
    this.cua = new Cua({
      cfg: () => this.cfg.cua,
      botName: opts.botName,
      modelLanguage: () => this.language,
      language: () => this.appLanguage,
      askPermission: async (question, choices) => {
        const answer = await this.confirm(question, choices);
        if (answer === 'unavailable') return null;
        const said: Answer = answer === 'yes' || answer === 'timeout' ? answer : 'no';
        this.companion?.onCuaAnswer(said);
        return said;
      },
    });
    this.companion = opts.companion ? new Companion(opts.companion, {
      cfg: this.cfg,
      timezone: () => this.zone,
      language: () => this.appLanguage,
      modelLanguage: () => this.language,
      packs: () => this.packs(),
      refreshTools: () => this.refreshTools(),
      closeWindow: () => { void this.windowHost?.stop(); },
      electron: () => this.electron(),
      petState: () => this.petState(),
      voiceState: () => this.voiceState(),
      installVoice: () => this.installVoice(),
      dialog: (d) => this.dialog(d),
      dress: (patch) => this.dress(patch),
    }) : null;
    this.importer = opts.packDir ? new PackImporter({ packDir: opts.packDir, packs: () => this.packs(), text: () => this.ui }) : null;
    this.workshop = opts.workshop ? new WorkshopService({
      source: opts.workshop, stateFile: opts.workshopState, language: () => this.appLanguage,
      scan: () => this.scanPacks(), worn: () => this.cfg.skin.figure ?? COO,
    }) : null;
    this.status = new StatusTracker((status) => this.server.sendPet({ t: 'status', status }), opts.describeTool, () => this.ui.busy);
    this.segmenter = new Segmenter(this.segmentConfig(), FRAME_MS);
    this.segmenter.setSink(this.sink);
    this.store = new RuntimeStore({ runtimesRoot: opts.runtimesRoot, modelsDir: opts.modelsDir, fetchImpl: opts.fetchImpl, funasrModel: opts.funasrModel, whisperModel: opts.whisperModel, text: () => this.ui });
    this.server = new PetServer({
      port: () => this.cfg.port,
      webDir: WEB_DIR,
      snapshot: () => this.snapshot(),
      onPetMessage: (msg) => this.onPage(msg),
      onAudio: (frame) => this.onAudio(frame),
      onPetConnect: () => { this.petHidden = false; this.bodyMissing = null; this.log?.info('桌宠页面已连接'); this.tellDesktop(); },
      onPetDisconnect: () => this.onPageGone(),
      onSkin: (skin, scale) => this.saveSkin(skin, scale),
      onPrefs: (prefs) => this.savePrefs(prefs),
      looks: () => this.cfg.looks,
      onLooks: (looks) => this.saveLooks(looks),
      packs: () => this.packs(),
      packProblems: () => this.packProblemsNow(),
      importer: this.importer ?? undefined,
      removable: (pack) => !!this.importer?.removable(pack) || (pack.item !== undefined && !!this.workshop),
      removePack: (id) => this.removePack(id),
      packInfo: (id) => this.packInfo(id),
      language: () => this.appLanguage,
      text: () => this.ui,
      overlay: () => this.cfg.window.exportOverlay,
      speech: (text) => this.speechText.units(text, this.appLanguage),
    });
  }

  /* ---------- figures ---------- */

  /** Pack problems already logged, so a broken pack is reported once, not on every scan. */
  private readonly packProblems = new Set<string>();
  /** The figure (and a pack's pick, `id:scheme`) the pet page last said it shows, null before it said. */
  private figureShown: string | null = null;
  /** The skin last on screen as it was picked: it comes back when a figure picked after it does not load. */
  private skinShown: PetSkin | null = null;
  /** `pet_set` calls waiting to hear how the figure they put on came out. */
  private readonly figureWaits = new Set<() => void>();
  /** Why each pack would not run when the pet page last loaded it, by pack id; a pack leaves when the page shows it. */
  private readonly runFailures = new Map<string, string>();
  /** Why Coo, the last stand-in, would not run on the connected page, which then shows no figure at all. */
  private bodyMissing: string | null = null;
  /** The words each pack's body said it knows when the page last loaded it; a body that did not say is taken at its manifest's word. */
  private readonly bodyWords = new Map<string, ReadonlySet<string>>();
  /** The words the bot was last told it may use: its prompt's at start, then a `[figure]` event's or a `pet_set` receipt's. */
  private toldVocab: readonly VocabWord[] = [];
  /** The figure's own `pet_move_to` targets the bot was last told of, as `toldVocab` the words. */
  private toldMoves: readonly MoveTarget[] = [];
  /** A look the bot put on itself: the pet page's report of it is not told back (the receipt said it). */
  private botLook: string | null = null;
  /** The figure on screen and its size as `followFigure` last saw them. */
  private sized: { figure: string; scale: number };
  /** `pet_quiet` in force: what it overrides, until when, and the settings it found (a change to them ends it). */
  private quiet: { sound: boolean; roam: RoamMode; until: number; base: { sound: boolean; roam: RoamMode }; timer: NodeJS.Timeout } | null = null;

  /** The built-in packs, then the installed ones; scanned on each call (a few small files). */
  packs(): FigurePack[] {
    return this.packScan().packs;
  }

  /** `packs()` with what was wrong in the pack directories, each problem logged once. */
  private packScan(): PackScan {
    const { packs, problems } = this.scanPacks();
    const here = (one: { item?: string }) => one.item === undefined || (this.workshop?.isTheirs(one.item) ?? true);
    return { packs: packs.filter(here), problems: problems.filter(here) };
  }

  /** `packScan()` with the packs of Workshop items the person does not subscribe to, whose files are there all the same. */
  private scanPacks(): PackScan {
    const scan = figurePacks(this.opts.packRoots?.() ?? [], this.appLanguage, this.opts.workshop?.roots() ?? []);
    for (const { dir, reason, loaded } of scan.problems) {
      const line = `${loaded ? '形象包有一部分没用上' : '形象包没加载'}:${dir}:${reason}`;
      if (!this.packProblems.has(line)) { this.packProblems.add(line); this.log?.warn(line); }
    }
    return scan;
  }

  /** Uninstalls the pack `id`: an imported one is deleted, a Workshop item unsubscribed from. */
  private async removePack(id: string): Promise<{ removed: string } | { error: string }> {
    const item = this.packs().find((p) => p.id === id)?.item;
    if (item === undefined || !this.workshop) {
      const out = await this.importer?.remove(id) ?? { error: this.ui.removing.notInstalled(id) };
      if ('removed' in out) this.packGone(id);
      return out;
    }
    try { await this.workshop.unsubscribe(item); } catch (err) { return { error: (err as Error).message }; }
    this.packGone(id);
    return { removed: id };
  }

  /** After the pack `id` is gone: the pet wearing it changes to Coo, and the pages ask for the packs again. */
  private packGone(id: string): void {
    if (this.cfg.skin.figure === id) this.saveSkin({ ...this.cfg.skin, figure: COO });
    this.server.broadcast({ t: 'figures' });
  }

  /** What the installed pack `id` holds. */
  private packInfo(id: string): PackInfo | null {
    const pack = this.packs().find((p) => p.id === id);
    return pack ? packInfo(pack.manifest, this.appLanguage, pack.item) : null;
  }

  /** What the scan found wrong, then the packs that scanned well and would not run on the pet page. */
  private packProblemsNow(): PackProblem[] {
    const { packs, problems } = this.packScan();
    return [...problems, ...packs.flatMap((p) => { const reason = this.runFailures.get(p.id); return reason === undefined ? [] : [{ dir: p.dir, reason, loaded: false }]; })];
  }

  /** The pack of the figure on screen (Coo for one that is not installed); null only when even Coo's would not load. */
  private currentPack(): FigurePack | null {
    return packFor(this.packs(), this.skinOnScreen.figure);
  }
  /**
   * The skin the body on screen wears. While a figure just picked is loading, the one before it is still there, with the
   * scheme the page last reported; with no page connected, or before its first report, the one picked.
   */
  private get skinOnScreen(): PetSkin {
    const { skin } = this.cfg;
    if (!this.server.petConnected || this.figureShown === null) return skin;
    const [figure, scheme = ''] = this.figureShown.split(':');
    return figure === (skin.figure ?? COO) ? skin : { ...skin, figure, scheme };
  }
  /** The words the body on screen does: its pack's vocabulary, less the words its body said it does not know. */
  private vocab(): VocabWord[] {
    const pack = this.currentPack();
    if (!pack) return [];
    const known = this.bodyWords.get(pack.id);
    return known ? pack.manifest.vocab.filter((w) => known.has(w.id)) : pack.manifest.vocab;
  }
  /** The `pet_move_to` targets of the body on screen's pack, beyond the default ones. */
  private moves(): MoveTarget[] {
    return this.currentPack()?.manifest.moves ?? [];
  }

  /** The language of what the bot reads from this World. */
  private get language(): ModelLanguage {
    return this.opts.modelLanguage?.() ?? 'zh';
  }

  /** The text table of that language. */
  private get t(): ModelText {
    return MODEL_TEXT[this.language];
  }

  /** The app language: what the person reads. */
  private get appLanguage(): Language {
    return this.opts.language?.() ?? 'zh';
  }

  /** The text table of the app language. */
  private get ui(): PetText {
    return petText(this.appLanguage);
  }

  /** What events and bubbles call the person: the set name, else the app language's default. */
  get userName(): string {
    return this.cfg.user || this.ui.defaultUser;
  }

  /** Traditional characters heard become Simplified: the setting is on and the app language is Simplified Chinese. */
  private get simplifies(): boolean {
    return this.cfg.asr.simplified && this.appLanguage === 'zh';
  }

  /** The app language as Core has it, null while the World does not run or its host does not say. */
  coreLanguage(): Language | null {
    return this.host?.language?.() ?? null;
  }

  /**
   * The connection to Core, for a World that runs in a process of its own: what the pet showed of a turn ends when
   * the connection does, and what waits for Core goes on when it is back.
   */
  coreConnection(connected: boolean): void {
    if (!this.host) return;
    if (connected) { this.companion?.coreBack(); return; }
    this.phase = null;
    this.status.clear();
    void this.closeActivity();
  }

  /** Has Core rebuild the prompt when the tools are no longer the ones it was built with. */
  private async refreshTools(): Promise<void> {
    const now = this.toolNames();
    if (now === this.promptTools) return;
    this.promptTools = now;
    await this.host?.refreshPrefix?.();
  }

  private toolNames(): string {
    return this.tools().map((t) => t.name).join();
  }

  /**
   * How the words the bot may use and the places it may go changed since it was last told, or ''. From here the
   * bot counts as told those of now.
   */
  private vocabNote(): string {
    const now = this.vocab(), moves = this.moves();
    const notes = [vocabChange(this.toldVocab, now, this.language), moveChange(this.toldMoves, moves, this.language)];
    this.toldVocab = now;
    this.toldMoves = moves;
    return notes.filter(Boolean).join('\n\n');
  }

  /** What the body looks like now, with its picked options. */
  private bodyText(): string {
    const pack = this.currentPack();
    if (!pack) return '';
    const { language, t } = this;
    const m = pack.manifest;
    const scheme = lookOf(pack, this.skinOnScreen);
    const picks = scheme.split('-');
    const preset = m.presets.find((p) => p.id === scheme);
    const chosen = m.axes.map((a, i) => {
      const o = a.options.find((x) => x.id === (preset?.pick[a.id] ?? picks[i])) ?? a.options[0]!;
      return t.pick(modelName(a.name, a.id, language), modelName(o.name, o.id, language));
    });
    return t.body(modelName(m.name, pack.id, language), nameIn(m.about, language), chosen);
  }

  /**
   * The pet page's report of the figure it shows: a switch the bot did not see in its prompt is told
   * after the debounce (changes in a row come as one batch); a pack that would not load is told at once.
   * The page then keeps the figure on screen (`kept`), whose skin is put back in the config, or shows Coo
   * when there is none. Either way the bot hears how the words it may use changed, the words
   * a newly loaded body says it does not know among them (`words`, the kit's bodies send it).
   */
  private onFigure(msg: PageMessage): void {
    const id = typeof msg.id === 'string' ? msg.id : COO;
    const before = this.figureShown;
    const packs = this.packs();
    const pack = packs.find((p) => p.id === id) ?? null;
    if (msg.ok !== true) {
      this.botLook = null;
      if (msg.kept !== true) this.figureShown = COO;
      else if (id === this.cfg.skin.figure) {
        // a figure that stands in for a broken one was never picked: it is known by what the page reported
        const there = this.skinOnScreen, kept = this.skinShown?.figure === there.figure ? this.skinShown! : there;
        // the pack of the figure kept may be gone by now
        this.saveSkin(packs.some((p) => p.id === (kept.figure ?? COO)) ? kept : { ...kept, figure: COO });
      }
      this.figureCameOut(id, false);
      const reason = typeof msg.reason === 'string' ? msg.reason.slice(0, 200) : this.t.reasonUnknown;
      this.runFailures.set(id, reason);
      this.log?.warn(`形象包 ${id} 没能显示:${reason}`);
      if (id === COO) this.bodyMissing = reason;
      const note = this.vocabNote();
      const name = modelName(pack?.manifest.name, id, this.language);
      void this.push('desktop-pet.figure', 'desktop-pet.figure', this.t.figureFailed(name, reason, this.bodyText(), note), 'flush',
        { meta: { figure: { kind: 'failed', name: { ...pack?.manifest.name, id }, reason } } });
      return;
    }
    if ('words' in msg) {
      if (Array.isArray(msg.words)) this.bodyWords.set(id, new Set(msg.words.filter((w): w is string => typeof w === 'string')));
      else this.bodyWords.delete(id);
    }
    const known = this.bodyWords.get(id);
    const unknown = pack && known ? pack.manifest.vocab.filter((w) => !known.has(w.id)).map((w) => w.id) : [];
    const problem = `形象包 ${id} 的词表里有身体不认得的词,没给 bot 用:${unknown.join('、')}`;
    if (unknown.length && !this.packProblems.has(problem)) { this.packProblems.add(problem); this.log?.warn(problem); }
    this.runFailures.delete(id);
    if (id === (this.cfg.skin.figure ?? COO)) this.skinShown = { ...this.cfg.skin, figure: id };
    this.bodyMissing = null;
    const shown = id === COO ? COO : `${id}:${typeof msg.scheme === 'string' ? msg.scheme : ''}`;
    this.figureShown = shown;
    const awaited = this.figureWaits.size > 0 && shown === this.botLook;
    this.figureCameOut(id, true);
    // the receipt of the call that put it on says it, the words included
    if (awaited) { this.botLook = null; return; }
    let look: string | null = null;
    // what the chat page says of a switch the person made: another figure, or another dress of the same one
    let change: ChatFigure | null = null;
    if (before !== null && before !== shown) {
      if (shown === this.botLook) this.botLook = null;
      else {
        look = this.t.figureNow(this.bodyText());
        change = { kind: before.split(':')[0] === id ? 'dress' : 'figure', name: { ...pack?.manifest.name, id } };
      }
    }
    const note = this.vocabNote();
    const text = look && note ? `${look}\n${note}` : look ?? (note ? this.t.figureNote(note) : null);
    if (text) void this.push('desktop-pet.figure', 'desktop-pet.figure', text, 'debounce', change ? { meta: { figure: change } } : {});
  }

  /** Tells the dressing pages, and the `pet_set` calls waiting for it, how the figure `id` came out on the pet page. */
  private figureCameOut(id: string, ok: boolean): void {
    this.server.broadcast({ t: 'figure', id, ok });
    // a report of the figure on screen before, on its way when another was put on, ends no wait
    if (!ok || id === (this.cfg.skin.figure ?? COO)) this.endFigureWaits();
  }

  private endFigureWaits(): void {
    for (const done of [...this.figureWaits]) done();
  }

  /** Waits until the figure just picked is on screen or did not load, FIGURE_WAIT_MS at most; whether it is on screen. */
  private async figureOnScreen(signal?: AbortSignal): Promise<boolean> {
    const picked = this.cfg.skin.figure ?? COO;
    const there = (): boolean => (this.skinOnScreen.figure ?? COO) === picked;
    if (!there()) {
      await new Promise<void>((resolve) => {
        const done = (): void => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', done);
          this.figureWaits.delete(done);
          resolve();
        };
        const timer = setTimeout(done, FIGURE_WAIT_MS);
        signal?.addEventListener('abort', done);
        this.figureWaits.add(done);
      });
    }
    return there();
  }

  /* ---------- lifecycle ---------- */

  async start(host: WorldHost): Promise<void> {
    this.host = host;
    this.startCursor = await this.latestCursor() + 1;
    const recent = await this.storedEvents({ limit: CHAT_PAGE_EVENTS });
    const told = recent.map((e) => e.meta?.utcOffset).filter((o): o is number => typeof o === 'number').at(-1);
    this.stampOffset = told ?? (recent.length ? tsOffset(recent.at(-1)!.ts) : null);
    this.log = host.log;
    this.cua.start(host);
    // the words and targets the prompt is rendered with, until the bot is told otherwise
    this.toldVocab = this.vocab();
    this.toldMoves = this.moves();
    await this.server.start();
    this.windowHost = new WindowHost(host.log);
    if (this.cfg.window.enabled) this.openWindow();
    const sherpa = (engine: SherpaEngine, kind: SherpaModelKind) => new SherpaAsr({
      kind,
      model: () => this.sherpaModel(engine),
      language: () => this.asrLanguage(),
      text: () => this.ui,
      threads: () => this.cfg.asr.threads,
      log: host.log,
      load: this.opts.loadSherpa,
    });
    this.funasr = sherpa('funasr', SENSEVOICE);
    this.whisper = sherpa('whisper', WHISPER);
    this.system = new SystemRecognizer({
      language: () => this.asrLanguage(),
      culture: () => SYSTEM_CULTURES[this.appLanguage] ?? '',
      text: () => this.ui,
      timeoutMs: () => this.cfg.asr.timeoutMs,
      log: host.log,
      spawnImpl: this.opts.spawnSystemRecognizer,
    });
    this.api = new TranscriptionApi({
      config: () => this.cfg.asr.api,
      key: () => this.opts.asrApiKey?.() ?? '',
      language: () => this.asrLanguage(),
      timeoutMs: () => this.cfg.asr.timeoutMs,
      text: () => this.ui,
      log: host.log,
    });
    this.cuaSeen = this.cfg.cua.enabled;
    this.captureEnabled = this.cfg.asr.enabled;
    if (this.recognitionWanted()) void this.startVoiceBackend();
    await this.syncHotkey();
    await this.syncTypeKey();
    await this.syncThroughPauseKey();
    this.prefsKey = this.prefsSignature();
    this.prefsTimer = setInterval(() => this.syncPrefs(), PREFS_SYNC_MS);
    this.holidayTimer = setInterval(() => { if (this.desktopTold) void this.tellHoliday(); }, HOLIDAY_CHECK_MS);
    this.companion?.start(host);
    this.promptTools = this.toolNames();
  }

  async stop(): Promise<void> {
    // its last report goes out beside the rest of the stop
    const companion = this.companion?.stop();
    this.discardSpeech();
    this.voiceGeneration++;
    this.runningEngine = null;
    this.status.clear();
    if (this.quiet) clearTimeout(this.quiet.timer);
    this.quiet = null;
    if (this.prefsTimer) clearInterval(this.prefsTimer);
    this.prefsTimer = null;
    if (this.holidayTimer) clearInterval(this.holidayTimer);
    this.holidayTimer = null;
    this.savePosition();
    await this.importer?.cancel();
    if (this.packTimer) clearTimeout(this.packTimer);
    this.packTimer = null;
    if (this.touch) clearTimeout(this.touch.timer);
    this.touch = null;
    this.touchWoke = false;
    this.keyWatcher?.stop();
    this.keyWatcher = null;
    this.holdPreRoll.length = 0;
    this.typeWatcher?.stop();
    this.typeWatcher = null;
    this.typeKeyKey = '';
    this.throughPauseWatcher?.stop();
    this.throughPauseWatcher = null;
    this.throughPauseKeyKey = '';
    this.throughPaused = false;
    if (this.micReleaseTimer) clearTimeout(this.micReleaseTimer);
    this.micReleaseTimer = null;
    for (const c of this.confirms.values()) { clearTimeout(c.timer); c.resolve('unavailable'); }
    this.confirms.clear();
    for (const d of this.dialogs.values()) d({ unavailable: true });
    this.dialogs.clear();
    for (const w of this.walks.values()) { clearTimeout(w.timer); w.resolve(this.t.walkWorldStopped); }
    this.walks.clear();
    for (const done of [...this.portraits.values()]) done('gone');
    this.dictation = null;
    for (const s of this.voiceSockets) s.close('stopped');
    this.voiceSockets.clear();
    this.chat.closeAll('stopped');
    await this.windowHost?.stop();
    await this.funasr?.stop();
    await this.whisper?.stop();
    await this.system?.stop();
    await this.api?.stop();
    await this.server.stop();
    await this.cua.stop();
    await companion;
    this.host = null;
  }

  /** The cursor of the last event in Core's store. */
  private async latestCursor(): Promise<number> {
    const { store, storeAsync } = this.host!;
    return storeAsync ? storeAsync.latestCursor() : store.latestCursor();
  }

  /** Events of this World from Core's store. */
  private async storedEvents(query: Omit<EventRangeQuery, 'source'>): Promise<EventEnvelope[]> {
    const { store, storeAsync } = this.host!;
    return (storeAsync ?? store).range({ source: this.id, ...query });
  }

  onTurnEnded(): void {
    this.touchWoke = false;
    this.fireworksOffered = false;
    this.cua.onTurnEnded();
  }

  /** Computer use is on and this system runs it. */
  private get cuaOn(): boolean {
    return this.cfg.cua.enabled && this.cua.unsupported() === null;
  }

  /** Computer use is off on a system that runs it, and the app can show its switch. */
  private get cuaCanOpen(): boolean {
    return !this.cfg.cua.enabled && this.cua.unsupported() === null && !!this.controls?.openCuaSettings;
  }

  private openCuaSettings(): ToolOutcome {
    this.controls?.openCuaSettings?.();
    return { text: this.t.cuaSettingsOpened(this.userName) };
  }

  outputTap(): OutputTap {
    return {
      // the pet shows nothing of the stream itself; its tools act when they run
      silent: true,
      onEvent: (event) => this.status.onEvent(event),
    };
  }

  onRunPhase(phase: RunPhase): void {
    this.companion?.onPhase(phase);
    this.phase = phase;
    this.status.onPhase(phase);
    if (this.activity.observe(phase, Date.now())) this.chat.broadcast({ t: 'activity', steps: this.activity.steps, startedAt: this.activity.startedAt });
    if (phase.state === 'idle') void this.closeActivity();
    this.chat.broadcast({ t: 'phase', phase });
  }

  /**
   * A message that waited shows where and when the bot took it in: the steps done before that are
   * recorded first, then a `delivered` record the history places and times the message by. One
   * taken in at once, with nothing after it, needs none.
   */
  onEventsSettled(events: readonly EventEnvelope[], outcome: 'delivered' | 'discarded'): void {
    if (outcome === 'delivered' && events.some((e) => e.senderKey === `${HOLIDAY_TYPE}.newYear2027`)) this.fireworksOffered = true;
    const messages = events.filter((e) => this.pendingChat.delete(e.cursor) || (e.cursor < this.startCursor && chatItem(e)?.kind === 'user'));
    const cursors = messages.map((e) => e.cursor);
    if (!cursors.length) return;
    void (async () => {
      await this.closeActivity();
      const later = this.host !== null && await this.latestCursor() > Math.max(...cursors);
      const waited = messages.some((e) => Date.now() - Date.parse(e.ts) >= WAITED_MS);
      const at = outcome === 'delivered' && (later || waited)
        ? await this.record({ kind: 'delivered', cursors }, `送达了 ${cursors.map((c) => `#${c}`).join('、')}`)
        : null;
      this.chat.broadcast({ t: 'settled', cursors, outcome, ...(at ? { at: at.cursor, ts: at.ts } : {}) });
    })();
  }

  /** The steps since the pet's last line become one record: before each line, when the loop goes idle, before a waiting message is placed. */
  private async closeActivity(): Promise<void> {
    const group = this.activity.take(Date.now());
    if (!group) return;
    this.chat.broadcast({ t: 'activity', steps: null });
    await this.record({ kind: 'activity', ...group }, `做了:${group.steps.join('、')}`);
  }

  /**
   * One frame from a chat page:
   * - `hello`: the history, the messages still pending, the loop's phase and the pause, and a draft the bubble carried
   * - `more { before }`: the history before that cursor
   * - `send { id, text, images }`: a message typed on the page, delivered with `preempt`; answered with `sent { id, cursor }` or `rejected { id, reason }`
   * - `now { cursor }`: a pending message delivered at once, stopping what the bot is doing (`interrupt`)
   * - `withdraw { cursor }`: a pending message taken back; answered with `withdrawn { cursor }` to every page, or `notice` when it was already delivered
   * - `answer { askId, index | text }`: the open `pet_ask` answered on the page
   * - `days { month, starts }`: which of the days beginning at `starts` have something in the chat; answered with `days { month, has, earlier }`
   * - `at { ts }`: the history around the first thing in the chat from `ts` on; answered with `at`, a page of history with the cursor to show (`target`, null when there is nothing) and `after`, from where later history goes on (null when it reaches the newest)
   * - `newer { after }`: the history after that cursor; answered with `newer`
   * - `dictate { on }`, `pcm { data }`, `dictate { cancel }`: a recording for the page's input box (`onDictate`)
   *
   * `older`, `at` and `newer` say what they answer (`from`, `ts`): the page may have gone elsewhere meanwhile.
   *
   * `init` and `ask` frames carry the id of the question that can still be answered (`askId`, null
   * when none). `init` and `older` carry `refs`: the `withdrawn`, `delivered` and `transcript` records in that
   * stretch of history about messages before it, which the page applies to the pages it loads later.
   * A recording's transcript recognized after its delivery goes to every page as `transcript { cursor, text }`.
   */
  private async onChat(msg: Record<string, unknown>, socket: WorldStreamSocket, language: Language): Promise<void> {
    const host = this.host;
    const s = petText(language).chat;
    switch (msg.t) {
      case 'hello': {
        const page = host ? await this.chatPage() : { items: [], more: false };
        this.chat.send(socket, {
          t: 'init', ...page, pending: [...this.pendingChat], askId: this.ask?.id ?? null, phase: this.phase,
          activity: this.activity.steps.length ? { steps: this.activity.steps, startedAt: this.activity.startedAt } : null,
          paused: this.controls?.isPaused?.() ?? false, user: this.userName, bot: this.botName(),
          imagesSeen: host?.modelFacts.accepts('image/jpeg') ?? false,
          textMax: CHAT_TEXT_MAX, answerMax: ANSWER_TEXT_MAX,
        });
        if (this.draft !== null) { this.chat.send(socket, { t: 'draft', ...this.draft }); this.draft = null; }
        return;
      }
      case 'more': {
        if (!host || typeof msg.before !== 'number') return;
        this.chat.send(socket, { t: 'older', from: msg.before, ...await this.chatPage(msg.before) });
        return;
      }
      case 'send': {
        const id = msg.id;
        const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, CHAT_TEXT_MAX) : '';
        const images = parseChatImages(msg.images, this.userName, s, this.t);
        if (!images.ok) { this.chat.send(socket, { t: 'rejected', id, reason: images.reason }); return; }
        if (!text && images.blobs.length === 0) return;
        if (!host) { this.chat.send(socket, { t: 'rejected', id, reason: s.offline }); return; }
        const e = await this.push('desktop-pet.message', 'desktop-pet.chat', this.t.typed(this.userName, text), 'preempt',
          { meta: { via: 'chat', text }, ...(images.blobs.length ? { blobs: images.blobs } : {}) });
        this.chat.send(socket, e ? { t: 'sent', id, cursor: e.cursor } : { t: 'rejected', id, reason: s.notSent });
        // the pet shows it beside Coo, as it shows what is typed or said there
        if (e) this.server.sendPet({ t: 'said', via: 'chat', text, images: images.blobs.length, cursor: e.cursor });
        return;
      }
      case 'now': {
        if (!host?.promotePending || typeof msg.cursor !== 'number') return;
        await host.promotePending(msg.cursor, 'interrupt');
        return;
      }
      case 'withdraw': {
        const cursor = msg.cursor;
        if (!host?.withdrawPending || typeof cursor !== 'number') return;
        if (!await host.withdrawPending(cursor)) {
          this.chat.send(socket, { t: 'notice', cursor, text: s.tooLate });
          return;
        }
        this.pendingChat.delete(cursor);
        void this.record({ kind: 'withdrawn', cursor }, `撤回了 #${cursor}`);
        this.chat.broadcast({ t: 'withdrawn', cursor });
        this.server.sendPet({ t: 'said-withdrawn', cursor });
        return;
      }
      case 'answer': return this.onAnswer(msg, 'chat');
      case 'days': {
        const starts = Array.isArray(msg.starts) ? msg.starts.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)) : [];
        if (!host || starts.length < 2) return;
        this.chat.send(socket, { t: 'days', month: msg.month, ...await this.chatDays(starts) });
        return;
      }
      case 'at': {
        if (!host || typeof msg.ts !== 'number' || !Number.isFinite(msg.ts)) return;
        this.chat.send(socket, { t: 'at', ts: msg.ts, ...await this.chatAt(msg.ts) });
        return;
      }
      case 'newer': {
        if (!host || typeof msg.after !== 'number') return;
        const { events, after } = await this.eventsAfter(msg.after);
        this.chat.send(socket, { t: 'newer', from: msg.after, items: chatHistory(events), refs: chatRefs(events), after });
        return;
      }
      case 'dictate':
      case 'pcm': return this.onDictate(msg, socket, language);
    }
  }

  /**
   * A recording from the chat page. `dictate { on: true }` is answered with `dictation { state: 'on', device }`, the
   * label of the microphone chosen for the pet ('' for the system's), or with `off` and the `reason` nothing can be
   * recognized. `dictate { on: false }` ends it and is answered with `done { text, reason? }`; `cancel` drops it.
   */
  private async onDictate(msg: Record<string, unknown>, socket: WorldStreamSocket, language: Language): Promise<void> {
    const mine = this.dictation?.socket === socket ? this.dictation : null;
    if (msg.t === 'pcm') {
      if (!mine || typeof msg.data !== 'string') return;
      const bytes = Buffer.from(msg.data, 'base64');
      mine.take.push(new Int16Array(new Uint8Array(bytes).buffer, 0, bytes.length >> 1));
      return;
    }
    const text = petText(language), v = text.voice;
    if (msg.on === true) {
      const state = this.backendState();
      const reason = !this.cfg.asr.enabled ? text.chat.voiceOff
        : this.cfg.asr.serviceEnabled === false ? v.serviceStopped
          : state?.phase !== 'running' ? (state?.phase === 'starting' ? v.starting : state?.detail ?? v.notRunning) : null;
      if (reason) { this.chat.send(socket, { t: 'dictation', state: 'off', reason }); return; }
      if (this.dictation) this.endDictation();
      // what the pet has heard so far goes on its way; from here on it does not listen
      const tail = this.segmenter.flush();
      if (tail) this.enqueue(tail);
      this.wasSpeaking = false;
      this.schedulePack();
      this.dictation = {
        socket,
        take: new Dictation(this.cfg.asr.segment, FRAME_MS, (pcm) => this.recognizer()?.transcribe(pcm) ?? Promise.resolve({ text: '', ms: 0, error: v.notRunning })),
      };
      // lines being read aloud stop, as for a held talk key: they would be recorded too
      this.server.sendPet({ t: 'talk-key', down: true });
      const { deviceId } = this.cfg.asr.mic;
      this.chat.send(socket, { t: 'dictation', state: 'on', device: this.devices.find((d) => d.id === deviceId)?.label ?? '' });
      return;
    }
    if (!mine) {
      // another page's recording took its place
      if (msg.cancel !== true) this.chat.send(socket, { t: 'dictation', state: 'done', text: '' });
      return;
    }
    this.endDictation();
    if (msg.cancel === true) return;
    const done = await mine.take.finish();
    this.chat.send(socket, { t: 'dictation', state: 'done', text: this.simplifies ? toSimplified(done.text) : done.text, ...(done.error ? { reason: v.failedLine(done.error) } : {}) });
  }

  private endDictation(): void {
    this.dictation = null;
    this.server.sendPet({ t: 'talk-key', down: this.talking });
  }

  /** Which of the days between two `starts` (ms, the last one ends the last day) the chat has something on, and whether it has anything before them. */
  private async chatDays(starts: number[]): Promise<{ has: boolean[]; earlier: boolean }> {
    const iso = (ms: number): string => new Date(ms).toISOString();
    const first = starts[0]!, end = starts.at(-1)!;
    const times = (await this.storedEvents({ fromTs: iso(first), toTs: iso(end - 1) })).filter(chatItem).map((e) => Date.parse(e.ts));
    const before = await this.storedEvents({ toTs: iso(first - 1), limit: 1 });
    return { has: starts.slice(0, -1).map((from, i) => times.some((ms) => ms >= from && ms < starts[i + 1]!)), earlier: before.length > 0 };
  }

  /** At least a page of this World's events after `cursor`, and the cursor the ones after them follow; null when they reach the newest. */
  private async eventsAfter(cursor: number): Promise<{ events: EventEnvelope[]; after: number | null }> {
    const latest = await this.latestCursor();
    const events: EventEnvelope[] = [];
    let to = cursor;
    while (to < latest && events.length < CHAT_PAGE_EVENTS) {
      const from = to + 1;
      to = Math.min(latest, to + CHAT_SPAN);
      events.push(...await this.storedEvents({ fromCursor: from, toCursor: to }));
    }
    return { events, after: to < latest ? to : null };
  }

  /** The first thing in the chat from `ms` on, with a page of history before it and one after. */
  private async chatAt(ms: number): Promise<Record<string, unknown>> {
    const shown = (events: readonly EventEnvelope[]): number | undefined => {
      const withdrawn = new Set(chatRefs(events).withdrawn);
      return events.find((e) => chatItem(e) && !withdrawn.has(e.cursor))?.cursor;
    };
    const fromTs = new Date(ms).toISOString();
    let target: number | undefined;
    for (const reach of CHAT_JUMP_MS) target ??= shown(await this.storedEvents({ fromTs, toTs: new Date(ms + reach).toISOString() }));
    target ??= shown(await this.storedEvents({ fromTs }));
    if (target === undefined) return { target: null };
    const before = await this.storedEvents({ limit: CHAT_PAGE_EVENTS, toCursor: target - 1 });
    const later = await this.eventsAfter(target - 1);
    const events = [...before, ...later.events];
    const more = before.length === CHAT_PAGE_EVENTS;
    const first = events[0]!.cursor;
    return { target, items: chatHistory(events), refs: refsBefore(events, first), more, before: more ? first : null, after: later.after };
  }

  /**
   * The chat items of the last CHAT_PAGE_EVENTS events of this World, or of those before `before`,
   * and the records among them about messages further back.
   */
  private async chatPage(before?: number): Promise<{ items: ReturnType<typeof chatHistory>; refs: ReturnType<typeof chatRefs>; more: boolean; before: number | null }> {
    const events = await this.storedEvents({ limit: CHAT_PAGE_EVENTS, ...(before !== undefined ? { toCursor: before - 1 } : {}) });
    const more = events.length === CHAT_PAGE_EVENTS;
    const first = events[0]?.cursor ?? 0;
    return { items: chatHistory(events), refs: refsBefore(events, first), more, before: more ? first : null };
  }

  /** The open question changed: pages let only the one still open be answered. */
  private setAsk(ask: PendingAsk | null): void {
    this.ask = ask;
    this.chat.broadcast({ t: 'ask', askId: ask?.id ?? null });
  }

  /* ---------- window ---------- */

  get petUrl(): string {
    return `${this.server.origin}/pet`;
  }

  openWindow(): void {
    if (!this.windowHost || !this.server.port) return;
    const managed = this.store.electron.executable();
    this.windowHost.start(resolveHostCommand(this.cfg.window.electronFile, managed), this.server.windowUrl);
  }

  /** The Electron the World's own windows run on, looked up at most every ELECTRON_LOOK_MS: the panel can install one while the World runs. */
  private electron(): string | null {
    if (Date.now() - this.electronSeen.at > ELECTRON_LOOK_MS) {
      const found = electronExecutable(this.cfg.window.electronFile, this.store.electron.executable());
      this.electronSeen = { at: Date.now(), file: 'file' in found ? found.file : null };
    }
    return this.electronSeen.file;
  }

  /* ---------- page protocol ---------- */

  private snapshot(): Record<string, unknown> {
    return {
      skin: this.cfg.skin,
      roam: this.quiet?.roam ?? this.cfg.roam,
      sound: this.quiet?.sound ?? this.cfg.sound,
      sounds: this.cfg.sounds,
      speech: speechFor(this.cfg.speech),
      theme: this.cfg.theme,
      rememberPosition: this.cfg.rememberPosition,
      // read by the page from `init` only
      startX: this.cfg.rememberPosition ? this.cfg.petX : null,
      startY: this.cfg.rememberPosition ? this.cfg.petY : null,
      hoverButtons: hoverButtonList(this.cfg.hoverButtons),
      cua: this.cuaButton(),
      doubleClickChat: this.cfg.doubleClickChat,
      scale: this.cfg.window.scale,
      // the dressing page puts another figure on at the size it last had
      figureScales: this.cfg.figureScales,
      bubbleSize: this.cfg.window.bubbleSize,
      fontSize: this.cfg.window.fontSize,
      bubbleSpeed: this.cfg.window.bubbleSpeed,
      sayBubbleHoldSec: this.cfg.window.sayBubbleHoldSec,
      glow: this.cfg.window.glow,
      frameRate: this.cfg.window.frameRate,
      lockFrameRate: this.cfg.window.lockFrameRate,
      motion: this.cfg.window.motion,
      fade: this.cfg.window.fade,
      fadeWhenFullscreen: this.cfg.window.fadeWhenFullscreen,
      fullscreenFade: this.cfg.window.fullscreenFade,
      hideWhenFullscreen: this.cfg.window.hideWhenFullscreen,
      passWhenFullscreen: this.cfg.window.passWhenFullscreen,
      watchPresence: this.companion?.presence.watching ?? false,
      overTaskbar: this.cfg.window.overTaskbar,
      hideFromCapture: this.cfg.window.hideFromCapture,
      clickThrough: this.clickThrough,
      // the dressing page leaves a figure to the desktop while it is there (web/dress.js)
      onDesktop: this.onDesktop,
      language: this.appLanguage,
      user: this.userName,
      mic: this.micOpen(),
      voice: this.voiceBrief(),
      micDevice: this.cfg.asr.mic.deviceId,
      status: this.status.status,
      statusBubble: this.cfg.statusBubble,
      saidBubbles: this.cfg.saidBubbles,
      saidBubbleHoldSec: this.cfg.saidBubbleHoldSec,
      bot: this.botInfo(),
    };
  }

  /** The computer use button: it switches computer use off, and on once the risks were confirmed, else through the settings window's switch. */
  private cuaButton(): { on: boolean; confirmed: boolean; canOpen: boolean } {
    const runs = this.cua.unsupported() === null;
    return { on: this.cuaOn, confirmed: runs && this.cfg.cua.risksConfirmed === true, canOpen: runs && !!this.controls?.openCuaSettings };
  }

  private botName(): string {
    return this.opts.botName?.() ?? '';
  }

  private botInfo(): Record<string, unknown> {
    const c = this.controls;
    const pause = !!(c?.isPaused && c.setPaused);
    const label = typeof c?.quitLabel === 'function' ? c.quitLabel() : c?.quitLabel;
    const quitLabel = c?.quit ? label || this.ui.menu.quit : '';
    return {
      name: this.botName(),
      controls: !!c,
      buttons: { pause, settings: !!c?.openSettings, dress: !!c?.openDress, worlds: !!c?.openWorlds, quit: !!c?.quit, chat: !!c?.openChat },
      // the typing box warns, as the chat page does, that the model gets only the count of pasted images
      imagesSeen: this.host?.modelFacts.accepts('image/jpeg') ?? false,
      textMax: { box: BOX_TEXT_MAX, chat: CHAT_TEXT_MAX },
      paused: pause && c?.isPaused ? c.isPaused() : null,
      quitLabel,
      quitPrompt: quitLabel ? this.ui.menu.quitPrompt(quitLabel) : '',
    };
  }

  private prefsSignature(): string {
    const s = this.snapshot();
    delete s.status;
    // a talk key that opens the microphone sends each change by itself (setMicHeld): the signature keeps only that it does
    if (this.micOnPress()) s.mic = 'press';
    return JSON.stringify(s);
  }

  /** Config is a live object edited by the console; changes reach the pages within PREFS_SYNC_MS. */
  private syncPrefs(): void {
    this.followFigure();
    this.segmenter.configure(this.segmentConfig());
    if (!this.holdPreRollEnabled()) this.holdPreRoll.length = 0;
    if (this.captureEnabled && !this.cfg.asr.enabled) this.discardSpeech();
    this.captureEnabled = this.cfg.asr.enabled;
    if (this.cfg.asr.enabled && this.audioBatch && !this.micWanted()) {
      const tail = this.segmenter.flush();
      if (tail) this.enqueue(tail);
      this.committing = true;
      this.schedulePack();
    }
    const wanted = this.recognitionWanted();
    const turnedOn = wanted && !this.voiceEnabled;
    this.voiceEnabled = wanted;
    if (!wanted && this.runningEngine) void this.stopVoiceBackend();
    else if (turnedOn || (wanted && this.runningEngine && this.runningEngine !== this.engine())) void this.startVoiceBackend();
    // the system recognizer serves one language; a new one needs a new helper
    else if (wanted && this.runningEngine === 'system' && this.system?.languageChanged) void this.startVoiceBackend();
    // the transcription service starts again for a new address or model, a failed one included; `setApi` starts it for a new API Key
    else if (wanted && this.runningEngine === 'api' && this.api?.configChanged) void this.startVoiceBackend();
    // FunASR and Whisper load the model for one language and thread count
    else if (wanted && this.runningEngine && this.runningEngine !== 'system' && this.runningEngine !== 'api' && this.sherpa(this.runningEngine)?.configChanged) void this.startVoiceBackend();
    // computer use switched off ends the engine process; the next call after it is switched on starts another
    if (this.cuaSeen && !this.cfg.cua.enabled) void this.cua.switchedOff();
    this.cuaSeen = this.cfg.cua.enabled;
    void this.syncHotkey();
    void this.syncTypeKey();
    void this.syncThroughPauseKey();
    // the person changed what a quiet holds back: theirs wins
    if (this.quiet && (this.cfg.sound !== this.quiet.base.sound || this.cfg.roam !== this.quiet.base.roam)) this.endQuiet();
    this.server.syncOverlay();
    this.companion?.sync();
    const paused = this.controls?.isPaused?.() ?? false;
    if (paused !== this.pausedShown) { this.pausedShown = paused; this.chat.broadcast({ t: 'paused', paused }); }
    const bot = this.botName();
    if (bot !== this.botShown) { this.botShown = bot; this.chat.broadcast({ t: 'bot', bot }); }
    const key = this.prefsSignature();
    if (key === this.prefsKey) return;
    this.prefsKey = key;
    this.server.broadcast({ t: 'prefs', ...this.snapshot() });
  }

  private recognitionWanted(): boolean {
    return this.cfg.asr.enabled && this.cfg.asr.serviceEnabled !== false;
  }

  private audioOnly(): boolean {
    return this.recordingGoes() && !this.cfg.asr.recording.transcript;
  }

  private micWanted(): boolean {
    return this.cfg.asr.enabled && (this.audioOnly() || (this.recognitionWanted() && this.backendState()?.phase === 'running'));
  }

  /** Hold mode with `asr.mic.openOnPress`: the microphone is open only around a held talk key. */
  private micOnPress(): boolean {
    return this.cfg.asr.mic.mode === 'hold' && this.cfg.asr.mic.openOnPress;
  }

  /** The pet page keeps the microphone open: whenever voice input can hear, or only around a held talk key (`micOnPress`). */
  private micOpen(): boolean {
    return this.micWanted() && (!this.micOnPress() || this.micHeld);
  }

  private setMicHeld(on: boolean): void {
    if (this.micReleaseTimer) clearTimeout(this.micReleaseTimer);
    this.micReleaseTimer = null;
    if (this.micHeld === on) return;
    this.micHeld = on;
    this.server.sendPet({ t: 'prefs', mic: this.micOpen() });
  }

  private releaseMicSoon(): void {
    if (!this.micHeld || this.micReleaseTimer) return;
    this.micReleaseTimer = setTimeout(() => this.setMicHeld(false), MIC_RELEASE_MS);
  }

  /** What the pet's microphone button shows: switched on, able to hear, and why not. */
  private voiceBrief(): Record<string, unknown> {
    const b = this.backendState();
    const ready = this.micWanted();
    return {
      enabled: this.cfg.asr.enabled,
      ready,
      detail: ready ? null : this.cfg.asr.serviceEnabled === false ? this.ui.voice.serviceStopped : b?.phase === 'starting' ? this.ui.voice.starting : b?.detail ?? this.ui.voice.notRunning,
      hint: this.talkHint(),
      mode: this.cfg.asr.mic.mode,
      key: hotkeyBadge(this.cfg.asr.mic.hotkey),
    };
  }

  /** Puts on `raw`; with `scale` (a saved look's) at that size, else at the size the figure last had (`followFigure`). */
  private saveSkin(raw: unknown, scale?: unknown): void {
    if (!raw || typeof raw !== 'object') return;
    // a size set elsewhere since the last sync (the settings window) belongs to the figure on screen, not to this one
    this.followFigure();
    const skin = raw as PetSkin;
    const size = scaleOf(scale);
    this.opts.persist(size === null ? { skin } : { skin, window: { scale: size } });
    this.followFigure(size !== null);
    this.syncPrefs();
  }

  /**
   * Each figure keeps its own size: when the figure on screen changes, the one replaced keeps the size it had in
   * `figureScales`, and the new one takes its own back from there, unless the size changed along with it or was
   * `given` with it (a saved look's, or `pet_set`'s, the size on screen included).
   */
  private followFigure(given = false): void {
    const figure = this.cfg.skin.figure ?? COO, scale = this.cfg.window.scale;
    const was = this.sized;
    if (figure === was.figure) { was.scale = scale; return; }
    const own = !given && scale === was.scale ? scaleOf(this.cfg.figureScales[figure]) : null;
    this.opts.persist({ figureScales: { [was.figure]: was.scale }, ...(own !== null && own !== scale ? { window: { scale: own } } : {}) });
    this.sized = { figure, scale: own ?? scale };
  }

  /** Keeps the entries that have an id, a name and a skin; names are trimmed to MAX_LOOK_NAME (an empty one becomes the id), the list to MAX_SAVED_LOOKS. */
  private saveLooks(raw: unknown): void {
    if (!Array.isArray(raw)) return;
    const seen = new Set<string>();
    const looks: SavedLook[] = [];
    for (const l of raw) {
      if (!l || typeof l !== 'object') continue;
      const { id, name, skin, scale } = l as Record<string, unknown>;
      if (typeof id !== 'string' || !id || seen.has(id) || typeof name !== 'string' || !skin || typeof skin !== 'object') continue;
      seen.add(id);
      const size = scaleOf(scale);
      looks.push({ id, name: name.trim().slice(0, MAX_LOOK_NAME) || id, skin: skin as PetSkin, ...(size === null ? {} : { scale: size }) });
      if (looks.length === MAX_SAVED_LOOKS) break;
    }
    this.opts.persist({ looks });
  }

  /** Click-through lasts for the run and is not saved; the page enforces it and `onClickThroughChange` hears each change. */
  setClickThrough(on: boolean): void {
    const changed = on !== this.clickThrough;
    this.clickThrough = on;
    this.server.sendPet({ t: 'prefs', clickThrough: on });
    if (changed) this.opts.onClickThroughChange?.(on);
  }

  private savePrefs(prefs: Record<string, unknown>): void {
    const patch: DeepPartial<DesktopPetConfigSection> = {};
    if (prefs.roam === 'free' || prefs.roam === 'calm' || prefs.roam === 'off') patch.roam = prefs.roam as RoamMode;
    if (typeof prefs.sound === 'boolean') patch.sound = prefs.sound;
    // the menu's sound or roam button during a quiet: the person's choice, kept, and the quiet is over
    if (this.quiet && (patch.roam !== undefined || patch.sound !== undefined)) this.endQuiet();
    if (prefs.theme === 'dark' || prefs.theme === 'light') patch.theme = prefs.theme as PetTheme;
    const scale = scaleOf(prefs.scale), fade = fadeOf(prefs.fade), fullscreenFade = fadeOf(prefs.fullscreenFade);
    if (scale !== null || fade !== null || fullscreenFade !== null) {
      patch.window = { ...(scale !== null ? { scale } : {}), ...(fade !== null ? { fade } : {}), ...(fullscreenFade !== null ? { fullscreenFade } : {}) };
    }
    if (prefs.cua === false) patch.cua = { enabled: false };
    // a page turns it on only after the person confirmed the risks in the settings window
    else if (prefs.cua === true && this.cfg.cua.risksConfirmed && this.cua.unsupported() === null) patch.cua = { enabled: true };
    if (typeof prefs.mic === 'boolean') patch.asr = { enabled: prefs.mic };
    if (Array.isArray(prefs.hoverButtons)) {
      const ids = prefs.hoverButtons.filter((id): id is string => typeof id === 'string' && (PET_ACTIONS as readonly string[]).includes(id));
      patch.hoverButtons = hoverButtonList(ids.slice(0, MAX_HOVER_BUTTONS).join(',')).join(',');
    }
    const mic = prefs.micSettings as Record<string, unknown> | undefined;
    if (mic && typeof mic === 'object') {
      const m: { mode?: MicMode; hotkey?: string; deviceId?: string; openOnPress?: boolean } = {};
      if (mic.mode === 'hold' || mic.mode === 'toggle' || mic.mode === 'always') m.mode = mic.mode;
      if (typeof mic.hotkey === 'string' && parseHotkey(mic.hotkey)) m.hotkey = mic.hotkey;
      if (typeof mic.deviceId === 'string') m.deviceId = mic.deviceId;
      if (typeof mic.openOnPress === 'boolean') m.openOnPress = mic.openOnPress;
      patch.asr = { ...patch.asr, mic: m };
    }
    if (Object.keys(patch).length) this.opts.persist(patch);
    if (typeof prefs.clickThrough === 'boolean') this.setClickThrough(prefs.clickThrough);
    if (typeof prefs.mic === 'boolean' && prefs.mic && this.recognitionWanted()) void this.startVoiceBackend();
    this.syncPrefs();
  }

  /**
   * Called only from `stop`, so config.json changes at most once a run: with `rememberPosition` on it
   * stores the last reported position, with it off it clears a stored one. A failed write leaves
   * the stored position as it was.
   */
  private savePosition(): void {
    const x = this.cfg.rememberPosition ? this.standX ?? this.cfg.petX : null;
    // a report without y comes from a body on the floor, which clears a saved height
    const y = !this.cfg.rememberPosition ? null : this.standX === null ? this.cfg.petY : this.standY;
    if (x === this.cfg.petX && y === this.cfg.petY) return;
    try {
      this.opts.persist({ petX: x, ...(y !== this.cfg.petY ? { petY: y } : {}) });
    } catch (err) {
      this.log?.warn(`桌宠位置没有保存:${(err as Error).message}`);
    }
  }

  /** The system's timezone as the pet page reads it now. */
  private followZone(zone: string): void {
    if (zone === this.zone) return;
    try { new Intl.DateTimeFormat('en', { timeZone: zone }); } catch { return; }
    this.zone = zone;
    this.companion?.notices?.rezone();
  }

  private onPage(msg: PageMessage): void {
    switch (msg.t) {
      case 'figure': return this.onFigure(msg);
      case 'hello': {
        const s = msg.screen as { w?: unknown; h?: unknown } | undefined;
        if (s && typeof s.w === 'number' && typeof s.h === 'number') this.screen = { w: s.w, h: s.h };
        if (typeof msg.timezone === 'string') this.followZone(msg.timezone);
        return;
      }
      case 'arrived':
      case 'interrupted': {
        const w = this.walks.get(String(msg.walkId));
        if (!w) return;
        this.walks.delete(String(msg.walkId));
        clearTimeout(w.timer);
        const t = this.t;
        const at = (typeof msg.x === 'number' ? pct(msg.x) : '?') + (typeof msg.y === 'number' ? t.downAt(pct(msg.y)) : '');
        // what stopped a figure's own move is its body's word, kept short
        const by = String(msg.by).slice(0, 40);
        const name = w.target;
        w.resolve(msg.t === 'arrived' ? (name === undefined ? t.walkArrived(at) : t.moveArrived(name, at))
          : w.stopping ? (name === undefined ? t.walkStopped(at) : t.moveStopped(name, at))
          : msg.by === 'drag' ? (name === undefined ? t.walkGrabbed(at, this.userName) : t.moveGrabbed(name, at, this.userName))
          : name === undefined ? t.walkReplaced(at, by) : t.moveFailed(name, at, by));
        return;
      }
      case 'answer': return this.onAnswer(msg, 'pet');
      case 'portrait': {
        const png = typeof msg.png === 'string' ? Buffer.from(msg.png, 'base64') : null;
        const sized = [msg.width, msg.height].every((n) => typeof n === 'number' && n > 0);
        this.portraits.get(String(msg.id))?.(png?.length && sized ? { png, width: msg.width as number, height: msg.height as number }
          : PAGE_NO_PORTRAIT.includes(String(msg.failed)) ? msg.failed as NoPortrait : 'capture');
        return;
      }
      case 'visibility': this.petHidden = msg.hidden === true; this.tellDesktop(); return;
      case 'presence': {
        if (typeof msg.idleSec === 'number' && msg.idleSec >= 0) this.companion?.presence.report({ locked: msg.locked === true, idleSec: msg.idleSec });
        return;
      }
      case 'text': {
        const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, BOX_TEXT_MAX) : '';
        const images = parseChatImages(msg.images, this.userName, petText(this.appLanguage).chat, this.t);
        if (!images.ok) { this.log?.warn(`打字框发来的图片没有收下:${images.reason}`); return; }
        if (!text && images.blobs.length === 0) return;
        void this.push('desktop-pet.message', 'desktop-pet.text', this.t.typed(this.userName, text), 'preempt',
          { meta: { via: 'bubble', text }, ...(images.blobs.length ? { blobs: images.blobs } : {}) });
        return;
      }
      case 'expand': {
        const text = typeof msg.text === 'string' ? msg.text.slice(0, CHAT_TEXT_MAX) : '';
        const images = draftImages(msg.images);
        this.draft = { text, images };
        if (this.chat.size) { this.chat.broadcast({ t: 'draft', text, images }); this.draft = null; }
        this.controls?.openChat?.();
        return;
      }
      case 'touch': return this.onTouch(msg);
      case 'mic': {
        this.micState = { state: String(msg.state), detail: typeof msg.detail === 'string' ? msg.detail : null };
        // a closed microphone sends no more frames: the meter drops to silence
        if (this.micState.state !== 'on') {
          this.holdPreRoll.length = 0;
          this.level = -100;
          this.voiceFrame({ type: 'level', level: this.level, speaking: false, open: this.gateOpen() });
        }
        return;
      }
      case 'prefs': return this.savePrefs(msg);
      case 'position': {
        if (typeof msg.x !== 'number' || !Number.isFinite(msg.x)) return;
        this.standX = Math.min(1, Math.max(0, msg.x));
        this.standY = typeof msg.y === 'number' && Number.isFinite(msg.y) ? Math.min(1, Math.max(0, msg.y)) : null;
        return;
      }
      case 'devices': {
        const list = Array.isArray(msg.list) ? msg.list : [];
        this.devices = list
          .filter((d): d is { id: string; label: string } => !!d && typeof (d as { id?: unknown }).id === 'string')
          .map((d) => ({ id: d.id, label: typeof d.label === 'string' ? d.label : '' }));
        return;
      }
      case 'confirm-shown': {
        const id = String(msg.id), c = this.confirms.get(id);
        if (!c || c.shown) return;
        c.shown = true;
        clearTimeout(c.timer);
        c.timer = this.confirmTimer(id, CONFIRM_TIMEOUT_MS);
        return;
      }
      case 'confirmed': {
        const c = this.confirms.get(String(msg.id));
        if (!c) return;
        this.confirms.delete(String(msg.id));
        clearTimeout(c.timer);
        c.resolve(msg.index === 0 ? 'yes' : msg.index === c.choices - 1 ? 'no' : msg.index === 1 ? 'always' : 'dismissed');
        return;
      }
      case 'control': return this.onControl(String(msg.action));
      case 'dialog': {
        const settle = this.dialogs.get(String(msg.id));
        if (!settle) return;
        this.dialogs.delete(String(msg.id));
        settle(typeof msg.index === 'number' ? { index: msg.index }
          : Array.isArray(msg.picked) ? { picked: [...new Set(msg.picked.filter((i): i is number => Number.isInteger(i) && i >= 0))].sort((a, b) => a - b) }
          : typeof msg.text === 'string' ? { text: msg.text.slice(0, 2000) }
          : msg.alt ? { alt: true } : msg.closed ? { closed: true } : typeof msg.goto === 'number' ? { goto: msg.goto } : msg.move === 1 || msg.move === -1 ? { move: msg.move } : { done: true });
        return;
      }
      case 'commit': return this.commitSpeech();
      case 'cancel': return this.cancelSpeech();
      case 'skipped': {
        // the person ended a line early: the lines after it start now rather than when it was estimated to end
        const i = this.sayEnds.findIndex((l) => l.id === String(msg.id));
        if (i < 0) return;
        const shift = Date.now() - this.sayEnds[i]!.at;
        this.sayEnds = this.sayEnds.slice(i + 1).map((l) => ({ ...l, at: l.at + shift }));
        return;
      }
    }
  }

  private onControl(action: string): void {
    const c = this.controls;
    if (!c) return;
    if (action === 'pause' || action === 'resume') c.setPaused?.(action === 'pause');
    else if (action === 'settings') c.openSettings?.();
    else if (action === 'dress') c.openDress?.();
    else if (action === 'worlds') c.openWorlds?.();
    else if (action === 'cua' && this.cuaCanOpen) c.openCuaSettings?.();
    else if (action === 'quit') c.quit?.();
    this.syncPrefs();
  }

  /** Ends the wait with 'timeout' after `ms`, and takes the confirmation off the page, queued or shown. */
  private confirmTimer(id: string, ms: number): NodeJS.Timeout {
    return setTimeout(() => {
      const c = this.confirms.get(id);
      this.confirms.delete(id);
      this.server.sendPet({ t: 'ask-close', id });
      c?.resolve('timeout');
    }, ms);
  }

  /**
   * Asks the person in a bubble with two choices, the first one meaning yes, or three, the middle one
   * meaning yes and from now on. Answers never reach the bot as events; the caller gets them. A hidden
   * pet's bubble cannot be seen, so the caller gets 'unavailable' at once, as with no pet page. The answer
   * is awaited CONFIRM_TIMEOUT_MS from when the page shows the bubble, which may queue it behind lines.
   */
  confirm(question: string, choices: [yes: string, no: string] | [yes: string, always: string, no: string]): Promise<ConfirmResult> {
    const id = nextId('k');
    if (this.petHidden || !this.server.sendPet({ t: 'confirm', id, question, options: choices })) return Promise.resolve('unavailable');
    return new Promise((resolve) => {
      this.confirms.set(id, { resolve, timer: this.confirmTimer(id, CONFIRM_UNSHOWN_MS), choices: choices.length, shown: false });
    });
  }

  /**
   * Shows one step of a conversation in the bubble; see `PetDialog`. Nothing reaches the bot: the
   * caller gets the answer. Steps wait for as long as the person takes; a step with nothing to
   * answer ends once its line has been read.
   */
  dialog(d: PetDialog): PetDialogHandle {
    const id = nextId('d');
    const vocab = this.vocab();
    const { actions } = parseActions(d.actions ?? [], vocab);
    // a card's words go through the same vocabulary as the line's
    const input = d.input?.kind === 'choices'
      ? { ...d.input, options: d.input.options.map((o) => (o.actions ? { ...o, actions: parseActions(o.actions, vocab).actions } : o)) }
      : d.input;
    let settle: (a: PetDialogAnswer) => void = () => {};
    const answer = new Promise<PetDialogAnswer>((resolve) => { settle = resolve; });
    if (!this.server.sendPet({ t: 'dialog', id, ...d, input, actions })) settle({ unavailable: true });
    // a pick is answered with indices of its own cards
    else this.dialogs.set(id, input?.kind === 'pick' ? (a) => settle('picked' in a ? { picked: a.picked.filter((i) => i < input.options.length) } : a) : settle);
    // a page that never reports back (a tab put to sleep) does not hold a line with nothing to answer forever
    if (!d.input && this.dialogs.has(id)) {
      const timer = setTimeout(() => this.dialogs.get(id)?.({ done: true }), 5000 + d.text.length / DIALOG_CPS * 1000);
      void answer.finally(() => { clearTimeout(timer); this.dialogs.delete(id); });
    }
    return {
      answer,
      update: (patch) => { if (this.dialogs.has(id)) this.server.sendPet({ t: 'dialog-update', id, ...patch }); },
      close: () => {
        const s = this.dialogs.get(id);
        this.dialogs.delete(id);
        this.server.sendPet({ t: 'dialog-close', id });
        s?.({ done: true });
      },
    };
  }

  /** Dresses the body in `patch` over the skin as it is, and saves it, as a pick on the dressing page does. */
  dress(patch: Partial<PetSkin>): void {
    this.saveSkin({ ...this.cfg.skin, ...patch });
  }

  /** The pet window is connected and shown. */
  private get onDesktop(): boolean {
    return this.server.petInWindow && !this.petHidden;
  }

  /** Tells `onDesktopChange` when the pet window's place on the desktop changed since it was last told. */
  private tellDesktop(): void {
    const on = this.onDesktop;
    if (on === this.desktopTold) return;
    this.desktopTold = on;
    this.opts.onDesktopChange?.(on);
    if (on) void this.tellHoliday();
  }

  /** Tells the bot of today's holiday once that day; a reconnect or a restart finds the event already stored. */
  private async tellHoliday(): Promise<void> {
    const host = this.host;
    if (!host) return;
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: this.zone }).format(new Date());
    const id = (Object.keys(HOLIDAYS) as Array<keyof typeof HOLIDAYS>).find((h) => today.endsWith(HOLIDAYS[h]));
    if (!id) return;
    const senderKey = `${HOLIDAY_TYPE}.${id}`;
    // today's event is less than a day old: the bound keeps the lookup off the older history
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const told = await this.storedEvents({ senderKey, fromTs: since, limit: 1 }).catch(() => null);
    // not read: asked again at the next look
    if (!told || told.length || this.holidayTold === senderKey + today) return;
    this.holidayTold = senderKey + today;
    void this.push(HOLIDAY_TYPE, senderKey, this.t.holiday[id], 'debounce');
  }

  private onPageGone(): void {
    this.companion?.presence.gone();
    this.log?.info('桌宠页面断开');
    this.holdPreRoll.length = 0;
    this.endFigureWaits();
    this.tellDesktop();
    for (const [id, d] of this.dialogs) { d({ unavailable: true }); this.dialogs.delete(id); }
    for (const [id, w] of this.walks) { clearTimeout(w.timer); w.resolve(this.t.walkWindowGone); this.walks.delete(id); }
    for (const done of [...this.portraits.values()]) done('gone');
    for (const [id, c] of this.confirms) { clearTimeout(c.timer); c.resolve('unavailable'); this.confirms.delete(id); }
    this.segmenter.flush();
    if (this.wasSpeaking) this.wasSpeaking = false;
  }

  /** An answer from the pet's bubble or the chat page; an answer from the page closes the bubble. */
  private onAnswer(msg: Record<string, unknown>, from: 'pet' | 'chat'): void {
    const ask = this.ask;
    if (!ask || ask.id !== msg.askId) return;
    const t = this.t;
    if (msg.dismissed) {
      this.setAsk(null);
      void this.push('desktop-pet.answer', 'desktop-pet.answer', t.answerClosed(this.userName, ask.question), 'debounce', { meta: { askId: ask.id, dismissed: true } });
      return;
    }
    const index = typeof msg.index === 'number' && ask.options[msg.index] !== undefined ? msg.index : null;
    const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, ANSWER_TEXT_MAX) : '';
    if (index === null && !text) return;
    this.setAsk(null);
    if (from === 'chat') this.server.sendPet({ t: 'ask-close', id: ask.id });
    const line = index !== null
      ? t.answerPicked(this.userName, ask.question, index + 1, ask.options[index]!)
      : t.answerWrote(this.userName, ask.question, text);
    void this.push('desktop-pet.answer', 'desktop-pet.answer', line, 'flush',
      { meta: { askId: ask.id, ...(index !== null ? { index } : { text }) } });
  }

  private onTouch(msg: PageMessage): void {
    if (!this.cfg.touch.enabled) return;
    const kind = String(msg.kind);
    if (kind === 'grab') return;
    // the part a poke landed on, when the pack's manifest lists it
    const part = kind === 'poke' && this.currentPack()?.manifest.parts.some((p) => p.id === msg.part) ? String(msg.part) : undefined;
    if (kind === 'crash' && this.touch && (this.touch.kind === 'throw' || this.touch.kind === 'drop')) {
      this.touch.crashed = true;
      return;
    }
    if (this.touch && this.touch.kind === kind && this.touch.part === part && kind !== 'throw' && kind !== 'drop') {
      this.touch.count++;
      this.touch.woke ||= msg.woke === true;
      clearTimeout(this.touch.timer);
      this.touch.timer = setTimeout(() => this.flushTouch(), TOUCH_MERGE_MS);
      return;
    }
    if (this.touch) this.flushTouch();
    this.touch = {
      kind, part, count: 1, woke: msg.woke === true, asleep: msg.asleep === true, crashed: false,
      x: typeof msg.x === 'number' ? msg.x : null, y: typeof msg.y === 'number' ? msg.y : null,
      timer: setTimeout(() => this.flushTouch(), TOUCH_MERGE_MS),
    };
  }

  private flushTouch(): void {
    const t = this.touch;
    this.touch = null;
    if (!t) return;
    clearTimeout(t.timer);
    const u = this.userName;
    const m = this.t;
    let text: string;
    switch (t.kind) {
      case 'poke': text = t.woke ? m.pokedAwake(u) : m.poked(u, t.count); break;
      case 'pet': text = t.asleep ? m.pettedAsleep(u) : m.petted(u, t.count); break;
      case 'throw': text = m.thrown(u, t.crashed); break;
      case 'drop': text = m.dropped(u, t.x !== null && this.screen ? pct(t.x / this.screen.w) + (t.y !== null ? m.downAt(pct(t.y / this.screen.h)) : '') : null, t.crashed); break;
      case 'crash': text = m.crashed; break;
      default: return;
    }
    const wakes = !this.touchWoke && touchWakes(this.cfg.touch, t.kind);
    if (wakes) this.touchWoke = true;
    const part = t.part && this.currentPack()?.manifest.parts.find((p) => p.id === t.part);
    void this.push('desktop-pet.touch', 'desktop-pet.touch', m.touch(text, part ? modelName(part.name, part.id, this.language) : undefined), wakes ? 'debounce' : 'piggyback',
      { meta: { touch: { kind: t.kind, ...(t.part && { part: t.part }), count: t.count, woke: t.woke, crashed: t.crashed } } });
  }

  /**
   * The person's local time an event happened, before its text: `[HH:MM] `, and `[MM-DD <weekday> HH:MM] ` for the
   * first event of a run and the first on a new date, so the bot knows the date without a clock in its prefix.
   * The weekday is short, in the model-text language (周日, Sun). A stamp in another UTC offset than the
   * one before it (the timezone changed, or summer time began or ended), this run's or the last stored
   * event's, is a full one ending in the offset: `[12-31 周四 09:00 UTC-5] `.
   */
  private stamp(now = new Date()): string {
    const parts = Object.fromEntries(new Intl.DateTimeFormat(this.t.dateLocale, { timeZone: this.zone, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' })
      .formatToParts(now).map((p) => [p.type, p.value]));
    const day = `${parts.year}-${parts.month}-${parts.day}`;
    const time = shortTime(this.zone, now);
    const offset = zoneOffset(this.zone, now);
    const moved = this.stampOffset !== null && offset !== this.stampOffset;
    this.stampOffset = offset;
    if (day === this.stampDay && !moved) return `[${time}] `;
    this.stampDay = day;
    return `[${parts.month}-${parts.day} ${parts.weekday} ${time}${moved ? ` ${offsetName(offset)}` : ''}] `;
  }

  /**
   * Delivers an event to the bot. `meta` carries what the chat page shows of it, and the person's UTC offset for
   * the bot's own line on when a batch came; the person's
   * messages stay pending on the page until Core reports them delivered.
   */
  private async push(
    type: string, senderKey: string, text: string, trigger: TriggerMode,
    extra: { meta?: Record<string, unknown>; blobs?: BlobInput[] } = {},
  ): Promise<EventEnvelope | null> {
    const host = this.host;
    if (!host) return null;
    this.companion?.onEvent(type);
    try {
      const e = await host.pushEvent({ type, source: this.id, senderKey, ts: nowIso(this.zone), text: this.stamp() + text, ...extra, meta: { ...extra.meta, utcOffset: zoneOffset(this.zone, new Date()) } }, { trigger });
      const item = chatItem(e);
      if (!item) return e;
      const pending = item.kind === 'user' && e.contextDelivery === 'deliver';
      if (pending) this.pendingChat.add(e.cursor);
      this.chat.broadcast({ t: 'item', item, ...(pending ? { pending: true } : {}) });
      return e;
    } catch (err) {
      this.log?.warn(`事件没能送出:${(err as Error).message}`);
      return null;
    }
  }

  /** Stores what the pet said or did for the chat page; never delivered to the bot. Resolves to its event. */
  private async record(meta: Record<string, unknown>, text: string, blobs: BlobInput[] = []): Promise<EventEnvelope | null> {
    const host = this.host;
    if (!host) return null;
    try {
      const e = await host.pushEvent({ type: SELF_TYPE, source: this.id, senderKey: SELF_TYPE, ts: nowIso(this.zone), text, meta, ...(blobs.length ? { blobs } : {}) }, { deliver: false });
      const item = chatItem(e);
      if (item) this.chat.broadcast({ t: 'item', item });
      return e;
    } catch (err) {
      this.log?.warn(`对话记录没能保存:${(err as Error).message}`);
      return null;
    }
  }

  /* ---------- voice ---------- */

  /** The model files of a sherpa-onnx engine, or why they are not there. */
  private sherpaModel(engine: SherpaEngine): { paths: Record<string, string> } | { missing: string } {
    const slot = this.store[engine];
    if (slot.state().phase !== 'ready') return { missing: this.ui.voice.modelMissing(Math.round(slot.bytes / 1048576)) };
    return { paths: slot.paths() };
  }

  /** The engine in force (`asrEngineFor`). */
  engine(): AsrEngine {
    return asrEngineFor(this.cfg.asr.engine, this.appLanguage, systemRecognizerSupported());
  }

  /** The sherpa-onnx engine whose model voice input downloads: the one in force, else the app language's. */
  private modelEngine(): SherpaEngine {
    const engine = this.engine();
    return engine === 'system' || engine === 'api' ? asrEngineFor('', this.appLanguage, false) as SherpaEngine : engine;
  }

  private sherpa(engine: SherpaEngine): SherpaAsr | null {
    return engine === 'whisper' ? this.whisper : this.funasr;
  }

  private recognizer(engine = this.engine()): SherpaAsr | SystemRecognizer | TranscriptionApi | null {
    return engine === 'system' ? this.system : engine === 'api' ? this.api : this.sherpa(engine);
  }

  /** The recognition language: the set one, else the app language's ISO 639-1 code; FunASR and Whisper read a code they do not take as `auto`. */
  private asrLanguage(): string {
    return this.cfg.asr.language || this.appLanguage.split('-')[0]!;
  }

  private backendState(): BackendState | null {
    return this.recognizer()?.state() ?? null;
  }

  /** Starts the engine in force and stops the one that ran before. Each recognizer shares one start between concurrent calls. */
  async startVoiceBackend(): Promise<BackendState | null> {
    const generation = this.voiceGeneration;
    await this.voiceStopping;
    if (generation !== this.voiceGeneration || !this.recognitionWanted()) return this.backendState();
    const engine = this.engine();
    const recognizer = this.recognizer(engine);
    if (!recognizer) return null;
    if (this.runningEngine !== engine) {
      if (this.runningEngine) await this.recognizer(this.runningEngine)?.stop();
      if (generation !== this.voiceGeneration || !this.recognitionWanted() || engine !== this.engine()) return this.backendState();
      this.runningEngine = engine;
    }
    await recognizer.start();
    if (generation === this.voiceGeneration) this.syncPrefs();
    return this.backendState();
  }

  private stopVoiceBackend(): Promise<void> {
    this.voiceGeneration++;
    this.holdPreRoll.length = 0;
    if (this.voiceStopping) return this.voiceStopping;
    const engine = this.runningEngine;
    this.runningEngine = null;
    const stopped = ((engine ? this.recognizer(engine)?.stop() : undefined) ?? Promise.resolve()).finally(() => {
      this.voiceStopping = null;
      this.syncPrefs();
    });
    this.voiceStopping = stopped;
    return stopped;
  }

  /* ---------- talk key ---------- */

  /** Audio reaches the segmenter only while this is true. */
  private gateOpen(): boolean {
    return this.cfg.asr.mic.mode === 'always' || this.talking;
  }

  private holdPreRollEnabled(): boolean {
    const { mode, hotkey, openOnPress } = this.cfg.asr.mic;
    return this.micWanted() && mode === 'hold' && !openOnPress && this.typeKeyShares(hotkey);
  }

  /**
   * While the talk key is held everything counts as speech: the segmenter never waits for a
   * loud onset or cuts at a pause, and releasing the key ends the utterance.
   */
  private segmentConfig(): SegmentConfig {
    const seg = this.cfg.asr.segment;
    return this.cfg.asr.mic.mode === 'hold' ? { ...seg, thresholdDb: -Infinity, minSpeechMs: 0 } : seg;
  }

  /**
   * Starts, restarts or stops the key watcher to match the configured mode and key. Hold to talk
   * waits out a tap only while the typing key is the same key, so that key's double tap only types.
   */
  private async syncHotkey(): Promise<void> {
    const { mode, hotkey } = this.cfg.asr.mic;
    const trigger: HotkeyTrigger = mode === 'hold' && this.typeKeyShares(hotkey) ? 'hold' : 'press';
    const key = mode === 'always' || !this.host ? '' : `${mode}:${hotkey}:${trigger}`;
    if (key === this.hotkeyKey) { this.tellHotkeyProblem(); return; }
    this.hotkeyKey = key;
    this.keyWatcher?.stop();
    this.keyWatcher = null;
    this.hotkeyProblem = null;
    this.setTalking(false);
    if (!key) return;
    const parsed = parseHotkey(hotkey);
    const watch = this.opts.watchHotkey ?? watchHotkey;
    const watcher = parsed ? await watch(parsed, (down) => this.onTalkKey(down), HOTKEY_POLL_MS, () => this.onTalkTap(), this.ui.hotkey, trigger,
      () => { this.holdPreRoll.length = 0; }) : this.ui.voice.badKey(hotkey);
    if (key !== this.hotkeyKey) { if (typeof watcher !== 'string') watcher.stop(); return; }
    if (typeof watcher === 'string') {
      this.hotkeyProblem = watcher;
      this.log?.warn(`说话键不可用,暂不识别说话:${watcher}`);
      this.tellHotkeyProblem();
    } else this.keyWatcher = watcher;
  }

  /** A key that cannot be read shows nothing when pressed, so the bot is told why: each problem once a run, while voice input is on. */
  private tellHotkeyProblem(): void {
    const problem = this.hotkeyProblem;
    if (!problem || problem === this.hotkeyProblemTold || !this.cfg.asr.enabled) return;
    this.hotkeyProblemTold = problem;
    void this.push('desktop-pet.talk-key', 'desktop-pet.talk-key', this.t.talkKeyUnreadable(this.userName, problem), 'flush').then((e) => {
      if (!e) this.hotkeyProblemTold = null;
    });
  }

  /** The typing key is on and made of the same keys as `talk`, press counts aside. */
  private typeKeyShares(talk: string): boolean {
    const { enabled, hotkey } = this.cfg.typeKey;
    const a = parseHotkey(talk), b = parseHotkey(hotkey);
    if (!enabled || !a || !b) return false;
    const keys = new Set(b.keys);
    return new Set(a.keys).size === keys.size && a.keys.every((vk) => keys.has(vk));
  }

  /** Starts, restarts or stops the typing key's watcher; multi-press shortcuts require completed quick taps. */
  private async syncTypeKey(): Promise<void> {
    const { enabled, hotkey } = this.cfg.typeKey;
    const key = enabled && this.host ? hotkey : '';
    if (key === this.typeKeyKey) return;
    this.typeKeyKey = key;
    this.typeWatcher?.stop();
    this.typeWatcher = null;
    this.typeKeyProblem = null;
    if (!key) return;
    const parsed = parseHotkey(hotkey);
    const watch = this.opts.watchHotkey ?? watchHotkey;
    const text = { ...this.ui.hotkey, ...this.ui.typeKey };
    // a hidden pet stays hidden: its typing box would open out of sight
    const onPress = (down: boolean) => { if (down && !this.petHidden) this.server.sendPet({ t: 'type' }); };
    const watcher = parsed ? await watch(parsed, onPress, HOTKEY_POLL_MS, undefined, text, parsed.taps > 1 ? 'tap' : 'press') : this.ui.voice.badKey(hotkey);
    if (key !== this.typeKeyKey) { if (typeof watcher !== 'string') watcher.stop(); return; }
    if (typeof watcher === 'string') {
      this.typeKeyProblem = watcher;
      this.log?.warn(`打字键不可用:${watcher}`);
    } else this.typeWatcher = watcher;
  }

  /**
   * Starts, restarts or stops the click-through pause key's watcher. It activates on a hold during which no other key or mouse
   * button went down, so a modifier held for a shortcut does not count; the page then lets clicks reach the pet until release.
   */
  private async syncThroughPauseKey(): Promise<void> {
    const { enabled, hotkey } = this.cfg.throughPauseKey;
    const key = enabled && this.host ? hotkey : '';
    if (key === this.throughPauseKeyKey) return;
    this.throughPauseKeyKey = key;
    this.throughPauseWatcher?.stop();
    this.throughPauseWatcher = null;
    this.throughPauseKeyProblem = null;
    this.setThroughPaused(false);
    if (!key) return;
    const parsed = parseHotkey(hotkey);
    const watch = this.opts.watchHotkey ?? watchHotkey;
    const text = { ...this.ui.hotkey, ...this.ui.throughPauseKey };
    const watcher = parsed ? await watch(parsed, (down) => this.setThroughPaused(down), HOTKEY_POLL_MS, undefined, text, 'holdAlone') : this.ui.voice.badKey(hotkey);
    if (key !== this.throughPauseKeyKey) { if (typeof watcher !== 'string') watcher.stop(); return; }
    if (typeof watcher === 'string') {
      this.throughPauseKeyProblem = watcher;
      this.log?.warn(`暂停穿透键不可用:${watcher}`);
    } else this.throughPauseWatcher = watcher;
  }

  /** The talk key is in use and pressed exactly as the click-through pause key: one hold sets off both. */
  private throughPauseSharesTalk(): boolean {
    const { mode, hotkey } = this.cfg.asr.mic;
    const a = parseHotkey(hotkey), b = parseHotkey(this.cfg.throughPauseKey.hotkey);
    if (!this.cfg.asr.enabled || mode === 'always' || !a || !b || a.taps !== b.taps) return false;
    const keys = new Set(b.keys);
    return new Set(a.keys).size === keys.size && a.keys.every((vk) => keys.has(vk));
  }

  private setThroughPaused(on: boolean): void {
    if (on === this.throughPaused) return;
    this.throughPaused = on;
    this.server.sendPet({ t: 'throughPause', on });
  }

  /** One line telling the person how to be heard. */
  private talkHint(): string {
    const { hotkey } = this.cfg.asr.mic;
    const ui = this.ui, v = ui.voice;
    const key = comboLabel(hotkey, process.platform, ui), { taps } = splitTaps(hotkey);
    const mode = this.cfg.asr.mic.mode;
    if (mode === 'always') return v.always;
    if (this.hotkeyProblem) return v.keyProblem(this.hotkeyProblem);
    if (mode === 'toggle') return taps > 1 ? v.toggleTaps(hotkeyLabel(hotkey, process.platform, ui), taps) : v.toggle(key);
    return taps > 1 ? v.holdTaps(key, taps) : v.hold(key);
  }

  /** A quick tap before the held press: the pet perks up, so the hold that follows feels answered at once. */
  private onTalkTap(): void {
    if (this.talking || !this.cfg.asr.enabled || !this.micWanted()) return;
    this.server.sendPet({ t: 'listen', phase: 'ready' });
  }

  private onTalkKey(down: boolean): void {
    if (this.cfg.asr.mic.mode === 'hold') this.setTalking(down);
    else if (down) this.setTalking(!this.talking);
  }

  private setTalking(on: boolean): void {
    if (!on || !this.holdPreRollEnabled()) this.holdPreRoll.length = 0;
    if (this.talking === on || (on && this.dictation)) return;
    this.talking = on;
    this.voiceFrame({ type: 'gate', open: on });
    if (!on) this.releaseMicSoon();
    this.server.sendPet({ t: 'talk-key', down: on && this.cfg.asr.enabled && this.micWanted() });
    if (!this.cfg.asr.enabled || !this.micWanted()) return;
    if (on) {
      this.audioDisplay = null;
      this.listenOpen = true;
      // With openOnPress, the first microphone frame starts the listening bubble.
      if (this.micOnPress()) this.setMicHeld(true);
      else this.server.sendPet({ t: 'listen', phase: 'start' });
      const since = performance.now() - HOLD_PRE_ROLL_FRAMES * FRAME_MS;
      for (const { frame, atMs } of this.holdPreRoll.splice(0)) {
        if (atMs >= since) this.onAudio(frame);
      }
      return;
    }
    const tail = this.segmenter.flush();
    if (tail) this.enqueue(tail);
    this.wasSpeaking = false;
    this.schedulePack();
  }

  /**
   * The listening bubble's cancel button (hold and toggle): what the bubble shows is dropped,
   * nothing goes to the bot, and the bubble closes. A held talk key's release that follows finds
   * nothing to send; a switched-on one is switched off.
   */
  private cancelSpeech(): void {
    this.holdPreRoll.length = 0;
    if (this.cfg.asr.mic.mode === 'always' || (!this.talking && !this.listenOpen)) return;
    if (this.talking) {
      this.talking = false;
      this.voiceFrame({ type: 'gate', open: false });
      this.releaseMicSoon();
      this.server.sendPet({ t: 'talk-key', down: false });
    }
    this.discardSpeech();
    this.log?.info('倾听气泡里点了取消,这次收音已丢弃');
  }

  private discardSpeech(): void {
    this.clearAudioSettleTimer();
    this.segmenter.flush();
    if (this.packTimer) clearTimeout(this.packTimer);
    this.packTimer = null;
    this.interim = '';
    this.audioBatch = null;
    this.audioDisplay = null;
    this.audioDeliveries.length = 0;
    this.queue.length = 0;
    this.cancels++;
    this.packer.take();
    this.heardPcm = [];
    this.committing = false;
    this.partial = '';
    this.wasSpeaking = false;
    if (this.listenOpen) {
      this.listenOpen = false;
      this.server.sendPet({ t: 'listen', phase: 'none' });
    }
  }

  /**
   * The pet's microphone button, held down: what was heard so far goes out now. The sentence
   * in progress is cut, and delivery waits only for transcription, not for the closing pause.
   * A switched-on talk key (toggle) is switched off: that sentence is finished.
   */
  private commitSpeech(): void {
    if (!this.cfg.asr.enabled || !this.micWanted()) return;
    this.committing = true;
    if (this.cfg.asr.mic.mode === 'toggle' && this.talking) this.setTalking(false);
    else {
      const tail = this.segmenter.flush();
      if (tail) this.enqueue(tail);
      this.wasSpeaking = false;
    }
    this.schedulePack();
  }

  private validSpeechJob(job: SpeechJob): boolean {
    return job.cancels === this.cancels && job.generation === this.voiceGeneration && this.recognitionWanted();
  }

  private textWork(): boolean {
    const current = this.activeSpeechJob;
    return (!!current && !current.audio && this.validSpeechJob(current))
      || this.queue.some((job) => !job.audio && this.validSpeechJob(job));
  }

  /** Finish already recognized legacy text before a new recording-only batch starts. */
  private settleTextForAudio(): void {
    if (!this.audioOnly() || this.textWork() || !this.packer.pending) return;
    this.committing = true;
    this.schedulePack();
  }

  private enqueue(u: Utterance): void {
    this.counts.utterances++;
    this.settleTextForAudio();
    if (this.audioBatch || (this.audioOnly() && !this.textWork() && !this.packer.pending)) {
      // hold mode keeps every held stretch (`segmentConfig`), a silent one included; that one is not sent as a recording
      if (this.cfg.asr.mic.mode === 'hold' && peakDb(u.pcm) < SILENT_BELOW_DB) return;
      const batch: AudioSpeechBatch = this.audioBatch ??= {
        id: randomUUID(), parts: [], text: [], reports: [], pending: 0, closed: false, sent: false, cancels: this.cancels,
        trigger: this.cfg.asr.mic.mode === 'always' ? 'flush' : 'interrupt',
        blobs: [], reported: false, transcriptShown: false, event: null,
      };
      if (batch.parts) {
        const parts = [...batch.parts, u.pcm];
        batch.parts = samplesIn(parts) <= this.cfg.asr.recording.maxMinutes * 60 * SAMPLE_RATE ? parts : null;
      }
      if (this.recognitionWanted() && this.backendState()?.phase === 'running') {
        batch.pending++;
        this.queue.push({ utterance: u, audio: batch, generation: this.voiceGeneration, cancels: this.cancels });
        void this.drain();
      }
      return;
    }
    if (!this.recognitionWanted()) return;
    this.queue.push({ utterance: u, generation: this.voiceGeneration, cancels: this.cancels });
    this.server.sendPet({ t: 'listen', phase: 'transcribing' });
    void this.drain();
  }

  private onAudio(frame: Int16Array): void {
    if (this.dictation) return;
    if (!this.cfg.asr.enabled || !this.micWanted()) { this.holdPreRoll.length = 0; return; }
    const open = this.gateOpen();
    if (open) this.clearAudioSettleTimer();
    if (open) for (const u of this.segmenter.push(frame)) this.enqueue(u);
    else if (this.holdPreRollEnabled()) {
      this.holdPreRoll.push({ frame, atMs: performance.now() });
      while (this.holdPreRoll.length > HOLD_PRE_ROLL_FRAMES) this.holdPreRoll.shift();
    } else this.holdPreRoll.length = 0;
    this.level = open ? this.segmenter.level : rmsDb(frame);
    const speaking = open && this.segmenter.active;
    if (speaking && !this.wasSpeaking) {
      this.audioDisplay = null;
      this.server.sendPet({ t: 'listen', phase: 'start' });
    }
    this.wasSpeaking = speaking;
    const now = Date.now();
    if (now - this.lastLevelAt >= 100) {
      this.lastLevelAt = now;
      this.voiceFrame({ type: 'level', level: this.level, speaking, open });
    }
    if (open) this.schedulePack();
  }

  private async drain(): Promise<void> {
    if (this.transcribing) return;
    this.transcribing = true;
    try {
      while (this.queue.length) {
        const job = this.queue.shift()!;
        const { utterance: u, audio } = job;
        this.activeSpeechJob = job;
        const valid = () => this.validSpeechJob(job);
        try {
          if (!valid()) continue;
          const recognizer = this.recognizer();
          const res = u.result
            ? await u.result
            : recognizer
              ? await recognizer.transcribe(u.pcm)
              : { text: '', ms: 0, error: this.ui.voice.notRunning };
          if (!valid()) continue;
          let text = res.text;
          if (this.simplifies) text = toSimplified(text);
          const dropped = !!res.error || looksHallucinated(text);
          if (audio) {
            audio.reports.push({ text, ms: res.ms, ...(res.error ? { error: res.error } : {}), dropped });
            if (!dropped) audio.text.push(text);
            continue;
          }
          if (dropped) {
            this.counts.dropped++;
            this.remember({ text: res.error ? this.ui.voice.failedLine(res.error) : text, at: Date.now(), ms: res.ms, dropped: true });
            this.voiceFrame({ type: 'dropped', text: res.error ?? text, ms: res.ms });
            if (u.result) this.showHeard();
            continue;
          }
          this.remember({ text, at: Date.now(), ms: res.ms });
          this.voiceFrame({ type: 'text', text, ms: res.ms });
          if (this.packer.add(text) && this.heardPcm !== null) {
            const parts = this.recordingGoes() ? [...this.heardPcm, u.pcm] : null;
            this.heardPcm = parts && samplesIn(parts) <= this.cfg.asr.recording.maxMinutes * 60 * SAMPLE_RATE ? parts : null;
          }
          this.pendingText(text);
          this.showHeard();
        } finally {
          this.activeSpeechJob = null;
          if (audio) {
            audio.pending--;
            this.finishAudioTranscript(audio);
          }
          this.schedulePack();
        }
      }
    } finally {
      this.transcribing = false;
    }
    this.schedulePack();
  }

  private partial = '';
  private pendingText(add: string): string {
    this.partial = joinSpeech([this.partial, add]);
    return this.partial;
  }

  /* ---------- hearing as it is spoken ---------- */

  /** The sentence the recognizer is hearing now, and what it has made of it so far. */
  private sentence: SystemSentence | null = null;
  private interim = '';

  /** The segmenter hands each sentence's audio over as it arrives when the engine can take it. */
  private readonly sink: SegmentSink = {
    begin: (frames) => {
      this.sentence = null;
      this.interim = '';
      // The independent audio path recognizes finished segments without streaming into the input bubble.
      this.settleTextForAudio();
      if (!this.recognitionWanted() || this.audioBatch || (this.audioOnly() && !this.textWork() && !this.packer.pending)) return;
      const recognizer = this.recognizer();
      if (!recognizer) return;
      const s: SystemSentence | null = recognizer.sentence((text) => {
        if (this.sentence !== s) return;
        this.interim = this.simplifies ? toSimplified(text) : text;
        this.showHeard();
      });
      this.sentence = s;
      if (s) for (const f of frames) s.write(f);
    },
    frame: (f) => { if (this.recognitionWanted()) this.sentence?.write(f); },
    end: (kept) => {
      const s = this.sentence;
      this.sentence = null;
      if (!s) return undefined;
      const result = s.end();
      if (!kept && this.interim) { this.interim = ''; this.showHeard(); }
      else this.interim = '';
      return kept ? result : undefined;
    },
  };

  /** The listening bubble: sentences already transcribed, then the one being heard, greyed. */
  private showHeard(): void {
    this.server.sendPet({ t: 'listen', phase: 'partial', text: this.partial, interim: this.interim });
  }

  /** `asr.recording.enabled` is on and the current endpoint takes `audio/wav`. */
  private recordingGoes(): boolean {
    return this.cfg.asr.recording.enabled && this.host?.modelFacts.accepts('audio/wav') === true;
  }

  /** Takes the recording of the delivered sentences: one WAV while `recordingGoes`, else nothing. */
  private recording(transcript: boolean): BlobInput[] {
    const parts = this.heardPcm;
    this.heardPcm = [];
    return this.recordingBlobs(parts, transcript);
  }

  private recordingBlobs(parts: Int16Array[] | null, transcript: boolean): BlobInput[] {
    if (!parts?.length || !this.recordingGoes()) return [];
    const pcm = new Int16Array(samplesIn(parts));
    let at = 0;
    for (const p of parts) { pcm.set(p, at); at += p.length; }
    const seconds = Math.round(pcm.length / SAMPLE_RATE * 10) / 10;
    const fallbackText = transcript ? this.t.recording(this.userName, seconds) : this.t.recordingAlone(this.userName, seconds);
    return [{ bytes: wavFile(pcm), mime: 'audio/wav', name: 'speech.wav', fallbackText }];
  }

  /** Close at the capture boundary. Only an earlier unresolved text fallback delays sending a WAV. */
  private closeAudioBatch(batch: AudioSpeechBatch): void {
    this.clearAudioSettleTimer();
    batch.closed = true;
    this.audioDisplay = batch;
    batch.blobs = this.recordingBlobs(batch.parts, false);
    batch.parts = null;
    this.audioDeliveries.push(batch);
    this.finishAudioTranscript(batch);
    this.deliverAudioBatches();
    if (!batch.sent && this.audioDisplay === batch) {
      this.listenOpen = true;
      this.server.sendPet({ t: 'listen', phase: 'transcribing' });
    }
  }

  /** Deliver recording-only batches in capture order, including any text fallback on overflow. */
  private deliverAudioBatches(): void {
    while (this.audioDeliveries.length) {
      const batch = this.audioDeliveries[0]!;
      // WAV is ready immediately; a missing/over-limit WAV must first await ASR text.
      if (!batch.blobs.length && batch.pending > 0 && this.recognitionWanted()) break;
      this.audioDeliveries.shift();
      batch.sent = true;
      if (batch.blobs.length) {
        this.counts.delivered++;
        const label = this.ui.voice.recorded;
        if (this.audioDisplay === batch) {
          this.listenOpen = false;
          this.server.sendPet({ t: 'listen', phase: 'heard', text: label, recordingId: batch.id });
        }
        batch.event = this.push('desktop-pet.speech', 'desktop-pet.voice', this.t.heardRecorded(this.userName), batch.trigger, { meta: { text: label }, blobs: batch.blobs });
        this.showAudioTranscript(batch);
        continue;
      }
      const text = joinSpeech(batch.text);
      if (this.audioDisplay === batch) this.listenOpen = false;
      if (text) {
        this.counts.delivered++;
        if (this.audioDisplay === batch) this.server.sendPet({ t: 'listen', phase: 'heard', text });
        void this.push('desktop-pet.speech', 'desktop-pet.voice', this.t.heard(this.userName, text), batch.trigger, { meta: { text } });
      } else {
        const error = this.ui.voice.recordingUnavailable;
        this.remember({ text: this.ui.voice.failedLine(error), at: Date.now(), ms: 0, dropped: true });
        this.voiceFrame({ type: 'dropped', text: error, ms: 0 });
        if (this.audioDisplay === batch) this.server.sendPet({ t: 'listen', phase: 'heard', text: error });
      }
    }
  }

  /** A transcript that arrives after its recording was delivered replaces the recording's line in the bubble and on the chat page; it is never delivered. */
  private showAudioTranscript(batch: AudioSpeechBatch): void {
    if (!batch.reported || !batch.sent || !batch.blobs.length || batch.transcriptShown) return;
    batch.transcriptShown = true;
    const text = joinSpeech(batch.text);
    if (!text) return;
    this.server.sendPet({ t: 'listen', phase: 'recording-text', recordingId: batch.id, text });
    void batch.event?.then(async (e) => {
      if (!e) return;
      await this.record({ kind: 'transcript', cursor: e.cursor, text }, `转写了 #${e.cursor}:${text}`);
      this.chat.broadcast({ t: 'transcript', cursor: e.cursor, text });
    });
  }

  private finishAudioTranscript(batch: AudioSpeechBatch): void {
    if (!batch.closed || batch.pending || batch.cancels !== this.cancels || !this.cfg.asr.enabled || batch.reported) return;
    batch.reported = true;
    for (const result of batch.reports.splice(0)) {
      if (result.dropped) this.counts.dropped++;
      const text = result.error ? this.ui.voice.failedLine(result.error) : result.text;
      this.remember({ text, at: Date.now(), ms: result.ms, ...(result.dropped ? { dropped: true } : {}) });
      this.voiceFrame({ type: result.dropped ? 'dropped' : 'text', text: result.error ?? result.text, ms: result.ms });
    }
    this.deliverAudioBatches();
    this.showAudioTranscript(batch);
  }

  private clearAudioSettleTimer(): void {
    if (this.audioSettleTimer) clearTimeout(this.audioSettleTimer);
    this.audioSettleTimer = null;
  }

  /** Delivers at the capture boundary, waiting for ASR only for a text batch. */
  private schedulePack(): void {
    if (this.audioBatch) {
      const remaining = this.segmenter.settleRemainingMs;
      const hold = !this.committing && (this.segmenter.active || remaining > 0);
      // The segmenter's silence clock advances only with frames. Each new frame resets this
      // deadline; if frames stop during the closing pause, finish the inactive segment once.
      if (hold && !this.segmenter.active && remaining > 0 && !this.audioSettleTimer) {
        const batch = this.audioBatch;
        this.audioSettleTimer = setTimeout(() => {
          this.audioSettleTimer = null;
          if (this.audioBatch !== batch || this.segmenter.active) return;
          this.segmenter.flush();
          this.schedulePack();
        }, remaining);
      }
      if (!hold) {
        const batch = this.audioBatch;
        this.audioBatch = null;
        this.committing = false;
        this.listenOpen = false;
        this.partial = '';
        this.closeAudioBatch(batch);
      }
      return;
    }
    const upstream = this.textWork();
    // A closed recording may be queued behind an older text fallback, even if its own ASR has finished.
    // Keep the pending bubble open until that recording really has been delivered.
    if (!upstream && !this.packer.pending && !this.segmenter.active && this.audioDisplay?.closed && !this.audioDisplay.sent) return;
    // a commit does not wait for the closing pause, nor for speech begun after it
    const hold = upstream || (!this.committing && (this.segmenter.active || this.segmenter.settleRemainingMs > 0));
    const text = this.committing && !upstream ? this.packer.take() : this.packer.due(hold);
    if (this.committing && !upstream && !text) {
      // nothing was heard: the committed episode closes empty, unless the talk key still holds it open
      this.committing = false;
      if (this.listenOpen && !this.talking && !this.segmenter.active) {
        this.listenOpen = false;
        this.partial = '';
        this.server.sendPet({ t: 'listen', phase: 'none' });
      }
    }
    if (text) {
      this.committing = false;
      this.partial = '';
      this.listenOpen = false;
      this.counts.delivered++;
      this.server.sendPet({ t: 'listen', phase: 'heard', text });
      // speech through the talk key stops the round; always listening also hears a TV or other people, so it only wakes
      const trigger = this.cfg.asr.mic.mode === 'always' ? 'flush' : 'interrupt';
      const transcript = this.cfg.asr.recording.transcript;
      const blobs = this.recording(transcript);
      // the recognized text is left out only while the recording goes in its place
      const heard = blobs.length && !transcript ? this.t.heardRecorded(this.userName) : this.t.heard(this.userName, text);
      void this.push('desktop-pet.speech', 'desktop-pet.voice', heard, trigger, { meta: { text }, ...(blobs.length ? { blobs } : {}) });
      return;
    }
    if (this.segmenter.active || upstream) this.listenOpen = true;
    else if (!hold && !this.packer.pending && this.listenOpen && !this.talking) {
      // the episode ended with nothing worth delivering; an open talk key keeps it going
      this.listenOpen = false;
      this.partial = '';
      this.server.sendPet({ t: 'listen', phase: 'none' });
    }
    if (this.packer.pending && !this.packTimer) {
      this.packTimer = setTimeout(() => { this.packTimer = null; this.schedulePack(); }, Math.max(50, this.segmenter.settleRemainingMs || 100));
    }
  }

  /** A listening episode is open on the page (bubble shown) and has not been closed yet. */
  private listenOpen = false;

  private remember(line: HeardLine): void {
    this.heard.push(line);
    if (this.heard.length > 50) this.heard.shift();
  }

  private voiceFrame(frame: Record<string, unknown>): void {
    const text = JSON.stringify(frame);
    for (const s of this.voiceSockets) if (s.open) s.send(text);
  }

  /* ---------- tools ---------- */

  tools(): ToolDef[] {
    const handlers: Record<string, ToolDef['handler']> = {
      pet_say: (args) => this.say(args),
      pet_ask: (args) => this.askUser(args),
      pet_move_to: (args, ctx) => this.moveTo(args, ctx),
      pet_act: (args) => this.act(args),
      pet_see_self: () => this.seeSelf(),
      pet_set: (args, ctx) => this.setSettings(args, ctx),
      pet_quiet: (args) => this.setQuiet(args),
      pet_cua_open_settings: async () => this.openCuaSettings(),
    };
    const own = petToolDecls(this.appLanguage).map((decl) => ({ ...decl, handler: handlers[decl.name], ...(decl.name === 'pet_move_to' ? { interruptible: true } : {}) }));
    const cua = this.cuaOn ? this.cua.tools() : this.cuaCanOpen ? CUA_OFF_TOOL_DECLS.map((decl) => ({ ...decl, handler: handlers[decl.name] })) : [];
    return [...own, ...cua, ...this.companion?.tools() ?? []]
      .map((tool) => ({ ...tool, handler: async (args, ctx) => {
        this.companion?.onTool(tool.name);
        const done = tool.name.startsWith('pet_cua_') ? this.companion?.presence.acting() : undefined;
        try { return await tool.handler(args, ctx); } finally { done?.(); }
      } }));
  }

  private notConnected(tool: string): ToolOutcome {
    const w = this.windowHost?.state();
    const detail = w && w.phase !== 'running' && w.reason ? describeHostReason(this.t.window, w.reason) : null;
    return { text: this.t.notConnected(tool, detail, this.userName), failed: true };
  }

  private async say(args: Record<string, unknown>): Promise<ToolOutcome> {
    const script = typeof args.script === 'string' ? args.script : '';
    const shown = await this.shownImages(args.images);
    if (!shown.ok) return { text: shown.reason, failed: true };
    const { beats, dropped } = parseScript(script, this.vocab());
    const spoken = beats.some((b) => b.text || b.actions.length || b.anchors.length);
    if (!spoken && shown.blobs.length === 0) return { text: this.t.sayEmpty, failed: true };
    const id = nextId('s');
    if (spoken && !this.server.sendPet({ t: 'say', id, beats })) return this.notConnected('pet_say');
    void this.closeActivity();
    void this.record({ kind: 'say', beats: beats.map((b) => ({ text: b.text, ...moodOf(b.actions, this.vocab()) })) }, beats.map((b) => b.text).join(''), shown.blobs);
    if (!spoken) return { text: this.t.imagesShown(shown.blobs.length, this.chat.size > 0) };
    const now = Date.now();
    const selfSec = estimateSeconds(beats, this.cfg.window.bubbleSpeed, this.cfg.speech.enabled ? speechTextSteps : undefined, this.cfg.window.sayBubbleHoldSec);
    this.sayEnds = this.sayEnds.filter((l) => l.at > now);
    const free = this.sayEnds.at(-1)?.at ?? now;
    const waitSec = (free - now) / 1000;
    this.sayEnds.push({ id, at: free + selfSec * 1000 });
    const replaced = this.ask?.question ?? null;
    if (this.ask) this.setAsk(null);
    return { text: this.t.sayReceipt({ waitSec, selfSec, chatOpen: this.chat.size > 0, replaced, dropped, images: shown.blobs.length, seen: this.companion?.presence.note() ?? '' }) };
  }

  /**
   * The images of a `pet_say`: each handle is read through the host and attached again as bytes,
   * so the stored line keeps the picture it showed after a Memory file changes.
   */
  private async shownImages(raw: unknown): Promise<{ ok: true; blobs: BlobInput[] } | { ok: false; reason: string }> {
    if (raw === undefined) return { ok: true, blobs: [] };
    if (!Array.isArray(raw) || raw.some((h) => typeof h !== 'string')) return { ok: false, reason: this.t.imagesNotHandles };
    if (raw.length > IMAGES_MAX) return { ok: false, reason: this.t.tooManyImages(IMAGES_MAX) };
    const blobs: BlobInput[] = [];
    for (const [i, handle] of (raw as string[]).entries()) {
      const got = await (this.host?.blobAsync?.(handle) ?? this.host?.blob(handle));
      if (!got) return { ok: false, reason: this.t.imageMissing(handle) };
      if (!got.mime.startsWith('image/')) return { ok: false, reason: this.t.imageNotImage(handle, got.mime) };
      blobs.push({ bytes: got.bytes, mime: got.mime, fallbackText: this.t.shownImage(i + 1, raw.length) });
    }
    return { ok: true, blobs };
  }

  private async askUser(args: Record<string, unknown>): Promise<ToolOutcome> {
    const question = typeof args.question === 'string' ? args.question.trim() : '';
    const raw = Array.isArray(args.options) ? args.options : [];
    const optionMax = capFor(ASK_OPTION_MAX, this.appLanguage);
    const options = raw.filter((o): o is string => typeof o === 'string' && o.trim() !== '').map((o) => cutChars(o.trim(), optionMax)).slice(0, 3);
    const allowOwn = args.allowOwnAnswer !== false;
    if (!question) return { text: this.t.askEmpty, failed: true };
    if (options.length === 0 && !allowOwn) return { text: this.t.askNoWay, failed: true };
    const id = nextId('a');
    if (!this.server.sendPet({ t: 'ask', id, question, options, own: allowOwn })) return this.notConnected('pet_ask');
    const replaced = this.ask?.question ?? null;
    this.setAsk({ id, question, options });
    void this.closeActivity();
    void this.record({ kind: 'ask', askId: id, question, options, own: allowOwn }, question);
    return { text: this.t.askReceipt({ replaced, cut: raw.length > 3, chatOpen: this.chat.size > 0 }) };
  }

  /**
   * Interruptible: an interrupt stops the walk or the move where the pet stands, and the receipt says where.
   * A default target is walked to by the page; a target of the figure's own goes to its body as the call gave it
   * once its params check out against the pack's declaration (moves.ts). The body reports either way.
   */
  private async moveTo(args: Record<string, unknown>, ctx?: ToolCallContext): Promise<ToolOutcome> {
    const { language, t } = this;
    const pack = this.currentPack();
    const order = readMove(args, this.moves());
    if (order.kind === 'noTarget') return { text: t.moveNoTarget, failed: true };
    if (order.kind === 'badTarget') return { text: t.moveBadTarget(order.got, this.moves().map((m) => m.id)), failed: true };
    if (order.kind === 'badParams') return { text: t.moveBadParams(order.target?.id ?? null, order.target?.params.map((p) => `${p.id} ${p.min}–${p.max}`) ?? [], order.got), failed: true };
    if (order.kind === 'walk' && pack?.manifest.can.walk === false) return { text: t.walkCannot(modelName(pack.manifest.name, pack.id, language)), failed: true };
    const walkId = nextId('w');
    const sent = order.kind === 'walk' ? this.server.sendPet({ t: 'walk', id: walkId, to: order.to, run: order.run })
      : this.server.sendPet({ t: 'move', id: walkId, move: { to: order.to, run: order.run, params: order.params } });
    if (!sent) return this.notConnected('pet_move_to');
    const target = order.kind === 'move' ? modelName(order.target.name, order.target.id, language) : undefined;
    const text = await new Promise<string>((resolve) => {
      const onAbort = (): void => {
        if (!this.walks.has(walkId)) return;
        walk.stopping = true;
        this.server.sendPet({ t: 'walk-stop', id: walkId });
      };
      const done = (s: string): void => {
        ctx?.signal?.removeEventListener('abort', onAbort);
        resolve(s);
      };
      const timer = setTimeout(() => {
        this.walks.delete(walkId);
        done(target === undefined ? t.walkTimeout(WALK_TIMEOUT_MS / 1000) : t.moveTimeout(target, WALK_TIMEOUT_MS / 1000));
      }, WALK_TIMEOUT_MS);
      const walk: PendingWalk = { resolve: done, timer, ...(target === undefined ? {} : { target }) };
      this.walks.set(walkId, walk);
      ctx?.signal?.addEventListener('abort', onAbort, { once: true });
    });
    return { text };
  }

  private async setSettings(args: Record<string, unknown>, ctx?: ToolCallContext): Promise<ToolOutcome> {
    const t = this.t;
    if (selfAdjustMode(this.cfg.selfAdjust) === 'off') return { text: t.selfAdjustOff('pet_set', this.userName), failed: true };
    const packs = this.packs();
    const plan = (a: Record<string, unknown>) => planSettings(a, { ...this.cfg, user: this.userName }, packs, this.language, capFor(USER_MAX, this.appLanguage), this.appLanguage);
    const { changes, errors } = plan(args);
    if (errors.length) return { text: t.setErrors(errors), failed: true };
    if (!changes.length) return { text: t.setNothing };
    const lines: string[] = [];
    /** Applies `list`; when a figure put on takes back the size it last had, that change is said too. */
    const apply = (list: SettingChange[]): string[] => {
      this.followFigure();
      const before = this.cfg.window.scale;
      const given = list.some((c) => c.key === 'scale') || scaleOf(args.scale) === before;
      for (const c of list) this.opts.persist(c.patch);
      this.followFigure(given);
      const skin = this.cfg.skin;
      if (list.some((c) => c.key === 'figure' || c.key === 'scheme')) this.botLook = (skin.figure ?? COO) === COO ? COO : `${skin.figure}:${skin.scheme ?? ''}`;
      this.syncPrefs();
      // the settings as they are now are the bot's own doing: nothing to tell it
      this.companion?.notices?.acceptCurrent();
      const after = this.cfg.window.scale;
      return !given && after !== before ? [sayScale(before, after, this.language)] : [];
    };
    const says = (list: SettingChange[]) => list.map((c) => c.say);
    const mine = changes.filter((c) => c.tier === 'self');
    if (mine.length) { const also = apply(mine); lines.push(t.setDone([...says(mine), ...also])); }
    // a figure put on above may have taken back its own size: a size still to be asked for is measured from the one on screen now
    const asked = changes.filter((c) => c.tier === 'ask').flatMap((c) => (c.key === 'scale' && mine.length ? plan({ scale: args.scale }).changes : [c]));
    if (asked.length) {
      const c = this.ui.consent;
      const answer = await this.confirm(c.question(asked.map((x) => x.show)), c.choices);
      if (answer === 'always') {
        // these items stop being asked: the rest stay as they were, under `custom`; told to the app with the changes as the bot's own
        const keys = [...new Set(asked.map((x) => x.key))];
        this.opts.persist({ selfAdjust: 'custom', selfAdjustCustom: { ...directSettings(this.cfg), ...Object.fromEntries(keys.map((k) => [k, true])) } });
        const also = apply(asked);
        lines.push(t.setAlways(this.userName, [...says(asked), ...also], keys.map((k) => t.settingNames[k])));
      } else if (answer === 'yes') { const also = apply(asked); lines.push(t.setAgreed(this.userName, [...says(asked), ...also])); }
      else lines.push(t.setNotChanged(answer === 'unavailable' || answer === 'timeout' ? answer : 'no', this.userName, says(asked)));
    }
    if (mine.some((c) => c.key === 'figure' || c.key === 'scheme')) {
      const figure = this.cfg.skin.figure ?? COO;
      if (!await this.figureOnScreen(ctx?.signal)) lines.push(t.figureNotOn(modelName(packs.find((p) => p.id === figure)?.manifest.name, figure, this.language)));
      lines.push(t.lookNow(this.bodyText()));
      const note = this.vocabNote();
      if (note) lines.push(note);
    }
    return { text: lines.join('\n') };
  }

  private async setQuiet(args: Record<string, unknown>): Promise<ToolOutcome> {
    const t = this.t;
    const minutes = args.minutes;
    if (typeof minutes !== 'number' || !(minutes >= 0) || minutes > QUIET_MAX_MIN) return { text: t.quietBad(QUIET_MAX_MIN), failed: true };
    if (minutes === 0) {
      if (!this.quiet) return { text: t.quietNone };
      this.endQuiet();
      return { text: t.quietEnded };
    }
    if (selfAdjustMode(this.cfg.selfAdjust) === 'off') return { text: t.selfAdjustOff('pet_quiet', this.userName), failed: true };
    const sound = args.sound === true;
    const roam = args.roam === 'calm' ? 'calm' : 'off';
    const base = this.quiet?.base ?? { sound: this.cfg.sound, roam: this.cfg.roam };
    if (this.quiet) clearTimeout(this.quiet.timer);
    const until = Date.now() + minutes * 60_000;
    this.quiet = { sound, roam, until, base, timer: setTimeout(() => this.endQuiet(), minutes * 60_000) };
    this.syncPrefs();
    return { text: t.quietUntil(shortTime(this.zone, new Date(until)), sound, roam) };
  }

  private endQuiet(): void {
    if (!this.quiet) return;
    clearTimeout(this.quiet.timer);
    this.quiet = null;
    this.syncPrefs();
  }

  private async act(args: Record<string, unknown>): Promise<ToolOutcome> {
    const list = Array.isArray(args.actions) ? args.actions : typeof args.actions === 'string' ? [args.actions] : [];
    const vocab = this.fireworksOffered ? [...this.vocab(), FIREWORKS] : this.vocab();
    const { actions, dropped } = parseActions(list, vocab);
    if (!actions.length) return { text: this.t.actNone(dropped), failed: true };
    if (!this.server.sendPet({ t: 'act', id: nextId('c'), actions })) return this.notConnected('pet_act');
    if (actions.includes(FIREWORKS.id)) this.fireworksOffered = false;
    const lasting = actions.filter((a) => vocab.find((v) => v.id === a)?.lasting);
    return { text: this.t.actReceipt(actions, lasting, dropped) };
  }

  /**
   * The picture is the pet window's: the page names the body's room and the window process copies it from what it
   * draws (host/portrait.cjs). A browser tab has no such window and is not asked.
   */
  private async seeSelf(): Promise<ToolOutcome> {
    const t = this.t;
    if (!this.server.petConnected) return this.notConnected('pet_see_self');
    const id = nextId('p');
    const portrait = !this.server.petInWindow ? 'tab' : await new Promise<Portrait>((resolve) => {
      const done = (p: Portrait): void => {
        clearTimeout(timer);
        this.portraits.delete(id);
        resolve(p);
      };
      const timer = setTimeout(() => done('timeout'), PORTRAIT_TIMEOUT_MS);
      this.portraits.set(id, done);
      this.server.sendPet({ t: 'portrait', id });
    });
    if (typeof portrait === 'string') return { text: t.selfNot(portrait, PORTRAIT_TIMEOUT_MS / 1000), failed: true };
    const { png, width, height } = portrait;
    return {
      text: t.selfSeen(width, height, this.bodyText()),
      blobs: [{ bytes: png, mime: 'image/png', name: 'self.png', fallbackText: t.selfFallback(width, height) }],
    };
  }

  /* ---------- prompt ---------- */

  async envPromptVars(): Promise<Record<string, string>> {
    const { language, t } = this;
    const user = this.userName;
    const reply = this.opts.replyLanguage?.() ?? null;
    return {
      'pet.cua': this.cuaOn ? await this.cua.envPrompt() : this.cua.unsupported() === null ? t.cuaOff(user, this.cuaCanOpen) : '',
      'pet.user': user,
      'pet.vocab': vocabTable(this.vocab(), language),
      'pet.moves': moveTable(this.moves(), language),
      'pet.voice': this.cfg.asr.enabled ? t.on : t.off,
      'pet.body': this.bodyText(),
      'pet.dress': dressTable(this.packs(), language),
      'pet.self': this.selfText(),
      'pet.chat': this.controls?.openChat ? t.chatPage(user) : '',
      'pet.reply': reply ? t.reply(user, reply) : '',
    };
  }

  /** `{{pet.self}}`: which `pet_set` items change at once and which are asked first, or that none can change. */
  private selfText(): string {
    const t = this.t;
    if (selfAdjustMode(this.cfg.selfAdjust) === 'off') return t.selfNone(this.userName);
    const direct = directSettings(this.cfg);
    return t.selfTiers(this.userName, SELF_KEYS.filter((k) => direct[k]).map((k) => t.settingNames[k]), SELF_KEYS.filter((k) => !direct[k]).map((k) => t.settingNames[k]));
  }

  /** The environment prompt template of a model-text language. */
  private envPromptFile(language: ModelLanguage): string {
    const file = ENV_PROMPT_FILES[language];
    return existsSync(file) ? file : ENV_PROMPT_FILES.zh;
  }

  /* ---------- WebUI ---------- */

  /**
   * Core reads the prompt template from here without a language of its own, for the deployment's; a World in a
   * process of its own declares it once for every language.
   */
  webUi(asked?: Language): WorldWebUiDecl {
    const language = asked ?? 'zh';
    const w = this.windowHost?.state();
    const v = this.backendState();
    const c = petText(language).console;
    // the lamp is the window's: a browser page standing in for it is only mentioned
    const inWindow = this.server.petInWindow;
    const hint = w?.reason ? describeHostReason(petText(language).windowReason, w.reason) : c.notOpen;
    const lamps: WorldLamp[] = [
      {
        label: c.window,
        state: inWindow ? (this.bodyMissing === null ? 'online' : 'error') : w?.phase === 'running' ? 'loading' : w?.phase === 'missing' || w?.phase === 'error' ? 'error' : 'offline',
        hint: inWindow ? (this.bodyMissing === null ? c.connected : c.noBody(this.bodyMissing)) : this.server.petConnected ? c.alsoBrowser(hint) : hint,
      },
      {
        label: c.voice,
        state: !this.cfg.asr.enabled ? 'offline' : this.micWanted() ? 'online' : v?.phase === 'starting' ? 'loading' : v?.phase === 'error' ? 'error' : 'offline',
        hint: v?.detail ?? v?.phase ?? c.notStarted,
      },
      ...(this.cfg.cua.enabled ? [this.cua.lamp(language)] : []),
    ];
    return {
      label: c.label,
      lamps,
      panels: desktopPetPanelDecls(language, !!this.companion?.notices),
      invoke: (panel, method, args) => this.invoke(panel, method, args),
      stream: (panel, socket) => {
        // `chat` has no panel: the embedding app draws its chat page from this stream
        if (panel === 'chat') {
          this.chat.add(socket, (msg, s) => void this.onChat(msg, s, language));
          socket.onClose(() => { if (this.dictation?.socket === socket) this.endDictation(); });
          return;
        }
        if (panel !== 'voice') { socket.close('no stream'); return; }
        this.voiceSockets.add(socket);
        socket.onClose(() => this.voiceSockets.delete(socket));
      },
      links: this.server.port ? [{ label: c.viewInBrowser, href: this.petUrl }, { label: c.dress, href: `${this.server.origin}/dress` }] : [],
      config: [...desktopPetConfigGroups(language), ...(this.opts.companion ? [companionConfigGroup(language, this.opts.companion.app)] : [])],
      promptDocs: [{
        key: `worlds.${DESKTOP_PET_ID}.envPrompt`,
        ...c.envPrompt,
        path: this.envPromptFile(asked ? modelLanguage(asked) : this.language),
        role: 'envPrompt',
        vars: ['pet.user', 'pet.vocab', 'pet.moves', 'pet.voice', 'pet.body', 'pet.dress', 'pet.self', 'pet.chat', 'pet.reply', 'pet.cua']
          .map((name) => ({ name, description: c.vars[name] ?? name, ...(name === 'pet.vocab' || name === 'pet.moves' || name === 'pet.dress' || name === 'pet.cua' ? { multiline: true } : {}) })),
      }],
    };
  }

  private async invoke(panel: string, method: string, args: unknown[]): Promise<unknown> {
    if (panel === 'pet') {
      switch (method) {
        case 'state': return this.petState();
        case 'openWindow': this.openWindow(); return this.petState();
        case 'closeWindow': await this.windowHost?.stop(); return this.petState();
        // hides the window as the pet's menu does; it stays connected and comes back with openWindow
        case 'hideWindow': this.server.sendPet({ t: 'hide' }); return this.petState();
        // the tray's "click through": kept for this run only, and sent again to a window that reconnects
        case 'setClickThrough': this.setClickThrough(args[0] === true); return this.petState();
        case 'installElectron': void this.store.electron.install(); return this.petState();
        case 'openSettings': this.controls?.openSettings?.(); return this.petState();
        // the Habits page's custom picks (/api/config writes no list or map): `custom` and its picks in one write, as the person's change
        case 'setWakeKinds': {
          const picked = Array.isArray(args[0]) ? args[0] as unknown[] : [];
          this.opts.persist({ touch: { wakeOn: 'custom', wakeKinds: TOUCH_KINDS.filter((k) => picked.includes(k)) } });
          return this.petState();
        }
        case 'setSelfAdjustCustom': {
          const raw = args[0] && typeof args[0] === 'object' ? args[0] as Record<string, unknown> : {};
          const custom = this.selfCustom();
          for (const k of SELF_KEYS) if (typeof raw[k] === 'boolean') custom[k] = raw[k] as boolean;
          this.opts.persist({ selfAdjust: 'custom', selfAdjustCustom: custom });
          return this.petState();
        }
        // the typing key, as the talk key is set through setMic: on or off, and a key `parseHotkey` reads
        case 'setTypeKey': {
          const raw = args[0] && typeof args[0] === 'object' ? args[0] as Record<string, unknown> : {};
          const typeKey: { enabled?: boolean; hotkey?: string } = {};
          if (typeof raw.enabled === 'boolean') typeKey.enabled = raw.enabled;
          if (typeof raw.hotkey === 'string' && parseHotkey(raw.hotkey)) typeKey.hotkey = raw.hotkey;
          this.opts.persist({ typeKey });
          await this.syncTypeKey();
          // the talk key's trigger depends on the typing key
          await this.syncHotkey();
          return this.petState();
        }
        // the click-through pause key, set as the typing key is
        case 'setThroughPauseKey': {
          const raw = args[0] && typeof args[0] === 'object' ? args[0] as Record<string, unknown> : {};
          const throughPauseKey: { enabled?: boolean; hotkey?: string } = {};
          if (typeof raw.enabled === 'boolean') throughPauseKey.enabled = raw.enabled;
          if (typeof raw.hotkey === 'string' && parseHotkey(raw.hotkey)) throughPauseKey.hotkey = raw.hotkey;
          this.opts.persist({ throughPauseKey });
          await this.syncThroughPauseKey();
          return this.petState();
        }
        case 'guide': {
          if (!this.controls?.guide) throw new Error(this.ui.console.noGuide);
          this.controls.guide();
          return this.petState();
        }
      }
    }
    if (panel === 'pet' && this.workshop && method.startsWith('workshop.')) return this.invokeWorkshop(this.workshop, method.slice('workshop.'.length), args[0]);
    if (panel === 'voice') {
      switch (method) {
        case 'state': return this.voiceState();
        case 'install': void this.installVoice(); return this.voiceState();
        case 'start':
          this.opts.persist({ asr: { serviceEnabled: true } });
          await this.startVoiceBackend();
          return this.voiceState();
        case 'stop':
          this.opts.persist({ asr: { serviceEnabled: false } });
          await this.stopVoiceBackend();
          return this.voiceState();
        case 'setEngine': {
          const engine = args[0];
          if (engine === 'funasr' || engine === 'whisper' || engine === 'system' || engine === 'api') this.opts.persist({ asr: { engine } });
          if (this.recognitionWanted()) await this.startVoiceBackend();
          return this.voiceState();
        }
        // the transcription service: address and model go to the config, the API Key to the deployment's secrets
        case 'setApi': {
          const raw = args[0] && typeof args[0] === 'object' ? args[0] as Record<string, unknown> : {};
          const api: { baseUrl?: string; model?: string } = {};
          if (typeof raw.baseUrl === 'string') api.baseUrl = raw.baseUrl.trim();
          if (typeof raw.model === 'string') api.model = raw.model.trim();
          if (Object.keys(api).length) this.opts.persist({ asr: { api } });
          if (typeof raw.key === 'string' && raw.key.trim()) this.opts.storeAsrApiKey?.(raw.key.trim());
          if (this.recognitionWanted() && this.engine() === 'api') await this.startVoiceBackend();
          return this.voiceState();
        }
        case 'setEnabled': this.savePrefs({ mic: args[0] === true }); return this.voiceState();
        case 'setMic': {
          this.savePrefs({ micSettings: args[0] });
          await this.syncHotkey();
          return this.voiceState();
        }
        case 'setRecording': {
          const raw = args[0] && typeof args[0] === 'object' ? args[0] as Record<string, unknown> : {};
          const recording: Partial<DesktopPetConfigSection['asr']['recording']> = {};
          if (typeof raw.enabled === 'boolean') recording.enabled = raw.enabled;
          if (typeof raw.transcript === 'boolean') recording.transcript = raw.transcript;
          if (Number.isInteger(raw.maxMinutes)) recording.maxMinutes = Math.max(RECORDING_MINUTES_MIN, Math.min(RECORDING_MINUTES_MAX, raw.maxMinutes as number));
          if (Object.keys(recording).length) this.opts.persist({ asr: { recording } });
          return this.voiceState();
        }
        // the meter's mark; the segmenter reads the live section, so the next frame is measured against it
        case 'setThreshold': {
          const db = args[0];
          if (typeof db === 'number' && Number.isFinite(db)) this.opts.persist({ asr: { segment: { thresholdDb: Math.max(THRESHOLD_DB_MIN, Math.min(THRESHOLD_DB_MAX, db)) } } });
          return this.voiceState();
        }
      }
    }
    if (panel === 'alarms' && this.companion?.notices) return this.companion.notices.invoke(method, args);
    throw new Error(this.ui.console.unknownMethod(`${panel}.${method}`));
  }

  /** Downloads the model of `modelEngine()`, chooses that engine, and starts it when voice input is on. */
  async installVoice(): Promise<void> {
    const engine = this.modelEngine();
    const slot = this.store[engine];
    if (slot.state().phase !== 'ready') await slot.install();
    if (slot.state().phase !== 'ready') { this.syncPrefs(); return; }
    // downloading the model is choosing it
    if (this.engine() !== engine) this.opts.persist({ asr: { engine } });
    if (this.recognitionWanted()) await this.startVoiceBackend();
    else this.syncPrefs();
  }

  /** The Workshop's packs that were here when last asked; one that has arrived since is told to the pages. */
  private arrived = '';
  private async workshopStatus(workshop: WorkshopService): Promise<WorkshopStatus> {
    const status = await workshop.status();
    const here = Object.values(status.items).flatMap((i) => i.pack ?? []).sort().join(' ');
    if (here !== this.arrived) { this.arrived = here; this.server.broadcast({ t: 'figures' }); }
    return status;
  }

  /** The settings window's 创意工坊 page: `workshop.<method>` with one argument (src/workshop/api.ts). */
  private async invokeWorkshop(workshop: WorkshopService, method: string, arg: unknown): Promise<unknown> {
    const raw = arg && typeof arg === 'object' ? arg as Record<string, unknown> : {};
    const id = typeof raw.id === 'string' ? raw.id : '';
    switch (method) {
      case 'discover': return workshop.discover();
      case 'browse': return workshop.browse(raw as unknown as WorkshopBrowse);
      case 'refresh': workshop.refresh(); return null;
      case 'item': return workshop.item(id);
      case 'info': return workshop.info(id);
      case 'others': return workshop.others(id);
      case 'attitude': return workshop.attitude(id);
      case 'vote': await workshop.vote(id, raw.up === true); return null;
      case 'favorite': await workshop.favorite(id, raw.on === true); return null;
      case 'remove': await workshop.remove(id); return this.workshopStatus(workshop);
      case 'mine': return workshop.mine();
      case 'status': return this.workshopStatus(workshop);
      case 'connect': workshop.connect(); return this.workshopStatus(workshop);
      case 'disconnect': workshop.disconnect(); return this.workshopStatus(workshop);
      case 'subscribe': await workshop.subscribe(id); return workshop.status();
      case 'unsubscribe':
        await workshop.unsubscribe(id);
        this.packGone(workshopPackId(id));
        return workshop.status();
      case 'wear': {
        const pack = this.packs().find((p) => p.item === id);
        if (!pack) throw new Error(this.ui.workshop.gone);
        this.saveSkin({ ...this.cfg.skin, figure: pack.id, scheme: pack.manifest.presets[0]?.id ?? pack.manifest.axes.map((a) => a.options[0]!.id).join('-') });
        this.server.broadcast({ t: 'figures' });
        return workshop.status();
      }
      case 'publishable': return workshop.publishable();
      case 'publish': await workshop.publish(raw as unknown as PublishDraft); return workshop.status();
      case 'drafts': return workshop.savedDrafts();
      case 'saveDraft': await workshop.saveDraft(raw as unknown as PublishDraft); return null;
      case 'dropDraft': await workshop.dropDraft(typeof raw.key === 'string' ? raw.key : ''); return workshop.status();
      case 'retryPublishing': await workshop.retryPublishing(); return workshop.status();
      case 'dismissPublishing': workshop.dismissPublishing(); return workshop.status();
    }
    throw new Error(this.ui.console.unknownMethod(`pet.workshop.${method}`));
  }

  petState(): Record<string, unknown> {
    return {
      /** The app lent a Workshop: the settings window shows 创意工坊. */
      workshop: !!this.workshop,
      connected: this.server.petConnected,
      clickThrough: this.clickThrough,
      /** The connected pet page is the window's, not a browser page standing in for it. */
      inWindow: this.server.petInWindow,
      /** The pet window is connected and shown (hidden from its menu or the tray, it stays connected). */
      onDesktop: this.onDesktop,
      url: this.server.port ? this.petUrl : null,
      dressUrl: this.server.port ? `${this.server.origin}/dress` : null,
      /** The OBS overlay page while `window.exportOverlay` is on. */
      overlayUrl: this.server.port && this.cfg.window.exportOverlay ? `${this.server.origin}/overlay` : null,
      skin: this.cfg.skin,
      /** What the person is called while `user` is empty, in the app language. */
      defaultUser: this.ui.defaultUser,
      window: this.windowHost?.state() ?? null,
      electron: { ...this.store.electron.state(), supported: this.store.electron.supported },
      /** The World's own settings window: what it needs before it can be opened, null when nothing; absent with an app, which has its own. */
      settingsNeed: this.companion?.settingsNeed(),
      screen: this.screen,
      /** The Habits page's two rows, legacy values read as they now mean. */
      wake: { wakeOn: this.cfg.touch.wakeOn, wakeKinds: this.cfg.touch.wakeKinds },
      selfAdjust: { mode: selfAdjustMode(this.cfg.selfAdjust), custom: this.selfCustom() },
      /** The Habits page's typing key: the setting, the keys named in the app language, and why it cannot be read. */
      typeKey: { ...this.cfg.typeKey, keyLabel: comboLabel(this.cfg.typeKey.hotkey, process.platform, this.ui), problem: this.typeKeyProblem },
      /** The Habits page's click-through pause key, as `typeKey`. */
      throughPauseKey: {
        ...this.cfg.throughPauseKey, keyLabel: comboLabel(this.cfg.throughPauseKey.hotkey, process.platform, this.ui),
        problem: this.throughPauseKeyProblem ?? (this.throughPauseSharesTalk() ? this.ui.throughPauseKey.sharesTalk : null),
      },
    };
  }

  /** `selfAdjustCustom` with every item, the default's for one missing. */
  private selfCustom(): Record<SelfKey, boolean> {
    return directSettings({ selfAdjust: 'custom', selfAdjustCustom: this.cfg.selfAdjustCustom });
  }

  voiceState(): Record<string, unknown> {
    const modelEngine = this.modelEngine();
    const model = this.store[modelEngine];
    return {
      enabled: this.cfg.asr.enabled,
      serviceEnabled: this.cfg.asr.serviceEnabled !== false,
      engine: this.engine(),
      engineSetting: this.cfg.asr.engine,
      systemSupported: systemRecognizerSupported(),
      server: this.backendState(),
      model: { ...model.state(), bytes: model.bytes, engine: modelEngine },
      /** The transcription service's settings; of the API Key only whether one is saved. */
      api: { ...this.cfg.asr.api, keySaved: (this.opts.asrApiKey?.() ?? '') !== '' },
      mic: this.micState,
      input: {
        ...this.cfg.asr.mic,
        hotkeyLabel: hotkeyLabel(this.cfg.asr.mic.hotkey, process.platform, this.ui),
        /** The keys alone, and how many presses (the last one held): for a key cap that shows the taps. */
        keyLabel: comboLabel(this.cfg.asr.mic.hotkey, process.platform, this.ui),
        taps: splitTaps(this.cfg.asr.mic.hotkey).taps,
        hint: this.talkHint(),
        hotkeyProblem: this.hotkeyProblem,
        open: this.gateOpen(),
        devices: this.devices,
      },
      /** `asr.recording`, the range of its `maxMinutes`, and whether the current endpoint takes the recording. */
      recording: {
        ...this.cfg.asr.recording,
        range: [RECORDING_MINUTES_MIN, RECORDING_MINUTES_MAX],
        endpointTakesAudio: this.host?.modelFacts.accepts('audio/wav') === true,
      },
      level: this.level,
      thresholdDb: this.cfg.asr.segment.thresholdDb,
      recent: this.heard.slice(-20),
      counts: { ...this.counts },
    };
  }
}

export const modelsDirFor = (root: string) => join(root, DESKTOP_PET_ID);
