import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  wantsChars: false,
  nativeWindow: null as number | null,
  framework: 'Chrome',
  messages: [] as number[],
  code: null as bigint | null,
  selection: true,
  selectionFocused: true,
  typed: [] as string[],
  focus: 11,
  ownerPid: 42,
  selectionPid: 0,
  threadWindow: 0,
  layoutThread: 0,
  layout: 8,
}));

vi.mock('../../src/cua/engine/win32-text-selection.ts', () => ({
  writableSelection: (pid: number) => {
    state.selectionPid = pid;
    return state.selection ? { nativeWindow: state.nativeWindow, framework: state.framework, focused: () => state.selectionFocused, close: () => {} } : undefined;
  },
}));

vi.mock('koffi', () => ({
  default: {
    struct: (name: string) => name, union: () => 'union', alias: () => {}, array: () => 'array', proto: () => 'callback',
    sizeof: () => 16, address: (value: number | null) => BigInt(value ?? 0),
    load: () => ({ func: (signature: string) => {
      const name = signature.match(/(\w+)\(/)![1];
      switch (name) {
        case 'GetForegroundWindow': return () => 10;
        case 'GetWindowThreadProcessId': return (hwnd: number, pid: number[]) => { state.threadWindow = hwnd; pid[0] = hwnd === 11 ? state.ownerPid : 42; return hwnd === 11 ? 8 : 7; };
        case 'GetKeyboardLayout': return (thread: number) => { state.layoutThread = thread; return state.layout; };
        case 'GetGUIThreadInfo': return (_: number, gui: { hwndActive: number; hwndFocus: number }) => {
          gui.hwndActive = 10; gui.hwndFocus = state.focus; return true;
        };
        case 'IsWindowUnicode': return () => true;
        case 'ImmGetDefaultIMEWnd': return () => 12;
        case 'SendInput': return (count: number) => { state.typed.push('input'); return count; };
        case 'OpenProcess': return () => 1;
        case 'QueryFullProcessImageNameW': return (_: number, __: number, buf: Uint16Array, size: number[]) => {
          const path = 'C:\\test\\editor.exe';
          for (let i = 0; i < path.length; i++) buf[i] = path.charCodeAt(i);
          size[0] = path.length;
          return true;
        };
        case 'SendMessageTimeoutW': return (_: number, msg: number, __: number, ___: number, ____: number, _____: number, out: Array<number | bigint> | null) => {
          if (msg === 0x0283 && out) out[0] = 1;
          if (msg === 0x0087 && out) out[0] = state.code ?? (state.wantsChars ? 0x80 : 0);
          if (msg === 0x0102 || msg === 0x0286) state.messages.push(msg);
          return 1;
        };
        default: return () => 1;
      }
    } }),
  },
}));

import { imeTextWriter } from '../../src/cua/engine/win32.ts';

beforeEach(() => {
  state.wantsChars = false;
  state.nativeWindow = null;
  state.framework = 'Chrome';
  state.messages = [];
  state.code = null;
  state.selection = true;
  state.selectionFocused = true;
  state.typed = [];
  state.focus = 11;
  state.ownerPid = 42;
  state.selectionPid = state.threadWindow = state.layoutThread = 0;
  state.layout = 8;
});

describe('Windows IME character delivery', () => {
  it.each([
    ['a control requesting characters', true, 11, 0x0102],
    ['a selection owning the focused window', false, 11, 0x0286],
    ['a selection without a native window', false, null, 0x0102],
    ['a selection in a different native window', false, 13, 0x0102],
  ])('sends the correct message to %s', async (_label, wantsChars, nativeWindow, expected) => {
    state.wantsChars = wantsChars;
    state.nativeWindow = nativeWindow;
    const writer = await imeTextWriter('甲。', () => false);
    expect(writer).toBeDefined();
    try {
      expect(writer!.write('甲。')).toBe(2);
      expect(state.messages).toEqual([expected, expected]);
    } finally {
      writer!.close();
    }
  });

  it('accepts 64-bit dialog flags for multiline input', async () => {
    state.code = -1n;
    const writer = await imeTextWriter('甲。\n', () => false);
    expect(writer).toBeDefined();
    writer!.close();
  });

  it('uses the focused child window process and thread', async () => {
    state.ownerPid = 90;
    const writer = await imeTextWriter('甲。', () => false);
    expect(state.selectionPid).toBe(90);
    expect(state.threadWindow).toBe(11);
    expect(state.layoutThread).toBe(8);
    writer!.close();
  });

  it('returns the original input path when the focused selection is unavailable', async () => {
    state.selection = false;
    expect(await imeTextWriter('甲。', () => false)).toBeUndefined();
    expect(state.messages).toEqual([]);
  });

  it('stops XAML keyboard input if the focused selection changes', async () => {
    state.framework = 'XAML';
    const writer = await imeTextWriter('甲。乙。', () => false);
    expect(writer!.write('甲。')).toBe(2);
    state.selectionFocused = false;
    expect(writer!.write('乙。')).toBe(0);
    expect(state.typed).toEqual(['input', 'input']);
    expect(state.messages).toEqual([]);
    writer!.close();
  });

  it('stops XAML keyboard input if the keyboard layout changes', async () => {
    state.framework = 'XAML';
    const writer = await imeTextWriter('甲。', () => false);
    state.layout = 9;
    expect(writer!.write('甲。')).toBe(0);
    expect(state.typed).toEqual([]);
    writer!.close();
  });

  it('respects an explicit character request from a windowless XAML control', async () => {
    state.framework = 'XAML';
    state.wantsChars = true;
    const writer = await imeTextWriter('甲。', () => false);
    expect(writer!.write('甲。')).toBe(2);
    expect(state.messages).toEqual([0x0102, 0x0102]);
    writer!.close();
  });

  it('keeps character messages for a XAML selection with its own window', async () => {
    state.framework = 'XAML';
    state.nativeWindow = 11;
    const writer = await imeTextWriter('甲。', () => false);
    expect(writer!.write('甲。')).toBe(2);
    expect(state.messages).toEqual([0x0286, 0x0286]);
    writer!.close();
  });

  it('stops sending when the target loses focus', async () => {
    const writer = await imeTextWriter('甲。', () => false);
    state.focus = 12;
    expect(writer!.write('甲。')).toBe(0);
    expect(state.messages).toEqual([]);
    writer!.close();
  });

  it('stops sending when the focused thread changes keyboard layout', async () => {
    const writer = await imeTextWriter('甲。', () => false);
    state.layout = 9;
    expect(writer!.write('甲。')).toBe(0);
    expect(state.messages).toEqual([]);
    writer!.close();
  });

  it('stops preparation when cancelled without sending text', async () => {
    state.selection = false;
    const writer = await imeTextWriter('甲。', () => true);
    expect(state.messages).toEqual([]);
    writer?.close();
  });
});
