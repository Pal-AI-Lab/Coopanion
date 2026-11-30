/** 通过 UI Automation 查询焦点选区是否可写，以及编辑器自身是否拥有原生窗口。 */
import koffi from 'koffi';

const ptrSize = koffi.sizeof('void *');

// Slots in the Windows SDK's UIAutomationClient.h. All interfaces start with IUnknown.
function method(slot: number, signature: string) {
  const type = koffi.proto(signature);
  return (self: unknown, ...args: unknown[]) => {
    const table = koffi.decode(self, 'void *');
    return koffi.call(koffi.decode(table, slot * ptrSize, 'void *'), type, self, ...args);
  };
}
const release = method(2, 'uint32_t __stdcall Release(void *)');
const focusedElement = method(8, 'long __stdcall GetFocusedElement(void *, _Out_ void **)');
const connectionTimeout = method(61, 'long __stdcall SetConnectionTimeout(void *, uint32_t)');
const transactionTimeout = method(63, 'long __stdcall SetTransactionTimeout(void *, uint32_t)');
const patternAs = method(14, 'long __stdcall GetCurrentPatternAs(void *, int, void *, _Out_ void **)');
const processId = method(20, 'long __stdcall CurrentProcessId(void *, _Out_ int *)');
const hasFocus = method(26, 'long __stdcall CurrentHasKeyboardFocus(void *, _Out_ int *)');
const isPassword = method(35, 'long __stdcall CurrentIsPassword(void *, _Out_ int *)');
const nativeWindowHandle = method(36, 'long __stdcall CurrentNativeWindowHandle(void *, _Out_ void **)');
const frameworkId = method(40, 'long __stdcall CurrentFrameworkId(void *, _Out_ void **)');
const selection = method(5, 'long __stdcall GetSelection(void *, _Out_ void **)');
const length = method(3, 'long __stdcall RangeCount(void *, _Out_ int *)');
const rangeAt = method(4, 'long __stdcall RangeAt(void *, int, _Out_ void **)');
const attribute = method(9, 'long __stdcall GetAttributeValue(void *, int, void *)');

const ole = koffi.load('ole32.dll');
const initialize = ole.func('long __stdcall CoInitializeEx(void *, uint32_t)');
const uninitialize = ole.func('void __stdcall CoUninitialize()');
const create = ole.func('long __stdcall CoCreateInstance(void *, void *, uint32_t, void *, _Out_ void **)');
const parseGuid = ole.func('long __stdcall CLSIDFromString(str16 text, void *guid)');
const clearVariant = koffi.load('oleaut32.dll').func('long __stdcall VariantClear(void *)');
const freeString = koffi.load('oleaut32.dll').func('void __stdcall SysFreeString(void *)');
const stringLength = koffi.load('oleaut32.dll').func('uint32_t __stdcall SysStringLen(void *)');
function guid(text: string): Buffer {
  const buf = Buffer.alloc(16);
  parseGuid(text, buf);
  return buf;
}
const textPattern = guid('{32EBA289-3583-42C9-9C59-3B6D9A1E9B6A}');
let client: unknown;

function automation() {
  if (client !== undefined) return client;
  client = null;
  if (initialize(null, 0) < 0) return null;
  const out = [null];
  if (create(guid('{E22AD333-B25F-460C-83D0-0581107395C9}'), null, 1, guid('{34723AFF-0C9D-49D0-9896-7AB52DF8CD8A}'), out) >= 0 && out[0]) {
    client = out[0];
    connectionTimeout(client, 300);
    transactionTimeout(client, 300);
  }
  process.once('exit', () => { if (client) release(client); uninitialize(); });
  return client;
}

export interface FocusedSelection { nativeWindow: unknown; framework: string | null; focused(): boolean; close(): void }

export function writableSelection(pid: number): FocusedSelection | undefined {
  const uia = automation();
  const element = [null], pattern = [null], ranges = [null], range = [null];
  if (!uia || focusedElement(uia, element) < 0 || !element[0]) return;
  const target = element[0];
  let retained = false;
  try {
    const owner = [0], password = [0], count = [0];
    const focused = () => {
      const flag = [0];
      return hasFocus(target, flag) === 0 && flag[0] !== 0;
    };
    if (processId(target, owner) !== 0 || owner[0] !== pid || !focused() || isPassword(target, password) !== 0 || password[0] !== 0) return;
    if (patternAs(target, 10014, textPattern, pattern) !== 0 || !pattern[0]) return;
    if (selection(pattern[0], ranges) !== 0 || !ranges[0] || length(ranges[0], count) !== 0 || count[0] !== 1) return;
    if (rangeAt(ranges[0], 0, range) !== 0 || !range[0]) return;
    const value = Buffer.alloc(ptrSize === 8 ? 24 : 16); // VARIANT
    try {
      // UIA_IsReadOnlyAttributeId must be explicitly VARIANT_FALSE (VT_BOOL).
      if (attribute(range[0], 40015, value) !== 0 || value.readUInt16LE(0) !== 11 || value.readInt16LE(8) !== 0) return;
    } finally { clearVariant(value); }
    const hwnd = [null];
    const nativeWindow = nativeWindowHandle(target, hwnd) === 0 ? hwnd[0] : null;
    const name = [null];
    let framework: string | null = null;
    try {
      const status = frameworkId(target, name);
      if (status === 0 && name[0]) framework = String.fromCharCode(...koffi.decode(name[0], 'uint16_t', stringLength(name[0])));
    } finally { if (name[0]) freeString(name[0]); }
    retained = true;
    return { nativeWindow, framework, focused, close: () => release(target) };
  } finally {
    for (const ptr of [range[0], ranges[0], pattern[0]]) if (ptr) release(ptr);
    if (!retained) release(target);
  }
}
