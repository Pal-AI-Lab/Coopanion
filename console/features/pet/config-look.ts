/**
 * The pet's config page (features/config/view.ts) shows a setting that the 「习惯」 page has with exactly the same choices
 * the way that page does: its name, its line of help and its control. A setting the two pages offer differently is not here.
 */
import type { WebUi } from 'cortico/web/shared/client-panel.ts';
import { valueSlider } from 'cortico-world-desktop-pet/web/scale-slider.js';
import { holdPicker } from './hold-picker.ts';
import { BUBBLE_SIZE_MAX, BUBBLE_SIZE_MIN, BUBBLE_SPEED_MAX, BUBBLE_SPEED_MIN, FADE_MAX, FADE_STEP, GLOW_MAX, SCALE_MAX, SCALE_MIN, SCALE_SOFT_MAX } from './ranges.ts';
import { S } from './strings.ts';

interface Control { node: HTMLElement; read: () => number | string; write: (value: unknown) => void }
type Draw = (ui: WebUi, label: string, onChange: () => void, signal: AbortSignal) => Control;
export interface ConfigLook { title: string; notes: string[]; draw?: Draw; /** The words beside a switch. */ beside?: string }

type Range = Omit<Parameters<typeof valueSlider>[1], 'label' | 'onInput' | 'onChange'>;
const slider = (range: Range): Draw => (ui, label, onChange) => {
  const s = valueSlider(ui.h('div').ownerDocument, { ...range, label, onChange });
  return { node: s.box, read: () => s.value, write: (v) => { if (typeof v === 'number') s.set(v); } };
};
const plain = (min: number, max: number, step: number, format: (v: number) => string) => slider({ min, soft: max, max, step, format });
const factor = (min: number, max: number) => plain(min, max, .05, (v) => `${Math.round(v * 100)}%`);
const percent = (max: number, step: number) => plain(0, max, step, (v) => `${v}%`);
const hold: Draw = (ui, label, onChange, signal) => {
  const picker = holdPicker(ui, label, signal, onChange);
  return { node: picker.box, read: picker.value, write: (v) => picker.sync(v, true) };
};
const roam: Draw = (ui, _label, onChange) => {
  let value = 'calm';
  const seg = ui.segmented([
    { value: 'free', label: S.roamFree }, { value: 'calm', label: S.roamCalm }, { value: 'off', label: S.roamOff },
  ], { size: 'sm', onSelect: (v) => { value = v; onChange(); } });
  return { node: seg.el, read: () => value, write: (v) => { value = String(v); seg.setValue(value); } };
};

const K = 'worlds.desktop-pet';
const LOOKS: Record<string, ConfigLook> = {
  [`${K}.roam`]: { title: S.roam, notes: [], draw: roam },
  [`${K}.rememberPosition`]: { title: S.rememberLabel, notes: [S.rememberHint], beside: S.remember },
  [`${K}.statusBubble`]: { title: S.statusBubbleLabel, notes: [S.statusBubbleHint], beside: S.statusBubble },
  [`${K}.doubleClickChat`]: { title: S.dblclickLabel, notes: [], beside: S.dblclick },
  [`${K}.saidBubbles`]: { title: S.saidBubbleLabel, notes: [], beside: S.saidBubble },
  [`${K}.saidBubbleHoldSec`]: { title: S.saidBubbleHold, notes: [S.saidBubbleHint], draw: hold },
  [`${K}.window.scale`]: { title: S.scale, notes: [], draw: slider({ min: SCALE_MIN, soft: SCALE_SOFT_MAX, max: SCALE_MAX }) },
  [`${K}.window.bubbleSize`]: { title: S.bubbleSize, notes: [S.bubbleSizeHint], draw: factor(BUBBLE_SIZE_MIN, BUBBLE_SIZE_MAX) },
  [`${K}.window.fontSize`]: { title: S.fontSize, notes: [S.fontSizeHint], draw: factor(BUBBLE_SIZE_MIN, BUBBLE_SIZE_MAX) },
  [`${K}.window.bubbleSpeed`]: { title: S.bubbleSpeed, notes: [S.bubbleSpeedHint], draw: factor(BUBBLE_SPEED_MIN, BUBBLE_SPEED_MAX) },
  [`${K}.window.sayBubbleHoldSec`]: { title: S.sayBubbleHold, notes: [S.sayBubbleHoldHint], draw: hold },
  [`${K}.window.glow`]: { title: S.glow, notes: [S.glowHint], draw: plain(0, GLOW_MAX, 1, (v) => (v > 0 ? S.glowPx(v) : S.glowOff)) },
  [`${K}.window.fade`]: { title: S.fade, notes: [S.fadeHint], draw: percent(FADE_MAX, FADE_STEP) },
  [`${K}.window.overTaskbar`]: { title: S.overTaskbarLabel, notes: [S.overTaskbarHint], beside: S.overTaskbar },
  [`${K}.window.hideFromCapture`]: { title: S.hideFromCaptureLabel, notes: [S.hideFromCaptureHint, S.hideFromCaptureNvidiaHint], beside: S.hideFromCapture },
  [`${K}.sounds.volume`]: { title: S.volume, notes: [], draw: percent(100, 1) },
  [`${K}.sounds.panByPosition`]: { title: S.panLabel, notes: [S.panHint], beside: S.pan },
  [`${K}.sounds.snoreSeconds`]: { title: S.snore, notes: [S.snoreHint] },
};

export const configLook = (path: string): ConfigLook | undefined => LOOKS[path];
