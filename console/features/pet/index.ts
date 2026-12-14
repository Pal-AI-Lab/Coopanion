/**
 * 「习惯」: the everyday settings of the desktop pet, in sections: 通用 (language, what Coo calls you, Coo's
 * name, start at login (the app's login item, through the window's preload), automatic updates, anonymous usage statistics and the local browser channel in the `companion` group), 行为与互动,
 * 气泡 (the bubbles' size, text size, speed and holds, the status and input bubbles, and a sample under them: bubble-preview.ts), 显示,
 * 音效, 电脑操作 (features/cua) and 其他 (the OBS overlay and the Chat page's context ring). Tabs under the title jump to each section
 * (base/ui/section-tabs.ts), the page staying one page. Every row names its
 * setting in the label column, except one that only refines the row above it. In each row the setting
 * comes first and what it means under it. An on/off setting is a switch; picks among several (sound
 * kinds, the popups) are checkboxes. Most are written to the desktop-pet World's config group through `/api/config` (only the keys shown here are sent). The pet's own menu
 * changes some of the same values, so they are read again every few seconds. Dressing up has its own
 * page (features/dress). The hover buttons are picked from the pet menu's own actions, drawn with the
 * pet page's icons. The 「音效」 section writes the World's sound group: the master switch (the same
 * one the pet menu flips), each kind of sound, and how long Coo snores in each sleep. 「说话声」 writes the
 * same group: the speech that replaces the babble, and its pitch and speed, each a step or 自定义; picking
 * 自定义 shows its number under the steps, starting from the step picked before. The speech switch is
 * disabled while sounds are off, and pitch and speed are greyed while the speech cannot be heard (sounds,
 * the 说话 kind or the speech itself off), as the kinds are while sounds are off.
 *
 * The first row is the app language (`language` in the `companion` group), listed by the names the
 * Core gives (`/api/config/options/coopanion.language`). A change applies at once: the Core tells the
 * app, which reloads this window in the new language.
 *
 * 「Coo 的名字」 is `displayName` in Core's config, the name the rail shows and renames.
 *
 * 「回应模式」 (`touch.wakeOn`) and 「自主配置权限」 (`selfAdjust`) are read from the pet panel's state,
 * which gives values written by earlier versions as they now read. Their 「自定义…」 opens a popup whose
 * picks (a list, a map) `/api/config` cannot write; they are saved through the pet panel's
 * `setWakeKinds` and `setSelfAdjustCustom`, which set the mode to `custom` in the same write.
 *
 * 「打字键」 (`typeKey`) and 「暂停穿透键」 (`throughPauseKey`) are read from the same state and saved through the pet
 * panel's `setTypeKey` and `setThroughPauseKey`; their keys are set as the talk key's on the 语音输入 page
 * (key-capture.ts), and how they are pressed is picked beside them. The state names the keys in the app
 * language and says why they cannot be read.
 */

import { actionProblem } from '../../base/ui/problem.ts';
import { ICONS } from 'cortico-world-desktop-pet/web/ui.js';
import { SOUND_KINDS as PAGE_SOUND_KINDS } from 'cortico-world-desktop-pet/web/sound.js';
import { captureKey, PRESSES, splitTaps, withTaps } from 'cortico-world-desktop-pet/webui/key-capture.ts';
import { get, invokePanel, setConfig } from '../../base/api.ts';
import { readBrowserChannel, type BrowserChannelState } from '../../base/browser-channel.ts';
import type { Page, PageContext } from '../../base/page.ts';
import { intro } from '../intro.ts';
import { sectionTabs } from '../../base/ui/section-tabs.ts';
import { CUA_GROUP, cuaSection } from '../cua/index.ts';
import { S as CUA } from '../cua/strings.ts';
import { announceName } from '../bot-name.ts';
import { scaleSlider } from 'cortico-world-desktop-pet/web/scale-slider.js';
import { S } from './strings.ts';
import { motionLevel } from '../../base/motion.ts';
import { MOTION_GROUP, MOTION_KEY, useMotionChoice } from '../../base/motion-choice.ts';
import type { MotionChoice } from 'cortico-world-desktop-pet/web/motion-level.js';
import { bubblePreview } from './bubble-preview.ts';

const GROUP = 'world:desktop-pet';
const SOUND_GROUP = 'world:desktop-pet:sound';
const STATS_GROUP = 'companion';
const STATS_KEY = 'companion.telemetry';
const AUTO_UPDATE_KEY = 'companion.autoUpdate';
const STATS_DOC = 'https://github.com/Pal-AI-Lab/Coopanion/blob/main/docs/TELEMETRY.md';
/** Whether the Chat page shows its context ring (features/chat/context.ts), in the `companion` group; off by default. */
const RING_KEY = 'companion.contextRing';
/** The local browser channel (the Edge extension's WebSocket), in the `companion` group; on by default. */
const BROWSER_CHANNEL_KEY = 'companion.browserChannel.enabled';
const BROWSER_CHANNEL_TOKEN_KEY = 'companion.browserChannel.token';
const BROWSER_CHANNEL_PAGE_ACTIONS_KEY = 'companion.browserChannel.pageActions';
const BROWSER_CHANNEL_ACT_CONFIRM_KEY = 'companion.browserChannel.actConfirmSeconds';
/** The app language: a key of the `companion` group, its choices from the Core. */
const LANGUAGE_KEY = 'language';
const LANGUAGE_OPTIONS = '/api/config/options/coopanion.language';
/** The bot's name: a key of Core's own group; cleared, it is Coopanion's default (DISPLAY_NAME in core/seed.ts). */
const NAME_GROUP = 'core';
const NAME_KEY = 'displayName';
const DEFAULT_NAME = 'Coo';
/** The pet panel's page: its `state` gives the default name for the person in the app language and the two rows below. */
const PET_PAGE = 'world:desktop-pet';
const K = 'worlds.desktop-pet';
const KEYS = {
  user: `${K}.user`,
  roam: `${K}.roam`,
  scale: `${K}.window.scale`,
  bubbleSize: `${K}.window.bubbleSize`,
  fontSize: `${K}.window.fontSize`,
  bubbleSpeed: `${K}.window.bubbleSpeed`,
  sayBubbleHoldSec: `${K}.window.sayBubbleHoldSec`,
  glow: `${K}.window.glow`,
  lockFps: `${K}.window.lockFrameRate`,
  frameRate: `${K}.window.frameRate`,
  hideFullscreen: `${K}.window.hideWhenFullscreen`,
  passFullscreen: `${K}.window.passWhenFullscreen`,
  fade: `${K}.window.fade`,
  fadeFullscreen: `${K}.window.fadeWhenFullscreen`,
  fullscreenFade: `${K}.window.fullscreenFade`,
  overTaskbar: `${K}.window.overTaskbar`,
  hideFromCapture: `${K}.window.hideFromCapture`,
  overlay: `${K}.window.exportOverlay`,
  sound: `${K}.sound`,
  volume: `${K}.sounds.volume`,
  snoreSeconds: `${K}.sounds.snoreSeconds`,
  panByPosition: `${K}.sounds.panByPosition`,
  speech: `${K}.speech.enabled`,
  speechPitch: `${K}.speech.pitch`,
  speechPitchHz: `${K}.speech.pitchHz`,
  speechSpeed: `${K}.speech.speed`,
  speechRate: `${K}.speech.unitsPerSecond`,
  remember: `${K}.rememberPosition`,
  hover: `${K}.hoverButtons`,
  dblclick: `${K}.doubleClickChat`,
  statusBubble: `${K}.statusBubble`,
  saidBubbles: `${K}.saidBubbles`,
  saidBubbleHoldSec: `${K}.saidBubbleHoldSec`,
  wakeOn: `${K}.touch.wakeOn`,
  selfAdjust: `${K}.selfAdjust`,
} as const;

/** `touch.wakeOn` in the row's order, and the touches 「自定义…」 picks from (the World's TOUCH_KINDS). */
const WAKE_MODES = ['none', 'poke', 'all', 'custom'] as const;
const TOUCH_KINDS = ['poke', 'pet', 'throw', 'drop'] as const;
/** `selfAdjust` in the row's order, and `pet_set`'s items in the World's order (SELF_KEYS), the first four direct by default. */
const SELF_MODES = ['off', 'default', 'any', 'custom'] as const;
const SELF_KEYS = ['figure', 'scheme', 'roam', 'snoreSeconds', 'sound', 'scale', 'bubbleSize', 'fontSize', 'theme', 'hoverButtons', 'user'] as const;
const SELF_DEFAULT: readonly string[] = ['figure', 'scheme', 'roam', 'snoreSeconds'];

/** What the pet panel's state says of the two rows and of the typing and click-through pause keys. */
interface HabitState {
  wake?: { wakeOn: string; wakeKinds: string[] };
  selfAdjust?: { mode: string; custom: Record<string, boolean> };
  typeKey?: KeyState;
  throughPauseKey?: KeyState;
}
type Habits = Required<Pick<HabitState, 'wake' | 'selfAdjust'>>;
interface KeyState { enabled: boolean; hotkey: string; keyLabel: string; problem: string | null }

/** The pet's actions in the menu's order (the World's PET_ACTIONS), with the icon each shows. */
const ACTIONS: ReadonlyArray<[id: string, icon: string]> = [
  ['chat', 'chat'], ['voice', 'mic'], ['roam', 'roam_calm'], ['theme', 'moon'], ['sound', 'sound'], ['hide', 'eyeOff'], ['through', 'through'], ['size', 'resize'], ['fade', 'fade'], ['dress', 'shirt'], ['cua', 'computer'], ['worlds', 'boxes'],
];
/** Kinds of sound, each a switch under `worlds.desktop-pet.sounds.<kind>`: the kinds the pet page mutes by. */
const SOUND_KINDS = Object.keys(PAGE_SOUND_KINDS);
/** The speech's steps, their numbers and the range of a custom one (SPEECH_LEVELS, SPEECH_PITCH_HZ, SPEECH_RATE in the World's config.ts). */
const SPEECH_LEVELS = ['low', 'mid', 'high', 'custom'] as const;
const SPEECH_PITCH = { steps: { low: 300, mid: 400, high: 500 } as Record<string, number>, min: 200, max: 700 };
const SPEECH_RATE = { steps: { low: 10, mid: 13, high: 16 } as Record<string, number>, min: 6, max: 20 };
/** Most hover buttons (the World's MAX_HOVER_BUTTONS). */
const MAX_HOVER = 6;

interface ConfigEntry { group: { id: string }; values?: Record<string, unknown> }

/** The size range (as SCALE_MIN, SCALE_MAX in the World's config.ts) and where the slider's short stretch starts; the frame-rate choices, 0 following the display. */
const SCALE_MIN = .5, SCALE_SOFT_MAX = 2, SCALE_MAX = 10;
/** The halo's reach in pixels, as GLOW_MAX and GLOW_DEFAULT in the World's config.ts: 0 turns it off. */
const GLOW_MAX = 16, GLOW_DEFAULT = 7;
/** The range of the bubble and text sizes, as BUBBLE_SIZE_MIN and BUBBLE_SIZE_MAX in the World's config.ts; 1 is the bubbles as they were drawn. */
const BUBBLE_SIZE_MIN = .8, BUBBLE_SIZE_MAX = 1.6;
/** The range of Coo's bubble speed, as BUBBLE_SPEED_MIN and BUBBLE_SPEED_MAX in the World's config.ts; at 1 a bubble types 20 characters a second. */
const BUBBLE_SPEED_MIN = .5, BUBBLE_SPEED_MAX = 2;
/** The longest fixed bubble hold in seconds, as BUBBLE_HOLD_MAX in the World's config.ts; 固定 first shows HOLD_START, about the automatic hold of a 50-character line at bubble speed 1 (1.6 + 50 × .07). */
const BUBBLE_HOLD_MAX = 60, HOLD_START = 5;
const FRAME_RATES = [60, 120, 144, 0];
/** The transparency range in percent and its step, as FADE_MAX and FADE_STEP in the World's config.ts. */
const FADE_MAX = 95, FADE_STEP = 5;

/** While the size slider moves, at most one save per this many milliseconds. */
const SCALE_SEND_MS = 80;

const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** A new channel token in the Core's shape: 24 random bytes as base64url without padding. */
function newChannelToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function mount(ctx: PageContext): Promise<void> {
  const { ui, root, signal } = ctx;
  const opts = { signal };
  root.classList.add('home');

  /* ---------- habits ---------- */
  const habits = ui.sheet({ title: S.groupGeneral });
  const problem = actionProblem(ui, root.ownerDocument, signal);

  const language = ui.select({ onChange: (v) => void save(LANGUAGE_KEY, v, STATS_GROUP, language) });
  void get<{ options?: Array<{ value: string; label: string }> }>(LANGUAGE_OPTIONS, opts).then((d) => {
    const current = language.value;
    language.replaceChildren(...(d.options ?? []).map((o) => { const el = ui.h('option', null, o.label); el.value = o.value; return el; }));
    if (current) language.value = current;
  }).catch(() => {});
  const user = ui.input();
  void invokePanel<{ defaultUser?: string }>(PET_PAGE, 'pet', 'state', [], opts).then((s) => { if (s?.defaultUser) user.placeholder = s.defaultUser; }).catch(() => {});
  const botName = ui.input();
  botName.placeholder = DEFAULT_NAME;
  const autoUpdate = ui.checkbox(S.autoUpdate, { onChange: (on) => void save(AUTO_UPDATE_KEY, on, STATS_GROUP, autoUpdate.el) });
  const roam = ui.segmented([
    { value: 'free', label: S.roamFree }, { value: 'calm', label: S.roamCalm }, { value: 'off', label: S.roamOff },
  ], { size: 'sm', onSelect: (v) => void save(KEYS.roam, v, GROUP, roam.el) });
  const scaleText = ui.h('span', 'companion-rangeval');
  const scaleBox = ui.h('div', 'companion-rangebox');
  const scale = scaleSlider(root.ownerDocument, {
    className: 'companion-scale',
    min: SCALE_MIN, soft: SCALE_SOFT_MAX, max: SCALE_MAX, label: S.scale,
    room: () => scaleBox.clientWidth - scaleText.offsetWidth - 12,
    onInput: () => { showScale(); scaleTimer ??= setTimeout(sendScale, SCALE_SEND_MS); },
    onChange: () => { if (scaleTimer) clearTimeout(scaleTimer); sendScale(); },
  });
  scaleBox.append(scale.el, scaleText);
  new ResizeObserver(() => scale.relayout()).observe(scaleBox);
  // 外发光: the same slider in whole pixels, 0 (off) to GLOW_MAX; saved once a drag or a key press ends
  const glowLabel = (v: number) => (v > 0 ? S.glowPx(v) : S.glowOff);
  const glowText = ui.h('span', 'companion-rangeval');
  const glowBox = ui.h('div', 'companion-rangebox');
  const glow = scaleSlider(root.ownerDocument, {
    className: 'companion-scale',
    min: 0, soft: GLOW_MAX, max: GLOW_MAX, step: 1, label: S.glow, format: glowLabel,
    room: () => glowBox.clientWidth - glowText.offsetWidth - 12,
    onInput: () => showGlow(),
    onChange: () => { showGlow(); void save(KEYS.glow, glow.value, GROUP, glow.el); },
  });
  glowBox.append(glow.el, glowText);
  new ResizeObserver(() => glow.relayout()).observe(glowBox);
  const showGlow = () => { glowText.textContent = glowLabel(glow.value); };
  /**
   * 气泡尺寸, 字体尺寸 and 气泡速度 (factors in steps of .05), and 透明度 as usual and during full screen (whole percent, 0
   * opaque to FADE_MAX in steps of FADE_STEP): the same slider, the value shown as a percentage, saved once a drag or a
   * key press ends.
   */
  const percentSlider = (label: string, key: string, min: number, max: number, whole = false) => {
    const text = ui.h('span', 'companion-rangeval');
    const box = ui.h('div', 'companion-rangebox');
    const pct = (v: number) => `${whole ? v : Math.round(v * 100)}%`;
    const show = () => { text.textContent = pct(slider.value); };
    const slider = scaleSlider(root.ownerDocument, {
      className: 'companion-scale',
      min, soft: max, max, step: whole ? FADE_STEP : .05, label, format: pct,
      room: () => box.clientWidth - text.offsetWidth - 12,
      onInput: () => { show(); preview.refresh(); },
      onChange: () => { show(); preview.refresh(); void save(key, slider.value, GROUP, slider.el); },
    });
    box.append(slider.el, text);
    new ResizeObserver(() => slider.relayout()).observe(box);
    return { box, slider, show };
  };
  const fade = percentSlider(S.fade, KEYS.fade, 0, FADE_MAX, true);
  const fullscreenFade = percentSlider(S.fade, KEYS.fullscreenFade, 0, FADE_MAX, true);
  const bubbleSize = percentSlider(S.bubbleSize, KEYS.bubbleSize, BUBBLE_SIZE_MIN, BUBBLE_SIZE_MAX);
  const fontSize = percentSlider(S.fontSize, KEYS.fontSize, BUBBLE_SIZE_MIN, BUBBLE_SIZE_MAX);
  const bubbleSpeed = percentSlider(S.bubbleSpeed, KEYS.bubbleSpeed, BUBBLE_SPEED_MIN, BUBBLE_SPEED_MAX);
  /** 自动, saved as 0, or 固定 with its seconds beside it; 固定 starts from the seconds shown last. */
  const holdPicker = (label: string, key: string) => {
    const num = ui.input({ type: 'number' });
    num.min = '1'; num.max = String(BUBBLE_HOLD_MAX); num.step = '1'; num.value = String(HOLD_START);
    num.setAttribute('aria-label', label);
    const numBox = ui.h('div', 'companion-rangebox');
    numBox.append(num, ui.h('span', 'companion-rangeval', S.secondsUnit));
    numBox.hidden = true;
    const mode = ui.select({
      options: [{ value: 'auto', label: S.bubbleHoldAuto }, { value: 'fixed', label: S.bubbleHoldFixed }],
      onChange: (v) => {
        numBox.hidden = v === 'auto';
        if (v === 'fixed') num.dataset.saved = num.value;
        void save(key, v === 'auto' ? 0 : Number(num.value), GROUP, mode);
      },
    });
    mode.setAttribute('aria-label', label);
    num.addEventListener('change', () => {
      const n = Math.round(Number(num.value));
      if (num.value === '' || !Number.isFinite(n) || n < 1 || n > BUBBLE_HOLD_MAX) { num.value = num.dataset.saved ?? String(HOLD_START); return; }
      num.value = String(n);
      if (num.value !== num.dataset.saved) { num.dataset.saved = num.value; void save(key, n, GROUP, num); }
    }, { signal });
    num.addEventListener('keydown', (e) => { if (e.key === 'Enter') num.blur(); }, { signal });
    const box = ui.h('div', 'companion-switchbox companion-steps companion-inline');
    box.append(mode, numBox);
    const sync = (v: unknown) => {
      if (typeof v !== 'number') return;
      if (document.activeElement !== mode) { mode.value = v ? 'fixed' : 'auto'; numBox.hidden = !v; }
      if (v && document.activeElement !== num) num.value = num.dataset.saved = String(v);
    };
    const setEnabled = (on: boolean) => { mode.disabled = num.disabled = !on; };
    /** The hold shown: 0 for 自动, else the seconds last saved. */
    const value = () => (mode.value === 'auto' ? 0 : Number(num.dataset.saved ?? num.value) || 0);
    return { box, sync, setEnabled, value };
  };
  const sayHold = holdPicker(S.sayBubbleHold, KEYS.sayBubbleHoldSec);
  const saidHold = holdPicker(S.saidBubbleHold, KEYS.saidBubbleHoldSec);
  const frameRate = ui.segmented(FRAME_RATES.map((n) => ({ value: String(n), label: n ? String(n) : S.frameUnlimited })),
    { size: 'sm', onSelect: (v) => void save(KEYS.frameRate, Number(v), GROUP, frameRate.el) });
  const lockFps = ui.checkbox(S.lockFps, { onChange: (on) => void save(KEYS.lockFps, on, GROUP, lockFps.el) });
  // 动态效果: the three levels, and whether they follow the system; following it, the levels show the system's
  const view = root.ownerDocument.defaultView!;
  let motionChoice: MotionChoice = 'system';
  const showMotion = () => { motionLevels.setValue(motionLevel(view)); motionSystem.setChecked(motionChoice === 'system'); };
  const chooseMotion = (choice: MotionChoice, anchor: HTMLElement) => { motionChoice = useMotionChoice(view, choice); showMotion(); void save(MOTION_KEY, motionChoice, MOTION_GROUP, anchor); };
  const motionLevels = ui.segmented([{ value: 'low', label: S.motionLow }, { value: 'medium', label: S.motionMedium }, { value: 'high', label: S.motionHigh }],
    { size: 'sm', onSelect: (v) => chooseMotion(v as MotionChoice, motionLevels.el) });
  const motionSystem = ui.checkbox(S.motionSystem, { onChange: (on) => chooseMotion(on ? 'system' : motionLevel(view), motionSystem.el) });
  view.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener?.('change', () => showMotion(), { signal });
  const motionBox = ui.h('div', 'companion-switchbox companion-motion');
  motionBox.append(motionLevels.el, motionSystem.el);
  const hideFullscreen = ui.checkbox(S.hideFullscreen, { onChange: (on) => void save(KEYS.hideFullscreen, on, GROUP, hideFullscreen.el) });
  const passFullscreen = ui.checkbox(S.passFullscreen, { onChange: (on) => void save(KEYS.passFullscreen, on, GROUP, passFullscreen.el) });
  const fadeFullscreen = ui.checkbox(S.fadeFullscreen, {
    onChange: (on) => { fullscreenFade.box.hidden = !on; void save(KEYS.fadeFullscreen, on, GROUP, fadeFullscreen.el); },
  });
  const fullscreenChecks = ui.h('div', 'companion-checks');
  fullscreenChecks.append(hideFullscreen.el, passFullscreen.el, fadeFullscreen.el);
  // the transparency during full screen, under the switches while 变淡 is on
  const fullscreenBox = ui.h('div', 'companion-switchbox');
  fullscreenFade.box.hidden = true;
  fullscreenBox.append(fullscreenChecks, fullscreenFade.box);
  const hideFromCapture = ui.checkbox(S.hideFromCapture, { onChange: (on) => void save(KEYS.hideFromCapture, on, GROUP, hideFromCapture.el) });
  const overTaskbar = ui.checkbox(S.overTaskbar, { onChange: (on) => void save(KEYS.overTaskbar, on, GROUP, overTaskbar.el) });
  const remember = ui.checkbox(S.remember, { onChange: (on) => void save(KEYS.remember, on, GROUP, remember.el) });
  const dblclick = ui.checkbox(S.dblclick, { onChange: (on) => void save(KEYS.dblclick, on, GROUP, dblclick.el) });
  const statusBubble = ui.checkbox(S.statusBubble, { onChange: (on) => void save(KEYS.statusBubble, on, GROUP, statusBubble.el) });
  const saidBubbles = ui.checkbox(S.saidBubble, { onChange: (on) => { saidHold.setEnabled(on); preview.refresh(); void save(KEYS.saidBubbles, on, GROUP, saidBubbles.el); } });
  // the two rows below follow the pet panel's state; 「自定义…」 is picked by saving its popup
  let habit: Habits = { wake: { wakeOn: 'poke', wakeKinds: ['poke'] }, selfAdjust: { mode: 'default', custom: {} } };
  const wakeHint = ui.h('p', 'home-note');
  const wake = ui.segmented(WAKE_MODES.map((v) => ({ value: v, label: S.wakeModes[v] ?? v })), {
    size: 'sm',
    onSelect: (v) => {
      if (v === 'custom') return;
      habit.wake.wakeOn = v;
      renderHabits();
      void save(KEYS.wakeOn, v, GROUP, wake.el);
    },
  });
  const selfHint = ui.h('p', 'home-note');
  const selfMode = ui.segmented(SELF_MODES.map((v) => ({ value: v, label: S.selfModes[v] ?? v })), {
    size: 'sm',
    onSelect: (v) => {
      if (v === 'custom') return;
      habit.selfAdjust.mode = v;
      renderHabits();
      void save(KEYS.selfAdjust, v, GROUP, selfMode.el);
    },
  });
  // 「自定义…」 opens its popup each time, picked or not; the row shows it picked once the popup is saved
  wake.el.lastElementChild?.addEventListener('click', () => { renderHabits(); openWakePopup(); }, { signal });
  selfMode.el.lastElementChild?.addEventListener('click', () => { renderHabits(); openSelfPopup(); }, { signal });
  const directOf = (h: Habits) => (h.selfAdjust.mode === 'any' ? [...SELF_KEYS]
    : h.selfAdjust.mode === 'default' ? SELF_KEYS.filter((k) => SELF_DEFAULT.includes(k))
    : SELF_KEYS.filter((k) => h.selfAdjust.custom[k] ?? SELF_DEFAULT.includes(k)));
  function renderHabits(): void {
    const { wakeOn, wakeKinds } = habit.wake;
    wake.setValue(wakeOn);
    const kinds = TOUCH_KINDS.filter((k) => wakeKinds.includes(k)).map((k) => S.wakeKinds[k] ?? k);
    wakeHint.textContent = wakeOn !== 'custom' ? S.wakeHints[wakeOn] ?? '' : kinds.length ? S.wakeCustomHint(kinds) : S.wakeHints.none ?? '';
    const mode = habit.selfAdjust.mode;
    selfMode.setValue(mode);
    const direct = directOf(habit);
    const name = (k: string) => S.selfItems[k] ?? k;
    selfHint.textContent = mode !== 'custom' ? S.selfHints[mode] ?? ''
      : direct.length === SELF_KEYS.length ? S.selfHints.any ?? ''
      : S.selfCustomHint(direct.map(name), SELF_KEYS.filter((k) => !direct.includes(k)).map(name));
  }
  /** A popup of checkboxes; `onSave` gets the keys left checked. */
  function popup(title: string, note: string | null, items: ReadonlyArray<[key: string, label: string, on: boolean]>, onSave: (keys: string[]) => void): void {
    const body = ui.h('div', 'companion-popup');
    if (note) body.append(ui.h('p', 'home-note', note));
    const list = ui.h('div', 'companion-checks');
    const boxes = items.map(([key, label, on]) => {
      const c = ui.checkbox(label, { checked: on });
      list.append(c.el);
      return [key, c] as const;
    });
    const bar = ui.actions();
    const cancel = ui.button(S.popupCancel);
    const ok = ui.button(S.popupSave, { variant: 'primary' });
    bar.append(ui.h('span', 'grow'), cancel, ok);
    body.append(list, bar);
    const drawer = ui.drawer(title, body);
    cancel.addEventListener('click', () => drawer.dispose(), { signal });
    ok.addEventListener('click', () => {
      drawer.dispose();
      onSave(boxes.filter(([, c]) => c.checked).map(([key]) => key));
    }, { signal });
    boxes[0]?.[1].input.focus();
  }
  function openWakePopup(): void {
    const { wakeKinds } = habit.wake;
    popup(S.wakeTitle, null, TOUCH_KINDS.map((k) => [k, S.wakeKinds[k] ?? k, wakeKinds.includes(k)]), (kinds) => {
      habit.wake = { wakeOn: 'custom', wakeKinds: kinds };
      renderHabits();
      void callPet('setWakeKinds', [kinds], wake.el);
    });
  }
  function openSelfPopup(): void {
    // starts from what the mode in force lets Coo change directly; from `off`, from the custom picks
    const direct = habit.selfAdjust.mode === 'off' ? directOf({ ...habit, selfAdjust: { ...habit.selfAdjust, mode: 'custom' } }) : directOf(habit);
    popup(S.selfTitle, S.selfNote, SELF_KEYS.map((k) => [k, S.selfItems[k] ?? k, direct.includes(k)]), (keys) => {
      const custom = Object.fromEntries(SELF_KEYS.map((k) => [k, keys.includes(k)]));
      habit.selfAdjust = { mode: 'custom', custom };
      renderHabits();
      void callPet('setSelfAdjustCustom', [custom], selfMode.el);
    });
  }
  /**
   * A hotkey row (打字键, 暂停穿透键): the switch, and while it is on the keys, a button to set others and how they are
   * pressed. `method` is the pet panel's setter; `render` takes the state the panel gives back.
   */
  function keyRow(method: string, text: { on: string; hint: string; capture: string; presses: Record<number, string> }) {
    let state: KeyState = { enabled: false, hotkey: '', keyLabel: '', problem: null };
    const set = (patch: Partial<Pick<KeyState, 'enabled' | 'hotkey'>>, anchor: HTMLElement) => void callPet(method, [patch], anchor);
    const toggle = ui.checkbox(text.on, { onChange: (on) => set({ enabled: on }, toggle.el) });
    const name = ui.h('span', 'companion-rangeval');
    const change = ui.button(S.typeKeyChange, { size: 'sm' });
    const press = ui.select({ onChange: (v) => set({ hotkey: withTaps(splitTaps(state.hotkey).combo, Number(v)) }, press) });
    const keys = ui.h('div', 'companion-rangebox');
    keys.append(name, change, press);
    const box = ui.h('div', 'companion-switchbox');
    box.append(toggle.el, keys);
    const hint = ui.h('p', 'home-note');
    let capture: { stop(): void } | null = null;
    change.addEventListener('click', () => {
      if (capture) { capture.stop(); return; }
      name.textContent = '…';
      change.textContent = S.popupCancel;
      hint.textContent = text.capture;
      hint.classList.remove('bad');
      capture = captureKey(window, (combo) => {
        capture = null;
        change.textContent = S.typeKeyChange;
        // how the keys are pressed stays as picked
        if (combo) set({ hotkey: withTaps(combo, splitTaps(state.hotkey).taps) }, change);
        else render(state);
      });
    }, { signal });
    signal.addEventListener('abort', () => capture?.stop());
    function render(next: KeyState): void {
      state = next;
      toggle.setChecked(state.enabled);
      keys.hidden = !state.enabled;
      if (capture) return;
      name.textContent = state.keyLabel;
      // a key set to three presses in config.json keeps its choice; the row offers two or one
      const { taps } = splitTaps(state.hotkey);
      const presses = PRESSES.filter((n) => n < 3 || n === taps);
      if (press.dataset.list !== presses.join()) {
        press.dataset.list = presses.join();
        press.replaceChildren(...presses.map((n) => { const o = ui.h('option', null, text.presses[n] ?? String(n)); o.value = String(n); return o; }));
      }
      if (document.activeElement !== press) press.value = String(taps);
      const problem = state.enabled ? state.problem : null;
      hint.textContent = problem ?? text.hint;
      hint.classList.toggle('bad', !!problem);
    }
    return { box, hint, render };
  }
  const typeKey = keyRow('setTypeKey', { on: S.typeKey, hint: S.typeKeyHint, capture: S.typeKeyCapture, presses: S.typeKeyPresses });
  const throughPauseKey = keyRow('setThroughPauseKey', { on: S.throughPauseKey, hint: S.throughPauseKeyHint, capture: S.throughPauseKeyCapture, presses: S.throughPauseKeyPresses });
  const stats = ui.checkbox(S.stats, { onChange: (on) => void save(STATS_KEY, on, STATS_GROUP, stats.el) });
  const statsDoc = ui.h('a', 'home-link companion-statsdoc', S.statsDoc);
  statsDoc.href = STATS_DOC;
  statsDoc.target = '_blank';
  statsDoc.rel = 'noreferrer';
  const statsBox = ui.h('div', 'companion-switchbox');
  statsBox.append(stats.el, statsDoc);
  // hover buttons: one round toggle per action, in the menu's order; picked ones are lit
  let picked: string[] = [];
  const hoverBox = ui.h('div', 'companion-hoverpick');
  const hoverBtns = ACTIONS.map(([id, iconName]) => {
    const b = ui.h('button', 'companion-hoverbtn');
    b.type = 'button';
    b.title = S.actions[id] ?? id;
    b.setAttribute('aria-label', b.title);
    b.innerHTML = ICONS[iconName] ?? '';
    b.append(ui.h('span', 'companion-hoverlbl', S.actions[id] ?? id));
    b.addEventListener('click', async () => {
      const on = picked.includes(id);
      if (!on && picked.length >= MAX_HOVER) return;
      // the computer use button turns it on at once: added only once its risks are confirmed (features/cua); the picks
      // read again after the dialog, which the page's polling may have changed meanwhile
      if (id === 'cua' && !on && (!await cua.confirmHoverButton() || picked.includes(id) || picked.length >= MAX_HOVER)) return;
      // kept in the menu's order, whatever order they were picked in
      picked = ACTIONS.map(([a]) => a).filter((a) => (a === id ? !on : picked.includes(a)));
      renderHover();
      void save(KEYS.hover, picked.join(','), GROUP, b);
    });
    hoverBox.append(b);
    return [id, b] as const;
  });
  const renderHover = () => {
    for (const [id, b] of hoverBtns) {
      const on = picked.includes(id);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
      b.disabled = !on && picked.length >= MAX_HOVER;
    }
  };

  const row = (label: string, control: HTMLElement, hint?: string | HTMLElement | readonly string[]) => {
    const r = ui.h('div', 'companion-row');
    const l = ui.h('div', 'companion-label', label);
    const c = ui.h('div', 'companion-control');
    // the setting first, what it means under it
    c.append(control);
    if (hint) c.append(...typeof hint === 'string' ? [ui.h('p', 'home-note', hint)] : Array.isArray(hint) ? hint.map(text => ui.h('p', 'home-note', text)) : [hint as HTMLElement]);
    r.append(l, c);
    return r;
  };
  // the World declares these settings on Windows only; elsewhere their values never arrive and the row stays hidden
  const hideFullscreenRow = row(S.hideFullscreenLabel, fullscreenBox, [S.hideFullscreenHint, S.passFullscreenHint, S.fadeFullscreenHint]);
  hideFullscreenRow.hidden = true;
  const overTaskbarRow = row(S.overTaskbarLabel, overTaskbar.el, S.overTaskbarHint);
  overTaskbarRow.hidden = true;
  const hideFromCaptureRow = row(S.hideFromCaptureLabel, hideFromCapture.el, [S.hideFromCaptureHint, S.hideFromCaptureNvidiaHint]);
  hideFromCaptureRow.hidden = true;
  const autoUpdateRow = row(S.autoUpdateLabel, autoUpdate.el, S.autoUpdateHint);
  autoUpdateRow.hidden = true;
  const nativeWindow = root.ownerDocument.defaultView?.coopanionWindow;
  // the app's login item, read and written through the window's preload; absent in a browser and in a build that is not packaged
  const loginItem = nativeWindow?.loginItem;
  const launchAtLogin = ui.checkbox(S.launchAtLogin, { checked: loginItem?.get() ?? false, onChange: (on) => loginItem?.set(on) });
  const launchAtLoginRow = row(S.launchAtLoginLabel, launchAtLogin.el);
  launchAtLoginRow.hidden = !loginItem;
  // the local browser channel: the switch, the token the extension sends, and whether it is listening; an empty token is generated by the Core when the channel starts
  const browserChannel = ui.checkbox(S.browserChannel, {
    onChange: (on) => void save(BROWSER_CHANNEL_KEY, on, STATS_GROUP, browserChannel.el),
  });
  const channelToken = ui.input();
  channelToken.setAttribute('aria-label', S.browserChannelToken);
  channelToken.placeholder = S.browserChannelToken;
  const generateToken = ui.button(S.browserChannelGenerate, { size: 'sm' });
  const saveToken = () => {
    const token = channelToken.value.trim();
    channelToken.value = token;
    if (token === channelToken.dataset.saved) return;
    channelToken.dataset.saved = token;
    void save(BROWSER_CHANNEL_TOKEN_KEY, token, STATS_GROUP, channelToken);
  };
  channelToken.addEventListener('change', saveToken);
  channelToken.addEventListener('keydown', (e) => { if (e.key === 'Enter') channelToken.blur(); });
  generateToken.addEventListener('click', () => {
    channelToken.value = newChannelToken();
    saveToken();
  }, { signal });
  const tokenBox = ui.h('div', 'companion-rangebox');
  tokenBox.append(channelToken, ui.copyButton(() => channelToken.value), generateToken);
  const pageActions = ui.checkbox(S.browserChannelPageActions, {
    onChange: (on) => void save(BROWSER_CHANNEL_PAGE_ACTIONS_KEY, on, STATS_GROUP, pageActions.el),
  });
  const actConfirm = ui.input({ type: 'number' });
  actConfirm.min = '60'; actConfirm.max = '180'; actConfirm.step = '30';
  actConfirm.placeholder = '60';
  actConfirm.setAttribute('aria-label', S.browserChannelActConfirm);
  actConfirm.addEventListener('change', () => {
    const seconds = Math.round(Number(actConfirm.value));
    if (actConfirm.value === '' || !Number.isFinite(seconds) || seconds < 60 || seconds > 180) {
      actConfirm.value = actConfirm.dataset.saved ?? '60';
      return;
    }
    actConfirm.value = String(seconds);
    if (actConfirm.value !== actConfirm.dataset.saved) {
      actConfirm.dataset.saved = actConfirm.value;
      void save(BROWSER_CHANNEL_ACT_CONFIRM_KEY, seconds, STATS_GROUP, actConfirm);
    }
  }, { signal });
  actConfirm.addEventListener('keydown', (e) => { if (e.key === 'Enter') actConfirm.blur(); }, { signal });
  const actConfirmBox = ui.h('label', 'companion-rangebox');
  actConfirmBox.append(ui.h('span', null, S.browserChannelActConfirm), actConfirm, ui.h('span', 'companion-rangeval', S.secondsUnit));
  const channelState = ui.h('p', 'home-note', S.browserChannelOff);
  // until an extension connects: what the browser companion does, and the three steps to load it unpacked
  const channelCard = ui.h('div', 'companion-channelcard');
  channelCard.append(ui.h('p', null, S.browserChannelCardIntro));
  const channelSteps = ui.h('ol');
  channelSteps.append(
    ui.h('li', null, S.browserChannelCardStepFolder),
    ui.h('li', null, S.browserChannelCardStepLoad),
    ui.h('li', null, S.browserChannelCardStepToken),
  );
  const cardActions = ui.actions();
  const openExtensionFolder = ui.button(S.browserChannelCardOpenFolder, { size: 'sm' });
  openExtensionFolder.disabled = !nativeWindow?.extension;
  openExtensionFolder.addEventListener('click', () => nativeWindow?.extension?.openFolder(), { signal });
  const openEdgeExtensions = ui.button(S.browserChannelCardOpenEdge, { size: 'sm' });
  openEdgeExtensions.disabled = !nativeWindow?.extension;
  openEdgeExtensions.addEventListener('click', () => nativeWindow?.extension?.openExtensionsPage(), { signal });
  // `edge://` opens only inside Edge, so this button copies the address; the app says what is on the clipboard
  // (the folder's path, should that one fail to open)
  const stopCopied = nativeWindow?.extension?.onCopied?.((message) => ui.toast(message));
  signal.addEventListener('abort', () => stopCopied?.());
  cardActions.append(
    openExtensionFolder,
    ui.copyButton(() => channelToken.value, { label: S.browserChannelCardCopyToken, size: 'sm' }),
    openEdgeExtensions,
  );
  channelCard.append(channelSteps, cardActions);
  const channelConnectedLine = ui.h('p', 'home-note companion-channelline');
  channelConnectedLine.hidden = true;
  /** The channel's live state: off, listening with no extension, or the number of connections. */
  const showChannelState = (state: BrowserChannelState | null | undefined) => {
    const clients = typeof state?.clients === 'number' && state.clients > 0 ? state.clients : 0;
    channelState.textContent = state?.listening !== true ? S.browserChannelOff
      : clients > 0 ? S.browserChannelConnected(clients) : S.browserChannelWaiting;
    channelCard.hidden = clients > 0;
    channelConnectedLine.hidden = clients === 0;
    if (clients > 0) channelConnectedLine.textContent = S.browserChannelCardConnected(clients);
  };
  const channelBox = ui.h('div', 'companion-switchbox');
  channelBox.append(browserChannel.el, tokenBox, channelState, pageActions.el, actConfirmBox);
  const channelRow = row(S.browserChannelLabel, channelBox, [S.browserChannelHint, S.browserChannelTokenHint, S.browserChannelPageActionsHint, S.browserChannelActConfirmHint]);

  // sections: general, how Coo behaves and is reached, how it shows on the screen, sounds, computer use;
  // every row names its setting on the left, except one that only refines the row above it
  habits.body.append(
    row(S.language, language, S.languageHint),
    row(S.user, user, S.userHint),
    row(S.botName, botName, S.botNameHint),
    launchAtLoginRow,
    autoUpdateRow,
    row(S.statsLabel, statsBox, S.statsHint),
    channelRow,
    channelCard,
    channelConnectedLine,
  );
  const behavior = ui.sheet({ title: S.groupBehavior });
  behavior.body.append(
    row(S.roam, roam.el),
    row(S.wake, wake.el, wakeHint),
    row(S.self, selfMode.el, selfHint),
    row(S.hover, hoverBox, S.hoverHint(MAX_HOVER)),
    row(S.dblclickLabel, dblclick.el),
    row(S.typeKeyLabel, typeKey.box, typeKey.hint),
    row(S.throughPauseKeyLabel, throughPauseKey.box, throughPauseKey.hint),
  );
  // 气泡: how Coo's bubbles and yours look and how long they stay, with a sample at the end
  const bubbles = ui.sheet({ title: S.groupBubbles });
  const preview = bubblePreview(root.ownerDocument, signal, () => ({
    size: bubbleSize.slider.value, font: fontSize.slider.value, speed: bubbleSpeed.slider.value,
    sayHoldSec: sayHold.value(), saidHoldSec: saidHold.value(),
    status: statusBubble.checked, said: saidBubbles.checked,
  }));
  bubbles.body.append(
    row(S.bubbleSize, bubbleSize.box, S.bubbleSizeHint),
    row(S.fontSize, fontSize.box, S.fontSizeHint),
    row(S.bubbleSpeed, bubbleSpeed.box, S.bubbleSpeedHint),
    row(S.sayBubbleHold, sayHold.box, S.sayBubbleHoldHint),
    row(S.statusBubbleLabel, statusBubble.el, S.statusBubbleHint),
    row(S.saidBubbleLabel, saidBubbles.el),
    row(S.saidBubbleHold, saidHold.box, S.saidBubbleHint),
    row(S.previewLabel, preview.el),
  );
  const display = ui.sheet({ title: S.groupDisplay });
  display.body.append(
    row(S.scale, scaleBox),
    row(S.glow, glowBox, S.glowHint),
    row(S.fade, fade.box, S.fadeHint),
    row(S.frameRate, frameRate.el, S.frameRateHint),
    row('', lockFps.el, S.lockFpsHint),
    row(S.motion, motionBox, S.motionHint),
    hideFullscreenRow,
    overTaskbarRow,
    hideFromCaptureRow,
    row(S.rememberLabel, remember.el, S.rememberHint),
  );
  const heading = intro(ui, S.nav);
  root.append(heading, habits.el, behavior.el, display.el);

  /* ---------- sounds ---------- */
  const sounds = ui.sheet({ title: S.soundTitle });
  const sound = ui.checkbox(S.sound, { onChange: (on) => { void save(KEYS.sound, on, SOUND_GROUP, sound.el); renderKinds(); renderSpeech(); } });
  const kindBox = ui.h('div', 'companion-checks');
  const kinds = SOUND_KINDS.map((kind) => {
    const [label, what] = S.kinds[kind] ?? [kind, ''];
    const c = ui.checkbox(label, { title: what, onChange: (on) => { void save(`${K}.sounds.${kind}`, on, SOUND_GROUP, c.el); renderSpeech(); } });
    kindBox.append(c.el);
    return [kind, c] as const;
  });
  const pan = ui.checkbox(S.pan, { onChange: (on) => { void save(KEYS.panByPosition, on, SOUND_GROUP, pan.el); } });
  // 音量: the same slider in whole percent, 0 to 100; saved once a drag or a key press ends
  const volumeText = ui.h('span', 'companion-rangeval');
  const volumeBox = ui.h('div', 'companion-rangebox');
  const volume = scaleSlider(root.ownerDocument, {
    className: 'companion-scale',
    min: 0, soft: 100, max: 100, step: 1, label: S.volume, format: (v) => `${v}%`,
    room: () => volumeBox.clientWidth - volumeText.offsetWidth - 12,
    onInput: () => showVolume(),
    onChange: () => { showVolume(); void save(KEYS.volume, volume.value, SOUND_GROUP, volume.el); },
  });
  volumeBox.append(volume.el, volumeText);
  new ResizeObserver(() => volume.relayout()).observe(volumeBox);
  const showVolume = () => { volumeText.textContent = `${volume.value}%`; };
  const volumeRow = row(S.volume, volumeBox);
  // the kinds, the volume and the panning only matter while sounds play at all
  const renderKinds = () => {
    for (const [, c] of kinds) c.input.disabled = !sound.checked;
    pan.input.disabled = !sound.checked;
    volumeRow.classList.toggle('is-off', !sound.checked);
  };
  const snore = ui.input({ type: 'number' });
  snore.min = '0'; snore.max = '3600'; snore.step = '1';
  const snoreBox = ui.h('div', 'companion-rangebox');
  snoreBox.append(snore, ui.h('span', 'companion-rangeval', S.secondsUnit));
  sounds.body.append(
    row(S.soundLabel, sound.el, S.worldScope),
    volumeRow,
    row(S.soundKinds, kindBox, S.soundKindsHint),
    row(S.snore, snoreBox, S.snoreHint),
    row(S.panLabel, pan.el, S.panHint),
  );
  /* ---------- speech ---------- */
  const speechSheet = ui.sheet({ title: S.speechTitle });
  const speech = ui.checkbox(S.speech, { onChange: (on) => { void save(KEYS.speech, on, SOUND_GROUP, speech.el); renderSpeech(); } });
  /** A step picker with the custom number under it, shown while 自定义 is picked. */
  const stepPicker = (labels: Record<string, string>, levelKey: string, numKey: string, range: typeof SPEECH_PITCH, unit: string) => {
    let level = 'mid';
    const num = ui.input({ type: 'number' });
    num.min = String(range.min); num.max = String(range.max); num.step = '1';
    const numBox = ui.h('div', 'companion-rangebox');
    numBox.append(num, ui.h('span', 'companion-rangeval', unit));
    const seg = ui.segmented(SPEECH_LEVELS.map((v) => ({ value: v, label: labels[v] ?? v })), {
      size: 'sm',
      onSelect: (v) => {
        if (v === 'custom') {
          // the custom number starts from the step it leaves
          num.value = num.dataset.saved = String(range.steps[level] ?? range.steps.mid);
          void saveAll({ [levelKey]: v, [numKey]: Number(num.value) }, SOUND_GROUP, seg.el);
        } else void save(levelKey, v, SOUND_GROUP, seg.el);
        level = v;
        numBox.hidden = v !== 'custom';
      },
    });
    num.addEventListener('change', () => {
      const n = Math.round(Number(num.value));
      if (num.value === '' || !Number.isFinite(n) || n < range.min || n > range.max) { num.value = num.dataset.saved ?? ''; return; }
      num.value = String(n);
      if (num.value !== num.dataset.saved) { num.dataset.saved = num.value; void save(numKey, n, SOUND_GROUP, num); }
    }, { signal });
    num.addEventListener('keydown', (e) => { if (e.key === 'Enter') num.blur(); }, { signal });
    const box = ui.h('div', 'companion-switchbox companion-steps');
    box.append(seg.el, numBox);
    numBox.hidden = true;
    const sync = (values: Record<string, unknown>) => {
      if (typeof values[levelKey] === 'string') { level = values[levelKey] as string; seg.setValue(level); numBox.hidden = level !== 'custom'; }
      if (typeof values[numKey] === 'number' && document.activeElement !== num) num.value = num.dataset.saved = String(values[numKey]);
    };
    const setEnabled = (on: boolean) => {
      for (const b of seg.el.querySelectorAll('button')) b.disabled = !on;
      num.disabled = !on;
    };
    return { box, sync, setEnabled };
  };
  const pitch = stepPicker(S.speechPitchLevels, KEYS.speechPitch, KEYS.speechPitchHz, SPEECH_PITCH, 'Hz');
  const speed = stepPicker(S.speechSpeedLevels, KEYS.speechSpeed, KEYS.speechRate, SPEECH_RATE, S.speechRateUnit);
  const pitchRow = row(S.speechPitch, pitch.box);
  const speedRow = row(S.speechSpeed, speed.box);
  // the speech only plays while sounds and the 说话 kind are on; pitch and speed only matter while it plays
  const renderSpeech = () => {
    speech.input.disabled = !sound.checked;
    const talk = kinds.find(([kind]) => kind === 'talk')![1];
    const audible = sound.checked && talk.checked && speech.checked;
    for (const [r, picker] of [[pitchRow, pitch], [speedRow, speed]] as const) {
      picker.setEnabled(audible);
      r.classList.toggle('is-off', !audible);
    }
  };
  speechSheet.body.append(
    row(S.speechTitle, speech.el, [S.speechHint, S.worldScope]),
    pitchRow,
    speedRow,
  );
  const cua = cuaSection(ctx, row);
  root.append(sounds.el, bubbles.el, speechSheet.el, cua.el);

  /* ---------- other: the OBS overlay, the context ring ---------- */
  const other = ui.sheet({ title: S.groupOther });
  const overlay = ui.checkbox(S.overlay, { onChange: (on) => { overlayUrlBox.hidden = !on || !overlayUrl.value; void save(KEYS.overlay, on, GROUP, overlay.el); } });
  // the address to paste into OBS, while the overlay is exported
  const overlayUrl = ui.input();
  overlayUrl.readOnly = true;
  const overlayUrlBox = ui.h('div', 'companion-rangebox');
  overlayUrlBox.append(overlayUrl, ui.copyButton(() => overlayUrl.value));
  overlayUrlBox.hidden = true;
  const overlayBox = ui.h('div', 'companion-switchbox');
  overlayBox.append(overlay.el, overlayUrlBox);
  const ring = ui.checkbox(S.ring, { onChange: (on) => void save(RING_KEY, on, STATS_GROUP, ring.el) });
  other.body.append(
    row(S.overlayLabel, overlayBox, S.overlayHint),
    row(S.ringLabel, ring.el, S.ringHint),
  );
  root.append(other.el);

  // the page is long: tabs under its title jump to each section, as other pages' tabs switch their views
  heading.append(sectionTabs(root.ownerDocument, signal, root, [
    { value: 'general', label: S.groupGeneral, el: habits.el },
    { value: 'behavior', label: S.groupBehavior, el: behavior.el },
    { value: 'display', label: S.groupDisplay, el: display.el },
    { value: 'sounds', label: S.soundTitle, el: sounds.el },
    { value: 'bubbles', label: S.groupBubbles, el: bubbles.el },
    { value: 'speech', label: S.speechTitle, el: speechSheet.el },
    { value: 'cua', label: CUA.title, el: cua.el },
    { value: 'other', label: S.groupOther, el: other.el },
  ]).el);

  /* ---------- behaviour ---------- */
  const save = (key: string, value: string | number | boolean, group: string, anchor: HTMLElement) => saveAll({ [key]: value }, group, anchor);
  /** Whether the values were saved. */
  async function saveAll(values: Record<string, string | number | boolean>, group: string, anchor: HTMLElement): Promise<boolean> {
    try {
      await setConfig(group, values, opts);
      return true;
    } catch (err) {
      if (signal.aborted) return false;
      problem(anchor, S.saveFailed(errText(err)));
      return false;
    }
  }
  /** The rows follow the state returned by the pet panel. */
  const callPet = async (method: string, args: unknown[], anchor: HTMLElement) => {
    try {
      const state = await invokePanel<HabitState>(PET_PAGE, 'pet', method, args, opts);
      takeHabits(state);
    } catch (err) {
      if (signal.aborted) return;
      problem(anchor, S.saveFailed(errText(err)));
    }
  };
  function takeHabits(state: HabitState | null | undefined): void {
    if (state?.typeKey) typeKey.render(state.typeKey);
    if (state?.throughPauseKey) throughPauseKey.render(state.throughPauseKey);
    if (!state?.wake || !state.selfAdjust) return;
    habit = { wake: state.wake, selfAdjust: state.selfAdjust };
    renderHabits();
  }
  function showScale(): void { scaleText.textContent = `${Math.round(scale.value * 100)}%`; }
  // saved while the slider moves, so the pet on the desktop grows and shrinks with it
  let scaleTimer: ReturnType<typeof setTimeout> | null = null;
  let scaleSent = NaN;
  function sendScale(): void {
    scaleTimer = null;
    if (scale.value === scaleSent) return;
    scaleSent = scale.value;
    void save(KEYS.scale, scale.value, GROUP, scale.el);
  }
  signal.addEventListener('abort', () => { if (scaleTimer) clearTimeout(scaleTimer); });
  const saveUser = () => {
    const name = user.value.trim();
    if (name && name !== user.dataset.saved) { user.dataset.saved = name; void save(KEYS.user, name, GROUP, user); }
  };
  user.addEventListener('change', saveUser);
  user.addEventListener('keydown', (e) => { if (e.key === 'Enter') user.blur(); });
  botName.addEventListener('change', () => {
    const name = botName.value.trim() || DEFAULT_NAME;
    botName.value = name;
    if (name === botName.dataset.saved) return;
    botName.dataset.saved = name;
    void save(NAME_KEY, name, NAME_GROUP, botName).then((saved) => { if (saved) announceName(name); });
  });
  botName.addEventListener('keydown', (e) => { if (e.key === 'Enter') botName.blur(); });
  snore.addEventListener('change', () => {
    const n = Math.round(Number(snore.value));
    if (snore.value === '' || !Number.isFinite(n) || n < 0 || n > 3600) { snore.value = snore.dataset.saved ?? '0'; return; }
    snore.value = String(n);
    if (snore.value !== snore.dataset.saved) { snore.dataset.saved = snore.value; void save(KEYS.snoreSeconds, n, SOUND_GROUP, snore); }
  });
  snore.addEventListener('keydown', (e) => { if (e.key === 'Enter') snore.blur(); });

  const refreshValues = async () => {
    // with the OBS overlay page while it is exported
    const habitState = invokePanel<HabitState & { overlayUrl?: string | null }>(PET_PAGE, 'pet', 'state', [], opts).catch(() => null);
    let values: Record<string, unknown> = {};
    let soundValues: Record<string, unknown> = {};
    let statsValues: Record<string, unknown> = {};
    let nameValues: Record<string, unknown> = {};
    try {
      const d = await get<{ groups?: ConfigEntry[] }>('/api/config', opts);
      values = d.groups?.find((g) => g.group.id === GROUP)?.values ?? {};
      soundValues = d.groups?.find((g) => g.group.id === SOUND_GROUP)?.values ?? {};
      statsValues = d.groups?.find((g) => g.group.id === STATS_GROUP)?.values ?? {};
      nameValues = d.groups?.find((g) => g.group.id === NAME_GROUP)?.values ?? {};
      cua.sync(d.groups?.find((g) => g.group.id === CUA_GROUP)?.values ?? {});
    } catch { return; }
    showChannelState(await readBrowserChannel(opts));
    if (typeof statsValues[STATS_KEY] === 'boolean') stats.setChecked(statsValues[STATS_KEY] as boolean);
    autoUpdateRow.hidden = typeof statsValues[AUTO_UPDATE_KEY] !== 'boolean';
    if (!autoUpdateRow.hidden) autoUpdate.setChecked(statsValues[AUTO_UPDATE_KEY] as boolean);
    ring.setChecked(statsValues[RING_KEY] === true);
    browserChannel.setChecked(statsValues[BROWSER_CHANNEL_KEY] === true);
    pageActions.setChecked(statsValues[BROWSER_CHANNEL_PAGE_ACTIONS_KEY] === true);
    const actConfirmSeconds = statsValues[BROWSER_CHANNEL_ACT_CONFIRM_KEY];
    const actConfirmValue = typeof actConfirmSeconds === 'number' && Number.isFinite(actConfirmSeconds)
      ? Math.min(180, Math.max(60, Math.round(actConfirmSeconds)))
      : 60;
    if (document.activeElement !== actConfirm) {
      actConfirm.value = String(actConfirmValue);
      actConfirm.dataset.saved = actConfirm.value;
    }
    if (typeof statsValues[BROWSER_CHANNEL_TOKEN_KEY] === 'string' && document.activeElement !== channelToken) {
      channelToken.value = statsValues[BROWSER_CHANNEL_TOKEN_KEY] as string;
      channelToken.dataset.saved = channelToken.value;
    }
    if (typeof statsValues[LANGUAGE_KEY] === 'string' && document.activeElement !== language) {
      // before the choices arrive the select keeps the value as a lone option
      if (![...language.options].some((o) => o.value === statsValues[LANGUAGE_KEY])) language.append(Object.assign(ui.h('option', null, statsValues[LANGUAGE_KEY] as string), { value: statsValues[LANGUAGE_KEY] as string }));
      language.value = statsValues[LANGUAGE_KEY] as string;
    }
    const active = document.activeElement;
    if (typeof values[KEYS.user] === 'string' && active !== user) {
      user.value = values[KEYS.user] as string;
      user.dataset.saved = user.value;
    }
    if (typeof nameValues[NAME_KEY] === 'string' && active !== botName) {
      botName.value = nameValues[NAME_KEY] as string;
      botName.dataset.saved = botName.value;
    }
    if (typeof values[KEYS.roam] === 'string') roam.setValue(values[KEYS.roam] as string);
    if (typeof values[KEYS.scale] === 'number' && !scale.active && active !== scale.el) { scale.set(values[KEYS.scale] as number); scaleSent = scale.value; showScale(); }
    if (!glow.active && active !== glow.el) { glow.set(typeof values[KEYS.glow] === 'number' ? values[KEYS.glow] as number : GLOW_DEFAULT); showGlow(); }
    for (const [s, key] of [[fade, KEYS.fade], [fullscreenFade, KEYS.fullscreenFade]] as const) {
      if (typeof values[key] === 'number' && !s.slider.active && active !== s.slider.el) { s.slider.set(values[key] as number); s.show(); }
    }
    for (const [s, key] of [[bubbleSize, KEYS.bubbleSize], [fontSize, KEYS.fontSize], [bubbleSpeed, KEYS.bubbleSpeed]] as const) {
      if (!s.slider.active && active !== s.slider.el) { s.slider.set(typeof values[key] === 'number' ? values[key] as number : 1); s.show(); }
    }
    if (typeof values[KEYS.frameRate] === 'number') frameRate.setValue(String(values[KEYS.frameRate]));
    if (typeof soundValues[KEYS.sound] === 'boolean') sound.setChecked(soundValues[KEYS.sound] as boolean);
    for (const [kind, c] of kinds) {
      const v = soundValues[`${K}.sounds.${kind}`];
      if (typeof v === 'boolean') c.setChecked(v);
    }
    if (typeof soundValues[KEYS.panByPosition] === 'boolean') pan.setChecked(soundValues[KEYS.panByPosition] as boolean);
    if (typeof soundValues[KEYS.volume] === 'number' && !volume.active && active !== volume.el) { volume.set(soundValues[KEYS.volume] as number); showVolume(); }
    renderKinds();
    if (typeof soundValues[KEYS.speech] === 'boolean') speech.setChecked(soundValues[KEYS.speech] as boolean);
    pitch.sync(soundValues);
    speed.sync(soundValues);
    renderSpeech();
    if (typeof soundValues[KEYS.snoreSeconds] === 'number' && active !== snore) {
      snore.value = String(soundValues[KEYS.snoreSeconds]);
      snore.dataset.saved = snore.value;
    }
    if (typeof values[KEYS.lockFps] === 'boolean') lockFps.setChecked(values[KEYS.lockFps] as boolean);
    motionChoice = useMotionChoice(view, values[MOTION_KEY]);
    showMotion();
    if (typeof values[KEYS.hideFullscreen] === 'boolean') { hideFullscreen.setChecked(values[KEYS.hideFullscreen] as boolean); hideFullscreenRow.hidden = false; }
    if (typeof values[KEYS.passFullscreen] === 'boolean') passFullscreen.setChecked(values[KEYS.passFullscreen] as boolean);
    if (typeof values[KEYS.fadeFullscreen] === 'boolean') { fadeFullscreen.setChecked(values[KEYS.fadeFullscreen] as boolean); fullscreenFade.box.hidden = !values[KEYS.fadeFullscreen]; }
    if (typeof values[KEYS.overTaskbar] === 'boolean') { overTaskbar.setChecked(values[KEYS.overTaskbar] as boolean); overTaskbarRow.hidden = false; }
    if (typeof values[KEYS.hideFromCapture] === 'boolean') { hideFromCapture.setChecked(values[KEYS.hideFromCapture] as boolean); hideFromCaptureRow.hidden = false; }
    if (typeof values[KEYS.remember] === 'boolean') remember.setChecked(values[KEYS.remember] as boolean);
    if (typeof values[KEYS.dblclick] === 'boolean') dblclick.setChecked(values[KEYS.dblclick] as boolean);
    if (typeof values[KEYS.statusBubble] === 'boolean') statusBubble.setChecked(values[KEYS.statusBubble] as boolean);
    if (typeof values[KEYS.saidBubbles] === 'boolean') saidBubbles.setChecked(values[KEYS.saidBubbles] as boolean);
    saidHold.setEnabled(saidBubbles.checked);
    sayHold.sync(values[KEYS.sayBubbleHoldSec]);
    saidHold.sync(values[KEYS.saidBubbleHoldSec]);
    if (typeof values[KEYS.overlay] === 'boolean') overlay.setChecked(values[KEYS.overlay] as boolean);
    // a popup open over the page keeps the rows as they are until it is saved or closed
    const state = await habitState;
    if (!root.ownerDocument.querySelector('.companion-popup')) takeHabits(state);
    overlayUrl.value = state?.overlayUrl ?? '';
    overlayUrlBox.hidden = !overlay.checked || !overlayUrl.value;
    preview.refresh();
    if (typeof values[KEYS.hover] === 'string') {
      picked = (values[KEYS.hover] as string).split(',').map((x) => x.trim()).filter((x) => ACTIONS.some(([a]) => a === x));
      renderHover();
    }
  };

  await refreshValues();
  ctx.lifecycle.interval(() => void refreshValues(), 3000);
}

export const petPage: Page = {
  route: 'pet',
  label: S.nav,
  icon: 'bot',
  mount,
};
