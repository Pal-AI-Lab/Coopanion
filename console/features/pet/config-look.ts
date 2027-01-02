/**
 * The pet's config page (features/config/view.ts) sets a value that the 「习惯」 page has too with the same control as
 * that page. The names and the help are the World's (its src/i18n/); `notes` replaces the help: empty where the
 * control itself names what 0 stands for.
 */
import type { WebUi } from 'cortico/web/shared/client-panel.ts';
import { valueSlider } from 'cortico-world-coopanion/web/scale-slider.js';
import { holdPicker } from './hold-picker.ts';
import { BUBBLE_SIZE_MAX, BUBBLE_SIZE_MIN, BUBBLE_SPEED_MAX, BUBBLE_SPEED_MIN, FADE_MAX, FADE_STEP, GLOW_MAX, SCALE_MAX, SCALE_MIN, SCALE_SOFT_MAX } from './ranges.ts';
import { S } from './strings.ts';

/** What a control reads of its setting's declaration. */
interface Choices { enum?: string[]; 'x-labels'?: Record<string, string> }

interface Control { node: HTMLElement; read: () => number | string; write: (value: unknown) => void }
type Draw = (ui: WebUi, label: string, onChange: () => void, signal: AbortSignal, prop: Choices) => Control;
export interface ConfigLook { notes?: string[]; draw: Draw }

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
/** One of a few values, side by side: the values and their names are the declaration's. */
const choice: Draw = (ui, _label, onChange, _signal, prop) => {
  const values = prop.enum ?? [];
  let value = values[0] ?? '';
  const seg = ui.segmented(values.map((v) => ({ value: v, label: prop['x-labels']?.[v] ?? v })), { size: 'sm', onSelect: (v) => { value = v; onChange(); } });
  return { node: seg.el, read: () => value, write: (v) => { value = String(v); seg.setValue(value); } };
};

const K = 'worlds.desktop-pet';
const LOOKS: Record<string, ConfigLook> = {
  [`${K}.roam`]: { draw: choice },
  [`${K}.touch.wakeOn`]: { draw: choice },
  [`${K}.selfAdjust`]: { draw: choice },
  [`${K}.theme`]: { draw: choice },
  [`${K}.window.motion`]: { draw: choice },
  [`${K}.cua.permission`]: { draw: choice },
  [`${K}.saidBubbleHoldSec`]: { notes: [], draw: hold },
  [`${K}.window.sayBubbleHoldSec`]: { notes: [], draw: hold },
  [`${K}.window.scale`]: { draw: slider({ min: SCALE_MIN, soft: SCALE_SOFT_MAX, max: SCALE_MAX }) },
  [`${K}.window.bubbleSize`]: { draw: factor(BUBBLE_SIZE_MIN, BUBBLE_SIZE_MAX) },
  [`${K}.window.fontSize`]: { draw: factor(BUBBLE_SIZE_MIN, BUBBLE_SIZE_MAX) },
  [`${K}.window.bubbleSpeed`]: { draw: factor(BUBBLE_SPEED_MIN, BUBBLE_SPEED_MAX) },
  [`${K}.window.glow`]: { notes: [], draw: plain(0, GLOW_MAX, 1, (v) => (v > 0 ? S.glowPx(v) : S.glowOff)) },
  [`${K}.window.fade`]: { draw: percent(FADE_MAX, FADE_STEP) },
  [`${K}.window.fullscreenFade`]: { draw: percent(FADE_MAX, FADE_STEP) },
  [`${K}.sounds.volume`]: { draw: percent(100, 1) },
};

export const configLook = (path: string): ConfigLook | undefined => LOOKS[path];
