/**
 * 「习惯」: the everyday settings of the desktop pet, in sections: 通用 (language, what Coo calls you, Coo's
 * name, start at login (the app's login item, through the window's preload), automatic updates and anonymous usage statistics in the `companion` group), 行为与互动,
 * 气泡 (the bubbles' size, text size, speed and holds, the status and input bubbles, and a sample under them: bubble-preview.ts), 显示,
 * 音效, 说话声, 其他设备 (features/devices, where Core has Cortico Link), 电脑操作 (features/cua) and 其他 (the OBS overlay, the Chat page's context ring). Tabs under the title jump to each section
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
 * The first row is the app language (`language` in Core's own group), listed by the names the
 * Core gives (`/api/config/options/core.language`). A change applies at once: the pet tells the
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

import { S as COMMON } from '../../base/ui/strings.ts';
import { asSwitch, optionRow } from '../../../shared/ui/setting-row.ts';
import { errText } from '../../../shared/ui/errors.ts';
import { actionProblem, readFeedback } from '../../base/ui/problem.ts';
import { ICONS } from 'cortico-world-coopanion/web/ui.js';
import { SOUND_KINDS as PAGE_SOUND_KINDS } from 'cortico-world-coopanion/web/sound.js';
import { captureKey, PRESSES, splitTaps, withTaps } from 'cortico-world-coopanion/webui/key-capture.ts';
import { get, invokePanel, setConfig } from '../../base/api.ts';
import type { Page, PageContext } from '../../base/page.ts';
import { intro } from '../intro.ts';
import { sectionTabs } from '../../base/ui/section-tabs.ts';
import { CUA_GROUP, cuaSection } from '../cua/index.ts';
import { S as CUA } from '../cua/strings.ts';
import { devicesSection } from '../devices/index.ts';
import { S as DEVICES } from '../devices/strings.ts';
import { announceName } from '../bot-name.ts';
import { valueSlider, type ValueSlider } from 'cortico-world-coopanion/web/scale-slider.js';
import { BUBBLE_SIZE_MAX, BUBBLE_SIZE_MIN, BUBBLE_SPEED_MAX, BUBBLE_SPEED_MIN, FADE_MAX, FADE_STEP, GLOW_DEFAULT, GLOW_MAX, SCALE_MAX, SCALE_MIN, SCALE_SOFT_MAX } from './ranges.ts';
import { holdPicker } from './hold-picker.ts';
import { S } from './strings.ts';
import { foldTo, motionLevel } from '../../base/motion.ts';
import { MOTION_GROUP, MOTION_KEY, useMotionChoice } from '../../base/motion-choice.ts';
import type { MotionChoice } from 'cortico-world-coopanion/web/motion-level.js';
import { bubblePreview } from './bubble-preview.ts';

const GROUP = 'world:desktop-pet';
const SOUND_GROUP = 'world:desktop-pet:sound';
const APP_GROUP = 'world:desktop-pet:app';
const STATS_KEY = 'worlds.desktop-pet.telemetry';
const AUTO_UPDATE_KEY = 'worlds.desktop-pet.autoUpdate';
const STATS_DOC = 'https://github.com/Pal-AI-Lab/Coopanion/blob/main/docs/TELEMETRY.md';
/** Whether the Chat page shows its context ring (features/chat/context.ts), in the `companion` group; off by default. */
const RING_KEY = 'worlds.desktop-pet.contextRing';
/** The app language: a key of Core's own group, as the bot's name is, its choices from the Core. */
const LANGUAGE_KEY = 'language';
const LANGUAGE_OPTIONS = '/api/config/options/core.language';
/** The bot's name: a key of Core's own group; cleared, it is Coopanion's default (DISPLAY_NAME in packages/cortico-bot-coo). */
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

type Hint = string | HTMLElement | readonly string[];
/** How the page's sections (features/devices and features/cua too) make their rows. */
export interface Rows {
  row(label: string, control: HTMLElement, hint?: Hint): HTMLElement;
  wideRow(label: string, control: HTMLElement, hint?: Hint): HTMLElement;
  switchRow(box: { el: HTMLElement; input: HTMLInputElement }, hint?: Hint, options?: { beside?: HTMLElement }): HTMLElement;
}

interface ConfigEntry { group: { id: string }; values?: Record<string, unknown> }

/** The frame-rate choices, 0 following the display. */
const FRAME_RATES = [60, 120, 144, 0];

/** While the size slider moves, at most one save per this many milliseconds. */
const SCALE_SEND_MS = 80;


async function mount(ctx: PageContext): Promise<void> {
  const { ui, root, signal } = ctx;
  const opts = { signal };
  root.classList.add('home');

  /* ---------- habits ---------- */
  const habits = ui.sheet({ title: S.groupGeneral });
  const problem = actionProblem(ui, root.ownerDocument, signal);

  const language = ui.select({ onChange: (v) => void save(LANGUAGE_KEY, v, NAME_GROUP, language) });
  void get<{ options?: Array<{ value: string; label: string }> }>(LANGUAGE_OPTIONS, opts).then((d) => {
    const current = language.value;
    language.replaceChildren(...(d.options ?? []).map((o) => { const el = ui.h('option', null, o.label); el.value = o.value; return el; }));
    if (current) language.value = current;
  }).catch(() => {});
  const user = ui.input();
  void invokePanel<{ defaultUser?: string }>(PET_PAGE, 'pet', 'state', [], opts).then((s) => { if (s?.defaultUser) user.placeholder = s.defaultUser; }).catch(() => {});
  const botName = ui.input();
  botName.placeholder = DEFAULT_NAME;
  const autoUpdate = ui.checkbox(S.autoUpdate, { onChange: (on) => void save(AUTO_UPDATE_KEY, on, APP_GROUP, autoUpdate.el) });
  const roam = ui.segmented([
    { value: 'free', label: S.roamFree }, { value: 'calm', label: S.roamCalm }, { value: 'off', label: S.roamOff },
  ], { size: 'sm', onSelect: (v) => void save(KEYS.roam, v, GROUP, roam.el) });
  const scale = valueSlider(root.ownerDocument, {
    min: SCALE_MIN, soft: SCALE_SOFT_MAX, max: SCALE_MAX, label: S.scale,
    onInput: () => { scaleTimer ??= setTimeout(sendScale, SCALE_SEND_MS); },
    onChange: () => { if (scaleTimer) clearTimeout(scaleTimer); sendScale(); },
  });
  /** A slider with one plain stretch, saved to `key` once a drag or a key press ends. */
  const plainSlider = (label: string, key: string, group: string, range: { min: number; max: number; step: number; format(v: number): string }, onInput?: () => void) => {
    const slider: ValueSlider = valueSlider(root.ownerDocument, {
      ...range, soft: range.max, label, onInput,
      onChange: () => { onInput?.(); void save(key, slider.value, group, slider.el); },
    });
    return slider;
  };
  // 外发光: whole pixels, 0 (off) to GLOW_MAX
  const glow = plainSlider(S.glow, KEYS.glow, GROUP, { min: 0, max: GLOW_MAX, step: 1, format: (v) => (v > 0 ? S.glowPx(v) : S.glowOff) });
  /**
   * 气泡尺寸, 字体尺寸 and 气泡速度 (factors in steps of .05), and 透明度 as usual and during full screen (whole percent, 0
   * opaque to FADE_MAX in steps of FADE_STEP), as percentages; the bubble sample follows them.
   */
  const percentSlider = (label: string, key: string, min: number, max: number, whole = false) =>
    plainSlider(label, key, GROUP, { min, max, step: whole ? FADE_STEP : .05, format: (v) => `${whole ? v : Math.round(v * 100)}%` }, () => preview.refresh());
  const fade = percentSlider(S.fade, KEYS.fade, 0, FADE_MAX, true);
  const fullscreenFade = percentSlider(S.fade, KEYS.fullscreenFade, 0, FADE_MAX, true);
  const bubbleSize = percentSlider(S.bubbleSize, KEYS.bubbleSize, BUBBLE_SIZE_MIN, BUBBLE_SIZE_MAX);
  const fontSize = percentSlider(S.fontSize, KEYS.fontSize, BUBBLE_SIZE_MIN, BUBBLE_SIZE_MAX);
  const bubbleSpeed = percentSlider(S.bubbleSpeed, KEYS.bubbleSpeed, BUBBLE_SPEED_MIN, BUBBLE_SPEED_MAX);
  const sayHold = holdPicker(ui, S.sayBubbleHold, signal, (v, el) => void save(KEYS.sayBubbleHoldSec, v, GROUP, el));
  const saidHold = holdPicker(ui, S.saidBubbleHold, signal, (v, el) => void save(KEYS.saidBubbleHoldSec, v, GROUP, el));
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
  const motionBox = ui.h('div', 'companion-motion');
  asSwitch(motionSystem.input);
  motionBox.append(motionLevels.el, motionSystem.el);
  const hideFullscreen = ui.checkbox(S.hideFullscreen, { onChange: (on) => void save(KEYS.hideFullscreen, on, GROUP, hideFullscreen.el) });
  const passFullscreen = ui.checkbox(S.passFullscreen, { onChange: (on) => void save(KEYS.passFullscreen, on, GROUP, passFullscreen.el) });
  const fadeFullscreen = ui.checkbox(S.fadeFullscreen, {
    onChange: (on) => { foldTo(fullscreenFade.box, on); void save(KEYS.fadeFullscreen, on, GROUP, fadeFullscreen.el); },
  });
  // one choice a line, what it means to its right; the transparency during full screen under 变淡's while that is on
  const fullscreenBox = ui.h('div', 'companion-checks companion-checklines');
  fullscreenFade.box.hidden = true;
  for (const [check, hint] of [[hideFullscreen, S.hideFullscreenHint], [passFullscreen, S.passFullscreenHint], [fadeFullscreen, S.fadeFullscreenHint]] as const) {
    fullscreenBox.append(check.el, ui.h('p', 'home-note', hint));
  }
  fullscreenBox.append(fullscreenFade.box);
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
    const ok = ui.button(COMMON.save, { variant: 'primary' });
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
  function keyRow(method: string, text: { name: string; hint: string; capture: string; presses: Record<number, string> }) {
    let state: KeyState = { enabled: false, hotkey: '', keyLabel: '', problem: null };
    let capture: { stop(): void } | null = null;
    const set = (patch: Partial<Pick<KeyState, 'enabled' | 'hotkey'>>, anchor: HTMLElement) => void callPet(method, [patch], anchor);
    const toggle = ui.checkbox(text.name, { onChange: (on) => { capture?.stop(); set({ enabled: on }, toggle.el); } });
    const keyName = ui.h('span', 'companion-rangeval');
    const change = ui.button(S.typeKeyChange, { size: 'sm' });
    const press = ui.select({ onChange: (v) => set({ hotkey: withTaps(splitTaps(state.hotkey).combo, Number(v)) }, press) });
    const keys = ui.h('div', 'companion-rangebox');
    keys.append(keyName, change, press);
    const hint = ui.h('p', 'home-note');
    change.addEventListener('click', () => {
      if (capture) { capture.stop(); return; }
      keyName.textContent = '…';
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
      foldTo(keys, state.enabled);
      if (capture) return;
      keyName.textContent = state.keyLabel;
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
    return { toggle, keys, hint, render };
  }
  const typeKey = keyRow('setTypeKey', { name: S.typeKeyLabel, hint: S.typeKeyHint, capture: S.typeKeyCapture, presses: S.typeKeyPresses });
  const throughPauseKey = keyRow('setThroughPauseKey', { name: S.throughPauseKeyLabel, hint: S.throughPauseKeyHint, capture: S.throughPauseKeyCapture, presses: S.throughPauseKeyPresses });
  const stats = ui.checkbox(S.stats, { onChange: (on) => void save(STATS_KEY, on, APP_GROUP, stats.el) });
  const statsDoc = ui.h('a', 'home-link companion-statsdoc', S.statsDoc);
  statsDoc.href = STATS_DOC;
  statsDoc.target = '_blank';
  statsDoc.rel = 'noreferrer';
  // hover buttons: one round toggle per action, in the menu's order; picked ones are lit
  let picked: string[] = [];
  const hoverBox = ui.h('div', 'companion-hoverpick');
  const hoverBtns = ACTIONS.map(([id, iconName]) => {
    const b = ui.h('button', 'companion-hoverbtn');
    b.type = 'button';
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

  const notesOf = (hint?: Hint) => (typeof hint === 'string' ? [ui.h('p', 'home-note', hint)] : Array.isArray(hint) ? hint.map((text) => ui.h('p', 'home-note', text)) : hint ? [hint as HTMLElement] : []);
  /** A setting: its name and what it means on the left, what sets it on the right. */
  const row: Rows['row'] = (label, control, hint) => optionRow(root.ownerDocument, label, [control], notesOf(hint)).row;
  /** A setting whose control takes the whole line under its name. */
  const wideRow: Rows['wideRow'] = (label, control, hint) => optionRow(root.ownerDocument, label, [control], notesOf(hint), true).row;
  let switches = 0;
  /** A setting that is on or off, named by the switch's own text; `beside` stands before the switch. */
  const switchRow: Rows['switchRow'] = (box, hint, { beside } = {}) => {
    const text = box.el.querySelector('span')!;
    const made = optionRow(root.ownerDocument, text.textContent!, [...beside ? [beside] : [], box.el], notesOf(hint));
    text.remove();
    box.input.id ||= `habit-switch-${++switches}`;
    made.name.htmlFor = box.input.id;
    made.row.classList.add('is-switch');
    asSwitch(box.input);
    return made.row;
  };
  // the World declares these settings on Windows only; elsewhere their values never arrive and the row stays hidden
  const hideFullscreenRow = wideRow(S.hideFullscreenLabel, fullscreenBox);
  hideFullscreenRow.hidden = true;
  const overTaskbarRow = switchRow(overTaskbar, S.overTaskbarHint);
  overTaskbarRow.hidden = true;
  const hideFromCaptureRow = switchRow(hideFromCapture, [S.hideFromCaptureHint, S.hideFromCaptureNvidiaHint]);
  hideFromCaptureRow.hidden = true;
  const autoUpdateRow = switchRow(autoUpdate, S.autoUpdateHint);
  autoUpdateRow.hidden = true;
  // the app's login item, read and written through the window's preload; absent in a browser and in a build that is not packaged
  const loginItem = root.ownerDocument.defaultView?.coopanionWindow?.loginItem;
  const launchAtLogin = ui.checkbox(S.launchAtLogin, { checked: loginItem?.get() ?? false, onChange: (on) => loginItem?.set(on) });
  const launchAtLoginRow = switchRow(launchAtLogin);
  launchAtLoginRow.hidden = !loginItem;

  // sections: general, how Coo behaves and is reached, how it shows on the screen, sounds, computer use;
  // every row names its setting on the left
  habits.body.append(
    row(S.language, language, S.languageHint),
    row(S.user, user, S.userHint),
    row(S.botName, botName, S.botNameHint),
    launchAtLoginRow,
    autoUpdateRow,
    switchRow(stats, S.statsHint, { beside: statsDoc }),
  );
  const behavior = ui.sheet({ title: S.groupBehavior });
  behavior.body.append(
    row(S.roam, roam.el),
    row(S.wake, wake.el, wakeHint),
    row(S.self, selfMode.el, selfHint),
    wideRow(S.hover, hoverBox, S.hoverHint(MAX_HOVER)),
    switchRow(dblclick),
    switchRow(typeKey.toggle, typeKey.hint, { beside: typeKey.keys }),
    switchRow(throughPauseKey.toggle, throughPauseKey.hint, { beside: throughPauseKey.keys }),
  );
  // 气泡: how Coo's bubbles and yours look and how long they stay, with a sample at the end
  const bubbles = ui.sheet({ title: S.groupBubbles });
  const preview = bubblePreview(root.ownerDocument, signal, () => ({
    size: bubbleSize.value, font: fontSize.value, speed: bubbleSpeed.value,
    sayHoldSec: sayHold.value(), saidHoldSec: saidHold.value(),
    status: statusBubble.checked, said: saidBubbles.checked,
  }));
  bubbles.body.append(
    row(S.bubbleSize, bubbleSize.box, S.bubbleSizeHint),
    row(S.fontSize, fontSize.box, S.fontSizeHint),
    row(S.bubbleSpeed, bubbleSpeed.box, S.bubbleSpeedHint),
    row(S.sayBubbleHold, sayHold.box, S.sayBubbleHoldHint),
    switchRow(statusBubble, S.statusBubbleHint),
    switchRow(saidBubbles),
    row(S.saidBubbleHold, saidHold.box, S.saidBubbleHint),
    wideRow(S.previewLabel, preview.el),
  );
  const display = ui.sheet({ title: S.groupDisplay });
  display.body.append(
    row(S.scale, scale.box),
    row(S.glow, glow.box, S.glowHint),
    row(S.fade, fade.box, S.fadeHint),
    row(S.frameRate, frameRate.el, S.frameRateHint),
    switchRow(lockFps, S.lockFpsHint),
    row(S.motion, motionBox, S.motionHint),
    hideFullscreenRow,
    overTaskbarRow,
    hideFromCaptureRow,
    switchRow(remember, S.rememberHint),
  );
  const heading = intro(ui, S.nav);
  const reading = readFeedback(root.ownerDocument, { signal, retry: () => refreshValues() });
  root.append(heading, reading.el, habits.el, behavior.el, display.el);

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
  const volume = plainSlider(S.volume, KEYS.volume, SOUND_GROUP, { min: 0, max: 100, step: 1, format: (v) => `${v}%` });
  const volumeRow = row(S.volume, volume.box);
  // the kinds, the volume and the panning only matter while sounds play at all
  const renderKinds = () => {
    for (const [kind, c] of kinds) { c.input.disabled = !sound.checked; c.el.title = sound.checked ? S.kinds[kind]?.[1] ?? '' : S.needsSound; }
    pan.input.disabled = !sound.checked;
    pan.el.title = sound.checked ? '' : S.needsSound;
    volumeRow.classList.toggle('is-off', !sound.checked);
  };
  const snore = ui.input({ type: 'number' });
  snore.min = '0'; snore.max = '3600'; snore.step = '1';
  snore.setAttribute('aria-label', S.snore);
  const snoreBox = ui.h('div', 'companion-rangebox');
  snoreBox.append(snore, ui.h('span', 'companion-rangeval', S.secondsUnit));
  sounds.body.append(
    switchRow(sound, S.worldScope),
    volumeRow,
    wideRow(S.soundKinds, kindBox, S.soundKindsHint),
    row(S.snore, snoreBox, S.snoreHint),
    switchRow(pan, S.panHint),
  );
  /* ---------- speech ---------- */
  const speechSheet = ui.sheet({ title: S.speechTitle });
  const speech = ui.checkbox(S.speech, { onChange: (on) => { void save(KEYS.speech, on, SOUND_GROUP, speech.el); renderSpeech(); } });
  /** A step picker with the custom number before it, shown while 自定义 is picked. */
  const stepPicker = (label: string, labels: Record<string, string>, levelKey: string, numKey: string, range: typeof SPEECH_PITCH, unit: string) => {
    let level = 'mid';
    const num = ui.input({ type: 'number' });
    num.min = String(range.min); num.max = String(range.max); num.step = '1';
    num.setAttribute('aria-label', label);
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
        foldTo(numBox, v === 'custom');
      },
    });
    num.addEventListener('change', () => {
      const n = Math.round(Number(num.value));
      if (num.value === '' || !Number.isFinite(n) || n < range.min || n > range.max) { num.value = num.dataset.saved ?? ''; return; }
      num.value = String(n);
      if (num.value !== num.dataset.saved) { num.dataset.saved = num.value; void save(numKey, n, SOUND_GROUP, num); }
    }, { signal });
    num.addEventListener('keydown', (e) => { if (e.key === 'Enter') num.blur(); }, { signal });
    const box = ui.h('div', 'companion-steps');
    box.append(numBox, seg.el);
    numBox.hidden = true;
    const sync = (values: Record<string, unknown>, all = false) => {
      if (typeof values[levelKey] === 'string') { level = values[levelKey] as string; seg.setValue(level); foldTo(numBox, level === 'custom'); }
      if (typeof values[numKey] === 'number' && (all || document.activeElement !== num)) num.value = num.dataset.saved = String(values[numKey]);
    };
    const setEnabled = (on: boolean) => {
      for (const b of seg.el.querySelectorAll('button')) b.disabled = !on;
      num.disabled = !on;
    };
    return { box, sync, setEnabled };
  };
  const pitch = stepPicker(S.speechPitch, S.speechPitchLevels, KEYS.speechPitch, KEYS.speechPitchHz, SPEECH_PITCH, 'Hz');
  const speed = stepPicker(S.speechSpeed, S.speechSpeedLevels, KEYS.speechSpeed, KEYS.speechRate, SPEECH_RATE, S.speechRateUnit);
  const pitchRow = row(S.speechPitch, pitch.box);
  const speedRow = row(S.speechSpeed, speed.box);
  // the speech only plays while sounds and the 说话 kind are on; pitch and speed only matter while it plays
  const renderSpeech = () => {
    speech.input.disabled = !sound.checked;
    speech.el.title = sound.checked ? '' : S.needsSound;
    const talk = kinds.find(([kind]) => kind === 'talk')![1];
    const audible = sound.checked && talk.checked && speech.checked;
    for (const [r, picker] of [[pitchRow, pitch], [speedRow, speed]] as const) {
      picker.setEnabled(audible);
      r.classList.toggle('is-off', !audible);
      picker.box.title = audible ? '' : !sound.checked ? S.needsSound : !speech.checked ? S.needsSpeech : S.needsTalk;
    }
  };
  speechSheet.body.append(
    switchRow(speech, [S.speechHint, S.worldScope]),
    pitchRow,
    speedRow,
  );
  const devices = ctx.capabilities.link ? devicesSection(ctx, { row, wideRow, switchRow }) : null;
  const cua = cuaSection(ctx, { row, wideRow, switchRow });
  root.append(sounds.el, bubbles.el, speechSheet.el, ...devices ? [devices.el] : [], cua.el);

  /* ---------- other: the OBS overlay, the context ring ---------- */
  const other = ui.sheet({ title: S.groupOther });
  const overlay = ui.checkbox(S.overlay, { onChange: (on) => { foldTo(overlayUrlBox, on && !!overlayUrl.value); void save(KEYS.overlay, on, GROUP, overlay.el); } });
  // the address to paste into OBS, while the overlay is exported
  const overlayUrl = ui.input();
  overlayUrl.readOnly = true;
  overlayUrl.setAttribute('aria-label', S.overlayLabel);
  const overlayUrlBox = ui.h('div', 'companion-rangebox');
  overlayUrlBox.append(overlayUrl, ui.copyButton(() => overlayUrl.value));
  overlayUrlBox.hidden = true;
  const ring = ui.checkbox(S.ringLabel, { onChange: (on) => void save(RING_KEY, on, APP_GROUP, ring.el) });
  other.body.append(switchRow(overlay, S.overlayHint, { beside: overlayUrlBox }), switchRow(ring, S.ringHint));
  root.append(other.el);

  // the page is long: tabs under its title jump to each section, as other pages' tabs switch their views
  heading.append(sectionTabs(root.ownerDocument, signal, root, [
    { value: 'general', label: S.groupGeneral, el: habits.el },
    { value: 'behavior', label: S.groupBehavior, el: behavior.el },
    { value: 'display', label: S.groupDisplay, el: display.el },
    { value: 'sounds', label: S.soundTitle, el: sounds.el },
    { value: 'bubbles', label: S.groupBubbles, el: bubbles.el },
    { value: 'speech', label: S.speechTitle, el: speechSheet.el },
    ...devices ? [{ value: 'devices', label: DEVICES.title, el: devices.el }] : [],
    { value: 'cua', label: CUA.title, el: cua.el },
    { value: 'other', label: S.groupOther, el: other.el },
  ]).el);

  /* ---------- behaviour ---------- */
  const save = (key: string, value: string | number | boolean, group: string, anchor: HTMLElement) => saveAll({ [key]: value }, group, anchor);
  /** Whether the values were saved; when they were not, the page goes back to what is kept and says why beside `anchor`. */
  async function saveAll(values: Record<string, string | number | boolean>, group: string, anchor: HTMLElement): Promise<boolean> {
    try {
      await setConfig(group, values, opts);
      known.groups[group] = { ...known.groups[group], ...values };
      if (known.habits?.wake && typeof values[KEYS.wakeOn] === 'string') known.habits.wake = { ...known.habits.wake, wakeOn: values[KEYS.wakeOn] as string };
      if (known.habits?.selfAdjust && typeof values[KEYS.selfAdjust] === 'string') known.habits.selfAdjust = { ...known.habits.selfAdjust, mode: values[KEYS.selfAdjust] as string };
      return true;
    } catch (err) {
      if (signal.aborted) return false;
      showKnown(anchor);
      problem(anchor, S.saveFailed(errText(err)));
      return false;
    }
  }
  /** The rows follow the state returned by the pet panel. */
  const callPet = async (method: string, args: unknown[], anchor: HTMLElement) => {
    try {
      const state = await invokePanel<HabitState>(PET_PAGE, 'pet', method, args, opts);
      keepHabits(state);
      takeHabits(state);
    } catch (err) {
      if (signal.aborted) return;
      showKnown(anchor);
      problem(anchor, S.saveFailed(errText(err)));
    }
  };
  function takeHabits(state: HabitState | null | undefined): void {
    if (state?.typeKey) typeKey.render(state.typeKey);
    if (state?.throughPauseKey) throughPauseKey.render(state.throughPauseKey);
    if (!state?.wake || !state.selfAdjust) return;
    // the rows change `habit` before a save; what was read stays as it is
    habit = structuredClone({ wake: state.wake, selfAdjust: state.selfAdjust });
    renderHabits();
  }
  // saved while the slider moves, so the pet on the desktop grows and shrinks with it
  let scaleTimer: ReturnType<typeof setTimeout> | null = null;
  let scaleSent = NaN;
  function sendScale(): void {
    scaleTimer = null;
    if (scale.value === scaleSent) return;
    scaleSent = scale.value;
    // one that was not saved is sent again when the slider is let go
    void save(KEYS.scale, scale.value, GROUP, scale.el).then((saved) => { if (!saved) scaleSent = NaN; });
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

  type Kept = HabitState & { overlayUrl?: string | null };
  /** What was last read or saved: each config group's values, and the pet panel's state with the OBS overlay's address. */
  const known: { groups: Record<string, Record<string, unknown>>; habits: Kept | null } = { groups: {}, habits: null };
  const keepHabits = (state: Kept | null) => { if (state) known.habits = { ...known.habits, ...state }; };
  /** Shows what is kept. A field being typed in or dragged is left alone, unless it is in `failed`, whose change was not saved. */
  function showKnown(failed?: HTMLElement): void {
    const values = known.groups[GROUP] ?? {}, soundValues = known.groups[SOUND_GROUP] ?? {};
    const appValues = known.groups[APP_GROUP] ?? {}, nameValues = known.groups[NAME_GROUP] ?? {};
    const active = failed?.contains(document.activeElement) ? null : document.activeElement;
    const reset = (box: HTMLElement) => !!failed && box.contains(failed);
    if (typeof appValues[STATS_KEY] === 'boolean') stats.setChecked(appValues[STATS_KEY] as boolean);
    autoUpdateRow.hidden = typeof appValues[AUTO_UPDATE_KEY] !== 'boolean';
    if (!autoUpdateRow.hidden) autoUpdate.setChecked(appValues[AUTO_UPDATE_KEY] as boolean);
    ring.setChecked(appValues[RING_KEY] === true);
    if (typeof nameValues[LANGUAGE_KEY] === 'string' && active !== language) {
      // before the choices arrive the select keeps the value as a lone option
      if (![...language.options].some((o) => o.value === nameValues[LANGUAGE_KEY])) language.append(Object.assign(ui.h('option', null, nameValues[LANGUAGE_KEY] as string), { value: nameValues[LANGUAGE_KEY] as string }));
      language.value = nameValues[LANGUAGE_KEY] as string;
    }
    if (typeof values[KEYS.user] === 'string' && active !== user) {
      user.value = values[KEYS.user] as string;
      user.dataset.saved = user.value;
    }
    if (typeof nameValues[NAME_KEY] === 'string' && active !== botName) {
      botName.value = nameValues[NAME_KEY] as string;
      botName.dataset.saved = botName.value;
    }
    if (typeof values[KEYS.roam] === 'string') roam.setValue(values[KEYS.roam] as string);
    if (typeof values[KEYS.scale] === 'number' && !scale.active && active !== scale.el) { scale.set(values[KEYS.scale] as number); scaleSent = scale.value; }
    if (!glow.active && active !== glow.el) { glow.set(typeof values[KEYS.glow] === 'number' ? values[KEYS.glow] as number : GLOW_DEFAULT); }
    for (const [s, key] of [[fade, KEYS.fade], [fullscreenFade, KEYS.fullscreenFade]] as const) {
      if (typeof values[key] === 'number' && !s.active && active !== s.el) { s.set(values[key] as number); }
    }
    for (const [s, key] of [[bubbleSize, KEYS.bubbleSize], [fontSize, KEYS.fontSize], [bubbleSpeed, KEYS.bubbleSpeed]] as const) {
      if (!s.active && active !== s.el) { s.set(typeof values[key] === 'number' ? values[key] as number : 1); }
    }
    if (typeof values[KEYS.frameRate] === 'number') frameRate.setValue(String(values[KEYS.frameRate]));
    if (typeof soundValues[KEYS.sound] === 'boolean') sound.setChecked(soundValues[KEYS.sound] as boolean);
    for (const [kind, c] of kinds) {
      const v = soundValues[`${K}.sounds.${kind}`];
      if (typeof v === 'boolean') c.setChecked(v);
    }
    if (typeof soundValues[KEYS.panByPosition] === 'boolean') pan.setChecked(soundValues[KEYS.panByPosition] as boolean);
    if (typeof soundValues[KEYS.volume] === 'number' && !volume.active && active !== volume.el) { volume.set(soundValues[KEYS.volume] as number); }
    renderKinds();
    if (typeof soundValues[KEYS.speech] === 'boolean') speech.setChecked(soundValues[KEYS.speech] as boolean);
    pitch.sync(soundValues, reset(pitch.box));
    speed.sync(soundValues, reset(speed.box));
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
    if (typeof values[KEYS.fadeFullscreen] === 'boolean') { fadeFullscreen.setChecked(values[KEYS.fadeFullscreen] as boolean); foldTo(fullscreenFade.box, values[KEYS.fadeFullscreen] as boolean); }
    if (typeof values[KEYS.overTaskbar] === 'boolean') { overTaskbar.setChecked(values[KEYS.overTaskbar] as boolean); overTaskbarRow.hidden = false; }
    if (typeof values[KEYS.hideFromCapture] === 'boolean') { hideFromCapture.setChecked(values[KEYS.hideFromCapture] as boolean); hideFromCaptureRow.hidden = false; }
    if (typeof values[KEYS.remember] === 'boolean') remember.setChecked(values[KEYS.remember] as boolean);
    if (typeof values[KEYS.dblclick] === 'boolean') dblclick.setChecked(values[KEYS.dblclick] as boolean);
    if (typeof values[KEYS.statusBubble] === 'boolean') statusBubble.setChecked(values[KEYS.statusBubble] as boolean);
    if (typeof values[KEYS.saidBubbles] === 'boolean') saidBubbles.setChecked(values[KEYS.saidBubbles] as boolean);
    saidHold.setEnabled(saidBubbles.checked);
    sayHold.sync(values[KEYS.sayBubbleHoldSec], reset(sayHold.box));
    saidHold.sync(values[KEYS.saidBubbleHoldSec], reset(saidHold.box));
    if (typeof values[KEYS.overlay] === 'boolean') overlay.setChecked(values[KEYS.overlay] as boolean);
    // a popup open over the page keeps the rows as they are until it is saved or closed
    if (!root.ownerDocument.querySelector('.companion-popup')) {
      takeHabits(known.habits);
      // the pet panel has not answered yet: the modes as the settings have them
      if (!known.habits?.wake || !known.habits.selfAdjust) {
        if (typeof values[KEYS.wakeOn] === 'string') habit.wake.wakeOn = values[KEYS.wakeOn] as string;
        if (typeof values[KEYS.selfAdjust] === 'string') habit.selfAdjust.mode = values[KEYS.selfAdjust] as string;
        renderHabits();
      }
    }
    overlayUrl.value = known.habits?.overlayUrl ?? '';
    foldTo(overlayUrlBox, overlay.checked && !!overlayUrl.value);
    preview.refresh();
    if (typeof values[KEYS.hover] === 'string') {
      picked = (values[KEYS.hover] as string).split(',').map((x) => x.trim()).filter((x) => ACTIONS.some(([a]) => a === x));
      renderHover();
    }
  };

  const refreshValues = async () => {
    const habitState = invokePanel<Kept>(PET_PAGE, 'pet', 'state', [], opts).catch(() => null);
    try {
      const d = await get<{ groups?: ConfigEntry[] }>('/api/config', opts);
      known.groups = Object.fromEntries((d.groups ?? []).map((g) => [g.group.id, g.values ?? {}]));
      reading.ok();
      root.classList.remove('is-unread');
    } catch (err) { root.classList.toggle('is-unread', reading.failed(err) && !reading.loaded); return; }
    cua.sync(known.groups[CUA_GROUP] ?? {});
    keepHabits(await habitState);
    showKnown();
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
