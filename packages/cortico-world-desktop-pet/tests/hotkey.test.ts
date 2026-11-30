import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_HOTKEY, EVIOCGKEY, TAP_GAP_MS, TAP_MAX_MS, evdevCodes, evdevReadable, hotkeyBadge, hotkeyLabel, linuxSessionType, macModifierDown, macReadable, parseHotkey, tapTracker, type HotkeyTrigger } from '../src/asr/hotkey.ts';

describe('parseHotkey', () => {
  it('reads modifiers, letters, digits, function keys and mouse side buttons', () => {
    expect(parseHotkey('Ctrl+Space')).toEqual({ keys: [0x11, 0x20], taps: 1 });
    expect(parseHotkey('RightAlt+Q')).toEqual({ keys: [0xa5, 0x51], taps: 1 });
    expect(parseHotkey('F8')).toEqual({ keys: [0x77], taps: 1 });
    expect(parseHotkey('F24')).toEqual({ keys: [0x87], taps: 1 });
    expect(parseHotkey('7')).toEqual({ keys: [0x37], taps: 1 });
    expect(parseHotkey('Mouse4')).toEqual({ keys: [0x05], taps: 1 });
  });

  it('reads how many presses a key takes', () => {
    expect(parseHotkey('LeftAlt*2')).toEqual({ keys: [0xa4], taps: 2 });
    expect(parseHotkey('Ctrl+Space * 3')).toEqual({ keys: [0x11, 0x20], taps: 3 });
    expect(parseHotkey(DEFAULT_HOTKEY)).toEqual({ keys: [0xa4], taps: 2 });
  });

  it('rejects unknown names and an empty key', () => {
    expect(parseHotkey('Hyper')).toBeNull();
    expect(parseHotkey('F25')).toBeNull();
    expect(parseHotkey('')).toBeNull();
    expect(parseHotkey('*2')).toBeNull();
    expect(parseHotkey('LeftAlt*4')).toBeNull();
  });
});

describe('hotkeyLabel', () => {
  it('names keys the way the platform keyboard prints them', () => {
    expect(hotkeyLabel('RightCtrl', 'win32')).toBe('右 Ctrl');
    expect(hotkeyLabel('RightAlt', 'darwin')).toBe('右 Option');
    expect(hotkeyLabel('Win+Space', 'darwin')).toBe('Command + Space');
    expect(hotkeyLabel('LeftAlt*2', 'win32')).toBe('双击 左 Alt');
    expect(hotkeyLabel('LeftAlt*2', 'darwin')).toBe('双击 左 Option');
  });

  it('shortens the key for the microphone badge, sides dropped', () => {
    expect(hotkeyBadge('LeftAlt*2', 'win32')).toBe('Alt×2');
    expect(hotkeyBadge('LeftAlt*2', 'darwin')).toBe('Opt×2');
    expect(hotkeyBadge('RightCtrl+Space', 'win32')).toBe('Ctrl+Spc');
    expect(hotkeyBadge('Mouse4', 'win32')).toBe('M4');
  });
});

describe('tapTracker', () => {
  /** Feeds raw [down, ms, another key down] steps and returns what the hotkey did. */
  function run(taps: number, steps: Array<[boolean, number, boolean?]>, trigger: HotkeyTrigger = 'press') {
    const out: string[] = [];
    const step = tapTracker(taps, (down) => out.push(down ? 'down' : 'up'), (n) => out.push(`tap${n}`), trigger);
    for (const [down, at, others] of steps) step(down, at, others);
    return out;
  }

  it('one press: down and up as the key goes', () => {
    expect(run(1, [[true, 0], [false, 2000]])).toEqual(['down', 'up']);
  });

  it('a quick tap, then a press held: down from the second press until it is let go', () => {
    expect(run(2, [[true, 0], [false, 100], [true, 250], [false, 3000]])).toEqual(['tap1', 'down', 'up']);
  });

  it('a press held too long is no tap, so the next one starts over', () => {
    // Alt held for Alt+Tab, then a press: nothing yet
    expect(run(2, [[true, 0], [false, TAP_MAX_MS + 1], [true, TAP_MAX_MS + 100], [false, TAP_MAX_MS + 150]])).toEqual(['tap1']);
  });

  it('a second press after the pause starts a new sequence', () => {
    expect(run(2, [[true, 0], [false, 100], [true, 100 + TAP_GAP_MS + 1], [false, 200 + TAP_GAP_MS], [true, 300 + TAP_GAP_MS], [false, 900 + TAP_GAP_MS]]))
      .toEqual(['tap1', 'tap1', 'down', 'up']);
  });

  it.each([1, 2, 3])('hold with %i presses: quick taps never activate voice', (taps) => {
    const steps: Array<[boolean, number]> = [];
    for (let i = 0; i < taps * 2; i++) {
      const at = i * (TAP_MAX_MS + 50);
      steps.push([true, at], [true, at + TAP_MAX_MS], [false, at + TAP_MAX_MS]);
    }
    expect(run(taps, steps, 'hold').filter((event) => event === 'down' || event === 'up')).toEqual([]);
  });

  it.each([1, 2, 3])('hold with %i presses: activates once after the final press exceeds the tap limit', (taps) => {
    const steps: Array<[boolean, number]> = [];
    for (let i = 0; i < taps - 1; i++) steps.push([true, i * 100], [false, i * 100 + 50]);
    const at = (taps - 1) * 100;
    steps.push([true, at], [true, at + TAP_MAX_MS]);
    const ready = Array.from({ length: taps - 1 }, (_, i) => `tap${i + 1}`);
    expect(run(taps, steps, 'hold')).toEqual(ready);
    steps.push([true, at + TAP_MAX_MS + 1], [true, at + TAP_MAX_MS + 50], [false, at + TAP_MAX_MS + 100]);
    expect(run(taps, steps, 'hold')).toEqual([...ready, 'down', 'up']);
  });

  it('hold: a released short press cannot activate later or shorten the next hold', () => {
    const steps: Array<[boolean, number]> = [[true, 0], [false, TAP_MAX_MS - 1], [false, TAP_MAX_MS + 50], [true, TAP_MAX_MS + 100], [true, 2 * TAP_MAX_MS]];
    expect(run(1, steps, 'hold')).toEqual([]);
    steps.push([true, 2 * TAP_MAX_MS + 101], [false, 2 * TAP_MAX_MS + 150]);
    expect(run(1, steps, 'hold')).toEqual(['down', 'up']);
  });

  it('holdAlone: a modifier held for a shortcut never activates', () => {
    // Ctrl held long for Ctrl+C: C goes down before the hold would count
    expect(run(1, [[true, 0], [true, 100, true], [true, TAP_MAX_MS + 1, true], [true, 2 * TAP_MAX_MS], [false, 3 * TAP_MAX_MS]], 'holdAlone')).toEqual([]);
    expect(run(1, [[true, 0], [true, 100, true], [true, TAP_MAX_MS + 1, true]], 'hold')).toEqual(['down']);
  });

  it('holdAlone: a hold right after a quick tap of the same key belongs to that tap and never activates', () => {
    expect(run(1, [[true, 0], [false, 50], [true, 100], [true, 101 + TAP_MAX_MS], [false, 900]], 'holdAlone')).toEqual([]);
    expect(run(1, [[true, 0], [false, 50], [true, 51 + TAP_GAP_MS], [true, 52 + TAP_GAP_MS + TAP_MAX_MS], [false, 2000]], 'holdAlone')).toEqual(['down', 'up']);
  });

  it('holdAlone: once active, a click on the pet keeps it until the key is let go', () => {
    expect(run(2, [[true, 0], [false, 50], [true, 100], [true, 101 + TAP_MAX_MS], [true, 500, true], [true, 600], [false, 700]], 'holdAlone'))
      .toEqual(['tap1', 'down', 'up']);
  });

  it('tap: opens typing only after the final quick release', () => {
    const steps: Array<[boolean, number]> = [[true, 0], [false, 50], [true, 100], [true, 100 + TAP_MAX_MS]];
    expect(run(2, steps, 'tap')).toEqual(['tap1']);
    steps.push([false, 100 + TAP_MAX_MS]);
    expect(run(2, steps, 'tap')).toEqual(['tap1', 'down', 'up']);
  });

  it('tap: holding the final press does not open typing, and the next sequence starts fresh', () => {
    expect(run(2, [[true, 0], [false, 50], [true, 100], [true, 101 + TAP_MAX_MS], [false, 150 + TAP_MAX_MS],
      [true, 200 + TAP_MAX_MS], [false, 250 + TAP_MAX_MS], [true, 300 + TAP_MAX_MS], [false, 350 + TAP_MAX_MS]], 'tap'))
      .toEqual(['tap1', 'tap1', 'down', 'up']);
  });

  it('tap: a press with another key down is no tap and starts the count over', () => {
    // Ctrl+C with C let go first, then Ctrl+V with V already down at the press
    const shortcuts: Array<[boolean, number, boolean?]> = [[true, 0], [true, 30, true], [true, 60], [false, 90], [true, 200, true], [false, 260]];
    expect(run(2, shortcuts, 'tap')).toEqual([]);
    expect(run(2, [...shortcuts, [true, 300], [false, 350], [true, 450], [false, 500]], 'tap')).toEqual(['tap1', 'down', 'up']);
    expect(run(2, [[true, 0], [false, 50], [true, 100, true], [false, 150], [true, 200], [false, 250]], 'tap')).toEqual(['tap1', 'tap1']);
  });

  it('press: Alt+Tab is no tap, so the next press does not activate', () => {
    expect(run(2, [[true, 0, true], [false, 100], [true, 200], [false, 300]])).toEqual(['tap1']);
  });

  it('press: repeated polling triggers toggle once on the final press', () => {
    expect(run(2, [[false, 0], [true, 50], [true, 100], [false, 150], [false, 200], [true, 250], [true, 300], [false, 350], [false, 400]]))
      .toEqual(['tap1', 'down', 'up']);
  });

  it('reports each raw release once, including taps that never activate a hold', () => {
    const events: string[] = [];
    const step = tapTracker(1, (down) => events.push(down ? 'start' : 'end'), undefined, 'hold', () => events.push('release'));
    step(true, 0);
    step(false, 100);
    step(false, 150);
    step(true, 200);
    step(true, 200 + TAP_MAX_MS + 1);
    step(false, 300 + TAP_MAX_MS);
    step(false, 350 + TAP_MAX_MS);
    expect(events).toEqual(['release', 'start', 'release', 'end']);
  });
});

describe('the Mac key table', () => {
  it('covers every key a hotkey can name except the Windows-only ones', () => {
    const names = ['Ctrl', 'RightCtrl', 'Alt', 'LeftAlt', 'RightAlt', 'Shift', 'Win', 'RightWin', 'Space', 'Tab', 'Enter', 'Backquote', 'Mouse4', 'F1', 'F12', 'A', 'Z', '0', '9'];
    for (const n of names) expect(parseHotkey(n)!.keys.every(macReadable), n).toBe(true);
    // no Pause, Scroll Lock or F21–F24 on a Mac keyboard
    for (const n of ['Pause', 'ScrollLock', 'F21']) expect(parseHotkey(n)!.keys.every(macReadable), n).toBe(false);
  });

  it('tells a right-hand modifier from the left one by the flags macOS reports', () => {
    // CGEventFlags with one right-hand key held: its device-independent mask, the non-coalesced bit and its device bit (IOLLEvent.h)
    const cases: Array<[right: string, either: string, left: string | null, flags: number]> = [
      ['RightAlt', 'Alt', 'LeftAlt', 0x80000 | 0x100 | 0x40],
      ['RightCtrl', 'Ctrl', 'LeftCtrl', 0x40000 | 0x100 | 0x2000],
      ['RightShift', 'Shift', 'LeftShift', 0x20000 | 0x100 | 0x4],
      ['RightWin', 'Win', null, 0x100000 | 0x100 | 0x10],
    ];
    const down = (name: string, flags: number) => macModifierDown(parseHotkey(name)!.keys[0]!, flags);
    for (const [right, either, left, flags] of cases) {
      expect(down(right, flags), right).toBe(true);
      expect(down(either, flags), either).toBe(true);
      if (left) expect(down(left, flags), `${left} while ${right} is held`).toBe(false);
    }
  });
});

describe('the Linux session and the evdev key table', () => {
  it('a Wayland session reads the input devices, an X11 session the X server', () => {
    expect(linuxSessionType({ XDG_SESSION_TYPE: 'wayland' })).toBe('wayland');
    expect(linuxSessionType({ WAYLAND_DISPLAY: 'wayland-0' })).toBe('wayland');
    expect(linuxSessionType({}, null)).toBe('x11');
    // the session's own word beats a stray socket name from a nested compositor
    expect(linuxSessionType({ XDG_SESSION_TYPE: 'x11', WAYLAND_DISPLAY: 'wayland-0' })).toBe('x11');
  });

  it('with the session variables lost, the compositor socket under /run/user answers', () => {
    const dir = mkdtempSync(join(tmpdir(), 'run-user-'));
    expect(linuxSessionType({}, dir)).toBe('x11');
    mkdirSync(join(dir, 'wayland-0'));
    expect(linuxSessionType({}, dir)).toBe('wayland');
    rmSync(dir, { recursive: true });
  });

  it('maps the evdev codes by key position', () => {
    expect(evdevCodes(0xa4)).toEqual([56]); // Left Alt
    expect(evdevCodes(0x11)).toEqual([29, 97]); // Ctrl on either side
    expect(evdevCodes(0x41)).toEqual([30]); // A
    expect(evdevCodes(0x30)).toEqual([11]); // 0
    expect(evdevCodes(0x39)).toEqual([10]); // 9
    expect(evdevCodes(0x70)).toEqual([59]); // F1
    expect(evdevCodes(0x7b)).toEqual([88]); // F12
    expect(evdevCodes(0x87)).toEqual([194]); // F24
    expect(evdevCodes(0x05)).toEqual([0x113]); // Mouse4 = BTN_SIDE
  });

  it('covers every key a hotkey can name, side buttons included', () => {
    const names = ['Ctrl', 'LeftCtrl', 'RightCtrl', 'Alt', 'LeftAlt', 'RightAlt', 'Shift', 'LeftShift', 'RightShift', 'Win', 'RightWin',
      'Space', 'Tab', 'CapsLock', 'Backquote', 'Enter', 'Insert', 'Delete', 'Home', 'End', 'PageUp', 'PageDown', 'Pause', 'ScrollLock',
      'Mouse3', 'Mouse4', 'Mouse5', 'F1', 'F12', 'F24', 'A', 'Z', 'Q', 'M', '0', '9'];
    for (const n of names) expect(parseHotkey(n)!.keys.every(evdevReadable), n).toBe(true);
  });

  it('EVIOCGKEY asks for a 96-byte key state', () => {
    expect(EVIOCGKEY).toBe(0x80604518);
  });
});
