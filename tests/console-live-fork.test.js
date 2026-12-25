// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createForkView } from '../console/advanced/features/live/fork.ts';
import { createTimeline } from '../console/advanced/features/live/timeline.ts';
import { S } from '../console/advanced/features/live/strings.ts';
import { createConsoleUi } from '../console/base/ui/index.ts';
import { mountHoverHints } from '../console/base/ui/hover-hint.ts';
import { Lifecycle } from '../console/base/lifecycle.ts';

let life;
afterEach(() => { life.dispose(); document.body.replaceChildren(); vi.unstubAllGlobals(); });
function mount() {
  life = new Lifecycle((error) => { throw error; });
  const ui = createConsoleUi({ doc: document, overlayHost: document.body, signal: life.signal, memo: { get: (_, f) => f, set() {} } });
  const timeline = createTimeline({ ui, lifecycle: life, signal: life.signal });
  document.body.append(timeline.el);
  return { ui, timeline };
}
const message = (text, context = {}) => ({ item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] }, context });

it('a background session that can no longer be read keeps what was read and says why until it is read again', async () => {
  let offline = false;
  vi.stubGlobal('fetch', async () => (offline ? new Response('{"error":"offline"}', { status: 500 }) : new Response(JSON.stringify({ messages: [message('hello there')] }))));
  const { ui, timeline } = mount();
  vi.useFakeTimers();
  const view = createForkView({ doc: document, ui, lifecycle: life, signal: life.signal, timeline, mainMessages: () => [], sessions: () => [{ id: 'f', endedAt: null }], onChange() {}, onError() {} });
  view.switchTo('f', 'fork'); await vi.advanceTimersByTimeAsync(10);
  expect(timeline.el.textContent).toContain('hello there');
  offline = true; await vi.advanceTimersByTimeAsync(30_000);
  expect(timeline.el.textContent).toContain('hello there');
  expect(timeline.el.querySelector('.read-feedback').textContent).toContain(S.forkFetchFailed('offline'));
  offline = false; await vi.advanceTimersByTimeAsync(3000);
  expect(timeline.el.querySelector('.read-feedback').textContent).toBe('');
  vi.useRealTimers();
});

it('an enlarged picture keeps its description after its hint was shown', () => {
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  HTMLDialogElement.prototype.close ??= function () { this.open = false; };
  const { timeline } = mount();
  mountHoverHints(document, life.signal);
  timeline.rebuild([message('look', { blobs: [{ mime: 'image/png', handle: 'h', fallbackText: 'A cat' }] })]);
  const thumb = timeline.el.querySelector('.blob-thumb');
  thumb.querySelector('img').dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
  thumb.click();
  expect(document.querySelector('.lightbox img').alt).toBe('A cat');
});
