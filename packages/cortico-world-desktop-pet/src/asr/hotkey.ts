/**
 * The talk key, the typing key and the click-through pause key: hotkeys held or pressed anywhere on the desktop, read by polling through koffi:
 * GetAsyncKeyState on Windows, CGEventSourceFlagsState / CGEventSourceKeyState / CGEventSourceButtonState on macOS,
 * XQueryKeymap on X11, EVIOCGKEY on /dev/input under Wayland, where the X server knows the keyboard
 * only while an X window holds it. macOS
 * reads the keyboard only for an app the person allowed under Privacy & Security → Input
 * Monitoring; the first watch asks for it, and until it is given `watchHotkey` returns why.
 * Elsewhere, or when koffi does not load, `watchHotkey` returns the reason instead of a watcher.
 *
 * A hotkey is key names joined by `+` (`RightCtrl`, `Ctrl+Space`, `F8`, `Mouse4`); it is down
 * while every named key is down. `*2` or `*3` at the end sets the press count. The trigger
 * distinguishes a final press, a completed quick tap and a hold beyond TAP_MAX_MS. A quick tap has
 * no other key or mouse button down from press to release, so Ctrl pressed for Ctrl+C is no tap;
 * the rest of the keyboard is read only while the hotkey is down. The names are
 * Windows' (`Alt` is Option and `Win` is Command on a Mac); `parseHotkey` gives Windows
 * virtual-key codes, which the macOS reader maps to its own.
 *
 * Key names shown to a person, and the reasons a key cannot be read, come from the text table passed in
 * (src/i18n), Chinese when none is.
 */
import { existsSync, openSync, readdirSync } from 'node:fs';
import { petText, type PetText } from '../i18n/index.ts';

const NAMED: Record<string, number> = {
  Ctrl: 0x11, LeftCtrl: 0xa2, RightCtrl: 0xa3,
  Alt: 0x12, LeftAlt: 0xa4, RightAlt: 0xa5,
  Shift: 0x10, LeftShift: 0xa0, RightShift: 0xa1,
  Win: 0x5b, RightWin: 0x5c,
  Space: 0x20, Tab: 0x09, CapsLock: 0x14, Backquote: 0xc0, Enter: 0x0d,
  Insert: 0x2d, Delete: 0x2e, Home: 0x24, End: 0x23, PageUp: 0x21, PageDown: 0x22,
  Pause: 0x13, ScrollLock: 0x91,
  Mouse3: 0x04, Mouse4: 0x05, Mouse5: 0x06,
};

/** The talk key a new setup gets: a tap of left Alt (left Option on a Mac), then hold it. Every keyboard has one. */
export const DEFAULT_HOTKEY = 'LeftAlt*2';
/** The typing key a new setup gets once it is switched on: a double tap of left Ctrl (left Control on a Mac). */
export const DEFAULT_TYPE_KEY = 'LeftCtrl*2';
/** The click-through pause key a new setup gets once it is switched on: hold right Ctrl, which alone opens no menu. */
export const DEFAULT_THROUGH_PAUSE_KEY = 'RightCtrl';

export interface Hotkey {
  /** Virtual-key codes, all down together. */
  keys: number[];
  /** Presses it takes; all but the last must be quick taps. */
  taps: number;
}

/** The keys and the press count of `hotkey` (`LeftAlt*2` → `LeftAlt`, 2). */
export function splitTaps(hotkey: string): { combo: string; taps: number } {
  const m = /^(.*?)\s*\*\s*([1-3])$/.exec(hotkey.trim());
  return m ? { combo: m[1]!, taps: Number(m[2]) } : { combo: hotkey.trim(), taps: 1 };
}

/** The keys and press count of `hotkey`, or null when a name is unknown. */
export function parseHotkey(hotkey: string): Hotkey | null {
  const { combo, taps } = splitTaps(hotkey);
  const parts = combo.split('+').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return null;
  const codes: number[] = [];
  for (const p of parts) {
    let vk: number | undefined = NAMED[p];
    if (vk === undefined && /^[A-Z0-9]$/.test(p)) vk = p.charCodeAt(0);
    const fn = /^F([1-9]|1\d|2[0-4])$/.exec(p);
    if (vk === undefined && fn) vk = 0x6f + Number(fn[1]);
    if (vk === undefined) return null;
    codes.push(vk);
  }
  return { keys: codes, taps };
}

/** How the console names the keys of `hotkey` to a person, in the words of the platform's keyboard, without the taps. */
export function comboLabel(hotkey: string, platform: NodeJS.Platform = process.platform, t: PetText = petText()): string {
  const labels = platform === 'darwin' ? { ...t.keys, ...t.macKeys } : t.keys;
  return splitTaps(hotkey).combo.split('+').map((k) => labels[k] ?? k).join(' + ');
}

/** `hotkey` named in full: `双击 左 Alt` for `LeftAlt*2` in Chinese. */
export function hotkeyLabel(hotkey: string, platform: NodeJS.Platform = process.platform, t: PetText = petText()): string {
  const { taps } = splitTaps(hotkey);
  const keys = comboLabel(hotkey, platform, t);
  return taps > 1 ? t.taps(taps, keys) : keys;
}

const SHORT: Record<string, string> = {
  Space: 'Spc', CapsLock: 'Caps', Backquote: '`', Insert: 'Ins', Delete: 'Del', PageUp: 'PgUp', PageDown: 'PgDn', ScrollLock: 'ScrLk',
  Mouse3: 'M3', Mouse4: 'M4', Mouse5: 'M5',
};
const MAC_SHORT: Record<string, string> = { ...SHORT, Alt: 'Opt', Win: 'Cmd' };

/** `hotkey` in a few letters for the pet's microphone button: `Alt×2` for `LeftAlt*2`, sides dropped. */
export function hotkeyBadge(hotkey: string, platform: NodeJS.Platform = process.platform): string {
  const short = platform === 'darwin' ? MAC_SHORT : SHORT;
  const { combo, taps } = splitTaps(hotkey);
  const keys = combo.split('+').map((k) => { const n = k.trim().replace(/^(Left|Right)/, ''); return short[n] ?? n; }).join('+');
  return taps > 1 ? `${keys}×${taps}` : keys;
}

/**
 * The modifier keys as device-dependent bits of CGEventFlags (IOKit's NX_DEVICE*KEYMASK in
 * IOLLEvent.h), one bit per physical key; a code with two bits is down when either is.
 * CGEventSourceKeyState does not report the right-hand modifiers, these bits do.
 */
const MAC_MODIFIERS: Record<number, number> = {
  0x11: 0x0001 | 0x2000, 0xa2: 0x0001, 0xa3: 0x2000,
  0x10: 0x0002 | 0x0004, 0xa0: 0x0002, 0xa1: 0x0004,
  0x5b: 0x0008 | 0x0010, 0x5c: 0x0010,
  0x12: 0x0020 | 0x0040, 0xa4: 0x0020, 0xa5: 0x0040,
};

/** Whether the modifier `vk` is down in `flags`, as CGEventSourceFlagsState returns them; false for any other key. */
export const macModifierDown = (vk: number, flags: number): boolean => (flags & (MAC_MODIFIERS[vk] ?? 0)) !== 0;

/**
 * macOS key codes (kVK_*) for the other Windows virtual-key codes `parseHotkey` gives. Mouse
 * buttons are CGMouseButton numbers, apart.
 */
const MAC_KEYS: Record<number, number[]> = {
  0x20: [0x31], 0x09: [0x30], 0x14: [0x39], 0xc0: [0x32], 0x0d: [0x24],
  0x2d: [0x72], 0x2e: [0x75], 0x24: [0x73], 0x23: [0x77], 0x21: [0x74], 0x22: [0x79],
  // A–Z and 0–9 where the ANSI layout places them
  0x41: [0x00], 0x42: [0x0b], 0x43: [0x08], 0x44: [0x02], 0x45: [0x0e], 0x46: [0x03], 0x47: [0x05], 0x48: [0x04], 0x49: [0x22],
  0x4a: [0x26], 0x4b: [0x28], 0x4c: [0x25], 0x4d: [0x2e], 0x4e: [0x2d], 0x4f: [0x1f], 0x50: [0x23], 0x51: [0x0c], 0x52: [0x0f],
  0x53: [0x01], 0x54: [0x11], 0x55: [0x20], 0x56: [0x09], 0x57: [0x0d], 0x58: [0x07], 0x59: [0x10], 0x5a: [0x06],
  0x30: [0x1d], 0x31: [0x12], 0x32: [0x13], 0x33: [0x14], 0x34: [0x15], 0x35: [0x17], 0x36: [0x16], 0x37: [0x1a], 0x38: [0x1c], 0x39: [0x19],
  // F1–F20
  0x70: [0x7a], 0x71: [0x78], 0x72: [0x63], 0x73: [0x76], 0x74: [0x60], 0x75: [0x61], 0x76: [0x62], 0x77: [0x64], 0x78: [0x65],
  0x79: [0x6d], 0x7a: [0x67], 0x7b: [0x6f], 0x7c: [0x69], 0x7d: [0x6b], 0x7e: [0x71], 0x7f: [0x6a], 0x80: [0x40], 0x81: [0x4f],
  0x82: [0x50], 0x83: [0x5a],
};
const MAC_BUTTONS: Record<number, number> = { 0x04: 2, 0x05: 3, 0x06: 4 };

/** The Windows virtual-key codes a Mac can read; the rest have no Mac key. */
export const macReadable = (vk: number): boolean => MAC_MODIFIERS[vk] !== undefined || MAC_KEYS[vk] !== undefined || MAC_BUTTONS[vk] !== undefined;

export interface KeyWatcher {
  stop(): void;
}

/** The keyboard and mouse buttons as one hotkey reads them. */
interface KeyReader {
  /** Whether one Windows virtual-key code is down right now. */
  down(vk: number): boolean;
  /** Whether any key or mouse button outside the hotkey is down right now. */
  others(): boolean;
}

/** The codes GetAsyncKeyState reports down along with each modifier: the generic code with either side, a side with the generic code. */
const WIN_ALIASES: Record<number, number[]> = {
  0x10: [0xa0, 0xa1], 0xa0: [0x10], 0xa1: [0x10],
  0x11: [0xa2, 0xa3], 0xa2: [0x11], 0xa3: [0x11],
  0x12: [0xa4, 0xa5], 0xa4: [0x12], 0xa5: [0x12],
};

async function windowsReader(keys: number[], t: PetText['hotkey']): Promise<KeyReader | string> {
  try {
    const koffi = (await import('koffi')).default;
    const getKey = koffi.load('user32.dll').func('short __stdcall GetAsyncKeyState(int vKey)') as (vk: number) => number;
    // the high bit is set while the key is down
    const down = (vk: number) => (getKey(vk) & 0x8000) !== 0;
    const own = new Set(keys.flatMap((vk) => [vk, ...(WIN_ALIASES[vk] ?? [])]));
    // virtual-key codes 0x01–0xFE, mouse buttons included
    const rest = Array.from({ length: 0xfe }, (_, i) => i + 1).filter((vk) => !own.has(vk));
    return { down, others: () => rest.some(down) };
  } catch (err) {
    return t.cannotRead((err as Error).message);
  }
}

async function macReader(keys: number[], t: PetText['hotkey']): Promise<KeyReader | string> {
  if (!keys.every(macReadable)) return t.macNoKey;
  try {
    const koffi = (await import('koffi')).default;
    const cg = koffi.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics');
    const preflight = cg.func('bool CGPreflightListenEventAccess()') as () => boolean;
    const request = cg.func('bool CGRequestListenEventAccess()') as () => boolean;
    // asks once; the answer takes effect after the app restarts
    if (!preflight() && !request()) return t.macPermission;
    const flagsState = cg.func('uint64_t CGEventSourceFlagsState(int32_t state)') as (state: number) => number | bigint;
    const keyState = cg.func('bool CGEventSourceKeyState(int32_t state, uint16_t key)') as (state: number, key: number) => boolean;
    const buttonState = cg.func('bool CGEventSourceButtonState(int32_t state, uint32_t button)') as (state: number, button: number) => boolean;
    // kCGEventSourceStateHIDSystemState: the hardware, whichever app has the keyboard
    const HID = 1;
    const ownBits = keys.reduce((bits, vk) => bits | (MAC_MODIFIERS[vk] ?? 0), 0);
    const restBits = Object.values(MAC_MODIFIERS).reduce((bits, b) => bits | b, 0) & ~ownBits;
    const ownKeys = new Set(keys.flatMap((vk) => MAC_KEYS[vk] ?? []));
    // kVK 0x36–0x3E are the modifiers, read from the flags instead, and Caps Lock, a toggle left unread
    const restKeys = Array.from({ length: 0x80 }, (_, k) => k).filter((k) => (k < 0x36 || k > 0x3e) && !ownKeys.has(k));
    const restButtons = [0, 1, 2, 3, 4].filter((b) => !keys.some((vk) => MAC_BUTTONS[vk] === b));
    return {
      down: (vk) => {
        if (MAC_BUTTONS[vk] !== undefined) return buttonState(HID, MAC_BUTTONS[vk]!);
        if (MAC_MODIFIERS[vk] !== undefined) return macModifierDown(vk, Number(flagsState(HID)));
        return (MAC_KEYS[vk] ?? []).some((k) => keyState(HID, k));
      },
      others: () => (Number(flagsState(HID)) & restBits) !== 0
        || restKeys.some((k) => keyState(HID, k)) || restButtons.some((b) => buttonState(HID, b)),
    };
  } catch (err) {
    return t.cannotRead((err as Error).message);
  }
}

/**
 * X11 keysyms for the Windows virtual-key codes `parseHotkey` gives; a code listed with several
 * keysyms is down when any of their keys is. The middle mouse button is read from the pointer.
 */
const LINUX_KEYS: Record<number, number[]> = {
  0x11: [0xffe3, 0xffe4], 0xa2: [0xffe3], 0xa3: [0xffe4],
  // right Alt is AltGr (ISO_Level3_Shift) on many layouts
  0x12: [0xffe9, 0xffea, 0xfe03], 0xa4: [0xffe9], 0xa5: [0xffea, 0xfe03],
  0x10: [0xffe1, 0xffe2], 0xa0: [0xffe1], 0xa1: [0xffe2],
  0x5b: [0xffeb, 0xffec], 0x5c: [0xffec],
  0x20: [0x20], 0x09: [0xff09], 0x14: [0xffe5], 0xc0: [0x60], 0x0d: [0xff0d],
  0x2d: [0xff63], 0x2e: [0xffff], 0x24: [0xff50], 0x23: [0xff57], 0x21: [0xff55], 0x22: [0xff56],
  0x13: [0xff13], 0x91: [0xff14],
};
const linuxKeysyms = (vk: number): number[] => LINUX_KEYS[vk]
  ?? (vk >= 0x41 && vk <= 0x5a ? [vk + 0x20] : vk >= 0x30 && vk <= 0x39 ? [vk] : vk >= 0x70 && vk <= 0x87 ? [0xffbe + vk - 0x70] : []);
/** Button2Mask of XQueryPointer's state: the middle button. The side buttons are not in it. */
const LINUX_BUTTONS: Record<number, number> = { 0x04: 1 << 9 };
/** Button1Mask to Button3Mask: the left, middle and right buttons. Button4 and Button5 are the wheel. */
const LINUX_POINTER_BUTTONS = 0b111 << 8;

/** The Windows virtual-key codes X11 can read here. */
export const linuxReadable = (vk: number): boolean => linuxKeysyms(vk).length > 0 || LINUX_BUTTONS[vk] !== undefined;

/**
 * The desktop session this process belongs to: a Wayland session reads the input devices, an X11
 * session the X server. The session's variables can be lost on the way to a process (a launch
 * outside the session), so with both silent the compositor's socket under /run/user/$UID answers.
 */
export function linuxSessionType(env: NodeJS.ProcessEnv = process.env, runUserDir: string | null = process.getuid ? `/run/user/${process.getuid()}` : null): 'wayland' | 'x11' {
  if (env.XDG_SESSION_TYPE === 'wayland') return 'wayland';
  if (env.XDG_SESSION_TYPE === 'x11') return 'x11';
  if (env.WAYLAND_DISPLAY) return 'wayland';
  if (!runUserDir) return 'x11';
  try { return readdirSync(runUserDir).some((n) => n.startsWith('wayland-')) ? 'wayland' : 'x11'; }
  catch { return 'x11'; }
}

/**
 * evdev key codes (linux/input-event-codes.h) for the Windows virtual-key codes `parseHotkey` gives;
 * a virtual-key code with several evdev codes is down when any of their keys is. evdev codes are the
 * keys' positions on the board, so the keyboard answers whatever layout the session runs, and the
 * mouse buttons sit in the same key state, side buttons included, which the X server cannot read.
 */
const EVDEV_CODES: Record<number, number[]> = {
  0x11: [29, 97], 0xa2: [29], 0xa3: [97],
  // right Alt is AltGr (KEY_ISO_LEVEL3_SHIFT) on many layouts
  0x12: [56, 100, 124], 0xa4: [56], 0xa5: [100, 124],
  0x10: [42, 54], 0xa0: [42], 0xa1: [54],
  0x5b: [125, 126], 0x5c: [126],
  0x20: [57], 0x09: [15], 0x14: [58], 0xc0: [41], 0x0d: [28],
  0x2d: [110], 0x2e: [111], 0x24: [102], 0x23: [107], 0x21: [104], 0x22: [109],
  0x13: [119], 0x91: [70],
  0x04: [0x112], 0x05: [0x113], 0x06: [0x114],
  0x41: [30], 0x42: [48], 0x43: [46], 0x44: [32], 0x45: [18], 0x46: [33], 0x47: [34], 0x48: [35], 0x49: [23],
  0x4a: [36], 0x4b: [37], 0x4c: [38], 0x4d: [50], 0x4e: [49], 0x4f: [24], 0x50: [25], 0x51: [16], 0x52: [19],
  0x53: [31], 0x54: [20], 0x55: [22], 0x56: [47], 0x57: [17], 0x58: [45], 0x59: [21], 0x5a: [44],
  0x30: [11], 0x31: [2], 0x32: [3], 0x33: [4], 0x34: [5], 0x35: [6], 0x36: [7], 0x37: [8], 0x38: [9], 0x39: [10],
};
// F1–F10 follow one another (KEY_F1 is 59), F11 and F12 sit apart (87, 88), F13–F24 start again (183)
export const evdevCodes = (vk: number): number[] => EVDEV_CODES[vk]
  ?? (vk >= 0x70 && vk <= 0x79 ? [vk - 0x70 + 59] : vk === 0x7a ? [87] : vk === 0x7b ? [88]
    : vk >= 0x7c && vk <= 0x87 ? [vk - 0x7c + 183] : []);

/** The Windows virtual-key codes the input devices can read here. */
export const evdevReadable = (vk: number): boolean => evdevCodes(vk).length > 0;

/** EVIOCGKEY(96): the `_IOC(IOC_READ, 'E', 0x18, 96)` request; one call returns the device's whole key state, and 96 bytes cover KEY_MAX (0x2ff) with the mouse buttons. */
export const EVIOCGKEY = ((2 << 30) | (96 << 16) | (0x45 << 8) | 0x18) >>> 0;

/** The input devices opened once for every evdev reader, `bits` holding each one's EVIOCGKEY state; the set does not change while the process runs. */
let EVDEV: { fd: number; bits: Uint8Array }[] | null = null;

async function evdevReader(keys: number[], t: PetText['hotkey']): Promise<KeyReader | string> {
  if (!keys.every(evdevReadable)) return t.linuxNoKey;
  try {
    const koffi = (await import('koffi')).default;
    const ioctl = koffi.load('libc.so.6').func('int ioctl(int fd, unsigned long request, _Out_ uint8_t *keys)') as (fd: number, request: number, keys: Uint8Array) => number;
    if (!EVDEV) {
      const opened: { fd: number; bits: Uint8Array }[] = [];
      const failures: NodeJS.ErrnoException[] = [];
      for (const name of readdirSync('/dev/input')) {
        if (!/^event\d+$/.test(name)) continue;
        try {
          const fd = openSync(`/dev/input/${name}`, 'r');
          const bits = new Uint8Array(96);
          ioctl(fd, EVIOCGKEY, bits);
          opened.push({ fd, bits });
        } catch (err) { failures.push(err as NodeJS.ErrnoException); }
      }
      if (!opened.length) {
        if (failures.some((e) => e.code === 'EACCES')) return t.linuxPermission;
        throw failures[0] ?? new Error('no input device under /dev/input');
      }
      EVDEV = opened;
    }
    const own = new Set(keys.flatMap(evdevCodes));
    // a device that disappeared reports no keys, so the poll goes on with the rest
    const poll = () => { for (const { fd, bits } of EVDEV!) { try { ioctl(fd, EVIOCGKEY, bits); } catch { bits.fill(0); } } };
    const isDown = (c: number) => EVDEV!.some(({ bits }) => (bits[c >> 3]! & (1 << (c & 7))) !== 0);
    return {
      down: (vk) => { poll(); return evdevCodes(vk).some(isDown); },
      others: () => { poll(); for (let c = 0; c < 96 * 8; c++) if (!own.has(c) && isDown(c)) return true; return false; },
    };
  } catch (err) {
    return t.cannotRead((err as Error).message);
  }
}

/** How Linux reads the keys: a Wayland session from the input devices, an X11 session from the X server, where no extra permission is needed. */
async function linuxReader(keys: number[], t: PetText['hotkey']): Promise<KeyReader | string> {
  // no /dev/input means no input subsystem at all (a container), where the X server is the only source there is
  if (linuxSessionType() === 'wayland' && existsSync('/dev/input')) return evdevReader(keys, t);
  return x11Reader(keys, t);
}

async function x11Reader(keys: number[], t: PetText['hotkey']): Promise<KeyReader | string> {
  if (!keys.every(linuxReadable)) return t.linuxNoKey;
  if (!process.env.DISPLAY) return t.linuxNoDisplay;
  try {
    const koffi = (await import('koffi')).default;
    const x11 = koffi.load('libX11.so.6');
    const open = x11.func('void *XOpenDisplay(const char *name)') as (name: null) => unknown;
    const dpy = open(null);
    if (!dpy) return t.linuxNoX11;
    const keymap = x11.func('int XQueryKeymap(void *dpy, _Out_ uint8_t *keys)') as (d: unknown, out: Uint8Array) => number;
    const toCode = x11.func('uint8_t XKeysymToKeycode(void *dpy, unsigned long keysym)') as (d: unknown, sym: number) => number;
    const root = (x11.func('unsigned long XDefaultRootWindow(void *dpy)') as (d: unknown) => number)(dpy);
    const pointer = x11.func('int XQueryPointer(void *dpy, unsigned long w, _Out_ unsigned long *root, _Out_ unsigned long *child, _Out_ int *rx, _Out_ int *ry, _Out_ int *wx, _Out_ int *wy, _Out_ unsigned int *mask)') as (...a: unknown[]) => number;
    const codes = new Map(keys.map((vk) => [vk, linuxKeysyms(vk).map((s) => toCode(dpy, s)).filter(Boolean)]));
    const own = new Set([...codes.values()].flat());
    const restButtons = keys.reduce((mask, vk) => mask & ~(LINUX_BUTTONS[vk] ?? 0), LINUX_POINTER_BUTTONS);
    const bits = new Uint8Array(32);
    const isDown = (c: number) => (bits[c >> 3]! & (1 << (c & 7))) !== 0;
    const buttons = () => {
      const m = [0];
      pointer(dpy, root, [0], [0], [0], [0], [0], [0], m);
      return m[0]!;
    };
    // XQueryKeymap is the X server's own key state: under Wayland, XWayland knows it only while an X window has the keyboard
    return {
      down: (vk) => {
        if (LINUX_BUTTONS[vk] !== undefined) return (buttons() & LINUX_BUTTONS[vk]!) !== 0;
        keymap(dpy, bits);
        return (codes.get(vk) ?? []).some(isDown);
      },
      others: () => {
        keymap(dpy, bits);
        for (let c = 0; c < 256; c++) if (!own.has(c) && isDown(c)) return true;
        return (buttons() & restButtons) !== 0;
      },
    };
  } catch (err) {
    return t.cannotRead((err as Error).message);
  }
}

/** Longest press that counts as a tap; a hold activates only after this duration. */
export const TAP_MAX_MS = 300;
/** Longest pause between a tap's release and the next press; Windows' double-click time (500 ms, press to press) minus a tap. */
export const TAP_GAP_MS = 400;

/**
 * The final press activates immediately, after a hold, or on a quick release. `holdAlone` is a hold with no other key or
 * mouse button down before it activates and no quick tap of its own keys just before the sequence, so a hotkey that
 * taps the same keys first (the talk key's tap and hold) does not set it off.
 */
export type HotkeyTrigger = 'press' | 'hold' | 'holdAlone' | 'tap';

/**
 * Samples the raw key state on every poll, including while held, with `others` true while another
 * key or mouse button is down too. `onChange` pairs activation with release; a completed tap emits
 * both at once. `onTap` reports the preceding quick taps. `onRelease` reports every raw release,
 * including a tap that never activated the hotkey. A press that sampled `others` is part of a
 * shortcut: no tap, and the count starts over.
 */
export function tapTracker(taps: number, onChange: (down: boolean) => void, onTap: (count: number) => void = () => {}, trigger: HotkeyTrigger = 'press', onRelease: () => void = () => {}) {
  let count = 0, lastUp = -Infinity, pressAt = 0, active = false, wasDown = false, mixed = false, tappedBefore = false;
  return (down: boolean, now: number, others = false): void => {
    if (down === wasDown) {
      if (down) mixed ||= others;
      const holds = trigger === 'hold' || (trigger === 'holdAlone' && !mixed && !tappedBefore);
      if (down && holds && !active && count === taps - 1 && now - pressAt > TAP_MAX_MS) {
        count = 0; active = true; onChange(true);
      }
      return;
    }
    wasDown = down;
    if (down) {
      if (count && now - lastUp > TAP_GAP_MS) count = 0;
      pressAt = now;
      mixed = others;
      // a quick tap just ended a sequence of its own: this press continues that one
      tappedBefore = count === 0 && now - lastUp <= TAP_GAP_MS;
      if (count === taps - 1 && trigger === 'press') { count = 0; active = true; onChange(true); }
      return;
    }
    onRelease();
    if (active) { active = false; onChange(false); return; }
    if (mixed || now - pressAt > TAP_MAX_MS) { count = 0; return; }
    count++; lastUp = now;
    if (count === taps) {
      count = 0;
      if (trigger === 'tap') { onChange(true); onChange(false); }
    } else onTap(count);
  };
}

/**
 * Calls `onChange` when `trigger` activates and releases `hotkey`, and `onTap` on each preceding quick tap;
 * `onRelease` also reports releases before activation. Returns why the key cannot be read instead, in the words of `t`.
 */
export async function watchHotkey(hotkey: Hotkey, onChange: (down: boolean) => void, pollMs: number, onTap?: (count: number) => void, t: PetText['hotkey'] = petText().hotkey, trigger: HotkeyTrigger = 'press', onRelease?: () => void): Promise<KeyWatcher | string> {
  const { keys, taps } = hotkey;
  const reader = process.platform === 'win32' ? await windowsReader(keys, t)
    : process.platform === 'darwin' ? await macReader(keys, t)
    : process.platform === 'linux' ? await linuxReader(keys, t)
    : t.unsupported;
  if (typeof reader === 'string') return reader;
  const step = tapTracker(taps, onChange, onTap, trigger, onRelease);
  const timer = setInterval(() => {
    const down = keys.every((vk) => reader.down(vk));
    step(down, performance.now(), down && reader.others());
  }, pollMs);
  return { stop: () => clearInterval(timer) };
}
