/**
 * Win32 access through koffi: screen capture (GDI BitBlt with CAPTUREBLT, so layered and
 * transparent windows are included), SendInput for mouse and keyboard, the clipboard's text, the
 * top-level window list, focusing a window, and the last-input tick used to notice the user.
 *
 * Coordinates are physical pixels of the virtual screen: the primary display's top-left corner is
 * (0, 0), displays left of or above it are negative. The process declares itself per-monitor DPI
 * aware (v2) before anything else, so no API here returns scaled values.
 * This module runs only inside the engine child process.
 */
import koffi from 'koffi';
import { EngineFailure } from './fail.ts';
import { isTerminal } from '../terminal.ts';
import type { NativeDisplay } from './display.ts';
import type { ForegroundWindow } from './foreground.ts';

const user32 = koffi.load('user32.dll');
const imm32 = koffi.load('imm32.dll');
const gdi32 = koffi.load('gdi32.dll');
const kernel32 = koffi.load('kernel32.dll');
const dwmapi = koffi.load('dwmapi.dll');
const advapi32 = koffi.load('advapi32.dll');

koffi.alias('HANDLE', 'void *');
koffi.alias('HWND', 'HANDLE');

const POINT = koffi.struct('POINT', { x: 'long', y: 'long' });
const RECT = koffi.struct('RECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' });
const LASTINPUTINFO = koffi.struct('LASTINPUTINFO', { cbSize: 'uint32_t', dwTime: 'uint32_t' });
const BITMAPINFOHEADER = koffi.struct('BITMAPINFOHEADER', {
  biSize: 'uint32_t', biWidth: 'int32_t', biHeight: 'int32_t', biPlanes: 'uint16_t', biBitCount: 'uint16_t',
  biCompression: 'uint32_t', biSizeImage: 'uint32_t', biXPelsPerMeter: 'int32_t', biYPelsPerMeter: 'int32_t',
  biClrUsed: 'uint32_t', biClrImportant: 'uint32_t',
});
const MOUSEINPUT = koffi.struct('MOUSEINPUT', { dx: 'long', dy: 'long', mouseData: 'uint32_t', dwFlags: 'uint32_t', time: 'uint32_t', dwExtraInfo: 'uintptr_t' });
const KEYBDINPUT = koffi.struct('KEYBDINPUT', { wVk: 'uint16_t', wScan: 'uint16_t', dwFlags: 'uint32_t', time: 'uint32_t', dwExtraInfo: 'uintptr_t' });
const HARDWAREINPUT = koffi.struct('HARDWAREINPUT', { uMsg: 'uint32_t', wParamL: 'uint16_t', wParamH: 'uint16_t' });
const INPUT = koffi.struct('INPUT', { type: 'uint32_t', u: koffi.union({ mi: MOUSEINPUT, ki: KEYBDINPUT, hi: HARDWAREINPUT }) });
const MONITORINFOEXW = koffi.struct('MONITORINFOEXW', { cbSize: 'uint32_t', rcMonitor: RECT, rcWork: RECT, dwFlags: 'uint32_t', szDevice: koffi.array('char16_t', 32, 'String') });
const GUITHREADINFO = koffi.struct('GUITHREADINFO', {
  cbSize: 'uint32_t', flags: 'uint32_t', hwndActive: 'HWND', hwndFocus: 'HWND', hwndCapture: 'HWND',
  hwndMenuOwner: 'HWND', hwndMoveSize: 'HWND', hwndCaret: 'HWND', rcCaret: RECT,
});
const MonitorEnumProc = koffi.proto('bool __stdcall MonitorEnumProc(HANDLE monitor, HANDLE dc, void *rect, intptr_t data)');
const EnumWindowsProc = koffi.proto('bool __stdcall EnumWindowsProc(HWND hwnd, intptr_t lParam)');

const SetProcessDpiAwarenessContext = user32.func('bool __stdcall SetProcessDpiAwarenessContext(intptr_t value)');
const EnumDisplayMonitors = user32.func('bool __stdcall EnumDisplayMonitors(HANDLE dc, void *clip, MonitorEnumProc *cb, intptr_t data)');
const GetMonitorInfoW = user32.func('bool __stdcall GetMonitorInfoW(HANDLE monitor, _Inout_ MONITORINFOEXW *info)');
const SetCursorPos = user32.func('bool __stdcall SetCursorPos(int x, int y)');
const GetDC = user32.func('HANDLE __stdcall GetDC(HWND hwnd)');
const ReleaseDC = user32.func('int __stdcall ReleaseDC(HWND hwnd, HANDLE dc)');
const CreateCompatibleDC = gdi32.func('HANDLE __stdcall CreateCompatibleDC(HANDLE dc)');
const CreateCompatibleBitmap = gdi32.func('HANDLE __stdcall CreateCompatibleBitmap(HANDLE dc, int w, int h)');
const SelectObject = gdi32.func('HANDLE __stdcall SelectObject(HANDLE dc, HANDLE obj)');
const DeleteObject = gdi32.func('bool __stdcall DeleteObject(HANDLE obj)');
const DeleteDC = gdi32.func('bool __stdcall DeleteDC(HANDLE dc)');
const BitBlt = gdi32.func('bool __stdcall BitBlt(HANDLE dst, int x, int y, int w, int h, HANDLE src, int sx, int sy, uint32_t rop)');
const GetDIBits = gdi32.func('int __stdcall GetDIBits(HANDLE dc, HANDLE bmp, uint32_t start, uint32_t lines, void *bits, _Inout_ BITMAPINFOHEADER *bmi, uint32_t usage)');
const GetCursorPos = user32.func('bool __stdcall GetCursorPos(_Out_ POINT *p)');
const SendInput = user32.func('uint32_t __stdcall SendInput(uint32_t count, INPUT *inputs, int size)');
const GetLastInputInfo = user32.func('bool __stdcall GetLastInputInfo(_Inout_ LASTINPUTINFO *info)');
const GetTickCount = kernel32.func('uint32_t __stdcall GetTickCount()');
const EnumWindows = user32.func('bool __stdcall EnumWindows(EnumWindowsProc *cb, intptr_t lParam)');
const IsWindowVisible = user32.func('bool __stdcall IsWindowVisible(HWND hwnd)');
const IsIconic = user32.func('bool __stdcall IsIconic(HWND hwnd)');
const GetWindowTextW = user32.func('int __stdcall GetWindowTextW(HWND hwnd, _Out_ uint16_t *buf, int max)');
const GetWindowRect = user32.func('bool __stdcall GetWindowRect(HWND hwnd, _Out_ RECT *rect)');
const GetWindowLongPtrW = user32.func('intptr_t __stdcall GetWindowLongPtrW(HWND hwnd, int index)');
const GetWindowThreadProcessId = user32.func('uint32_t __stdcall GetWindowThreadProcessId(HWND hwnd, _Out_ uint32_t *pid)');
const OpenProcess = kernel32.func('HANDLE __stdcall OpenProcess(uint32_t access, bool inherit, uint32_t pid)');
const QueryFullProcessImageNameW = kernel32.func('bool __stdcall QueryFullProcessImageNameW(HANDLE process, uint32_t flags, _Out_ uint16_t *name, _Inout_ uint32_t *size)');
const CloseHandle = kernel32.func('bool __stdcall CloseHandle(HANDLE handle)');
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const OpenProcessToken = advapi32.func('bool __stdcall OpenProcessToken(HANDLE process, uint32_t access, _Out_ HANDLE *token)');
const GetTokenInformation = advapi32.func('bool __stdcall GetTokenInformation(HANDLE token, int kind, _Out_ uint32_t *value, uint32_t size, _Out_ uint32_t *needed)');
const TOKEN_QUERY = 0x8, TokenElevation = 20;
const WindowFromPoint = user32.func('HWND __stdcall WindowFromPoint(POINT p)');
const GetAncestor = user32.func('HWND __stdcall GetAncestor(HWND hwnd, uint32_t flags)');
const GA_ROOT = 2;
const GetForegroundWindow = user32.func('HWND __stdcall GetForegroundWindow()');
const GetGUIThreadInfo = user32.func('bool __stdcall GetGUIThreadInfo(uint32_t thread, _Inout_ GUITHREADINFO *info)');
const ImmGetDefaultIMEWnd = imm32.func('HWND __stdcall ImmGetDefaultIMEWnd(HWND hwnd)');
const SendMessageW = user32.func('intptr_t __stdcall SendMessageW(HWND hwnd, uint32_t msg, uintptr_t wparam, intptr_t lparam)');
const CreateWindowExW = user32.func('HWND __stdcall CreateWindowExW(uint32_t exStyle, str16 cls, str16 name, uint32_t style, int x, int y, int w, int h, intptr_t parent, HANDLE menu, HANDLE instance, void *param)');
const DestroyWindow = user32.func('bool __stdcall DestroyWindow(HWND hwnd)');
const OpenClipboard = user32.func('bool __stdcall OpenClipboard(HWND owner)');
const CloseClipboard = user32.func('bool __stdcall CloseClipboard()');
const EmptyClipboard = user32.func('bool __stdcall EmptyClipboard()');
const GetClipboardData = user32.func('HANDLE __stdcall GetClipboardData(uint32_t format)');
const SetClipboardData = user32.func('HANDLE __stdcall SetClipboardData(uint32_t format, HANDLE mem)');
const GetClipboardSequenceNumber = user32.func('uint32_t __stdcall GetClipboardSequenceNumber()');
const RegisterClipboardFormatW = user32.func('uint32_t __stdcall RegisterClipboardFormatW(str16 name)');
const GlobalAlloc = kernel32.func('HANDLE __stdcall GlobalAlloc(uint32_t flags, uintptr_t bytes)');
const GlobalLock = kernel32.func('void * __stdcall GlobalLock(HANDLE mem)');
// the same call, read as the NUL-terminated UTF-16 text the block holds
const GlobalLockText = kernel32.func('str16 __stdcall GlobalLock(HANDLE mem)');
const GlobalUnlock = kernel32.func('bool __stdcall GlobalUnlock(HANDLE mem)');
const GlobalFree = kernel32.func('HANDLE __stdcall GlobalFree(HANDLE mem)');
const RtlMoveMemory = kernel32.func('void __stdcall RtlMoveMemory(void *to, const void *from, uintptr_t bytes)');
const SetForegroundWindow = user32.func('bool __stdcall SetForegroundWindow(HWND hwnd)');
const ShowWindow = user32.func('bool __stdcall ShowWindow(HWND hwnd, int cmd)');
const BringWindowToTop = user32.func('bool __stdcall BringWindowToTop(HWND hwnd)');
const DwmGetWindowAttributeInt = dwmapi.func('long __stdcall DwmGetWindowAttribute(HWND hwnd, uint32_t attr, _Out_ int *value, uint32_t size)');
const DwmGetWindowAttributeRect = dwmapi.func('long __stdcall DwmGetWindowAttribute(HWND hwnd, uint32_t attr, _Out_ RECT *value, uint32_t size)');
// exported by user32 since Windows XP without a header declaration; returns MB_TIMEDOUT when the time runs out
const MessageBoxTimeoutW = user32.func('int __stdcall MessageBoxTimeoutW(HWND hwnd, str16 text, str16 caption, uint32_t type, uint16_t lang, uint32_t ms)');

const SRCCOPY = 0x00CC0020, CAPTUREBLT = 0x40000000;
const INPUT_MOUSE = 0, INPUT_KEYBOARD = 1;
const MOUSEEVENTF = { LEFTDOWN: 0x2, LEFTUP: 0x4, RIGHTDOWN: 0x8, RIGHTUP: 0x10, MIDDLEDOWN: 0x20, MIDDLEUP: 0x40, WHEEL: 0x800, HWHEEL: 0x1000 };
const MONITORINFOF_PRIMARY = 1;
const KEYEVENTF = { EXTENDEDKEY: 0x1, KEYUP: 0x2, UNICODE: 0x4 };
const GWL_EXSTYLE = -20, WS_EX_TOOLWINDOW = 0x80;
const DWMWA_EXTENDED_FRAME_BOUNDS = 9, DWMWA_CLOAKED = 14;
const SW_RESTORE = 9;
const MB_YESNO = 0x4, MB_ICONQUESTION = 0x20, MB_SETFOREGROUND = 0x10000, MB_TOPMOST = 0x40000;
const IDYES = 6, MB_TIMEDOUT = 32000;
const WM_IME_CONTROL = 0x283, IMC_GETOPENSTATUS = 5;
const HWND_MESSAGE = -3;
const CF_UNICODETEXT = 13, GMEM_MOVEABLE = 0x2;
const VK_CONTROL = 0x11, VK_V = 0x56;
/** Any data in this format keeps what is on the clipboard with it out of the clipboard history and off the user's other devices. */
const CF_EXCLUDE_FROM_HISTORY = RegisterClipboardFormatW('ExcludeClipboardContentFromMonitorProcessing');
/**
 * How long a pasted segment stays on the clipboard after Ctrl+V before the next one, or the previous
 * text, replaces it. A program reads the clipboard when it handles the key, and Windows tells nobody
 * that it has, so the wait is a fixed one: espanso's default `restore_clipboard_delay` for the same
 * sequence, which it has because a program sometimes pasted the previous content when the restore
 * came sooner. A text of n pasted segments holds the clipboard n times this long.
 */
const PASTE_READ_MS = 300;
/**
 * How often a failed OpenClipboard is tried again, and how long apart. One program has the clipboard
 * open at a time, and every change of its content has the programs that watch it open it to read,
 * so opening it right after a write often fails. On a machine where that happened in 13 of 20
 * texts, three more tries 20 ms apart opened it for every one of 36 runs.
 */
const CLIPBOARD_RETRIES = 3, CLIPBOARD_RETRY_MS = 20;
/**
 * How long Ctrl is down before V is pressed and after it is released: espanso's default
 * `paste_shortcut_event_delay`. With the four key events sent at once, a slow program with an
 * input method open sometimes took the V without the Ctrl and wrote "v": 10 of 84 pastes into
 * Notepad on an emulated machine, and none of 60 with this wait.
 */
const PASTE_KEY_MS = 10;

SetProcessDpiAwarenessContext(-4);

export interface Rect { x: number; y: number; width: number; height: number }

/** The active displays; the device name (\\.\DISPLAY1) identifies each. */
export function displays(): NativeDisplay[] {
  const out: NativeDisplay[] = [];
  EnumDisplayMonitors(null, null, (monitor: unknown) => {
    const info = { cbSize: koffi.sizeof(MONITORINFOEXW), rcMonitor: { left: 0, top: 0, right: 0, bottom: 0 }, rcWork: { left: 0, top: 0, right: 0, bottom: 0 }, dwFlags: 0, szDevice: '' };
    if (!GetMonitorInfoW(monitor, info)) return true;
    const r = info.rcMonitor;
    out.push({ id: info.szDevice, primary: (info.dwFlags & MONITORINFOF_PRIMARY) !== 0, x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top, scale: 1 });
    return true;
  }, 0);
  return out;
}

/** Display `d` as top-down BGRA. */
export function capture(d: NativeDisplay): { width: number; height: number; bgra: Uint8Array } {
  const { width, height } = d;
  // the screen DC spans the virtual screen in its own coordinates
  const screen = GetDC(null);
  const mem = CreateCompatibleDC(screen);
  const bmp = CreateCompatibleBitmap(screen, width, height);
  const old = SelectObject(mem, bmp);
  try {
    if (!BitBlt(mem, 0, 0, width, height, screen, d.x, d.y, SRCCOPY | CAPTUREBLT)) throw new EngineFailure('winBitBlt');
    const bgra = Buffer.alloc(width * height * 4);
    const header = { biSize: koffi.sizeof(BITMAPINFOHEADER), biWidth: width, biHeight: -height, biPlanes: 1, biBitCount: 32, biCompression: 0, biSizeImage: 0, biXPelsPerMeter: 0, biYPelsPerMeter: 0, biClrUsed: 0, biClrImportant: 0 };
    // the full BITMAPINFO carries a color table after the header; 32 bpp BI_RGB uses none
    const lines = GetDIBits(mem, bmp, 0, height, bgra, header, 0);
    if (lines !== height) throw new EngineFailure('winGetDIBits', [lines, height]);
    return { width, height, bgra };
  } finally {
    SelectObject(mem, old);
    DeleteObject(bmp);
    DeleteDC(mem);
    ReleaseDC(null, screen);
  }
}

export function cursor(): { x: number; y: number } {
  const p = { x: 0, y: 0 };
  GetCursorPos(p);
  return p;
}

/** Tick (ms since boot, wraps at 2^32) of the last input from any source; null when the query fails. */
export function lastInputTick(): number | null {
  const info = { cbSize: koffi.sizeof(LASTINPUTINFO), dwTime: 0 };
  return GetLastInputInfo(info) ? info.dwTime : null;
}

export function tick(): number {
  return GetTickCount();
}

/** Whether process `pid` runs elevated (as administrator); false when its token cannot be read. */
export function isElevated(pid: number): boolean {
  const process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
  if (!process) return false;
  try {
    const token: unknown[] = [null];
    if (!OpenProcessToken(process, TOKEN_QUERY, token)) return false;
    try {
      const value = [0];
      return GetTokenInformation(token[0], TokenElevation, value, 4, [0]) && value[0] !== 0;
    } finally {
      CloseHandle(token[0]);
    }
  } finally {
    CloseHandle(process);
  }
}

/** Whether `hwnd` belongs to an elevated process while this one is not. */
function elevatedAbove(hwnd: unknown): boolean {
  const pid = [0];
  GetWindowThreadProcessId(hwnd, pid);
  return isElevated(pid[0]) && !isElevated(process.pid);
}

function title(hwnd: unknown): string {
  const buf = new Uint16Array(512);
  return String.fromCharCode(...buf.subarray(0, GetWindowTextW(hwnd, buf, buf.length)));
}

/**
 * Throws when Windows would drop input from here because of User Interface Privilege Isolation. While an
 * elevated program's window is in the foreground, a process that is not elevated moves no pointer and
 * reaches no window at all: SetCursorPos fails, and SendInput drops the events yet reports them sent.
 * Under the UAC prompt GetForegroundWindow gives null, and both calls report their failure.
 */
function refuseUnderElevated(): void {
  const hwnd = GetForegroundWindow();
  if (elevatedAbove(hwnd)) throw new EngineFailure('winElevatedForeground', [title(hwnd)]);
}

function send(inputs: unknown[]): void {
  const sent = SendInput(inputs.length, inputs, koffi.sizeof(INPUT));
  if (sent !== inputs.length) throw new EngineFailure('winSendInput', [sent, inputs.length]);
}

const mouse = (dwFlags: number, dx = 0, dy = 0, mouseData = 0) => ({ type: INPUT_MOUSE, u: { mi: { dx, dy, mouseData, dwFlags, time: 0, dwExtraInfo: 0 } } });

/**
 * Moves the pointer to a point of the virtual screen. SetCursorPos takes it exactly, where SendInput's
 * absolute moves are scaled to 0–65535 across the virtual screen and land off by a pixel at the edges between displays.
 */
export function moveTo(x: number, y: number): void {
  if (SetCursorPos(Math.round(x), Math.round(y))) return;
  refuseUnderElevated();
  throw new EngineFailure('winSetCursorPos', [Math.round(x), Math.round(y)]);
}

export type Button = 'left' | 'right' | 'middle';
const BUTTON_FLAGS: Record<Button, [number, number]> = {
  left: [MOUSEEVENTF.LEFTDOWN, MOUSEEVENTF.LEFTUP],
  right: [MOUSEEVENTF.RIGHTDOWN, MOUSEEVENTF.RIGHTUP],
  middle: [MOUSEEVENTF.MIDDLEDOWN, MOUSEEVENTF.MIDDLEUP],
};

/** Presses `b` where the pointer is. A press on an elevated program's window is dropped whatever is in the foreground; the wheel is not. */
export function buttonDown(b: Button): void {
  refuseUnderElevated();
  const hwnd = WindowFromPoint(cursor());
  if (elevatedAbove(hwnd)) throw new EngineFailure('winElevatedTarget', [title(GetAncestor(hwnd, GA_ROOT))]);
  send([mouse(BUTTON_FLAGS[b][0])]);
}
export function buttonUp(b: Button): void { send([mouse(BUTTON_FLAGS[b][1])]); }

/** One wheel notch is 120; positive `down` scrolls toward the end of a document. */
export function wheel(down: number, right: number): void {
  refuseUnderElevated();
  const inputs = [];
  if (down) inputs.push(mouse(MOUSEEVENTF.WHEEL, 0, 0, (-down * 120) >>> 0));
  if (right) inputs.push(mouse(MOUSEEVENTF.HWHEEL, 0, 0, (right * 120) >>> 0));
  if (inputs.length) send(inputs);
}

const key = (vk: number, up: boolean, extended: boolean) => ({ type: INPUT_KEYBOARD, u: { ki: { wVk: vk, wScan: 0, dwFlags: (up ? KEYEVENTF.KEYUP : 0) | (extended ? KEYEVENTF.EXTENDEDKEY : 0), time: 0, dwExtraInfo: 0 } } });

/** Presses `vks` in order, then releases them in reverse. */
export function chord(vks: Array<{ vk: number; extended: boolean }>): void {
  refuseUnderElevated();
  sendChord(vks);
}

function sendChord(vks: Array<{ vk: number; extended: boolean }>): void {
  send([...vks.map((k) => key(k.vk, false, k.extended)), ...[...vks].reverse().map((k) => key(k.vk, true, k.extended))]);
}

/** Presses `vks` in order and leaves them down. */
export function keysDown(vks: Array<{ vk: number; extended: boolean }>): void {
  refuseUnderElevated();
  send(vks.map((k) => key(k.vk, false, k.extended)));
}

/** Releases `vks` in reverse order. */
export function keysUp(vks: Array<{ vk: number; extended: boolean }>): void {
  send([...vks].reverse().map((k) => key(k.vk, true, k.extended)));
}

/** Types text as Unicode key events, independent of the keyboard layout and IME state. */
export function typeUnicode(text: string): void {
  refuseUnderElevated();
  const inputs = [];
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    if (text[i] === '\n') {
      inputs.push(key(0x0D, false, false), key(0x0D, true, false));
      continue;
    }
    if (text[i] === '\r') continue;
    inputs.push({ type: INPUT_KEYBOARD, u: { ki: { wVk: 0, wScan: unit, dwFlags: KEYEVENTF.UNICODE, time: 0, dwExtraInfo: 0 } } });
    inputs.push({ type: INPUT_KEYBOARD, u: { ki: { wVk: 0, wScan: unit, dwFlags: KEYEVENTF.UNICODE | KEYEVENTF.KEYUP, time: 0, dwExtraInfo: 0 } } });
  }
  if (inputs.length) send(inputs);
}

/**
 * Whether typing `text` as key events would come out reordered: it holds punctuation outside ASCII,
 * the focused control's input method is open, and the control does not belong to a terminal. An
 * open input method keeps some of that punctuation back until the key events stop.
 */
export function imeHoldsPunctuation(text: string): boolean {
  if (!/(?=[^\x00-\x7f])\p{P}/u.test(text)) return false;
  const gui = { cbSize: koffi.sizeof(GUITHREADINFO), flags: 0, hwndActive: null, hwndFocus: null as unknown };
  if (!GetGUIThreadInfo(0, gui) || !gui.hwndFocus) return false;
  const pid = [0];
  GetWindowThreadProcessId(gui.hwndFocus, pid);
  if (isTerminal(processName(pid[0]))) return false;
  const ime = ImmGetDefaultIMEWnd(gui.hwndFocus);
  return Boolean(ime) && Number(SendMessageW(ime, WM_IME_CONTROL, IMC_GETOPENSTATUS, 0)) !== 0;
}

/** Opens the clipboard for `owner`, trying again while another program has it open (CLIPBOARD_RETRIES); false when it stayed open there. */
async function openClipboard(owner: unknown): Promise<boolean> {
  for (let left = CLIPBOARD_RETRIES; !OpenClipboard(owner); left--) {
    if (left === 0) return false;
    await new Promise((r) => setTimeout(r, CLIPBOARD_RETRY_MS));
  }
  return true;
}

/** The clipboard's text, null when it holds none; undefined when another program kept the clipboard open. */
async function clipboardText(): Promise<string | null | undefined> {
  if (!await openClipboard(null)) return undefined;
  try {
    const mem = GetClipboardData(CF_UNICODETEXT);
    if (!mem) return null;
    try { return GlobalLockText(mem) as string | null; } finally { GlobalUnlock(mem); }
  } finally {
    CloseClipboard();
  }
}

/** Hands `bytes` to the open clipboard in `format`; the system owns the block once it has taken it. */
function setClipboardData(format: number, bytes: Uint8Array): boolean {
  const mem = GlobalAlloc(GMEM_MOVEABLE, bytes.length);
  RtlMoveMemory(GlobalLock(mem), bytes, bytes.length);
  GlobalUnlock(mem);
  if (SetClipboardData(format, mem)) return true;
  GlobalFree(mem);
  return false;
}

/**
 * Replaces the clipboard's content with `text`, marked to stay out of the clipboard history;
 * false when another program kept the clipboard open or the text was not taken. SetClipboardData
 * needs a window as the clipboard's owner: a message-only one, gone again before this returns.
 */
async function setClipboardText(text: string): Promise<boolean> {
  const owner = CreateWindowExW(0, 'STATIC', null, 0, 0, 0, 0, 0, HWND_MESSAGE, null, null, null);
  try {
    if (!await openClipboard(owner)) return false;
    try {
      if (!EmptyClipboard() || !setClipboardData(CF_UNICODETEXT, Buffer.from(`${text}\0`, 'utf16le'))) return false;
      setClipboardData(CF_EXCLUDE_FROM_HISTORY, new Uint8Array(4));
      return true;
    } finally {
      CloseClipboard();
    }
  } finally {
    DestroyWindow(owner);
  }
}

/** Presses Ctrl+V, Ctrl held PASTE_KEY_MS either side of the V. */
async function pressPaste(): Promise<void> {
  const ctrl = [{ vk: VK_CONTROL, extended: false }];
  keysDown(ctrl);
  try {
    await new Promise((r) => setTimeout(r, PASTE_KEY_MS));
    chord([{ vk: VK_V, extended: false }]);
    await new Promise((r) => setTimeout(r, PASTE_KEY_MS));
  } finally {
    keysUp(ctrl);
  }
}

export interface PasteStep {
  /** Called after each key or paste sent. */
  sent(): void;
  /** Asked before every part after the first; a reason ends the paste there. */
  stop(): 'user' | 'cancel' | null;
  /** The wait after a key, as between the chunks of typed text. */
  keyDelayMs: number;
}

/**
 * Sends `text` at the input focus with its runs of text pasted from the clipboard. `\n` and `\t`
 * go through typeUnicode and `\r` is dropped, as when the whole text is typed. Each run goes on the
 * clipboard, is read back, and is pasted with Ctrl+V; PASTE_READ_MS later the next part follows.
 * At the end, the text the clipboard held at the start is put back, unless the clipboard changed
 * after the last run; content other than text is not put back.
 *
 * `typed` counts the code points of `text` dealt with and `rest` is what follows them. `rest` is
 * left with `stoppedBy` null when another program kept the clipboard open, or a run could not be
 * written or was not what the clipboard held afterwards: the caller types it. The reason, with the
 * number of the run among those pasted, goes to stderr, which the World logs.
 */
export async function pasteText(text: string, step: PasteStep): Promise<{ typed: number; rest: string; stoppedBy: 'user' | 'cancel' | null }> {
  const out: Awaited<ReturnType<typeof pasteText>> = { typed: 0, rest: text, stoppedBy: null };
  const previous = await clipboardText();
  if (previous === undefined) {
    console.error('paste: another program kept the clipboard open; typing with key events');
    return out;
  }
  let written: number | null = null, runs = 0;
  try {
    for (const part of text.match(/[\n\t]|[^\n\t]+/g) ?? []) {
      if (out.typed > 0 && (out.stoppedBy = step.stop())) break;
      let wait = step.keyDelayMs;
      const run = part.replaceAll('\r', '');
      if (part === '\n' || part === '\t') typeUnicode(part);
      else if (run) {
        runs++;
        const taken = await setClipboardText(run);
        written = GetClipboardSequenceNumber();
        const held = taken ? await clipboardText() : null;
        if (held !== run) {
          const why = !taken ? 'could not be written to the clipboard' : held === undefined ? 'could not be read back from the clipboard' : 'was not what the clipboard held after it was written';
          console.error(`paste: run ${runs} ${why}; typing from there with key events`);
          break;
        }
        await pressPaste();
        wait = PASTE_READ_MS;
      }
      step.sent();
      out.typed += [...part].length;
      out.rest = out.rest.slice(part.length);
      await new Promise((r) => setTimeout(r, wait));
    }
  } finally {
    if (previous !== null && written !== null && GetClipboardSequenceNumber() === written && !await setClipboardText(previous)) {
      console.error('paste: the previous clipboard text could not be put back');
    }
  }
  return out;
}

export interface WindowInfo {
  handle: string;
  title: string;
  pid: number;
  rect: Rect;
  minimized: boolean;
  foreground: boolean;
}

function frameRect(hwnd: unknown): Rect {
  const r = { left: 0, top: 0, right: 0, bottom: 0 };
  if (DwmGetWindowAttributeRect(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, r, koffi.sizeof(RECT)) !== 0) GetWindowRect(hwnd, r);
  return { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top };
}

/** Handles from the last enumeration; `focus` takes a handle string from it. */
const known = new Map<string, unknown>();

export function foregroundWindow(): ForegroundWindow | null {
  const hwnd = GetForegroundWindow();
  if (!hwnd) return null;
  const pid = [0];
  GetWindowThreadProcessId(hwnd, pid);
  return { title: title(hwnd), app: processName(pid[0]), rect: frameRect(hwnd) };
}

/** Visible, titled, uncloaked top-level windows in z-order (topmost first). */
export function windows(): WindowInfo[] {
  known.clear();
  const fg = koffi.address(GetForegroundWindow());
  const out: WindowInfo[] = [];
  const buf = new Uint16Array(512);
  EnumWindows((hwnd: unknown) => {
    if (!IsWindowVisible(hwnd)) return true;
    if (Number(GetWindowLongPtrW(hwnd, GWL_EXSTYLE)) & WS_EX_TOOLWINDOW) return true;
    const cloaked = [0];
    if (DwmGetWindowAttributeInt(hwnd, DWMWA_CLOAKED, cloaked, 4) === 0 && cloaked[0] !== 0) return true;
    const n = GetWindowTextW(hwnd, buf, buf.length);
    if (n <= 0) return true;
    const title = String.fromCharCode(...buf.subarray(0, n));
    const pid = [0];
    GetWindowThreadProcessId(hwnd, pid);
    const address = koffi.address(hwnd);
    known.set(address.toString(16), hwnd);
    out.push({ handle: address.toString(16), title, pid: pid[0], rect: frameRect(hwnd), minimized: IsIconic(hwnd), foreground: address === fg });
    return true;
  }, 0);
  return out;
}

/** The executable's file name of process `pid` ("cmd.exe"), null when it cannot be read. */
export function processName(pid: number): string | null {
  const process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
  if (!process) return null;
  try {
    const buf = new Uint16Array(1024);
    const size = [buf.length];
    if (!QueryFullProcessImageNameW(process, 0, buf, size)) return null;
    const path = String.fromCharCode(...buf.subarray(0, size[0]));
    return path.slice(path.lastIndexOf('\\') + 1);
  } finally {
    CloseHandle(process);
  }
}

/** Restores and raises a window; Windows only lets the foreground process hand focus away, so an Alt tap goes first. */
export function focus(handle: string): boolean {
  if (!known.has(handle)) windows();
  const hwnd = known.get(handle);
  if (!hwnd) return false;
  if (IsIconic(hwnd)) ShowWindow(hwnd, SW_RESTORE);
  // dropped while an elevated window is in the foreground; the switch is then left to Windows
  sendChord([{ vk: 0x12, extended: false }]);
  const ok = SetForegroundWindow(hwnd);
  BringWindowToTop(hwnd);
  return ok;
}

/** A yes/no system dialog above every window. Runs on a koffi worker thread, so the engine keeps serving other requests. */
/** Windows names the two buttons itself, in its own language. */
export function askYesNo(text: string, caption: string, _labels: { yes: string; no: string }, timeoutMs: number): Promise<'yes' | 'no' | 'timeout'> {
  return new Promise((resolve, reject) => {
    MessageBoxTimeoutW.async(null, text, caption, MB_YESNO | MB_ICONQUESTION | MB_SETFOREGROUND | MB_TOPMOST, 0, timeoutMs, (err: unknown, r: number) => {
      if (err) reject(err as Error);
      else resolve(r === IDYES ? 'yes' : r === MB_TIMEDOUT ? 'timeout' : 'no');
    });
  });
}
