/**
 * Worker thread of paste.test.ts: opens the clipboard for a window of its own, which keeps every other
 * window's OpenClipboard from succeeding, says `held`, and closes it once `workerData` (an Int32Array
 * on shared memory) is notified.
 */
const { parentPort, workerData } = require('node:worker_threads');
const koffi = require('koffi');

const user32 = koffi.load('user32.dll');
const HWND_MESSAGE = -3;
const CreateWindowExW = user32.func('void * __stdcall CreateWindowExW(uint32_t exStyle, str16 className, str16 name, uint32_t style, int x, int y, int w, int h, intptr_t parent, void *menu, void *instance, void *param)');
const OpenClipboard = user32.func('bool __stdcall OpenClipboard(void *owner)');
const CloseClipboard = user32.func('bool __stdcall CloseClipboard()');

if (!OpenClipboard(CreateWindowExW(0, 'STATIC', null, 0, 0, 0, 0, 0, HWND_MESSAGE, null, null, null))) throw new Error('clipboard-holder: the clipboard is open elsewhere');
parentPort.postMessage('held');
Atomics.wait(workerData, 0, 0);
CloseClipboard();
