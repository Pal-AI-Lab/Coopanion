// @vitest-environment jsdom
/** The 习惯 page over a Core whose saves or panel fail: what a failed change does to the rest of the page. */
import { afterEach, expect, it, vi } from 'vitest';
import { petPage } from '../console/features/pet/index.ts';
import { S } from '../console/features/pet/strings.ts';
import { createConsoleUi } from '../console/base/ui/index.ts';
import { Lifecycle } from '../console/base/lifecycle.ts';

const GROUP = 'world:desktop-pet', K = 'worlds.desktop-pet.';
let life;
afterEach(() => { life?.dispose(); document.body.replaceChildren(); vi.unstubAllGlobals(); });

async function mount(values, on) {
  life = new Lifecycle((error) => { throw error; });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  let poll;
  vi.spyOn(life, 'interval').mockImplementation((fn) => { poll = fn; return { dispose() {} }; });
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
  vi.stubGlobal('fetch', vi.fn(async (path, init) => {
    const body = init?.body ? JSON.parse(init.body) : null;
    if (path === '/api/config' && body) {
      if (on.reject) return json({ error: 'write failed' }, 500);
      Object.assign(values, body.values); return json({ result: 'saved' });
    }
    if (path === '/api/config') return json({ groups: [{ group: { id: GROUP }, values }] });
    if (String(path).endsWith('/panels/pet/state')) return on.offline ? json({ error: 'offline' }, 503) : json({ wake: { wakeOn: values[K + 'touch.wakeOn'], wakeKinds: ['poke'] }, selfAdjust: { mode: 'default', custom: {} } });
    return json({ options: [] });
  }));
  const root = document.createElement('div'); document.body.append(root);
  const ui = createConsoleUi({ doc: document, overlayHost: document.body, signal: life.signal, memo: { get: (_k, fallback) => fallback, set() {} } });
  await petPage.mount({ ui, root, signal: life.signal, lifecycle: life, capabilities: {}, router: { navigate() {} }, onError(e) { throw e; } });
  const seg = (label) => [...root.querySelectorAll('button.seg')].find((b) => b.textContent === label);
  return { root, seg, poll: () => poll() };
}

it('a change that could not be saved leaves the text being typed in another field', async () => {
  const values = { [K + 'user']: 'A', [K + 'roam']: 'calm', [K + 'touch.wakeOn']: 'poke' }, on = {};
  const { root, seg } = await mount(values, on);
  const user = [...root.querySelectorAll('input')].find((input) => input.value === 'A');
  on.reject = true;
  const picked = root.querySelector('.seg.active').textContent;
  seg(S.roamOff).click();
  user.focus(); user.value = 'typing';
  await vi.waitFor(() => expect(seg(S.roamOff).className).not.toContain('active'));
  expect(user.value).toBe('typing');
  expect(root.querySelector('.seg.active').textContent).toBe(picked);
});

it('a saved response mode stays while the pet panel does not answer', async () => {
  const values = { [K + 'touch.wakeOn']: 'poke' }, on = {};
  const { seg, poll } = await mount(values, on);
  on.offline = true;
  seg(S.wakeModes.none).click();
  await vi.waitFor(() => expect(values[K + 'touch.wakeOn']).toBe('none'));
  poll();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(seg(S.wakeModes.none).className).toContain('active');
});
