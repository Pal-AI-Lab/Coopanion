// @vitest-environment jsdom
// What the settings window owes an extension's panels under Cortico's panel contract: where the extension's styles
// reach, the header slot, the host's own tabs, light and dark, and the centred dialog.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConsolePageHost } from '../console/advanced/console-pages/host.ts';
import { ConsolePageLoader } from '../console/advanced/console-pages/loader.ts';
import { S as PAGES } from '../console/advanced/console-pages/strings.ts';
import { S as EXTENSIONS } from '../console/advanced/features/extensions/strings.ts';
import { CONSOLE_PROTOCOL_VERSION } from '../console/base/protocol.ts';
import { createConsoleUi } from '../console/base/ui/index.ts';
import { showDressDialog } from '../packages/cortico-world-desktop-pet/src/webui/dress-dialog.ts';

const $ = (sel, from = document) => from.querySelector(sel);
const $$ = (sel, from = document) => [...from.querySelectorAll(sel)];
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('fetch', async () => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
});
afterEach(() => {
  document.body.replaceChildren();
  delete document.documentElement.dataset.colorMode;
  vi.unstubAllGlobals();
});

function open(page, panels) {
  const root = document.createElement('div');
  document.body.append(root);
  const attached = [];
  const errors = [];
  const host = new ConsolePageHost({
    doc: document, root, overlayHost: document.body,
    loader: new ConsolePageLoader({
      importModule: async () => ({ default: { panels: Object.fromEntries(Object.entries(panels).map(([id, mount]) => [id, { mount }])) } }),
      fetchText: async () => '.own { color: red; }',
      createStyle: (css) => ({ attach: () => attached.push(css), detach: () => attached.splice(attached.indexOf(css), 1) }),
    }),
    router: { navigate() {}, addLeaveGuard: () => ({ dispose() {} }) },
    fetchManifest: async () => ({ protocolVersion: CONSOLE_PROTOCOL_VERSION, framework: { capabilities: { config: true } }, providers: [page()] }),
    memo: { get: (_, fallback) => fallback, set() {} },
    createSocket: () => { throw new Error('unused'); },
    wsUrl: (path) => path,
    onError: (err) => { errors.push(err); },
  });
  return { root, host, attached, errors };
}
const demo = (over = {}) => () => ({
  id: 'world:demo', kind: 'world', label: 'Demo', availability: 'active', client: { js: '/assets/demo.js', css: '/assets/demo.css' },
  panels: [{ id: 'one', title: 'One' }, { id: 'two', title: 'Two' }], ...over,
});
const text = (value) => (ctx) => { ctx.root.append(ctx.ui.h('span', 'own', value)); };

it('applies an extension\'s styles to its panels and their overlays only, while its page shows', async () => {
  const { root, host, attached } = open(demo({ configGroups: ['world:demo'] }), {
    one: (ctx) => { ctx.root.append('panel'); void ctx.ui.confirm({ title: 'Sure?' }); }, two: text('two'),
  });
  await host.load();
  await host.show('world:demo', 'one');
  await flush();
  expect($$('[data-ext-page="world:demo"]').map((el) => el.className)).toEqual(['panelslot', 'modal']);
  expect(attached).toEqual([expect.stringContaining('@scope ([data-ext-page="world:demo"]) to ([data-host-view])')]);

  await host.show('world:demo', '~config');
  expect($('[data-ext-page]')).toBeNull();
  expect($('.providerchrome', root)).not.toBeNull();
  host.unmount();
  expect(attached).toEqual([]);
});

describe('the header slot', () => {
  const panels = [{ id: 'one', title: 'One' }, { id: 'two', title: 'Two' }, { id: 'tools', title: 'Tools', slot: 'header' }];

  it('keeps its panel across the page\'s tabs and a redrawn header, until the page is left', async () => {
    let link = 'Docs', mounts = 0, disposed = 0;
    const { root, host } = open(() => demo({ panels, links: [{ label: link, url: '/x' }] })(), {
      one: text('one'), two: text('two'),
      tools: (ctx) => { mounts++; ctx.root.append(ctx.ui.button('Tidy')); return { dispose: () => { disposed++; } }; },
    });
    await host.load();
    await host.show('world:demo', 'one');
    await flush();
    const button = $('.pagetitle-slot button', root);
    expect($('.pagetitle-row', root).lastElementChild.className).toBe('pagetitle-slot');
    expect($$('.pagetab', root).map((tab) => tab.textContent)).toEqual(['One', 'Two']);
    await host.show('world:demo', 'two');
    link = 'Guide';
    await host.refresh();
    expect($('.pagetitle-link', root).textContent).toBe('Guide');
    expect($('.pagetitle-slot button', root)).toBe(button);
    expect([mounts, disposed]).toEqual([1, 0]);
    host.unmount();
    expect(disposed).toBe(1);
  });

  it('stays empty when its panel fails, with the rest of the page as usual', async () => {
    const { root, host, errors } = open(demo({ panels }), { one: text('one'), two: text('two') });
    await host.load();
    await host.show('world:demo', 'one');
    await flush();
    expect($('.pagetitle-slot', root).textContent).toBe('');
    expect($('.pagetitle', root).textContent).toBe('Demo');
    expect($('.own', root).textContent).toBe('one');
    expect(errors).toHaveLength(1);
  });
});

it('puts the host\'s tabs after the extension\'s and names them itself', async () => {
  const { root, host } = open(demo({
    prompts: [{ key: 'worlds.demo.envPrompt', title: '模型自动化' }], configGroups: ['world:demo'], storageParts: [{ owner: 'world:demo', key: 'x' }],
  }), { one: text('one'), two: text('two') });
  await host.load();
  await host.show('world:demo', 'one');
  expect($$('.pagetab', root).map((tab) => tab.textContent)).toEqual(['One', 'Two', PAGES.configTab, EXTENSIONS.promptsTabWorld, PAGES.storageTab]);
});

it('tells a panel the colour mode and each change of it until the panel is unmounted', async () => {
  document.documentElement.dataset.colorMode = 'light';
  let ctx;
  const seen = [];
  const { host } = open(demo(), { one: (own) => { ctx = own; own.colorMode.onChange((mode) => seen.push(mode)); }, two: text('two') });
  await host.load();
  await host.show('world:demo', 'one');
  expect(ctx.colorMode.value).toBe('light');
  document.documentElement.dataset.colorMode = 'dark';
  await flush();
  expect(ctx.colorMode.value).toBe('dark');
  await host.show('world:demo', 'two');
  document.documentElement.dataset.colorMode = 'light';
  await flush();
  expect(seen).toEqual(['dark']);
});

describe('ui.dialog', () => {
  const key = (name, target = document, over = {}) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...over }));
  function setup() {
    const life = new AbortController();
    const ui = createConsoleUi({ memo: { get: (_, fallback) => fallback, set() {} }, overlayHost: document.body, signal: life.signal, page: 'world:demo' });
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const body = document.createElement('div');
    const field = document.createElement('input');
    body.append(field);
    return { life, ui, opener, body, field };
  }

  it('takes the focus, keeps Tab inside and gives the focus back when it closes', () => {
    const { ui, opener, body, field } = setup();
    const save = ui.button('Save');
    const onClose = vi.fn();
    const handle = ui.dialog({ title: 'Edit', body, actions: [save], onClose });
    expect(document.activeElement).toBe(field);
    save.focus();
    key('Tab', save);
    expect(document.activeElement).toBe($('.dialog-card .modalhead button'));
    handle.dispose();
    expect($('.modal')).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes only the topmost layer on Escape, and none while it is locked', async () => {
    const { life, ui, body } = setup();
    const handle = ui.dialog({ title: 'Edit', body });
    const answer = ui.confirm({ title: 'Drop changes?' });
    key('Escape');
    await expect(answer).resolves.toBe(false);
    expect($$('.modal')).toHaveLength(1);
    handle.setLocked(true);
    key('Escape');
    $('.modal').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    $('.dialog-card .modalhead button').click();
    expect($$('.modal')).toHaveLength(1);
    life.abort();
    expect($$('.modal')).toHaveLength(0);
  });

  it('carries the pet panel\'s figure dialogs, which take the page\'s styles there', () => {
    const { life, ui } = setup();
    const env = { doc: document, host: document.body, signal: life.signal, dialog: ui.dialog };
    const answers = [];
    showDressDialog(env, { title: 'Import', items: [{ key: 'a', label: 'Pack', meta: [] }], actions: [{ key: 'ok', label: 'Import', kind: 'primary' }] }, (result) => answers.push(result));
    expect($('.modal[data-ext-page="world:demo"] .figure-dialog-item').textContent).toBe('Pack');
    $('.figure-dialog-actions .primary').click();
    expect(answers).toEqual([{ action: 'ok', selected: [] }]);
    expect($('.modal')).toBeNull();

    const busy = showDressDialog(env, { title: 'Working', busy: true, actions: [] }, (result) => answers.push(result));
    key('Escape');
    expect($('.modal')).not.toBeNull();
    busy.close();
    expect($('.modal')).toBeNull();
  });
});
