// @vitest-environment jsdom
/**
 * The World and provider pages against a faked WebUI API. Its strings are picked when the
 * modules load, so the window language is set to zh before they are imported.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONSOLE_PROTOCOL_VERSION } from '../console/base/protocol.ts';

localStorage.setItem('cortico.console.language', 'zh');
const { createConsoleUi } = await import('../console/base/ui/index.ts');
const { Lifecycle } = await import('../console/base/lifecycle.ts');
const { Router } = await import('../console/base/router.ts');
const { mountExtensionContent, parseInstallInput, arrangeHits, restartOutcome, osAllowed } = await import('../console/advanced/features/extensions/index.ts');
const { BUILTIN_PACKAGES } = await import('../core/builtin-list.ts');
const { mountWorlds } = await import('../console/advanced/features/worlds/index.ts');
const { worldLibrary } = await import('../console/advanced/features/worlds/library.ts');
const { mountProviders } = await import('../console/advanced/features/providers/index.ts');
const { ConsolePageHost } = await import('../console/advanced/console-pages/host.ts');
const { S: COMMON } = await import('../console/base/ui/strings.ts');
const { S: extensionStrings } = await import('../console/advanced/features/extensions/strings.ts');
const { S: providerStrings } = await import('../console/advanced/features/providers/strings.ts');
const { S: worldStrings } = await import('../console/advanced/features/worlds/strings.ts');
const flush = async (n = 30) => { for (let i = 0; i < n; i++) await Promise.resolve(); };
const LIST = {
  dir: 'C:/repo/extensions',
  extensions: [
    { name: 'alpha-mod', spec: '^1.0.0', version: '1.0.0', kind: 'world', api: 3, webUiClient: true, webUi: 'served', loaded: true, worldId: 'alpha', label: '甲扩展', state: 'loaded' },
    { name: 'beta-mod', spec: '^1.0.0', version: '1.0.0', kind: 'world', api: 3, webUiClient: true, webUi: 'missing', loaded: false, reason: '默认导出不是 WorldDefinition', state: 'failed' },
    { name: 'gamma-prov', spec: '^2.0.0', version: '2.0.0', kind: 'provider', api: 3, webUiClient: false, webUi: 'none', loaded: false, state: 'pending-restart', description: '丙' },
    { name: 'delta-mod', spec: '^1.0.0', version: '1.0.0', kind: 'world', api: 3, webUiClient: false, webUi: 'none', loaded: true, worldId: 'delta', state: 'removed' },
    { name: 'epsilon-mod', spec: '^1.0.0', version: '1.0.0', webUiClient: false, loaded: false, reason: 'package.json 缺少 cortico 块(至少要 kind 与 api)。', state: 'failed' },
  ],
};
const HITS = {
  hits: [
    { name: 'found-mod', version: '3.1.0', description: '搜到的', downloads: { total: 130, month: 42, week: 9 }, dependents: 2, publisher: 'someone', license: 'MIT', date: '2026-09-18T00:00:00.000Z', keywords: ['cortico-world', 'chat'], links: { npm: 'https://npm.example/found', repository: 'https://git.example/found' }, installed: false, kind: 'world' },
    { name: 'alpha-mod', version: '1.0.0', description: '已经装了', downloads: { month: 7 }, dependents: 0, date: '2026-01-02T00:00:00.000Z', links: {}, installed: true, kind: 'world' },
    ...Array.from({ length: 11 }, (_, i) => ({
      name: `filler-${i}`, version: '0.1.0', description: '凑数的', downloads: { month: 100 + i }, dependents: 0,
      date: `2026-02-${String(i + 1).padStart(2, '0')}T00:00:00.000Z`, links: {}, installed: false, kind: 'world',
    })),
  ],
};
/** The market's categories, as Core gives them from the index (a part of the real ones), in display order. */
const CATEGORIES = [
  { id: 'chat', label: '聊天与社交', hint: '在聊天软件里和 Coo 说话', tags: ['im', 'qq'] },
  { id: 'game', label: '玩游戏', hint: '和 Coo 一起玩游戏', tags: ['game'] },
  { id: 'companion', label: '伴你身边', hint: '陪伴、记忆与日常', tags: ['companion', 'memory'] },
  { id: 'web', label: '上网冲浪', hint: '让 Coo 上网', tags: ['internet', 'browser'] },
  { id: 'computer', label: '电脑与应用', hint: '让 Coo 操作电脑', tags: ['computer-use', 'apps', 'real-world'] },
];
const DETAIL = {
  name: 'found-mod',
  version: '3.1.0',
  description: '搜到的',
  license: 'MIT',
  keywords: ['cortico-world', 'chat'],
  published: '2026-09-18T00:00:00.000Z',
  created: '2025-12-01T00:00:00.000Z',
  versionCount: 4,
  history: [{ version: '3.1.0', date: '2026-09-18T00:00:00.000Z' }, { version: '3.0.0', date: '2026-07-01T00:00:00.000Z' }],
  manifest: { kind: 'world', api: 4, webUiClient: 'dist/webui.js' },
  warnings: [],
  frameworkApi: 4,
  engines: '>=22',
  unpackedSize: 204800,
  fileCount: 12,
  dependencies: ['ws'],
  maintainers: ['someone'],
  author: 'someone',
  publisher: 'someone',
  links: { npm: 'https://npm.example/found', repository: 'https://git.example/found', bugs: 'https://git.example/found/issues' },
  installed: false,
};
const LIFE = { deployment: 'this-deployment', bootId: 'boot-1', ready: true };
/** `GET /api/extensions/feed`:Core 按界面语言取好的编辑内容。 */
const FEED = {
  heroes: [{
    id: 'hero-parlor', package: 'cortico-world-parlor', kind: 'story', eyebrow: 'picks', title: '和 Coo 坐上同一张牌桌', subtitle: '鲸语茶室：斗地主、象棋、狼人杀。',
    poster: '/api/extensions/market-file?path=a%2F1111111111111111.webp',
    article: [{ kind: 'lede', runs: [{ text: '今晚，和 Coo 同桌来一局。' }] }, { kind: 'p', runs: [{ text: 'Coo 在牌桌上会聊天、出牌。' }] }],
  }],
  stories: [{
    id: 'bottle', package: 'cortico-world-bottle', kind: 'story', title: '和 Coo 共用一个匿名信箱', body: '漂流瓶：你写信，Coo 回信。',
    cover: '/api/extensions/market-file?path=a%2F2222222222222222.webp',
    article: [
      { kind: 'lede', runs: [{ text: '有些话不想当面说，写下来就好。' }] },
      { kind: 'image', src: '/api/extensions/market-file?path=a%2F3333333333333333.webp', caption: '写一封信' },
      { kind: 'list', items: [{ runs: [{ text: '匿名' }] }, { runs: [{ text: '可撤回' }] }] },
      { kind: 'quote', blocks: [{ kind: 'p', runs: [{ text: '私人原信和回音，分别授权共读。' }] }] },
    ],
  }],
};
let calls = [];
/** The layout the page sent last. */
const lastLayout = () => calls.filter(call => call.url === '/api/worlds/layout' && call.method === 'POST').at(-1)?.body;
function stub(over = {}) {
  vi.stubGlobal('fetch', (url, init) => {
    const u = String(url);
    const method = String(init?.method ?? 'GET');
    calls.push({ url: u, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    let status = 200;
    let body = {};
    if (u === '/api/worlds/layout' && method === 'POST') { status = over.layoutSaveStatus ?? 200; over.layoutStored = JSON.parse(init.body); body = status === 200 ? { ok: true, layout: over.layoutStored } : { error: '磁盘已满' }; }
    else if (u === '/api/worlds/layout') { if (over.layoutReadError) { status = 500; body = { error: over.layoutReadError }; } else body = { layout: over.layoutStored ?? null }; }
    else if (u === '/api/worlds') { status = over.worldStatus ?? 200; body = status === 200 ? { worlds: over.worlds ?? [{ id: 'alpha', label: '甲扩展', status: 'active', visible: true }, { id: 'builtin', label: 'Builtin', status: 'inactive' }] } : { error: 'Environment file missing' }; }
    else if (u === '/api/capabilities') body = { capabilities: { worlds: true, extensions: true } };
    else if (u === '/api/webui/manifest') body = { protocolVersion: CONSOLE_PROTOCOL_VERSION, framework: {}, providers: over.pages ?? [] };
    else if (u === '/api/link') body = { enabled: true, port: 1, listening: true, addresses: [], pairing: false, hubs: [], worlds: over.linked ?? [] };
    else if (u.startsWith('/api/link/worlds/') && u.endsWith('/remove')) { status = over.takeOffStatus ?? 200; if (status === 200) over.onTakeOff?.(u); body = status === 200 ? { ok: true } : { error: '磁盘已满' }; }
    else if (u === '/api/worlds/visibility') body = { driftedWorlds: over.driftedWorlds ?? [] };
    else if (u === '/api/providers') body = { scope: 'test-provider-tabs', active: over.active ?? '', providers: over.providers ?? [] };
    else if (u.startsWith('/api/providers/') && u.endsWith('/delete')) { over.onDelete?.(u); body = { ok: true }; }
    else if (u.startsWith('/api/providers/')) { const name = decodeURIComponent(u.slice('/api/providers/'.length)); body = { name, revision: 'r1', references: over.references?.[name] ?? [], entry: { kind: 'openai', baseUrl: 'https://example.invalid', spec: { model: 'm' } }, secret: null }; }
    else if (u === '/api/provider-modules') body = [];
    else if (u === '/api/extensions') { status = over.listStatus ?? 200; body = status === 200 ? over.list ?? LIST : { error: 'Unavailable' }; }
    else if (u === '/api/extensions/updates') {
      status = over.updateStatus ?? 200;
      body = status === 200 ? over.updates ?? { updates: [], errors: [] } : { error: 'npm unavailable' };
    }
    else if (u.startsWith('/api/extensions/package')) {
      status = over.detailStatus ?? 200;
      body = status === 200 ? { ...DETAIL, ...(over.detail ?? {}) } : { error: 'npm 没有这个包' };
    }
    else if (u.startsWith('/api/extensions/search'))
      body = over.hits ?? (u.includes('kind=provider') ? { hits: [] } : HITS);
    else if (u === '/api/extensions/feed') body = over.feed ?? FEED;
    else if (u === '/api/extensions/check') {
      const payload = JSON.parse(init.body);
      status = over.checkStatus ?? 200;
      const name = payload.target.name ?? 'local-mod', risk = over.risk?.[name];
      body = status === 200 ? { name, version: payload.target.version ?? '1.0.0', kind: payload.kind, ...(risk ? { risk } : {}) } : { error: '扩展实际类型为 provider，请切换到对应分类。' };
    }
    else if (u === '/api/extensions/install') {
      status = over.installStatus ?? 200;
      if (status === 200)
        over.onInstall?.(JSON.parse(init.body));
      body = status === 200 ? { ok: true, result: '已安装 x。', restartRequired: over.restartRequired ?? true } : { error: 'pnpm add 退出码 1' };
    }
    else if (u === '/api/extensions/uninstall') {
      over.onUninstall?.(JSON.parse(init.body));
      body = { ok: true, result: '已卸载 x。', restartRequired: false };
    }
    else if (u === '/api/run/lifecycle')
      body = LIFE;
    else if (u === '/api/run/restart')
      body = over.restart ?? { ok: true, result: '本地关机完成,进程即将退出', steps: [{ label: '按住事件投递', ok: true, elapsedMs: 2 }] };
    return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
  });
}
function mkCtx(caps = { extensions: true, restart: true, supervised: true }, root = document.createElement('div')) {
  document.body.appendChild(root);
  const lifecycle = new Lifecycle(() => { });
  const ui = createConsoleUi({
    memo: { get: () => null, set: () => { } },
    overlayHost: document.body,
    signal: lifecycle.signal,
    doc: document,
  });
  const router = new Router({ win: window, confirmLeave: async () => true, onError: () => { } });
  lifecycle.own(router.start());
  return {
    ctx: {
      ui, root, lifecycle, signal: lifecycle.signal,
      capabilities: caps,
      route: router.route,
      router,
      onError: () => { },
    },
    root,
    lifecycle,
  };
}
const buttons = (el) => [...el.querySelectorAll('button')];
const button = (el, text) => {
  const hit = buttons(el).find((b) => b.textContent?.trim() === text);
  if (!hit)
    throw new Error(`没有「${text}」这颗键`);
  return hit;
};
/** 答一次模态确认:danger 模式的确认键写的是「仍要继续」,普通模式是「确认」。 */
function answer(yes) {
  // 抽屉也是一层 .modal:确认框是后铺上去的那一层
  const layers = [...document.querySelectorAll('.modal')];
  const modal = layers[layers.length - 1];
  if (!modal)
    throw new Error('没有弹出确认框');
  const want = yes ? ['仍要继续', '确认'] : ['取消'];
  const btn = buttons(modal).find((b) => want.includes(b.textContent?.trim() ?? ''));
  if (!btn)
    throw new Error('确认框上找不到按钮');
  btn.click();
}
const cardOf = (root, title) => {
  const hit = [...root.querySelectorAll('.extension-card')].find((c) => c.querySelector('.extension-card-title')?.textContent?.startsWith(title));
  if (!hit)
    throw new Error(`没有「${title}」的卡`);
  return hit;
};
const lives = [];
function mount(caps = { extensions: true, restart: true, supervised: true }) { window.history.replaceState(null, '', '#/world?view=market&section=all'); const context = mkCtx({ worlds: true, ...caps }); lives.push(context.lifecycle); mountWorlds(context.ctx); return context; }
const WIDTH = 1100;
beforeEach(() => { calls = []; window.sessionStorage.clear(); window.history.replaceState(null, '', '#/extensions/world'); Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => WIDTH }); HTMLElement.prototype.scrollIntoView = vi.fn(); });
afterEach(() => { lives.splice(0).forEach(life => life.dispose()); vi.unstubAllGlobals(); document.body.replaceChildren(); });
const marketCards = (root) => root.querySelector('.world-catalog-scroll > .extension-grid');
const installedInfo = (root, name) => [...root.querySelectorAll('.world-blade')].find(row => row.querySelector('.world-name')?.textContent === name).querySelector('button.world-name');
const switchTo = async (ctx, kind) => {
  ctx.lifecycle.dispose();
  ctx.root.replaceChildren();
  const next = mkCtx(ctx.capabilities, ctx.root);
  Object.assign(ctx, next.ctx);
  lives.push(next.lifecycle);
  mountExtensionContent(ctx, kind);
  await flush();
};
const filterMarket = (root, value) => { const input = root.querySelector('.world-catalog input[type=search]'); input.value = value; input.dispatchEvent(new Event('input')); };

it('opens a World page\'s details as a page in its panels\' place, cancels one still loading, and keeps unsaved settings', async () => {
  stub({ detail: { name: 'alpha-mod', description: 'Fixture package details' } });
  const fetch = globalThis.fetch;
  const { promise: listReady, resolve: finishList } = Promise.withResolvers();
  vi.stubGlobal('fetch', (url, init) => String(url) === '/api/extensions' ? listReady.then(() => fetch(url, init)) : fetch(url, init));
  const { ctx, root, lifecycle } = mkCtx();
  lives.push(lifecycle);
  const host = new ConsolePageHost({
    doc: document, root, overlayHost: document.body, router: ctx.router,
    fetchManifest: async () => ({
      protocolVersion: CONSOLE_PROTOCOL_VERSION,
      framework: { capabilities: { extensions: true } },
      providers: [{ id: 'world:alpha', kind: 'world', label: '甲扩展', availability: 'active', panels: [{ id: 'main', title: 'Main' }] }],
    }),
    loader: { resolvePanel: async () => ({ mount: ({ root }) => { root.append(document.createElement('input')); } }), useStyle: () => ({ dispose() {} }) },
    memo: { get: (_, fallback) => fallback, set() {} },
    onError: (error) => { throw error; },
  });
  lifecycle.add(() => host.unmount());
  await host.load();
  await host.show('world:alpha');
  const input = root.querySelector('.panelslot input');
  input.value = 'Unsubmitted settings';
  const info = root.querySelector('.pagetitle-identity button');
  // Esc goes where the keyboard is: the page's back button, or the confirm box over it.
  const escape = () => (document.activeElement ?? document).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  const sheet = () => root.querySelector(':scope > .world-page-detail');
  info.click();
  info.click();
  // One page, under the title and the tabs where the panels were; no dialog.
  expect(document.querySelectorAll('.extension-detail')).toHaveLength(1);
  expect(document.querySelector('.modal')).toBeNull();
  expect(sheet().hidden).toBe(false);
  expect(root.hasAttribute('data-extension-detail')).toBe(true);
  expect(document.activeElement.classList.contains('sf-reader-back')).toBe(true);
  escape(); finishList(); await flush();
  expect(sheet().hidden).toBe(true);
  expect(document.querySelector('.extension-detail')).toBeNull();
  expect(document.activeElement).toBe(info);

  info.click();
  await vi.waitFor(() => expect(document.querySelector('.extension-intro')?.textContent).toBe('Fixture package details'));
  const confirmation = ctx.ui.confirm({ title: 'Confirm update' });
  escape();
  expect(await confirmation).toBe(false);
  expect(sheet().hidden).toBe(false);
  sheet().querySelector('.sf-reader-back').click(); await flush();
  expect(sheet().hidden).toBe(true);
  expect(root.hasAttribute('data-extension-detail')).toBe(false);
  expect(root.querySelector('.panelslot input').value).toBe('Unsubmitted settings');
});
/** The World page of `page`, with its info button pressed. */
async function openInfo(page) {
  const { ctx, root, lifecycle } = mkCtx();
  lives.push(lifecycle);
  const host = new ConsolePageHost({
    doc: document, root, overlayHost: document.body, router: ctx.router,
    fetchManifest: async () => ({
      protocolVersion: CONSOLE_PROTOCOL_VERSION, framework: { capabilities: { extensions: true, link: true } },
      providers: [{ kind: 'world', availability: 'active', panels: [{ id: 'main', title: 'Main' }], ...page }],
    }),
    loader: { resolvePanel: async () => ({ mount() {} }), useStyle: () => ({ dispose() {} }) },
    memo: { get: (_, fallback) => fallback, set() {} },
    onError: (error) => { throw error; },
  });
  lifecycle.add(() => host.unmount());
  await host.load();
  await host.show(page.id);
  root.querySelector('.pagetitle-identity button').click(); await flush(60);
}
it('opens the details of a World on another device from its own page', async () => {
  stub({ list: { extensions: [] }, detailStatus: 404, linked: [{ id: 'handset', package: { name: 'cortico-world-handset', version: '0.4.0', displayName: '手机' }, connected: false, hub: { id: 'h1', app: 'Fixture app', device: '客厅的平板' } }] });
  await openInfo({ id: 'world:handset', label: '手机' });
  expect(document.querySelector('.extension-detail .extension-get').getAttribute('aria-label')).toBe(extensionStrings.onDevice('客厅的平板'));
});
it('shows the desktop pet as built in, with its description, though no extension list holds it', async () => {
  stub({ list: { extensions: [] }, linked: [{ id: 'desktop-pet', package: { name: 'cortico-world-coopanion', version: '1.0.0', description: '住在桌面上的 Coo' }, connected: true, hub: { id: 'local', app: '', device: '' } }] });
  await openInfo({ id: 'world:desktop-pet', label: '桌宠' });
  expect(document.querySelector('.extension-detail').textContent).toContain('住在桌面上的 Coo');
  expect(document.querySelector('.extension-detail-sub').textContent).toBe(extensionStrings.builtin);
});

describe('package authors', () => {
  const detailAuthor = () => [...document.querySelectorAll('.extension-detail .kvtable tr')]
    .find(row => row.children[0].textContent === '作者')?.children[1].textContent;
  it.each([
    { author: 'Local author', registryAuthor: 'Registry author', expected: 'Local author' },
    { author: undefined, registryAuthor: undefined, expected: '未提供' },
  ])('keeps the installed author after searching and loading registry details ($expected)', async ({ author, registryAuthor, expected }) => {
    const publisher = 'Automated publisher';
    stub({
      list: { dir: LIST.dir, extensions: [{ ...LIST.extensions[0], author }] },
      hits: { hits: [{ ...HITS.hits[1], publisher }] },
      detail: { author: registryAuthor, publisher },
    });
    const { root } = mount();
    await flush();
    installedInfo(root, '甲扩展').click();
    await flush();
    expect(detailAuthor()).toBe(expected);
  });
  it.each([
    { author: 'Example author', expected: 'Example author' },
    { author: undefined, expected: '未提供' },
  ])('uses package author on the market card and detail, or marks it missing ($expected)', async ({ author, expected }) => {
    const publisher = 'Automated publisher';
    stub({ hits: { hits: [{ ...HITS.hits[0], publisher }] }, detail: { author, publisher } });
    const { root } = mount();
    await flush();
    const card = marketCards(root).querySelector('.extension-card');
    const byline = card.querySelector('.extension-card-byline');
    // 没填 author 时署名写 npm@账号,没有悬停
    expect(byline.textContent).toContain(author ?? `npm@${publisher}`);
    expect(byline.getAttribute('aria-description')).toBe(author ? `npm: @${publisher}` : null);
    card.click();
    await flush();
    expect(detailAuthor()).toBe(expected);
  });
});
describe('installation feedback', () => {
  it('starts another page at the top of the list, holding no height from the last', async () => {
    stub();
    const { root } = mount(); await flush();
    const size = root.querySelector('.extension-size select');
    size.value = '10'; size.dispatchEvent(new Event('change', { bubbles: true }));
    const grid = marketCards(root);
    const scroller = root.querySelector('.world-catalog-scroll');
    scroller.scrollTop = 900;
    button(root.querySelector('.extension-pager'), COMMON.nextPage).click();
    expect(scroller.scrollTop).toBe(0);
    expect(grid.style.minHeight).toBe('');
  });
  it('comes back to the page it was on when a filter is dropped again, and starts a new one on its first page', async () => {
    stub();
    const { root } = mount(); await flush();
    const size = root.querySelector('.extension-size select');
    size.value = '10'; size.dispatchEvent(new Event('change', { bubbles: true }));
    const first = () => marketCards(root).querySelector('.extension-market-card')?.dataset.name;
    const firstPage = first();
    button(root.querySelector('.extension-pager'), COMMON.nextPage).click();
    const secondPage = first();
    expect(secondPage).not.toBe(firstPage);
    // A new combination starts on its first page.
    filterMarket(root, 'mod');
    expect(first()).not.toBe(secondPage);
    // Dropping it again comes back to page 2.
    filterMarket(root, '');
    expect(first()).toBe(secondPage);
  });
  async function detail(root) {
    filterMarket(root, 'found');
    marketCards(root).querySelector('[aria-label="found-mod"]').click();
    await flush();
    // On the World page a package's information is a page over the workspace, as the articles are.
    return document.querySelector('.world-detail-page:not([hidden])');
  }
  /** The detail page's install control, the market card's own. */
  const detailControl = (box) => box.querySelector('.extension-detail-control .extension-get');
  it('installs the exact version from the detail page with the market card\'s control', async () => {
    const list = { ...LIST, extensions: [...LIST.extensions] };
    stub({ list, onInstall: target => list.extensions.push({ name: target.name, version: target.version, kind: 'world', state: 'pending-restart' }) });
    const { root } = mount();
    await flush();
    const box = await detail(root);
    expect(detailControl(box).getAttribute('aria-label')).toBe(extensionStrings.addToLibrary);
    detailControl(box).click();
    await flush();
    expect(calls.find(c => c.url === '/api/extensions/check')?.body).toEqual({ target: { name: 'found-mod', version: '3.1.0' }, kind: 'world' });
    expect(calls.find(c => c.url === '/api/extensions/install')?.body).toEqual({ name: 'found-mod', version: '3.1.0' });
    expect(calls.filter(c => c.url === '/api/extensions').length).toBe(2);
    // Like the card: no status line, the control itself reads installed afterwards.
    expect(root.querySelector('.world-list-feedback').textContent).not.toContain('安装成功');
    await vi.waitFor(() => expect(detailControl(box).getAttribute('aria-label')).toBe('已安装'));
  });
  it('a refused check stops before installing and shows the reason only in the originating section', async () => {
    stub({ checkStatus: 400 });
    const { root } = mount();
    await flush();
    detailControl(await detail(root)).click();
    await flush();
    expect(calls.some(c => c.url === '/api/extensions/install')).toBe(false);
    expect(document.querySelector('.extension-problem:not(.hidden)')?.textContent).toContain('请切换到对应分类');
    expect(root.querySelector('.world-workspace-status .msgline.bad')).toBeNull();
  });
  it('shows the install progress ring in the detail page while the install runs', async () => {
    stub(); let finish;
    const fetch = globalThis.fetch;
    vi.stubGlobal('fetch', (url, init) => String(url) === '/api/extensions/check' ? new Promise(resolve => { finish = () => resolve(fetch(url, init)); }) : fetch(url, init));
    const { root } = mount(); await flush();
    const box = await detail(root);
    detailControl(box).click(); await flush();
    expect(detailControl(box).classList.contains('is-working')).toBe(true);
    expect(detailControl(box).querySelector('.extension-get-ring')).not.toBeNull();
    finish();
    await vi.waitFor(() => expect(detailControl(box).classList.contains('is-working')).toBe(false));
  });
  it('an install failure from the detail page opens beside its control', async () => {
    stub({ installStatus: 400 });
    const { root } = mount();
    await flush();
    detailControl(await detail(root)).click();
    await flush();
    expect(document.querySelector('.extension-problem:not(.hidden)')?.textContent).toContain('pnpm add 退出码 1');
  });
  it('offers an available update in the detail page and beside the name in My World', async () => {
    const update = (name, from, to) => ({ name, installedVersion: from, latestVersion: to, problems: [] });
    const list = { ...LIST, extensions: [...LIST.extensions, { name: 'found-mod', spec: '^3.0.0', version: '3.0.0', installedVersion: '3.0.0', kind: 'world', api: 3, state: 'loaded' }] };
    stub({ list, updates: { updates: [update('found-mod', '3.0.0', '3.1.0'), update('alpha-mod', '1.0.0', '1.2.0')], errors: [] } });
    const { root, ctx } = mount();
    await flush();
    const box = await detail(root);
    expect(detailControl(box).classList.contains('is-update')).toBe(true);
    expect(detailControl(box).getAttribute('aria-label')).toContain('3.0.0 → 3.1.0');
    // Leaving for My World closes the page.
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    expect(box.hidden).toBe(true);
    const row = [...root.querySelectorAll('.world-blade')].find(item => item.dataset.key === 'alpha-mod');
    const badge = row.querySelector('button.world-name + .world-name-update');
    expect(badge.getAttribute('aria-label')).toContain('1.0.0 → 1.2.0');
    badge.click(); await flush();
    expect(document.querySelector('.world-detail-page:not([hidden]) .extension-detail-name')?.textContent).toBeTruthy();
  });
  it('blocks incompatible detail installation and dangerous links', async () => {
    stub({ detail: { problems: ['incompatible'], links: { npm: 'javascript:alert(1)' } } });
    const { root } = mount();
    await flush();
    const box = await detail(root);
    expect(detailControl(box).disabled).toBe(true);
    expect(box.querySelector('a')).toBeNull();
  });
  it('shows a package as a page in one column, giving only the facts it has, and the back button closes it', async () => {
    stub();
    const { root } = mount();
    await flush();
    const page = await detail(root);
    expect(document.querySelector('.modal')).toBeNull();
    const content = page.querySelector('.extension-detail-page');
    const order = [...content.children].map(node => [...node.classList].find(cls => /^extension-(page|detail)-/.test(cls)));
    // Header first; the description before the technical details.
    expect(order[0]).toBe('extension-page-hero');
    expect(order.indexOf('extension-detail-actions')).toBe(1);
    expect(order.indexOf('extension-page-facts')).toBeLessThan(order.indexOf('extension-page-section'));
    expect([...content.querySelectorAll('.extension-page-heading')].map(node => node.textContent)).toEqual(['简介', '技术信息']);
    // The facts: author and size (with the files); no platform row, since the package names none.
    const facts = [...content.querySelectorAll('.extension-fact')].map(cell => [cell.querySelector('.extension-fact-label').textContent, cell.querySelector('.extension-fact-value').textContent]);
    // Without the market's statistics window the downloads are npm's last 30 days, with the total under them.
    expect(facts).toEqual([['作者', 'someone'], ['近 30 天下载', '42'], ['体积', expect.any(String)]]);
    expect([...content.querySelectorAll('.extension-fact-sub')].map(node => node.textContent)).toEqual(['累计 130', '12 个文件']);
    page.querySelector('.sf-reader-back').click(); await flush();
    expect(page.hidden).toBe(true);
  });
  it('shows the downloads in the market statistics window, with the total in small type', async () => {
    const [found, ...rest] = HITS.hits;
    stub({ hits: { ...HITS, hits: [{ ...found, downloads: { ...found.downloads, recent: 1234 } }, ...rest], index: { tags: {}, window: { from: '2026-12-01', to: '2026-12-14', previousFrom: '2026-11-17', previousTo: '2026-11-30' } } } });
    const { root } = mount(); await flush();
    const cell = [...(await detail(root)).querySelectorAll('.extension-fact')].find(node => node.querySelector('.extension-fact-label').textContent === '近 14 天下载');
    expect(cell.querySelector('.extension-fact-value').textContent).toBe('1234');
    expect(cell.querySelector('.extension-fact-sub').textContent).toBe('累计 130');
  });
  it('names one category on the page, with the rest in a line under it, and none for a package in no category', async () => {
    const tagged = tags => ({ hits: [{ ...HITS.hits[0], tags }, ...HITS.hits.slice(1)], index: { tags: {}, categories: CATEGORIES } });
    const category = page => [...page.querySelectorAll('.extension-fact')].find(cell => cell.querySelector('.extension-fact-label').textContent === '类别');
    stub({ hits: tagged(['apps', 'internet', 'companion']) });
    let { root } = mount(); await flush();
    // The catalog's order picks the first, whatever order the tags come in: 伴你身边 before 上网冲浪 and 电脑与应用.
    let cell = category(await detail(root));
    expect(cell.querySelector('.extension-fact-value').textContent).toBe('伴你身边');
    expect(cell.querySelector('.extension-fact-sub').textContent).toBe('上网冲浪、电脑与应用');
    expect(cell.querySelectorAll('.extension-fact-kind')).toHaveLength(1);
    root.remove(); document.body.replaceChildren();
    stub({ hits: tagged(['experimental']) });
    ({ root } = mount()); await flush();
    expect(category(await detail(root))).toBeUndefined();
  });
  it('names the first author large and the others under it, and shows a mark for each platform', async () => {
    stub({ detail: { ...DETAIL, author: 'someone & other、third', os: ['!linux'] } });
    const { root } = mount(); await flush();
    const page = await detail(root);
    const fact = label => [...page.querySelectorAll('.extension-fact')].find(cell => cell.querySelector('.extension-fact-label').textContent === label);
    expect(fact('作者').querySelector('.extension-fact-value').textContent).toBe('someone');
    expect(fact('作者').querySelector('.extension-fact-sub').textContent).toBe('other、third');
    // Excluding Linux leaves Windows and macOS, as marks instead of words.
    expect([...fact('平台').querySelectorAll('.extension-fact-platform')].map(mark => mark.getAttribute('aria-label'))).toEqual(['Windows', 'macOS']);
    expect(fact('平台').querySelector('.extension-fact-value').textContent).toBe('');
  });
  it('splits an author field only where it surely separates people, and sums up a long list', async () => {
    stub({ detail: { ...DETAIL, author: 'Acme Studio, Inc. & 甲、原版：乙；丙 / 丁、甲' } });
    const { root } = mount(); await flush();
    const cell = [...(await detail(root)).querySelectorAll('.extension-fact')].find(node => node.querySelector('.extension-fact-label').textContent === '作者');
    // The company suffix stays in the name, the role leaves it, and 甲 counts once.
    expect(cell.querySelector('.extension-fact-value').textContent).toBe('Acme Studio, Inc.');
    expect(cell.querySelector('.extension-fact-sub').textContent).toBe('甲 和另外 3 位');
    expect(cell.title).toBe('Acme Studio, Inc.、甲、原版：乙、丙、丁');
  });
  it('names the npm publisher when the package gives no author', async () => {
    stub({ detail: { ...DETAIL, author: undefined, publisher: 'npm-person' } });
    const { root } = mount(); await flush();
    const cell = [...(await detail(root)).querySelectorAll('.extension-fact')].find(node => node.querySelector('.extension-fact-label').textContent === '作者');
    expect(cell.querySelector('.extension-fact-value').textContent).toBe('npm-person');
  });
  it('a market detail that fails to load shows the error on its page and leaves the list intact', async () => {
    stub({ detailStatus: 502 });
    const { root } = mount();
    await flush();
    await detail(root);
    expect(document.querySelector('.world-detail-page .extension-list-problem')?.textContent).toContain('npm 没有这个包');
    expect(marketCards(root).querySelectorAll('.extension-card').length).toBeGreaterThan(0);
  });
  it('failed package documents are not requested again while filtering', async () => {
    stub({ detailStatus: 502 });
    const { root } = mount();
    await flush();
    const first = calls.filter(c => c.url.startsWith('/api/extensions/package')).length;
    filterMarket(root, 'alpha');
    filterMarket(root, 'filler');
    filterMarket(root, '');
    await flush();
    expect(calls.filter(c => c.url.startsWith('/api/extensions/package')).length).toBe(first);
  });
  it('ignores an old manual check after the source or input changes', async () => {
    stub(); const fetch = globalThis.fetch; let finish;
    vi.stubGlobal('fetch', (url, init) => String(url) === '/api/extensions/check' ? new Promise(resolve => { finish = resolve; }) : fetch(url, init));
    const { root } = mount(); await flush();
    const input = root.querySelector('.world-manual input'); input.value = 'example-world'; input.dispatchEvent(new Event('input'));
    button(root, '检查有效性').click(); await flush();
    button(root, '从本机目录安装').click();
    finish(new Response(JSON.stringify({ name: 'example-world', version: '1.0.0', kind: 'world' }), { status: 200 })); await flush();
    expect(root.querySelector('.extension-manual-actions .msgline').textContent).toBe('');
    expect(button(root, '检查有效性').disabled).toBe(false);
    expect(input.getAttribute('aria-label')).toBe('扩展项目目录');
  });
  it('keeps keyboard focus on the catalog card throughout installation', async () => {
    const list = { ...LIST, extensions: [...LIST.extensions] }; let finish;
    stub({ list, hits: { hits: [HITS.hits[0]] }, onInstall: target => list.extensions.push({ name: target.name, version: target.version, kind: 'world', state: 'pending-restart' }) });
    const fetch = globalThis.fetch;
    vi.stubGlobal('fetch', (url, init) => String(url) === '/api/extensions/check' ? new Promise(resolve => { finish = () => resolve(fetch(url, init)); }) : fetch(url, init));
    const { root } = mount(); await flush();
    const control = root.querySelector('.extension-get'); control.focus(); control.click(); await flush();
    expect(document.activeElement.classList.contains('extension-market-card')).toBe(true);
    // The install settles through a chain of requests whose length in microtask turns differs between
    // Node versions, so wait for the outcome instead of counting turns.
    finish();
    await vi.waitFor(() => expect(root.querySelector('.extension-get').getAttribute('aria-label')).toBe('已安装'));
    expect(document.activeElement.dataset.name).toBe('found-mod');
  });
  it('an empty category says there are no packages yet', async () => {
    stub({ hits: { hits: [] } });
    const { root } = mount();
    await flush();
    expect(marketCards(root).textContent).toContain('npm 上还没有这一类的包');
  });
  it('manual npm input rejects paths and URLs; local source checks and installs the directory', async () => {
    stub();
    const { root } = mount();
    await flush();
    const input = root.querySelector('input[aria-label="包名与版本"]');
    input.value = 'https://example.com';
    input.dispatchEvent(new Event('input'));
    button(root, '安装').click();
    await flush();
    expect(calls.some(c => c.url === '/api/extensions/check' || c.url === '/api/extensions/install')).toBe(false);
    button(root, '从本机目录安装').click();
    await flush();
    const path = root.querySelector('input[aria-label="扩展项目目录"]');
    expect(root.textContent).toContain('运行 Coopanion 的电脑');
    path.value = 'C:/work/my-world';
    path.dispatchEvent(new Event('input'));
    button(root, '安装').click();
    await flush();
    expect(calls.find(c => c.url === '/api/extensions/check')?.body).toEqual({ target: { path: 'C:/work/my-world' }, kind: 'world' });
    expect(calls.find(c => c.url === '/api/extensions/install')?.body).toEqual({ path: 'C:/work/my-world' });
  });

});
describe('package avatars', () => {
  it('a declared icon is shown; without one, or when it fails to load, the Cortico mark is shown', async () => {
    stub({ hits: { hits: [{ ...HITS.hits[0], name: 'pictured-world', displayName: 'Pictured', icon: '/api/extensions/icon?name=pictured-world&v=1.2.0' }, { ...HITS.hits[0], name: 'cortico-world-plain' }] } });
    const { root } = mount();
    await flush();
    const pictured = cardOf(root, 'Pictured');
    const image = pictured.querySelector('.extension-avatar img');
    expect(image.getAttribute('src')).toBe('/api/extensions/icon?name=pictured-world&v=1.2.0');
    expect(pictured.querySelector('.extension-avatar-default').hidden).toBe(true);
    image.dispatchEvent(new Event('error'));
    expect(pictured.querySelector('.extension-avatar img')).toBeNull();
    expect(pictured.querySelector('.extension-avatar-default').hidden).toBe(false);
    const plain = cardOf(root, 'cortico-world-plain');
    expect(plain.querySelector('.extension-avatar img')).toBeNull();
    expect(plain.querySelector('.brandmark')).not.toBeNull();
    expect(plain.querySelector('.extension-avatar-default')?.textContent).toBe('');
  });
  it('market cards of packages not installed show the default avatar', async () => {
    stub();
    const { root } = mount();
    await flush();
    filterMarket(root, 'found');
    const card = marketCards(root).querySelector('.extension-card');
    expect(card.querySelector('.brandmark')).not.toBeNull();
    expect(card.querySelector('.extension-avatar-default')?.textContent).toBe('');
  });
});
describe('npm input', () => {
  it('accepts names, scoped names and exact versions or tags only', () => {
    expect(parseInstallInput('@scope/example@1.2.3')).toEqual({ name: '@scope/example', version: '1.2.3' });
    expect(parseInstallInput('@scope/example@next')).toEqual({ name: '@scope/example', version: 'next' });
    for (const value of ['', './path', 'C:\\path', 'https://example.com', 'name; cmd', 'name@^1.0'])
      expect(parseInstallInput(value)).toBeNull();
  });
});
describe('npm os field', () => {
  it('follows npm: a negation excludes, a positive list restricts, nothing means everywhere', () => {
    expect(osAllowed(undefined, 'darwin')).toBe(true);
    expect(osAllowed(['win32'], 'win32')).toBe(true);
    expect(osAllowed(['win32'], 'darwin')).toBe(false);
    expect(osAllowed(['!win32'], 'linux')).toBe(true);
    expect(osAllowed(['!win32'], 'win32')).toBe(false);
    expect(osAllowed(['linux', '!linux'], 'linux')).toBe(false);
  });
});
describe('arrangeHits', () => {
  const hit = (over) => ({ name: 'x', version: '1.0.0', description: '', downloads: { month: 0 }, dependents: 0, links: {}, installed: false, ...over });
  const opts = (over) => ({ filter: '', hideInstalled: false, sort: 'downloads', page: 0, pageSize: 2, ...over });
  it('月下载量未知的排在 0 之后,设了最低下载量时不列出', () => {
    const hits = [
      hit({ name: 'a-unknown', downloads: {} }),
      hit({ name: 'z-zero', downloads: { month: 0 } }),
      hit({ name: 'b-unknown', downloads: {} }),
      hit({ name: 'positive', downloads: { month: 5 } }),
    ];
    const sorted = arrangeHits(hits, opts({ pageSize: 10 })).shown.map(h => h.name);
    expect(sorted).toEqual(['positive', 'z-zero', 'a-unknown', 'b-unknown']);
    expect(arrangeHits(hits, opts({ minDownloads: 1 })).shown.map(h => h.name)).toEqual(['positive']);
  });
  it('sorts as the charts do: the window\'s downloads, rising only for packages a month old, and votes by their lower bound', () => {
    const day = 86_400_000, end = Date.parse('2026-12-16T23:59:59Z'), at = days => new Date(end - days * day).toISOString();
    const hits = [hit({ name: 'old-steady', rating: { up: 40, down: 4 } }), hit({ name: 'old-climbing', rating: { up: 2, down: 0 } }), hit({ name: 'fresh', rating: { up: 0, down: 0 } })];
    const trend = {
      recent: new Map([['old-steady', 900], ['old-climbing', 300], ['fresh', 2000]]),
      previous: new Map([['old-steady', 800], ['old-climbing', 30], ['fresh', 0]]),
      created: new Map([['old-steady', at(200)], ['old-climbing', at(90)], ['fresh', at(5)]]),
      days: 14, end,
    };
    const order = sort => arrangeHits(hits, opts({ sort, trend, pageSize: 10 })).shown.map(h => h.name);
    expect(order('hot')).toEqual(['fresh', 'old-steady', 'old-climbing']);
    // A package out for less than 28 days has nothing to rise from, however many downloads it has.
    expect(order('rising')).toEqual(['old-climbing', 'old-steady', 'fresh']);
    // Two votes, both up, still rank below forty up and four down.
    expect(order('rating')).toEqual(['old-steady', 'old-climbing', 'fresh']);
  });
  it('筛选看名字、描述与关键字;隐藏已安装是另一道', () => {
    const hits = [
      hit({ name: 'alpha', description: '甲' }),
      hit({ name: 'beta', description: '乙', keywords: ['chat'] }),
      hit({ name: 'gamma', description: '丙', installed: true }),
    ];
    expect(arrangeHits(hits, opts({ filter: 'chat' })).shown.map((h) => h.name)).toEqual(['beta']);
    expect(arrangeHits(hits, opts({ filter: '丙' })).shown.map((h) => h.name)).toEqual(['gamma']);
    expect(arrangeHits(hits, opts({ filter: 'ALPHA' })).shown.map((h) => h.name)).toEqual(['alpha']);
    expect(arrangeHits(hits, opts({ hideInstalled: true })).matched).toBe(2);
  });
  it('三种排序各自的口径;并列时按名字', () => {
    const hits = [
      hit({ name: 'b', downloads: { month: 5 }, dependents: 1, date: '2026-01-01T00:00:00.000Z' }),
      hit({ name: 'a', downloads: { month: 5 }, dependents: 9, date: '2026-05-05T00:00:00.000Z' }),
      hit({ name: 'c', downloads: { month: 90 }, dependents: 0 }),
    ];
    const names = (sort) => arrangeHits(hits, opts({ sort, pageSize: 10 })).shown.map((h) => h.name);
    expect(names('downloads')).toEqual(['c', 'a', 'b']);
    expect(names('name')).toEqual(['a', 'b', 'c']);
    // 没有发布时间的排在最后
    expect(names('date')).toEqual(['a', 'b', 'c']);
  });
  it('页码超出范围收回最后一页;一条都没有时仍是一页', () => {
    const hits = [hit({ name: 'a' }), hit({ name: 'b' }), hit({ name: 'c' })];
    expect(arrangeHits(hits, opts({ page: 9 }))).toMatchObject({ page: 1, pages: 2 });
    expect(arrangeHits(hits, opts({ page: -3 })).page).toBe(0);
    expect(arrangeHits([], opts({}))).toMatchObject({ matched: 0, pages: 1, page: 0, shown: [] });
  });
});
describe('market search', () => {
  const SEARCH_HITS = {
    hits: [
      { name: 'other-mod', version: '1.0.0', description: 'Works with qq too', downloads: { month: 900 }, dependents: 0, links: {}, installed: false, kind: 'world' },
      { name: 'cortico-world-qq', displayName: 'QQ 群聊', version: '1.0.0', description: 'OneBot 适配器', downloads: { month: 5 }, dependents: 0, links: {}, installed: false, kind: 'world', tags: ['voice'] },
    ],
    index: { tags: { voice: { label: '语音' } } },
  };
  const names = (root) => [...marketCards(root).querySelectorAll('.extension-market-card')].map(card => card.dataset.name);
  it('matches every word anywhere, tag names included, and ranks name hits first', async () => {
    stub({ hits: SEARCH_HITS });
    const { root } = mount(); await flush();
    filterMarket(root, '语音 QQ');
    expect(names(root)).toEqual(['cortico-world-qq']);
    expect(marketCards(root).querySelector('.extension-card-title mark').textContent).toBe('QQ');
    filterMarket(root, 'qq');
    expect(names(root)).toEqual(['cortico-world-qq', 'other-mod']);
    filterMarket(root, 'cortico world');
    expect(names(root)).toEqual(['cortico-world-qq']);
  });
  it('offers to clear the other filters when only they hide the query\'s matches', async () => {
    stub({ hits: SEARCH_HITS });
    const { root } = mount(); await flush();
    button(root.querySelector('.world-catalog-filters'), extensionStrings.alreadyInstalled).click();
    filterMarket(root, 'qq');
    expect(names(root)).toEqual([]);
    const empty = marketCards(root).querySelector('.extension-hits-elsewhere');
    expect(empty.textContent).toContain(extensionStrings.hitsElsewhere(2));
    button(empty, extensionStrings.clearOtherFilters).click();
    expect(names(root)).toEqual(['cortico-world-qq', 'other-mod']);
    expect(root.querySelector('.world-catalog input[type=search]').value).toBe('qq');
  });
  it('finds a package by the name its installed World shows', async () => {
    stub();
    const { root } = mount(); await flush();
    filterMarket(root, '甲扩展');
    expect(names(root)).toEqual(['alpha-mod']);
  });
  it('waits for the input method to finish a word before filtering', async () => {
    stub({ hits: SEARCH_HITS });
    const { root } = mount(); await flush();
    const input = root.querySelector('.world-catalog input[type=search]');
    input.value = 'yuyin'; input.dispatchEvent(new InputEvent('input', { isComposing: true }));
    expect(names(root)).toHaveLength(2);
    input.value = '语音'; input.dispatchEvent(new CompositionEvent('compositionend'));
    expect(names(root)).toEqual(['cortico-world-qq']);
  });
});
describe('restart', () => {
  it('waits for a new ready process of the same deployment', () => {
    const before = { deployment: 'same', bootId: 'old', ready: true };
    expect(restartOutcome(before, before)).toBe('waiting');
    expect(restartOutcome(before, { ...before, bootId: 'new', ready: false })).toBe('waiting');
    expect(restartOutcome(before, { ...before, bootId: 'new' })).toBe('ready');
    expect(restartOutcome(before, { ...before, deployment: 'other', bootId: 'new' })).toBe('wrong-deployment');
  });
  it('confirms, reads the process identity, requests the restart and shows incomplete shutdown steps', async () => {
    stub({ restart: { ok: true, result: '本地关机完成', steps: [{ label: '按住事件投递', ok: true, elapsedMs: 2 }, { label: '外部直播平台', ok: false, elapsedMs: 5000, detail: '需手动结束' }] } });
    const { root } = mount();
    await flush();
    button(root, '我的 World').click(); await vi.waitFor(() => expect(root.querySelector('.world-workspace').dataset.view).toBe('mine'));
    button(root.querySelector('.world-restart-footer'), '重启进程').click();
    await flush();
    expect(calls.some(c => c.url === '/api/run/restart')).toBe(false);
    answer(true);
    await flush();
    expect(calls.find(c => c.url === '/api/run/restart')?.method).toBe('POST');
    expect(calls.some(c => c.url === '/api/run/lifecycle')).toBe(true);
    const dialog = document.querySelector('.modal');
    expect(dialog.textContent).toContain(extensionStrings.doneRestartSupervised);
    expect(dialog.textContent).toContain('✗ 外部直播平台：需手动结束');
    expect(dialog.querySelectorAll('button')).toHaveLength(1);
    expect(document.querySelector('.extension-problem:not(.hidden)')).toBeNull();
    expect(root.querySelector('.extension-restart').disabled).toBe(true);
    expect(root.querySelector('.world-restart-status').textContent).toBe(extensionStrings.reloadWait);
  });
  it('allows retrying a rejected restart and removes its recovery marker', async () => {
    stub({ restart: { error: 'shutdown rejected' }, list: { ...LIST, extensions: [...LIST.extensions, { name: 'new-mod', kind: 'world', state: 'pending-restart', loaded: false }] } });
    const { root } = mount(); await flush();
    button(root, '我的 World').click(); await vi.waitFor(() => expect(root.querySelector('.world-workspace').dataset.view).toBe('mine'));
    button(root.querySelector('.world-restart-footer'), '重启进程').click(); await flush(); answer(true); await flush();
    expect(root.querySelector('.extension-restart').disabled).toBe(false);
    expect(document.querySelector('.extension-problem:not(.hidden)').textContent).toContain('shutdown rejected');
    expect(sessionStorage.getItem('cortico.extensions.v3:' + location.origin + ':restart')).toBeNull();
    button(root, '我的 World').click(); await vi.waitFor(() => expect(root.querySelector('.world-workspace').dataset.view).toBe('mine'));
    button(root.querySelector('.world-restart-footer'), '重启进程').click(); await flush();
    expect(document.querySelector('.modal')).not.toBeNull(); answer(false); await flush();
  });
  it('an unsupervised process asks for a manual start', async () => {
    stub();
    const { root } = mount({ extensions: true, restart: true, supervised: false });
    await flush();
    button(root, '我的 World').click(); await vi.waitFor(() => expect(root.querySelector('.world-workspace').dataset.view).toBe('mine'));
    button(root.querySelector('.world-restart-footer'), '重启进程').click();
    await flush();
    expect(document.querySelector('.modal')?.textContent).toContain('需要手动启动');
    answer(false);
    await flush();
    expect(calls.some(c => c.url === '/api/run/restart')).toBe(false);
  });
  it('without the restart capability there is no restart button and pending cards offer details', async () => {
    stub();
    const { ctx, root } = mount({ extensions: true });
    await flush();
    await switchTo(ctx, 'provider');
    expect(buttons(root).map(b => b.textContent)).not.toContain('重启进程');
    cardOf(root, 'gamma-prov').click();
    await flush();
    expect(document.querySelector('.extension-detail')).toBeTruthy();
  });

});
describe('extension review interactions', () => {

  it('opens market details from the card and restores metadata and release rows', async () => {
    stub();
    const { root } = mount();
    await flush();
    filterMarket(root, 'found');
    const card = marketCards(root).querySelector('article');
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await flush();
    const detail = document.querySelector('.extension-detail');
    expect(detail.textContent).toContain('维护者');
    expect(detail.textContent).toContain('200.0 KB');
    expect(detail.querySelectorAll('.extension-history > div')).toHaveLength(2);
    expect(detail.querySelector('details')?.open).toBe(false);
    expect(detail.querySelector('summary')?.textContent).toBe('历史版本');
    expect([...detail.querySelectorAll('a')].map(link => link.textContent)).toContain('源代码仓库');
    const byline = card.querySelector('.extension-card-byline')?.textContent;
    expect(byline).toContain('someone');
    expect(byline).toContain('3.1.0');
    const downloads = card.querySelector('.extension-stat-downloads');
    expect(downloads.textContent).toBe('42');
    expect(downloads.getAttribute('aria-description')).toBe('累计 130，30 天 42，7 天 9');
  });
  it('keeps installed metadata available when registry details fail', async () => {
    stub({ detailStatus: 503, list: { dir: LIST.dir, extensions: [{ ...LIST.extensions[0], metadata: { license: 'MIT', dependencies: ['example-dependency'], links: { repository: 'https://git.example/module' } } }] } });
    const { root } = mount();
    await flush();
    installedInfo(root, '甲扩展').click();
    await flush();
    const detail = document.querySelector('.extension-detail');
    // The page has the description, then the technical details (the information table among them).
    expect([...detail.querySelectorAll('.extension-page-heading')].map(node => node.textContent)).toEqual(['简介', '技术信息']);
    expect(detail.textContent).toContain('MIT');
    expect(detail.textContent).toContain('example-dependency');
    expect(detail.querySelector('a')?.href).toBe('https://git.example/module');
  });
});

describe('feature contract', () => {

  it('sends no requests after dispose', async () => {
    stub();
    const { root, lifecycle } = mount();
    await flush();
    lifecycle.dispose();
    const before = calls.length;
    root.querySelector('[aria-label=刷新]').click();
    await flush();
    expect(calls.length).toBe(before);
  });
});
describe('extension card and history controls', () => {

  async function installedHistory(options = {}) {
    stub({ ...options, detail: { ...DETAIL, name: 'alpha-mod', version: '2.0.0', history: [
          { version: '2.0.0', date: '2026-03-01' },
          { version: '1.0.0', date: '2026-02-01' },
          { version: '0.9.0', date: '2026-01-01' },
        ], ...options?.detail } });
    const { root } = mount();
    await flush();
    installedInfo(root, '甲扩展').click();
    await flush();
    return document.querySelector('.extension-detail');
  }
  const historyRow = (detail, version) => [...detail.querySelectorAll('.extension-history > div')].find(row => row.querySelector('code')?.textContent === version);
  it('puts package problems in the technical details and disables the installed release', async () => {
    const detail = await installedHistory({ detail: { problems: ['invalid manifest'] } });
    const problem = [...detail.querySelectorAll('.msgline.bad')].find(node => node.textContent === 'invalid manifest');
    expect(detail.querySelector('.extension-page-technical .extension-detail-information').contains(problem)).toBe(true);
    expect(button(historyRow(detail, '1.0.0'), '当前版本').disabled).toBe(true);
    expect(button(historyRow(detail, '0.9.0'), '安装此版本').disabled).toBe(false);
  });
  it('installing a release goes through check and install, then refreshes the drawer', async () => {
    const current = { ...LIST, extensions: LIST.extensions.map((item) => ({ ...item })) };
    const detail = await installedHistory({ list: current, onInstall: payload => {
        const item = current.extensions.find((entry) => entry.name === payload.name);
        item.installedVersion = payload.version;
        item.state = 'pending-restart';
      } });
    detail.querySelector('details').open = true;
    button(historyRow(detail, '0.9.0'), '安装此版本').click();
    await flush();
    expect(document.body.textContent).toContain('1.0.0 → 0.9.0');
    answer(true);
    await vi.waitFor(() => expect(document.querySelector('.extension-problem.is-done:not(.hidden)')?.textContent).toContain('成功'));
    expect(calls.find(call => call.url === '/api/extensions/check')?.body).toEqual({ target: { name: 'alpha-mod', version: '0.9.0' }, kind: 'world' });
    expect(calls.find(call => call.url === '/api/extensions/install')?.body).toEqual({ name: 'alpha-mod', version: '0.9.0' });
    expect(calls.slice(calls.findIndex(call => call.url === '/api/extensions/install')).some(call => call.url === '/api/extensions/updates')).toBe(true);
    expect(detail.querySelector('details')?.open).toBe(true);
    expect(button(historyRow(detail, '0.9.0'), '当前版本').disabled).toBe(true);
    const installedRow = [...detail.querySelectorAll('tr')].find(row => row.textContent?.includes('已安装版本'));
    expect(installedRow.textContent).toContain('0.9.0');
    expect(document.querySelector('.world-pending-group').textContent).toContain('待生效');
  });
  it('a failed release install uses the control popover and re-enables the row', async () => {
    const detail = await installedHistory({ installStatus: 400 });
    detail.querySelector('details').open = true;
    button(historyRow(detail, '0.9.0'), '安装此版本').click();
    await flush();
    answer(true);
    await vi.waitFor(() => expect(document.querySelector('.extension-problem:not(.hidden)')?.textContent).toContain('pnpm add 退出码 1'));
    expect(button(historyRow(detail, '0.9.0'), '安装此版本').disabled).toBe(false);
  });
  it.each([true, false])('says an installed package waits for a restart only when the install response does (restartRequired=%s)', async (restartRequired) => {
    const detail = await installedHistory({ restartRequired });
    button(historyRow(detail, '0.9.0'), '安装此版本').click(); await flush();
    answer(true); await flush(100);
    const line = document.querySelector('.extension-problem.is-done:not(.hidden)').textContent;
    expect(line).toContain('0.9.0');
    expect(line.includes(extensionStrings.restartNeeded)).toBe(restartRequired);
  });
  it('shows why the process refused to load the package it installed, beside the install control', async () => {
    const list = { ...LIST, extensions: [...LIST.extensions] };
    stub({ list, onInstall: target => list.extensions.push({ name: target.name, version: target.version, kind: 'world', loaded: false, state: 'failed', reason: 'World id 已被占用' }) });
    const { root } = mount();
    await flush();
    cardOf(marketCards(root), 'found-mod').querySelector('.extension-get').click();
    await vi.waitFor(() => expect(document.querySelector('.extension-problem:not(.hidden)')?.textContent).toContain('World id 已被占用'));
  });
  it('a package installed from a local link offers no npm release install', async () => {
    stub({ list: { ...LIST, extensions: [{ ...LIST.extensions[0], spec: 'link:../local' }] }, detail: { ...DETAIL, name: 'alpha-mod' } });
    const { root } = mount();
    await flush();
    cardOf(marketCards(root), '甲扩展').click();
    await flush();
    const actions = [...document.querySelectorAll('.extension-version-action')];
    expect(actions.length).toBeGreaterThan(0);
    expect(actions.every(action => action.disabled)).toBe(true);
  });
});

describe('provider connection cards', () => {
  const connection = (name) => ({ name, moduleTitle: 'OpenAI', module: 'openai', model: 'm', revision: 'r1', readiness: { state: 'ready' }, usage: [] });
  async function openConnections(over) {
    stub({ providers: ['a', 'b', 'c'].map(connection), ...over });
    window.history.replaceState(null, '', '#/providers');
    const page = mkCtx({ extensions: true });
    lives.push(page.lifecycle);
    mountProviders(page.ctx);
    await flush(60);
    return page;
  }
  const order = (root) => [...root.querySelectorAll('.connection-cards > .connection-card')].map(card => card.dataset.provider);
  it('asks before deleting a connection, and refuses one a Bot uses', async () => {
    const deleted = [];
    const { root } = await openConnections({ references: { b: ['Coo'] }, onDelete: url => deleted.push(url) });
    const trash = (name) => root.querySelector(`.connection-card[data-provider="${name}"] .connection-erase`);
    trash('b').click(); await flush();
    // Only told: one button, nothing to choose.
    expect(document.querySelector('.modal').textContent).toContain('Coo');
    const only = [...document.querySelectorAll('.modal .confirm-card button')];
    expect(only).toHaveLength(1);
    only[0].click(); await flush();
    expect(deleted).toEqual([]);
    trash('a').click(); await flush();
    answer(false); await flush();
    expect(deleted).toEqual([]);
    trash('a').click(); await flush();
    answer(true); await flush(60);
    expect(deleted).toEqual(['/api/providers/a/delete']);
  });
  it('marks each card with one sign: a tick for the current one, the problem with its reason, and the way to make a ready one current', async () => {
    const { root } = await openConnections({ active: 'a', providers: [connection('a'), { ...connection('b'), readiness: { state: 'needs-setup', reason: 'API Key is required.' } }, connection('c')] });
    const mark = (name) => root.querySelector(`.connection-card[data-provider="${name}"] .connection-state`);
    expect(['a', 'b', 'c'].map(name => mark(name).dataset.mode)).toEqual(['current', 'problem', 'connect']);
    expect(mark('b').getAttribute('aria-label')).toBe(`${providerStrings.readiness['needs-setup']}：API Key is required.`);
    expect(root.querySelector('.connection-status')).toBeNull();
  });
  it('copies a connection into a new card under a free name each time, the newest on top, and a new card has nothing to copy', async () => {
    window.localStorage.clear();
    const { root } = await openConnections({ providers: ['a', 'a-Copy'].map(connection) });
    const copy = (name) => root.querySelector(`.connection-card[data-provider="${name}"] .connection-copy`);
    copy('a').click(); await flush(60);
    const card = root.querySelector('.connection-card[data-provider="/new"]');
    expect(card.querySelector('.connection-name').textContent).toBe('a-Copy-2');
    // the copy's type: the stub lists no modules, so it shows by id
    expect(card.querySelector('.connection-kind').textContent).toBe('openai');
    expect(card.querySelector('.connection-copy').hidden).toBe(true);
    copy('a').click(); await flush(60);
    const names = (page) => [...page.querySelectorAll('.connection-cards .connection-name')].map(node => node.textContent);
    expect(names(root)).toEqual(['a-Copy-3', 'a-Copy-2', 'a', 'a-Copy']);
    // both are there on the next visit, and discarding one leaves the other
    lives.splice(0).forEach(life => life.dispose()); document.body.replaceChildren();
    const again = await openConnections({ providers: ['a', 'a-Copy'].map(connection) });
    expect(names(again.root)).toEqual(['a-Copy-3', 'a-Copy-2', 'a', 'a-Copy']);
    again.root.querySelector('.connection-card[data-provider="/new"] .connection-erase').click(); await flush();
    answer(true); await flush(60);
    expect(names(again.root)).toEqual(['a-Copy-3', 'a', 'a-Copy']);
  });
  it('opens the new card nothing was entered in, and makes another beside one that has a name', async () => {
    window.localStorage.clear();
    const { root } = await openConnections();
    const create = () => root.querySelector('.connection-create button').click();
    const fresh = () => order(root).filter(id => id.startsWith('/new'));
    create(); await flush(60); create(); await flush(60);
    expect(fresh()).toEqual(['/new']);
    const name = root.querySelector(`.connection-detail [aria-label="${providerStrings.name}"]`);
    name.value = 'mine'; name.dispatchEvent(new Event('input'));
    create(); await flush(60);
    expect(fresh()).toEqual(['/new-2', '/new']);
  });
  it('reorders the cards by dragging and keeps the order for the next visit', async () => {
    window.localStorage.clear();
    const { root } = await openConnections();
    expect(order(root)).toEqual(['a', 'b', 'c']);
    const pointer = (type, target, y) => { const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: 10, clientY: y }); Object.defineProperty(event, 'pointerId', { value: 3 }); target.dispatchEvent(event); };
    const first = root.querySelector('.connection-card[data-provider="a"] .connection-name');
    pointer('pointerdown', first, 5); pointer('pointermove', window, 300);
    expect(root.querySelector('.drag-copy')).not.toBeNull();
    pointer('pointerup', window, 300); await flush();
    // jsdom lays nothing out, so the drop lands after the last card.
    expect(order(root)).toEqual(['b', 'c', 'a']);
    expect(root.querySelector('.drag-copy')).toBeNull();
    lives.splice(0).forEach(life => life.dispose()); document.body.replaceChildren();
    const again = await openConnections();
    expect(order(again.root)).toEqual(['b', 'c', 'a']);
  });
});

describe('provider page tabs', () => {
  async function openProviders(caps = { extensions: true }) {
    window.history.replaceState(null, '', '#/providers');
    const page = mkCtx(caps);
    lives.push(page.lifecycle);
    mountProviders(page.ctx);
    await flush();
    return page;
  }
  async function navigate(ctx, view) {
    ctx.router.navigate(['providers'], view ? { view } : undefined);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await flush();
  }
  it('keeps settings and market filters when switching tabs and returning through history', async () => {
    stub();
    const { ctx, root } = await openProviders();
    expect(root.querySelectorAll('h1')).toHaveLength(1);
    expect(root.querySelector('.provider-market').hidden).toBe(true);
    // Settings reads what is installed, to know when a restart is pending; the catalog waits for the market tab
    expect(calls.map(call => call.url).filter(url => url.startsWith('/api/extensions'))).toEqual(['/api/extensions']);
    await navigate(ctx, 'market');
    const market = root.querySelector('.provider-market');
    expect(root.querySelector('.provider-settings').hidden).toBe(true);
    expect(market.querySelector('.world-catalog')).not.toBeNull();
    expect(market.querySelector('.world-library')).toBeNull();
    expect(market.querySelector('.extension-installed-grid')).toBeNull();
    expect(market.textContent).toContain('gamma-prov');
    expect(calls.some(call => call.url.includes('/api/extensions/search?') && call.url.includes('kind=provider'))).toBe(true);
    const search = market.querySelector('input[type=search]');
    search.value = 'keep this query'; search.dispatchEvent(new Event('input'));
    await navigate(ctx);
    await navigate(ctx, 'market');
    expect(market.querySelector('input[type=search]').value).toBe('keep this query');
    expect(root.querySelectorAll('.extension-category')).toHaveLength(1);
    expect(root.querySelector('.pagetab.active').textContent).toBe(providerStrings.marketTab);
  });
  it('keeps local providers manageable and exposes pending restart without a World dock', async () => {
    const list = { ...LIST, extensions: [{ ...LIST.extensions[2], spec: 'file:C:/fixtures/gamma' }] };
    stub({ list, hits: { hits: [] }, onUninstall: () => { list.extensions[0].state = 'removed'; } });
    const { ctx, root } = await openProviders({ extensions: true, restart: true, supervised: true });
    await navigate(ctx, 'market');
    const market = root.querySelector('.provider-market');
    // the restart control waits in the provider editor under the type, not in the market
    const restart = () => root.querySelector('.provider-settings .connection-restart .extension-restart');
    expect(market.querySelector('.extension-restart')).toBeNull();
    expect(restart().hidden).toBe(false);
    const card = market.querySelector('.extension-market-card');
    expect(card.textContent).toContain('gamma-prov');
    card.querySelector('.extension-get').click(); await flush();
    expect(document.querySelector('.extension-detail').textContent).toContain('2.0.0');
    const drawer = document.querySelector('.extension-detail');
    drawer.querySelector('.extension-erase').click(); await flush(); answer(false); await flush();
    expect(market.querySelector('.extension-market-card')).not.toBeNull();
    drawer.querySelector('.extension-erase').click(); await flush(); answer(true); await flush();
    await vi.waitFor(() => expect(document.querySelector('.extension-detail')).toBeNull());
    expect(market.querySelector('.extension-market-card')).toBeNull();
    // An uninstall is complete at once: nothing waits for a restart any more.
    expect(restart().hidden).toBe(true);
  });
  it('disables uninstall in the details of a running provider', async () => {
    stub({ list: { extensions: [{ ...LIST.extensions[2], state: 'loaded', enabled: true }] }, hits: { hits: [] } });
    const { ctx, root } = await openProviders({ extensions: true });
    await navigate(ctx, 'market');
    root.querySelector('.extension-market-card .extension-get').click(); await flush();
    // As in World, the information is a page over the market, not a drawer.
    expect(document.querySelector('.modal')).toBeNull();
    expect(root.querySelector('.provider-market > .provider-detail-page:not([hidden]) .extension-detail-page')).not.toBeNull();
    const remove = document.querySelector('.extension-detail .extension-erase');
    expect(remove.disabled).toBe(true);
    remove.dispatchEvent(new PointerEvent('pointerover'));
    expect(remove.title).toBe(extensionStrings.removeInUseProvider);
    remove.click(); await flush();
    expect(document.querySelector('.confirm-card')).toBeNull();
  });
  it('rereads the list on returning to the market, so a provider whose connections were deleted can be uninstalled', async () => {
    const list = { extensions: [{ ...LIST.extensions[2], state: 'loaded', enabled: true }] };
    stub({ list, hits: { hits: [] }, onUninstall: () => { list.extensions[0].state = 'removed'; } });
    const { ctx, root } = await openProviders({ extensions: true });
    await navigate(ctx, 'market');
    root.querySelector('.extension-market-card .extension-get').click(); await flush();
    expect(document.querySelector('.extension-detail .extension-erase').disabled).toBe(true);
    list.extensions[0].enabled = false;
    // Leaving for the settings tab closes the page.
    await navigate(ctx);
    expect(root.querySelector('.provider-detail-page').hidden).toBe(true);
    await navigate(ctx, 'market');
    root.querySelector('.extension-market-card .extension-get').click(); await flush();
    const remove = document.querySelector('.extension-detail .extension-erase');
    expect(remove.disabled).toBe(false);
    remove.click(); await flush(); answer(true); await flush();
    expect(calls.find(call => call.url === '/api/extensions/uninstall').body).toEqual({ name: list.extensions[0].name });
  });
  it('installs a provider from a catalog card and shows it under the installed filter', async () => {
    const hit = { ...HITS.hits[0], kind: 'provider', name: 'found-provider' };
    const list = { ...LIST, extensions: [] };
    stub({ list, hits: { hits: [hit] }, onInstall: target => list.extensions.push({ name: target.name, version: target.version, kind: 'provider', state: 'pending-restart' }) });
    const { ctx, root } = await openProviders({ extensions: true, restart: true });
    await navigate(ctx, 'market');
    const market = root.querySelector('.provider-market');
    market.querySelector('.extension-get').click(); await flush();
    expect(calls.find(call => call.url === '/api/extensions/check').body.kind).toBe('provider');
    button(market.querySelector('.world-catalog-installation'), '已安装').click(); await flush();
    expect(market.querySelectorAll('.extension-market-card')).toHaveLength(1);
    expect(market.querySelector('.extension-get').getAttribute('aria-label')).toBe('已安装');
    expect(root.querySelector('.provider-settings .connection-restart .extension-restart').hidden).toBe(false);
  });
  describe('a built-in package', () => {
    const [{ name, kind, id }] = BUILTIN_PACKAGES;
    const pkg = { name, spec: '1.0.0', version: '1.0.0', installedVersion: '1.0.0', kind, api: 6, webUiClient: false, webUi: 'none', loaded: true, worldId: id, label: '自带的供应商', description: '甲', state: 'loaded' };
    const hit = { ...HITS.hits[0], kind, name, version: '1.1.0' };
    const newer = { updates: [{ name, installedVersion: '1.0.0', latestVersion: '1.1.0', problems: [] }], errors: [] };
    const openCard = async (list) => {
      stub({ list: { ...LIST, extensions: list }, hits: { hits: [hit] }, updates: newer });
      const { ctx, root } = await openProviders({ extensions: true, restart: true });
      await navigate(ctx, 'market');
      const cards = root.querySelectorAll('.provider-market .extension-market-card');
      expect(cards).toHaveLength(1);
      return cards[0];
    };
    it('is installed and marked built in on its market card, which offers the newer version on npm neither there nor in its details', async () => {
      const card = await openCard([pkg]);
      expect(card.querySelector('.extension-get').getAttribute('aria-label')).toBe(extensionStrings.alreadyInstalled);
      expect(card.querySelector('.extension-card-byline').textContent).toContain(extensionStrings.builtin);
      card.querySelector('.extension-get').click(); await flush();
      const drawer = document.querySelector('.extension-detail');
      expect(drawer.querySelector('.extension-detail-sub').textContent).toBe(extensionStrings.builtin);
      expect(drawer.querySelector('.extension-get')).toBeNull();
      expect(buttons(drawer).map(b => b.textContent.trim())).not.toContain(extensionStrings.remove);
      expect(drawer.querySelector('.extension-version-action')).toBeNull();
    });
    it('keeps the one installed card when the app registered its own copy in place of the package', async () => {
      const own = { ...pkg, name: `builtin:${kind}:${id}`, spec: 'builtin', builtin: true };
      const card = await openCard([own, { ...pkg, loaded: false, state: 'failed', reason: 'id 已被占用' }]);
      expect(card.dataset.name).toBe(name);
      expect(card.querySelector('.extension-get').getAttribute('aria-label')).toBe(extensionStrings.alreadyInstalled);
      expect(card.textContent).not.toContain(extensionStrings.stateFailed);
    });
    it('refuses another version typed into the install box', async () => {
      stub({ list: { ...LIST, extensions: [pkg] }, hits: { hits: [hit] } });
      const { ctx, root } = await openProviders({ extensions: true, restart: true });
      await navigate(ctx, 'market');
      const input = root.querySelector('.world-manual input');
      input.value = `${name}@0.9.0`; input.dispatchEvent(new Event('input'));
      root.querySelector('.extension-manual-install').click(); await flush();
      expect(calls.some(call => call.url === '/api/extensions/install')).toBe(false);
      expect(document.body.textContent).toContain(extensionStrings.builtinNote);
    });
  });
  it('restores the catalog scroll kept this session when the market shows again', async () => {
    stub(); const fetch = globalThis.fetch; let finish;
    vi.stubGlobal('fetch', (url, init) => String(url).startsWith('/api/extensions/search') ? new Promise(resolve => { finish = resolve; }) : fetch(url, init));
    sessionStorage.setItem('coopanion.places.scroll.v1', JSON.stringify({ 'catalog:provider': { top: 240 } }));
    const { ctx, root } = await openProviders(); await navigate(ctx, 'market'); await navigate(ctx);
    finish(new Response(JSON.stringify({ hits: [] }), { status: 200 })); await flush();
    const scroller = root.querySelector('.world-catalog-scroll');
    await navigate(ctx, 'market'); expect(scroller.scrollTop).toBe(240);
    // Scrolling records the new place for the next visit.
    scroller.dispatchEvent(new Event('wheel', { bubbles: true })); scroller.scrollTop = 90; scroller.dispatchEvent(new Event('scroll'));
    expect(JSON.parse(sessionStorage.getItem('coopanion.places.scroll.v1'))['catalog:provider'].top).toBe(90);
  });
  it('hides the market without the extensions capability, including a direct URL', async () => {
    stub();
    const { ctx, root } = await openProviders({});
    await navigate(ctx, 'market');
    expect(root.querySelectorAll('.pagetab')).toHaveLength(1);
    expect(root.querySelector('.provider-settings').hidden).toBe(false);
    expect(calls.some(call => call.url.startsWith('/api/extensions'))).toBe(false);
  });
});

describe('World library and catalog', () => {
  async function openWorlds(over = {}, caps = { worlds: true, extensions: true, worldActivation: true, restart: true, supervised: true }) {
    stub(over);
    window.history.replaceState(null, '', '#/world?view=market&section=all');
    const context = mkCtx(caps); lives.push(context.lifecycle);
    mountWorlds(context.ctx); await flush(); return context;
  }
  it('returns the 扩展市场 tab to the section it was left on after a trip to My World', async () => {
    const { root, ctx } = await openWorlds();
    ctx.router.navigate(['world'], { view: 'market', section: 'charts' }); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    // My World has no cart: it lists the downloads waiting for the restart itself.
    expect(root.querySelector('.world-cart').hidden).toBe(true);
    [...root.querySelectorAll('.pagetabs button')].find(node => node.textContent.trim() === '扩展市场').click();
    window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    expect(ctx.router.route.query).toEqual({ view: 'market', section: 'charts' });
    expect(root.querySelector('.world-cart').hidden).toBe(false);
  });
  it('keeps an updated World that still runs in its place, with an icon that names the versions and offers the restart', async () => {
    const updated = { ...LIST.extensions[0], installedVersion: '1.1.0', state: 'pending-restart' };
    const { root, ctx } = await openWorlds({ list: { ...LIST, extensions: [updated] } });
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    const row = root.querySelector('.world-ready-list .world-blade[data-key="alpha-mod"]');
    expect(row.dataset.state).toBe('attached');
    const pending = row.querySelector('h3 .world-name-pending');
    expect(pending.getAttribute('aria-label')).toBe('重启进程后生效 1.0.0 → 1.1.0');
    pending.click(); await flush();
    expect(document.querySelector('.modal')).not.toBeNull();
    answer(false); await flush();
    expect(root.querySelector('.world-pending-group').hidden).toBe(true);
    expect(calls.some(call => call.url === '/api/run/restart')).toBe(false);
  });
  it('waits in the pending group only when newly installed, not when updated over a loaded version', async () => {
    const updated = { ...LIST.extensions[0], installedVersion: '1.1.0', state: 'pending-restart' };
    const { root, ctx } = await openWorlds({ list: { ...LIST, extensions: [updated, { name: 'new-mod', spec: '^1.0.0', version: '1.0.0', kind: 'world', loaded: false, state: 'pending-restart' }] } });
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    expect([...root.querySelectorAll('.world-pending-list .world-library-entry')].map(entry => entry.dataset.key)).toEqual(['new-mod']);
  });
  it('counts the downloads waiting to be installed in the cart, lists them on hover and removes one at once', async () => {
    const updated = { ...LIST.extensions[0], installedVersion: '1.1.0', state: 'pending-restart' };
    const fresh = { name: 'new-mod', spec: '^1.0.0', version: '1.0.0', kind: 'world', loaded: false, state: 'pending-restart', description: '新来的', metadata: { displayName: '新扩展' } };
    const list = { ...LIST, extensions: [updated, fresh] };
    const uninstalled = [];
    const { root } = await openWorlds({ list, onUninstall: body => { uninstalled.push(body.name); list.extensions = list.extensions.filter(item => item.name !== body.name); } });
    const button = root.querySelector('.pagetabs .world-cart-button');
    // Only the new download counts; an update over a loaded version is not in the cart.
    expect(button.querySelector('.world-cart-count').textContent).toBe('1');
    expect(button.getAttribute('aria-label')).toBe('等待安装的 World：1 个');
    const pop = document.querySelector('.world-cart-pop');
    expect(pop.hidden).toBe(true);
    button.dispatchEvent(new MouseEvent('mouseenter')); await flush();
    expect(pop.hidden).toBe(false);
    expect(pop.querySelector('.world-cart-title').textContent).toBe('已下载，等待安装（1）');
    expect([...pop.querySelectorAll('.world-cart-name')].map(node => node.textContent)).toEqual(['新扩展']);
    expect(pop.querySelector('.world-cart-desc').textContent).toBe('新来的');
    // Only the trash button has a hover hint; the cart button and the cards have none.
    expect(button.hasAttribute('title')).toBe(false);
    expect([...pop.querySelectorAll('[title]')].map(node => [node.className, node.title])).toEqual([['world-cart-remove', '移除']]);
    pop.querySelector('.world-cart-remove').click(); await flush(); await flush();
    // No confirmation: nothing of the download runs yet.
    expect(document.querySelector('.modal')).toBeNull();
    expect(uninstalled).toEqual(['new-mod']);
    expect(button.querySelector('.world-cart-count').hidden).toBe(true);
    expect(pop.querySelector('.world-cart-empty').textContent).toBe('没有等待安装的 World');
  });
  it('merges runtime Worlds with packages and puts recent pending downloads first', () => {
    const worlds = [{ id: 'alpha', status: 'active' }, { id: 'builtin', status: 'inactive' }];
    const old = { name: 'older', state: 'pending-restart', kind: 'world' };
    const latest = { name: 'newest', state: 'pending-restart', kind: 'world' };
    const items = worldLibrary(worlds, [...LIST.extensions, old, latest], ['newest']);
    expect(items.map(item => item.key)).toEqual(['newest', 'older', 'alpha-mod', 'world:builtin', 'beta-mod', 'epsilon-mod']);
    expect(items.find(item => item.key === 'alpha-mod').world).toBe(worlds[0]);
    expect(items[0].world).toBeUndefined();
  });
  it('leaves out an uninstalled package, also while the World list still has its World', () => {
    const removed = LIST.extensions.find(item => item.state === 'removed');
    expect(worldLibrary([{ id: removed.worldId, status: 'inactive' }], [removed])).toEqual([]);
  });
  it('puts a package installed again after its uninstall among those waiting for the restart, not among the updates', async () => {
    const again = { ...LIST.extensions[0], enabled: false, state: 'pending-restart' };
    const { root } = await openWorlds({ list: { extensions: [again] }, worlds: [] });
    expect(root.querySelector('.world-pending-list .world-blade[data-key="alpha-mod"] .world-state').textContent).toBe(extensionStrings.stateInstalledPendingRestart);
    expect(root.querySelector('.world-cart-count').textContent).toBe('1');
  });
  it('does not attach an ID-conflicting failed package to the running World', () => {
    const running = { id: 'alpha', status: 'active' };
    const failed = { ...LIST.extensions[0], name: 'conflict', state: 'failed', loaded: false };
    const items = worldLibrary([running], [failed, LIST.extensions[0]]);
    expect(items.find(item => item.key === 'alpha-mod').world).toBe(running);
    expect(items.find(item => item.key === 'conflict').world).toBeUndefined();
  });
  it('keeps a failed built-in definition attached to its missing World entry', () => {
    const world = { id: 'builtin', status: 'missing' };
    const extension = { name: 'builtin:world:builtin', worldId: 'builtin', kind: 'world', builtin: true, loaded: false, state: 'failed' };
    expect(worldLibrary([world], [extension])).toEqual([{ key: extension.name, label: world.id, world, extension }]);
  });
  it('keeps the rail and the catalog as they were across a trip to My World, and hides the rail in the market', async () => {
    const { root, ctx } = await openWorlds();
    const rail = root.querySelector('.world-library');
    const railItems = [...rail.querySelectorAll('.world-library-item')];
    const libraryScroll = rail.querySelector('.world-library-list'); libraryScroll.scrollTop = 25;
    expect(rail.querySelectorAll('.world-library-item .navdot, .world-library-item .navlamps')).toHaveLength(0);
    const search = root.querySelector('.world-market input[type=search]');
    search.value = 'found'; search.dispatchEvent(new Event('input', { bubbles: true }));
    const scroll = root.querySelector('.world-catalog-scroll'); scroll.scrollTop = 40;
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    expect(root.querySelector('.world-market').hidden).toBe(true);
    expect(rail.hidden).toBe(false);
    expect(root.querySelector('.world-workspace').dataset.view).toBe('mine');
    ctx.router.navigate(['world'], { view: 'market', section: 'all' }); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    // The storefront has no rail: it stays in its place, out of reach, keeping its scroll for My World.
    expect(root.querySelector('.world-workspace').dataset.view).toBe('market');
    expect(root.querySelector('.world-library')).toBe(rail);
    expect(rail.inert).toBe(true);
    expect(libraryScroll.scrollTop).toBe(25);
    expect(root.querySelectorAll('.world-blade .world-avatar')).toHaveLength(0);
    expect([...rail.querySelectorAll('.world-library-item')]).toEqual(railItems);
    expect(search.value).toBe('found'); expect(scroll.scrollTop).toBe(40);
  });
  it('keeps catalog metadata beside the title and links an installed package to its row', async () => {
    const hit = { ...HITS.hits[1], summary: { tools: 3, events: 2 } };
    const { root } = await openWorlds({ hits: { hits: [hit] } });
    const card = root.querySelector('.world-catalog .extension-market-card');
    const heading = card.querySelector('.extension-card-titleline');
    expect(heading.querySelector('.extension-card-byline').textContent).toContain('v1.0.0');
    expect(heading.textContent).not.toContain('已安装');
    expect(card.querySelector('.extension-card-spec')).toBeNull();
    const control = card.querySelector('.extension-get');
    expect(control.classList.contains('is-installed')).toBe(true);
    control.click(); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    expect(root.querySelector('.world-workspace').dataset.view).toBe('mine');
    expect(document.activeElement.dataset.key).toBe(hit.name);
  });
  it('offers an installed package\'s update from its market card', async () => {
    const hit = HITS.hits[1];
    const { root } = await openWorlds({ hits: { hits: [hit] }, updates: { updates: [{ name: hit.name, installedVersion: '0.9.0', latestVersion: '1.0.0', problems: [] }], errors: [] } });
    const control = root.querySelector('.world-catalog .extension-market-card .extension-get');
    expect(control.classList.contains('is-update')).toBe(true);
    control.click(); await flush(100);
    expect(calls.find(call => call.url === '/api/extensions/install').body).toEqual({ name: hit.name, version: '1.0.0' });
  });
  it('blocks incompatible updates in the actual market and explains the reason', async () => {
    const { root } = await openWorlds({ updates: { updates: [{ name: 'alpha-mod', installedVersion: '1.0.0', latestVersion: '2.0.0', problems: ['Unsupported API'] }], errors: [] } });
    const control = root.querySelector('.extension-market-card[data-name="alpha-mod"] .extension-get');
    expect(control.disabled).toBe(true);
    expect(control.getAttribute('aria-description')).toContain('Unsupported API');
    control.click(); await flush(); expect(calls.some(call => call.url === '/api/extensions/install')).toBe(false);
  });
  it('reports a failed install beside its control and leaves the status line empty', async () => {
    const { root } = await openWorlds({ hits: { hits: HITS.hits.slice(0, 1) }, installStatus: 500 });
    root.querySelector('.world-catalog .extension-market-card .extension-get').click(); await flush(100);
    const problem = document.querySelector('.extension-problem');
    expect(problem.classList.contains('hidden')).toBe(false);
    expect(problem.textContent).toContain('pnpm add 退出码 1');
    expect(root.querySelector('.world-list-feedback').textContent).toBe('');
    expect(root.querySelector('.world-catalog .extension-get').getAttribute('aria-label')).toBe('添加到我的 World');
    problem.querySelector('.extension-problem-close').click();
    expect(problem.classList.contains('hidden')).toBe(true);
  });
  it('drops an uninstalled package from the groups, so installing it again places it as new', async () => {
    const extension = { ...LIST.extensions[0], enabled: false };
    const { root, ctx } = await openWorlds({
      list: { extensions: [extension] }, worlds: [{ id: 'alpha', status: 'inactive' }],
      layoutStored: { top: ['group:g'], groups: { g: { id: 'g', name: 'G', collapsed: false, items: ['alpha-mod', 'gone-mod'] } } },
      onUninstall: () => { extension.state = 'removed'; },
    });
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    root.querySelector('.world-blade[data-world="alpha"] .iobtn-remove').click(); await flush();
    answer(true); await flush(100);
    expect(lastLayout().groups.g.items).toEqual(['gone-mod']);
    expect(lastLayout().top).not.toContain('alpha-mod');
  });
  /** Opens the World page with `alpha-mod` in a group and confirms its uninstall, whose reply waits for `finish`. */
  const uninstallHeld = async () => {
    const extension = { ...LIST.extensions[0], enabled: false };
    const over = {
      list: { extensions: [extension] }, worlds: [{ id: 'alpha', status: 'inactive' }],
      layoutStored: { top: ['group:g'], groups: { g: { id: 'g', name: 'G', collapsed: false, items: ['alpha-mod', 'gone-mod'] } } },
    };
    const { root, ctx, lifecycle } = await openWorlds(over);
    const answered = globalThis.fetch;
    let finish;
    const held = new Promise(resolve => { finish = () => { extension.state = 'removed'; resolve(); }; });
    // Rejects on abort as a browser's fetch does.
    vi.stubGlobal('fetch', (url, init) => String(url) !== '/api/extensions/uninstall' ? answered(url, init) : new Promise((resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      void held.then(() => resolve(answered(url, init)));
    }));
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    root.querySelector('.world-blade[data-world="alpha"] .iobtn-remove').click(); await flush();
    answer(true); await flush();
    const leave = () => { lives.splice(lives.indexOf(lifecycle), 1); lifecycle.dispose(); };
    return { over, finish, leave };
  };
  it('drops a package from the stored groups when its page is left before the uninstall ends', async () => {
    const { over, finish, leave } = await uninstallHeld();
    leave();
    // Another client renamed the group meanwhile.
    over.layoutStored.groups.g.name = '改名';
    finish(); await flush(100);
    expect(lastLayout().groups.g).toMatchObject({ name: '改名', items: ['gone-mod'] });
  });
  it('drops the package on the World page opened again before the uninstall ends', async () => {
    const { finish, leave } = await uninstallHeld();
    leave();
    const context = mkCtx({ worlds: true, extensions: true, worldActivation: true, restart: true, supervised: true }); lives.push(context.lifecycle);
    mountWorlds(context.ctx); await flush();
    expect(context.root.querySelector('.world-group-count').textContent).toBe('1');
    finish(); await flush(100);
    expect(lastLayout().groups.g.items).toEqual(['gone-mod']);
    // With no World left the page says so instead of drawing the groups.
    expect(context.root.querySelector('.world-group')).toBeNull();
  });
  it('uninstalls an inactive package from its World row after confirmation', async () => {
    const extension = { ...LIST.extensions[0], enabled: false };
    const { root, ctx } = await openWorlds({
      list: { extensions: [extension] }, worlds: [{ id: 'alpha', status: 'inactive' }],
      onUninstall: () => { extension.state = 'removed'; },
    });
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    const row = root.querySelector('.world-blade[data-world="alpha"]');
    expect(row.querySelector('.iobtn-power')).not.toBeNull();
    expect(row.classList.contains('is-configurable')).toBe(true);
    row.querySelector('.iobtn-remove').click(); await flush();
    expect(calls.some(call => call.url === '/api/extensions/uninstall')).toBe(false);
    answer(true); await flush(100);
    expect(calls.find(call => call.url === '/api/extensions/uninstall').body).toEqual({ name: 'alpha-mod' });
    expect(root.querySelector('.world-blade')).toBeNull();
    expect(root.querySelector('.extension-restart').hidden).toBe(true);
  });
  it('uses current World status to block removal when the extension snapshot predates activation', async () => {
    const list = structuredClone(LIST);
    list.extensions[0].enabled = false;
    const worlds = [{ id: 'alpha', status: 'active' }];
    const { root } = await openWorlds({ list, worlds });
    const active = root.querySelector('.world-blade[data-world="alpha"]');
    expect(active.querySelector('.iobtn-remove').getAttribute('aria-disabled')).toBe('true');
    active.querySelector('.iobtn-remove').click(); await flush();
    expect(document.querySelector('.confirm-card')).toBeNull();
  });
  it('preserves known running state when the World list fails and keeps its delete control disabled', async () => {
    const list = { extensions: [{ ...LIST.extensions[0], enabled: true }] };
    const { root } = await openWorlds({ list, worldStatus: 500 });
    const row = root.querySelector('.world-blade');
    expect(row.dataset.state).toBe('attached');
    expect(row.querySelector('.world-state').textContent).toBe('已启用');
    expect(row.querySelector('.world-blade-note')).toBeNull();
    expect(row.querySelector('.iobtn-remove').getAttribute('aria-disabled')).toBe('true');
    expect(root.textContent).toContain('Environment file missing');
  });
  it('shows an environment read error without changing a running World to failed', async () => {
    const { root } = await openWorlds({ worlds: [{ id: 'alpha', status: 'active', envPromptError: 'Environment file missing' }] });
    button(root, '我的 World').click(); await vi.waitFor(() => expect(root.querySelector('.world-workspace').dataset.view).toBe('mine'));
    const row = root.querySelector('.world-blade[data-world="alpha"]');
    expect(row.dataset.state).toBe('attached');
    row.querySelector('.world-state-problem').click(); await flush();
    expect(document.querySelector('.extension-problem:not(.hidden)').textContent).toContain('Environment file missing');
  });
  it.each(['active', 'unavailable'])('does not uninstall when the confirmation-time status becomes %s', async status => {
    const list = structuredClone(LIST), over = { list };
    const { root } = await openWorlds(over);
    root.querySelector('.world-blade[data-key="beta-mod"] .iobtn-remove').click(); await flush();
    if (status === 'active') list.extensions[1].enabled = true;
    else over.listStatus = 503;
    answer(true); await flush(150);
    expect(calls.some(call => call.url === '/api/extensions/uninstall')).toBe(false);
  });
  it('adds from the catalog without opening details, then exposes pending restart in management', async () => {
    const list = structuredClone(LIST);
    const { root } = await openWorlds({ list, hits: { hits: HITS.hits.slice(0, 2) }, onInstall: () => list.extensions.push({ name: 'found-mod', kind: 'world', version: '3.1.0', state: 'pending-restart', loaded: false, webUiClient: true }) });
    const card = cardOf(root, 'found-mod');
    card.querySelector('.extension-get').click(); await flush(100);
    expect(document.querySelector('.modal')).toBeNull();
    expect(root.querySelector('.world-list-feedback').textContent).toBe('');
    expect(root.querySelector('.world-library-item').getAttribute('aria-label')).toBe('found-mod');
    const group = root.querySelector('.world-pending-group');
    expect(group.querySelectorAll('.world-library-entry')).toHaveLength(1);
    expect(group.lastElementChild.className).toBe('world-restart-row');
    expect(group.lastElementChild.querySelector('.world-restart-footer .extension-restart')).not.toBeNull();
    expect(root.querySelector('.world-ready-list .world-blade').dataset.state).toBe('attached');
    button(root, '我的 World').click(); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    const pending = root.querySelector('.world-blade');
    expect(pending.dataset.state).toBe('pending');
    expect(pending.textContent).toContain(extensionStrings.stateInstalledPendingRestart);
    expect(buttons(pending).some(item => item.textContent === '启用 World')).toBe(false);
    root.querySelector('.world-blade button.world-name').click(); await flush();
    expect(document.querySelector('.extension-detail').textContent).toContain('found-mod');
  });
  it('shows live readings and changes mode only after confirmation', async () => {
    const worlds = [{ id: 'alpha', status: 'active', visible: true, tools: ['read'], lamps: [{ label: 'Link', state: 'online', hint: '2 clients' }] }];
    const { root } = await openWorlds({ worlds }, { worlds: true, worldVisibility: true, worldActivation: true });
    const row = root.querySelector('.world-blade');
    expect(row.textContent).toContain('Link：2 clients');
    expect(row.querySelector('.world-modes')).toBeNull();
    row.querySelector('[aria-label="停用 World"]').click(); await flush();
    expect(calls.some(call => call.url === '/api/worlds/activation')).toBe(false);
    answer(false); await flush();
    expect(calls.some(call => call.url === '/api/worlds/activation')).toBe(false);
    root.querySelector('[aria-label="对 Coo 隐藏"]').click(); await flush();
    // Hiding asks first; cancelling leaves the World as it was.
    expect(document.querySelector('.modal').textContent).toContain('对 Coo 隐藏');
    expect(calls.some(call => call.url === '/api/worlds/visibility')).toBe(false);
    answer(false); await flush();
    expect(calls.some(call => call.url === '/api/worlds/visibility')).toBe(false);
    root.querySelector('[aria-label="对 Coo 隐藏"]').click(); await flush();
    answer(true); await flush();
    expect(calls.find(call => call.url === '/api/worlds/visibility').body).toEqual({ id: 'alpha', visible: false });
    expect(root.querySelector('.world-list-feedback').textContent).toBe('');
  });
  it('applies a confirmed visibility change to the current conversation without asking again', async () => {
    const { root } = await openWorlds({ driftedWorlds: ['alpha'] }, { worlds: true, worldVisibility: true });
    root.querySelector('[aria-label="对 Coo 隐藏"]').click(); await flush(100);
    expect(calls.some(call => call.url === '/api/session/reload-prefix')).toBe(false);
    answer(true); await flush(100);
    expect(calls.some(call => call.url === '/api/session/reload-prefix')).toBe(true);
    expect(document.querySelector('.modal')).toBeNull();
    expect(root.querySelector('.world-list-feedback').textContent).toBe('');
    expect(root.querySelector('.world-management-toolbar')).toBeNull();
  });
  it('keeps runtime Worlds available when the extension list fails to load', async () => {
    const { root } = await openWorlds({ listStatus: 503 });
    expect(root.querySelectorAll('.world-blade')).toHaveLength(2);
    expect(root.querySelector('.world-list-feedback').textContent).toContain('Unavailable');
  });
  it('puts packages new after a restart at the top of the list without replacing avatars', async () => {
    const list = { extensions: [{ name: 'last', worldId: 'last', kind: 'world', state: 'pending-restart' }] };
    const worlds = [{ id: 'builtin', status: 'active' }];
    const { root } = await openWorlds({ list, worlds });
    const pending = root.querySelector('.world-pending-list .world-library-item');
    list.extensions[0].state = 'loaded'; list.extensions[0].loaded = true; worlds.push({ id: 'last', status: 'inactive' });
    root.querySelector('.world-market [aria-label="刷新"]').click(); await flush(100);
    expect(root.querySelector('.world-pending-group').hidden).toBe(true);
    expect(root.querySelector('.world-ready-list .world-library-item')).toBe(pending);
  });
  it('does not animate entries during ordinary loading or catalog refresh', async () => {
    const original = Element.prototype.animate;
    const animated = [];
    Element.prototype.animate = function() { animated.push(this); return { cancel() {}, finished: Promise.resolve() }; };
    try {
      const { root } = await openWorlds();
      root.querySelector('.world-market [aria-label="刷新"]').click(); await flush(100);
      expect(animated.filter(el => el.classList.contains('world-library-entry'))).toHaveLength(0);
      expect(root.querySelector('.world-management-toolbar')).toBeNull();
      expect([...root.querySelectorAll('.world-library-heading')].map(el => el.textContent)).toEqual(['待生效', '扩展列表']);
    } finally { if (original) Element.prototype.animate = original; else delete Element.prototype.animate; }
  });
  it('restores positions once after reload and waits for both lists', async () => {
    const key = `coopanion.world-layout:${window.location.origin}`;
    window.sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), scroll: 12, positions: [['alpha-mod', 90]] }));
    const animations = [];
    const original = Element.prototype.animate;
    Element.prototype.animate = function(frames) { animations.push({ element: this, frames }); return { cancel() {}, finished: Promise.resolve() }; };
    try {
      const { root } = await openWorlds();
      expect(window.sessionStorage.getItem(key)).toBeNull();
      expect(root.querySelector('.world-library-list').scrollTop).toBe(12);
      expect(animations.some(a => a.element.classList.contains('world-library-entry') && a.frames[0].transform === 'translateY(90px)')).toBe(true);
    } finally { if (original) Element.prototype.animate = original; else delete Element.prototype.animate; }
  });
  it('switches the storefront\'s sections, opens a category as its own page of shelves, and goes on to the catalog with that category chosen', async () => {
    const index = { tags: { game: { label: '游戏' }, im: { label: '即时通讯' } }, categories: CATEGORIES };
    const hits = [{ ...HITS.hits[0], tags: ['im'] }, { ...HITS.hits[1], tags: ['game'] }];
    const { root, ctx } = await openWorlds({ hits: { hits, index } });
    const go = async query => { ctx.router.navigate(['world'], { view: 'market', ...query }); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush(); };
    const current = () => [...root.querySelectorAll('.sf-nav-item')].findIndex(item => item.getAttribute('aria-current') === 'page');
    const shown = () => [...root.querySelectorAll('.sf-stage > :is(.sf-page, .sf-all)')].filter(page => !page.hidden).map(page => page.className);
    await go({});
    expect(current()).toBe(0); expect(shown()).toEqual(['sf-page sf-discover']);
    // The section switch sits in the page tabs, beside 「扩展市场」, and only while the market is shown.
    const nav = root.querySelector('.pagetabs > .sf-nav');
    expect(nav.hidden).toBe(false);
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    expect(nav.hidden).toBe(true);
    await go({ section: 'categories' });
    expect(current()).toBe(1);
    // Only categories with packages get a card.
    expect([...root.querySelectorAll('.sf-category')].map(card => card.dataset.category)).toEqual(['chat', 'game']);
    // No page title; each category is a colour block with its picture, then the words.
    expect(root.querySelector('.sf-categories h2')).toBe(null);
    expect(root.querySelector('.sf-category[data-category="game"]').dataset.tone).toBe('lilac');
    expect(root.querySelector('.sf-category[data-category="game"] .sf-category-art svg')).not.toBe(null);
    expect(root.querySelector('.sf-category[data-category="game"] .sf-category-name').textContent).toBe('玩游戏');
    // The card says nothing about how many packages it holds.
    expect(root.querySelector('.sf-category').textContent).not.toMatch(/\d/);
    // A category opens its own page: a back arrow and the name, then its shelves (no layout: hot, rising, new).
    root.querySelector('.sf-category[data-category="game"]').click();
    window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    expect(current()).toBe(1); expect(shown()).toEqual(['sf-page sf-categories']);
    expect(ctx.router.route.query.category).toBe('game');
    const head = root.querySelector('.sf-category-page > .sf-page-head');
    expect(head.querySelector('.back-button').getAttribute('aria-label')).toBe('返回分类');
    expect(head.querySelector('.sf-page-title').textContent).toBe('玩游戏');
    expect(root.querySelector('.sf-category-page .sf-hero')).toBe(null);
    expect([...root.querySelectorAll('.sf-category-page .sf-shelf-title')].map(title => title.textContent)).toEqual(['热门', '上升最快', '新品']);
    // Only the category's packages.
    expect(new Set([...root.querySelectorAll('.sf-category-page .sf-lockup-name')].map(name => name.textContent))).toEqual(new Set(['甲扩展']));
    head.querySelector('.back-button').click();
    window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    expect(ctx.router.route.query.category).toBeUndefined();
    expect(root.querySelector('.sf-category-page')).toBe(null);
    expect(root.querySelector('.sf-category-grid')).not.toBe(null);
    // The button under the shelves opens the catalog on that category.
    root.querySelector('.sf-category[data-category="game"]').click();
    window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    expect(root.querySelector('.sf-category-all').textContent).toBe('查看这个类别的全部扩展');
    root.querySelector('.sf-category-all').click();
    window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    expect(current()).toBe(3); expect(shown()).toEqual(['sf-all']);
    expect(root.querySelector('.world-catalog-categories [data-category="game"]').getAttribute('aria-pressed')).toBe('true');
    expect([...root.querySelectorAll('.world-catalog .extension-market-card')].map(card => card.dataset.name)).toEqual([HITS.hits[1].name]);
    await go({ section: 'charts', chart: 'rated' });
    expect(current()).toBe(2);
    // Every chart is its own row of cards, one above the other; there is no switch.
    expect(root.querySelector('.sf-charts .seg')).toBe(null);
    expect([...root.querySelectorAll('.sf-charts .sf-rank-shelf')].map(box => box.dataset.chart)).toEqual(['hot', 'rising', 'new', 'rated']);
    expect(root.querySelector('.sf-charts [data-chart="rated"] .sf-shelf-title').textContent).toBe('好评');
    // No counting window and no figures on the cards; the title leads to the catalog sorted the chart's way.
    expect(root.querySelector('.sf-charts .sf-shelf-sub')).toBe(null);
    expect(root.querySelector('.sf-charts .sf-more')).toBe(null);
    root.querySelector('.sf-charts [data-chart="rated"] .sf-shelf-link').click();
    window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    expect(current()).toBe(3);
    expect(root.querySelector('.world-catalog-actions select').value).toBe('rating');
    expect(root.querySelector('.world-catalog-categories [data-category="all"]').getAttribute('aria-pressed')).toBe('true');
  });
  it('opens a 「正在发生」 card as an article with the install button inside, and closes it with Escape', async () => {
    const hits = [{ ...HITS.hits[0], name: 'cortico-world-bottle', displayName: '漂流瓶', description: '匿名信箱' }];
    const { root, ctx } = await openWorlds({ hits: { hits, index: { tags: {} } } });
    const hash = async () => { window.dispatchEvent(new HashChangeEvent('hashchange')); await flush(); };
    ctx.router.navigate(['world'], { view: 'market' }); await hash();
    const shelf = root.querySelector('.sf-stories');
    expect(shelf.querySelector('.sf-shelf-title').textContent).toBe('正在发生');
    // The card itself has no install button: reading comes first.
    expect(shelf.querySelector('.sf-get')).toBe(null);
    const reader = root.querySelector('.sf-story-reader');
    expect(reader.hidden).toBe(true);
    shelf.querySelector('.sf-story-open[data-story="bottle"]').click(); await hash();
    expect(window.location.hash).toContain('story=bottle');
    expect(reader.hidden).toBe(false);
    expect(reader.querySelector('.sf-article-title').textContent).toBe('和 Coo 共用一个匿名信箱');
    expect(reader.querySelector('.sf-article-body .sf-article-quote')).not.toBe(null);
    // The post brings its own cover and pictures; nothing comes from the package's screenshots.
    expect(shelf.querySelector('.sf-story-img img')?.getAttribute('src')).toBe(FEED.stories[0].cover);
    expect(reader.querySelector('.sf-article-figure img')?.getAttribute('src')).toBe(FEED.stories[0].article[1].src);
    expect(reader.querySelector('.sf-article-figure figcaption').textContent).toBe('写一封信');
    expect([...reader.querySelectorAll('.sf-article-list li')].map(li => li.textContent)).toEqual(['匿名', '可撤回']);
    expect(reader.querySelectorAll('.sf-get').length).toBe(2);
    // Opened here, so Escape steps back in history (async in jsdom) to the market.
    const before = window.location.hash;
    reader.querySelector('.sf-reader-back').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    for (let i = 0; i < 40 && window.location.hash === before; i++) await new Promise(resolve => setTimeout(resolve, 5));
    await hash();
    expect(window.location.hash).not.toContain('story=');
    expect(reader.hidden).toBe(true);
  });
  it('opens articles from the hero and from the article list, and the back button steps back one article at a time', async () => {
    const hits = [
      { ...HITS.hits[0], name: 'cortico-world-bottle', displayName: '漂流瓶', description: '匿名信箱' },
      { ...HITS.hits[0], name: 'cortico-world-parlor', displayName: '鲸语茶室', description: '牌桌' },
    ];
    const { root, ctx } = await openWorlds({ hits: { hits, index: { tags: {} } } });
    const hash = async () => { window.dispatchEvent(new HashChangeEvent('hashchange')); await flush(); };
    // Articles opened here step back in history, which lands a little later in jsdom.
    const back = async () => {
      const before = window.location.hash;
      root.querySelector('.sf-reader-back').click();
      for (let i = 0; i < 40 && window.location.hash === before; i++) await new Promise(resolve => setTimeout(resolve, 5));
      await hash();
    };
    ctx.router.navigate(['world'], { view: 'market' }); await hash();
    const reader = root.querySelector('.sf-story-reader');
    // The hero opens its own article, not the package details.
    root.querySelector('.sf-hero-open[data-story="hero-parlor"]').click(); await hash();
    expect(window.location.hash).toContain('story=hero-parlor');
    expect(reader.querySelector('.sf-article-title').textContent).toBe('和 Coo 坐上同一张牌桌');
    expect(root.querySelector('.modal')).toBe(null);
    expect(reader.querySelector('.sf-reader-back').textContent).toBe('返回');
    // The end card has no separate details button: the whole card opens details, and so does the byline.
    expect(reader.querySelector('.sf-article-details')).toBe(null);
    // Details open as a page over the article; Esc closes it and the article is still there.
    reader.querySelector('.sf-article-card-open').click(); await flush();
    const page = root.querySelector('.world-detail-page');
    expect(page.hidden).toBe(false);
    expect(root.ownerDocument.querySelector('.modal')).toBe(null);
    page.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await flush();
    expect(page.hidden).toBe(true);
    expect(reader.hidden).toBe(false);
    // The list at the end lists 「正在发生」 only; following it and going back returns to the hero article first.
    const next = [...reader.querySelectorAll('.sf-article-next')];
    expect(next.map(row => row.querySelector('.sf-article-next-title').textContent)).toEqual(['和 Coo 共用一个匿名信箱']);
    next[0].click(); await hash();
    expect(window.location.hash).toContain('story=bottle');
    await back();
    expect(window.location.hash).toContain('story=hero-parlor');
    expect(reader.hidden).toBe(false);
    await back();
    expect(window.location.hash).not.toContain('story=');
    expect(reader.hidden).toBe(true);
  });
  it('explains above the discover, charts and category pages, in one place, and on why they are empty when the market data has never been read', async () => {
    const { root, ctx } = await openWorlds({ hits: { ...HITS, index: { tags: {}, error: 'pages unreachable' } }, feed: { heroes: [], stories: [] } });
    const hash = async () => { window.dispatchEvent(new HashChangeEvent('hashchange')); await flush(); };
    ctx.router.navigate(['world'], { view: 'market' }); await hash();
    const discover = root.querySelector('.sf-discover-content');
    expect(discover.querySelector('.sf-hero')).not.toBeNull();
    const problem = () => root.querySelector('.sf-stage > .world-list-feedback .extension-list-problem');
    expect(problem().querySelector('span').textContent).toBe(extensionStrings.indexFailed('pages unreachable'));
    ctx.router.navigate(['world'], { view: 'market', section: 'charts' }); await hash();
    const charts = root.querySelector('.sf-charts-content');
    expect(problem().querySelector('span').textContent).toBe(extensionStrings.indexFailed('pages unreachable'));
    expect(charts.querySelector('.sf-shelf')).toBeNull();
    ctx.router.navigate(['world'], { view: 'market', section: 'categories' }); await hash();
    expect(problem().querySelector('span').textContent).toBe(extensionStrings.indexFailed('pages unreachable'));
    // Its retry searches again, as the 全部 page's does.
    const original = globalThis.fetch; let searches = 0;
    vi.stubGlobal('fetch', (url, init) => { if (String(url).startsWith('/api/extensions/search')) searches++; return original(url, init); });
    problem().querySelector('button').click(); await flush();
    expect(searches).toBe(1);
  });
  it('leaves 「正在发生」 out when no developer post is live, even with fresh releases that have release notes', async () => {
    // Nothing on the shelf is made up from the market data: a new version is not a post.
    const day = iso => iso.toISOString().slice(0, 10), now = Date.now(), DAY = 86_400_000;
    const span = { from: day(new Date(now - 13 * DAY)), to: day(new Date(now)), previousFrom: day(new Date(now - 27 * DAY)), previousTo: day(new Date(now - 14 * DAY)) };
    const fresh = HITS.hits.map(hit => ({ ...hit, date: new Date(now - DAY).toISOString(), created: new Date(now - 60 * DAY).toISOString(), notes: true, downloads: { ...hit.downloads, recent: 50, previous: 10 } }));
    const pages = { discover: [{ id: 'happening', type: 'happening' }, { id: 'hot', type: 'chart', chart: 'hot', style: 'ranked' }] };
    const { root, ctx } = await openWorlds({ hits: { hits: fresh, index: { tags: {}, window: span } }, feed: { heroes: [], stories: [], pages } });
    ctx.router.navigate(['world'], { view: 'market' }); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    const titles = [...root.querySelectorAll('.sf-discover-content > .sf-shelf .sf-shelf-title')].map(el => el.textContent);
    expect(titles).not.toContain('正在发生');
    expect(root.querySelectorAll('.sf-story').length).toBe(0);
  });

  it('draws 「更多正在发生」 from the live posts again on each open, and keeps it when coming back from another page', async () => {
    const stories = Array.from({ length: 8 }, (_, i) => ({ ...FEED.stories[0], package: undefined, author: { name: '编辑部' }, id: `s-${i}`, title: `稿 ${i}` }));
    const { root, ctx } = await openWorlds({ hits: { hits: [HITS.hits[0]], index: { tags: {} } }, feed: { ...FEED, heroes: [], stories } });
    const hash = async () => { window.dispatchEvent(new HashChangeEvent('hashchange')); await flush(); };
    const more = () => [...root.querySelectorAll('.sf-story-reader .sf-article-next-title')].map(node => node.textContent);
    ctx.router.navigate(['world'], { view: 'market' }); await hash();
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.99);
    root.querySelector('.sf-story-open[data-story="s-0"]').click(); await hash();
    const first = more();
    expect(first).toHaveLength(4);
    expect(first).not.toContain('稿 0');
    // 去别的设置页再回到这篇：不重抽
    random.mockReturnValue(0);
    ctx.router.navigate(['prompts']); await hash();
    ctx.router.navigate(['world'], { view: 'market', story: 's-0' }); await hash();
    expect(more()).toEqual(first);
    // 回到发现页再点开：重抽
    ctx.router.navigate(['world'], { view: 'market' }); await hash();
    root.querySelector('.sf-story-open[data-story="s-0"]').click(); await hash();
    expect(more()).toHaveLength(4);
    expect(more()).not.toEqual(first);
    random.mockRestore();
  });
  it('shows at most ten heroes in a random order picked again on each visit, with at most five full-size dots', async () => {
    const hits = [{ ...HITS.hits[0], name: 'cortico-world-parlor', displayName: '鲸语茶室', description: '牌桌' }];
    const heroes = Array.from({ length: 12 }, (_, i) => ({ ...FEED.heroes[0], id: `hero-${i}`, title: `头图 ${i}` }));
    const { root, ctx } = await openWorlds({ hits: { hits, index: { tags: {} } }, feed: { ...FEED, heroes } });
    const hash = async () => { window.dispatchEvent(new HashChangeEvent('hashchange')); await flush(); };
    ctx.router.navigate(['world'], { view: 'market' }); await hash();
    const shown = () => [...root.querySelectorAll('.sf-hero-open')].map(button => button.dataset.story);
    const first = shown();
    expect(first).toHaveLength(10);
    expect(new Set(first).size).toBe(10);
    const dots = [...root.querySelectorAll('.sf-hero-dot')];
    expect(dots).toHaveLength(10);
    expect(dots.map(dot => dot.dataset.size)).toEqual(['0', '0', '0', '0', '0', '1', '2', '3', '3', '3']);
    // a redraw on the same visit keeps the order
    ctx.router.navigate(['world'], { view: 'market', section: 'categories' }); await hash();
    let changed = false;
    for (let i = 0; i < 8 && !changed; i++) {
      ctx.router.navigate(['world'], { view: 'market', section: 'charts' }); await hash();
      ctx.router.navigate(['world'], { view: 'market' }); await hash();
      changed = shown().join() !== first.join();
    }
    expect(changed).toBe(true);
  });
  it('shows the built-in fallback hero when no hero is up, and opens it as an article without an install button', async () => {
    const hits = [{ ...HITS.hits[0], name: 'cortico-world-bottle', displayName: '漂流瓶', description: '匿名信箱' }];
    const { root, ctx } = await openWorlds({ hits: { hits, index: { tags: {} } }, feed: { ...FEED, heroes: [] } });
    const hash = async () => { window.dispatchEvent(new HashChangeEvent('hashchange')); await flush(); };
    ctx.router.navigate(['world'], { view: 'market' }); await hash();
    expect(root.querySelectorAll('.sf-hero')).toHaveLength(1);
    expect(root.querySelector('.sf-hero-title').textContent).toBe('让 Coo 学会新本事');
    expect(root.querySelector('.sf-hero-dots')).toBe(null);
    root.querySelector('.sf-hero-open[data-story="_market-guide"]').click(); await hash();
    const reader = root.querySelector('.sf-story-reader');
    expect(reader.hidden).toBe(false);
    expect(reader.querySelector('.sf-article-app').textContent).toBe('Pal AI Lab');
    expect(reader.querySelector('.sf-article-by').tagName).toBe('DIV');
    expect(reader.querySelector('.sf-article-by img')?.getAttribute('src')).toMatch(/pal-ai-lab/);
    expect(reader.querySelector('.sf-get')).toBe(null);
    expect(reader.querySelector('.sf-article-card')).toBe(null);
    const link = reader.querySelector('.sf-article-link');
    expect(link.getAttribute('href')).toBe('https://github.com/Pal-AI-Lab/cortico-extensions/blob/main/editorial/README.md');
    expect(link.target).toBe('_blank');
    expect(link.parentElement.textContent).toBe('格式、尺寸和审稿标准见投稿指南。');
  });
  it('opens the fallback hero article from the address at once while the market list is still on its way (offline, waiting for the timeout)', async () => {
    stub(); const original = globalThis.fetch;
    let answer;
    const late = new Promise(resolve => { answer = resolve; });
    vi.stubGlobal('fetch', (url, init) => String(url).startsWith('/api/extensions/search') ? late
      : String(url) === '/api/extensions/feed' ? Promise.resolve(new Response(JSON.stringify({ error: 'offline' }), { status: 503 })) : original(url, init));
    window.history.replaceState(null, '', '#/world?view=market');
    const context = mkCtx({ worlds: true, extensions: true, worldActivation: true, restart: true, supervised: true }); lives.push(context.lifecycle);
    mountWorlds(context.ctx); await flush();
    const { root } = context;
    const hash = async () => { window.dispatchEvent(new HashChangeEvent('hashchange')); await flush(); };
    // 地址里已经带着这篇(从历史记录退回来、重新打开页面),列表还在路上
    context.ctx.router.navigate(['world'], { view: 'market', story: '_market-guide' }); await hash();
    const reader = root.querySelector('.sf-story-reader');
    expect(reader.hidden).toBe(false);
    expect(reader.querySelector('.sf-article-app').textContent).toBe('Pal AI Lab');
    answer(new Response(JSON.stringify({ error: 'offline' }), { status: 503 })); await flush();
    expect(reader.hidden).toBe(false);
  });
  it('shows SVG avatars after a moment when the page opens on All and no picture loads', async () => {
    const hits = [{ ...HITS.hits[0], name: 'cortico-world-bottle', displayName: '漂流瓶', description: '匿名信箱', icon: undefined }];
    const { root } = await openWorlds({ hits: { hits, index: { tags: {} } } });
    const gate = root.querySelector('[data-sf-media]');
    expect(gate?.dataset.sfMedia).toBe('wait');
    await new Promise(resolve => setTimeout(resolve, 1600));
    expect(gate.dataset.sfMedia).toBeUndefined();
  });
  it('shows a post without a package under its author, and notes the end time only on events', async () => {
    const hits = [{ ...HITS.hits[0], name: 'cortico-world-bottle', displayName: '漂流瓶', description: '匿名信箱' }];
    const stories = [
      { ...FEED.stories[0], id: 'guide', package: undefined, author: { name: '市场编辑部', avatar: '/api/extensions/market-file?path=a%2F6666666666666666.webp' }, ends: '2099-01-01T00:00Z',
        article: [{ kind: 'p', runs: [{ text: '看' }, { text: '文档', href: 'https://example.com/docs' }, { text: '。' }] }, { kind: 'p', runs: [{ text: '坏链接', href: 'javascript:alert(1)' }] }] },
      { ...FEED.stories[0], id: 'party', kind: 'event', ends: '2099-06-15T12:00:30Z' },
      { ...FEED.stories[0], id: 'gone', ends: '2000-01-01T00:00Z' },
    ];
    const { root, ctx } = await openWorlds({ hits: { hits, index: { tags: {} } }, feed: { ...FEED, stories } });
    const hash = async () => { window.dispatchEvent(new HashChangeEvent('hashchange')); await flush(); };
    ctx.router.navigate(['world'], { view: 'market' }); await hash();
    const shelf = root.querySelector('.sf-stories');
    const cards = [...shelf.querySelectorAll('.sf-story')];
    expect(cards.map(card => card.querySelector('.sf-story-open').dataset.story)).toEqual(['guide', 'party']);
    expect(cards[0].querySelector('.sf-story-name').textContent).toBe('市场编辑部');
    expect(cards[0].querySelector('.extension-avatar-image').getAttribute('src')).toBe(stories[0].author.avatar);
    expect(cards[0].querySelector('.sf-story-note')).toBe(null);
    expect(cards[1].querySelector('.sf-story-note').textContent).toMatch(/^截至 2099\D+6\D+15/);
    // 截止时间精确到秒，秒不是 0 时写上秒
    expect(cards[1].querySelector('.sf-story-note').textContent).toMatch(/:00:30/);
    cards[0].querySelector('.sf-story-open').click(); await hash();
    const reader = root.querySelector('.sf-story-reader');
    expect(reader.querySelector('.sf-get')).toBe(null);
    expect([...reader.querySelectorAll('.sf-article-link')].map(a => a.getAttribute('href'))).toEqual(['https://example.com/docs']);
    expect([...reader.querySelectorAll('.sf-article-p')].map(p => p.textContent)).toEqual(['看文档。', '坏链接']);
  });
  it('draws what the author wrote: emphasis, line breaks, heading levels, nested lists, numbering, tasks, tables, rules, nested quotes, footnotes and formulas', async () => {
    const hits = [{ ...HITS.hits[0], name: 'cortico-world-bottle', displayName: '漂流瓶', description: '匿名信箱' }];
    const t = (text, marks = {}) => ({ text, ...marks });
    const stories = [{ ...FEED.stories[0], article: [
      { kind: 'lede', runs: [t('粗', { strong: true }), t('斜', { em: true }), t('删', { del: true }), t('码', { code: true }), t('链', { href: 'https://example.com', strong: true }), t('一行\n两行')] },
      { kind: 'h', level: 3, runs: [t('小节')] },
      { kind: 'list', items: [{ runs: [t('父')], blocks: [{ kind: 'list', items: [{ runs: [t('子')] }] }, { kind: 'p', runs: [t('第二段')] }] }, { runs: [t('已办')], checked: true }, { runs: [t('待办')], checked: false }] },
      { kind: 'steps', start: 3, items: [{ runs: [t('三')] }] },
      { kind: 'table', head: [[t('名')], [t('值')], [t('备注')]], align: [null, 'right', null], rows: [[[t('a')], [t('1')], [t('x')]]] },
      { kind: 'rule' },
      { kind: 'quote', blocks: [{ kind: 'quote', blocks: [{ kind: 'p', runs: [t('深')] }] }] },
      { kind: 'p', runs: [t('见注'), t('1', { note: 1 }), t('与'), t('2', { note: 2 })] },
      { kind: 'p', runs: [t('质能'), t('E=mc^2', { math: { t: 'math', c: [{ t: 'mi', c: ['E'] }, { t: 'msup', a: { class: 'tml-x' }, c: [{ t: 'mi', c: ['c'] }, { t: 'mn', c: ['2'] }] }] } }), t('与'), t('bad', { math: { t: 'math', c: [{ t: 'foreignObject', c: ['x'] }] } })] },
      { kind: 'math', tex: 'a', math: { t: 'math', c: [{ t: 'mi', a: { onclick: 'x', mathvariant: 'normal' }, c: ['a'] }] } },
      { kind: 'notes', items: [{ runs: [t('第一条')] }, { runs: [t('第二条'), t('链', { href: 'https://example.com' })] }] },
    ] }];
    const { root, ctx } = await openWorlds({ hits: { hits, index: { tags: {} } }, feed: { ...FEED, heroes: [], stories } });
    const hash = async () => { window.dispatchEvent(new HashChangeEvent('hashchange')); await flush(); };
    ctx.router.navigate(['world'], { view: 'market' }); await hash();
    root.querySelector('.sf-story-open').click(); await hash();
    const body = root.querySelector('.sf-story-reader .sf-article-body');
    const lede = body.querySelector('.sf-article-lede');
    expect(lede.innerHTML).toBe('<strong>粗</strong><em>斜</em><del>删</del><code class="sf-article-code">码</code><a class="sf-article-link" href="https://example.com" target="_blank" rel="noopener noreferrer"><strong>链</strong></a>一行\n两行');
    expect(body.querySelector('h3.sf-article-h3').textContent).toBe('小节');
    const top = body.querySelector(':scope > .sf-article-list');
    expect(top.querySelector(':scope > li > .sf-article-list li').textContent).toBe('子');
    expect(top.querySelector(':scope > li > .sf-article-p').textContent).toBe('第二段');
    expect([...top.querySelectorAll(':scope > .sf-article-task')].map(li => li.querySelector('.sf-article-check').classList.contains('is-checked'))).toEqual([true, false]);
    expect(body.querySelector('.sf-article-steps').start).toBe(3);
    expect([...body.querySelectorAll('.sf-article-table th')].map(th => th.textContent)).toEqual(['名', '值', '备注']);
    expect(body.querySelector('.sf-article-table td:nth-child(2)').style.textAlign).toBe('right');
    expect(body.querySelector('hr.sf-article-rule')).not.toBe(null);
    expect(body.querySelector('.sf-article-quote .sf-article-quote').textContent).toBe('深');
    // 公式:照着树建 MathML 元素;元素不在白名单上的显示 TeX 源码，不认的属性不放
    const inlineMath = body.querySelector('.sf-article-p math');
    expect(inlineMath.namespaceURI).toBe('http://www.w3.org/1998/Math/MathML');
    expect(inlineMath.outerHTML).toBe('<math><mi>E</mi><msup class="tml-x"><mi>c</mi><mn>2</mn></msup></math>');
    expect(inlineMath.parentElement.textContent).toBe('质能Ec2与bad');
    const block = body.querySelector(':scope > .sf-article-math > math');
    expect(block.getAttribute('display')).toBe('block');
    expect(block.innerHTML).toBe('<mi mathvariant="normal">a</mi>');
    // 脚注:上标的序号是按钮，点了滚到文末那一条
    const marks = [...body.querySelectorAll('sup > button.sf-article-fn')];
    expect(marks.map(b => [b.textContent, b.getAttribute('aria-label')])).toEqual([['1', '脚注 1'], ['2', '脚注 2']]);
    const notes = [...body.querySelectorAll(':scope > .sf-article-notes > li')];
    expect(notes.map(li => li.textContent)).toEqual(['第一条', '第二条链']);
    notes[1].scrollIntoView = vi.fn();
    marks[1].click();
    expect(notes[1].scrollIntoView).toHaveBeenCalled();
    expect(notes[1].classList.contains('is-flash')).toBe(true);
  });
  it('shows the editors\' eyebrow the same on the hero, the card and the article, and lets 「更多正在发生」 draw live hero articles', async () => {
    const hits = [
      { ...HITS.hits[0], name: 'cortico-world-bottle', displayName: '漂流瓶', description: '匿名信箱' },
      { ...HITS.hits[0], name: 'cortico-world-parlor', displayName: '鲸语茶室', description: '牌桌' },
    ];
    const stories = [{ ...FEED.stories[0], eyebrow: 'interview' }, { ...FEED.stories[0], id: 'odd', eyebrow: 'from-the-future' }];
    const { root, ctx } = await openWorlds({ hits: { hits, index: { tags: {} } }, feed: { ...FEED, stories } });
    const hash = async () => { window.dispatchEvent(new HashChangeEvent('hashchange')); await flush(); };
    ctx.router.navigate(['world'], { view: 'market' }); await hash();
    expect(root.querySelector('.sf-hero-eyebrow').textContent).toBe('编辑精选');
    // 认不出的类型显示稿子的种类
    expect([...root.querySelectorAll('.sf-story-kind')].map(n => n.textContent)).toEqual(['专访', '专题']);
    root.querySelector('.sf-hero-open').click(); await hash();
    const reader = root.querySelector('.sf-story-reader');
    expect(reader.querySelector('.sf-article-kind').textContent).toBe('编辑精选');
    ctx.router.navigate(['world'], { view: 'market', story: 'bottle' }); await hash();
    expect(reader.querySelector('.sf-article-kind').textContent).toBe('专访');
    expect([...reader.querySelectorAll('.sf-article-next-title')].map(n => n.textContent).sort()).toEqual(['和 Coo 共用一个匿名信箱', '和 Coo 坐上同一张牌桌'].sort());
  });
  it('puts each picture\'s color under it until it loads, keeps avatars empty until theirs loads, and fetches the first hero first', async () => {
    const hits = [
      { ...HITS.hits[0], name: 'cortico-world-bottle', displayName: '漂流瓶', description: '匿名信箱', icon: '/i/bottle.webp' },
      { ...HITS.hits[0], name: 'cortico-world-parlor', displayName: '鲸语茶室', description: '牌桌' },
    ];
    const colors = ['#111111', '#222222', '#333333', '#444444'];
    const feed = {
      ...FEED,
      heroes: [{ ...FEED.heroes[0], posterColors: colors }],
      stories: [{ ...FEED.stories[0], coverColors: colors, article: [{ kind: 'image', src: '/i/figure.webp', color: '#abcdef' }] }],
    };
    const { root, ctx } = await openWorlds({ hits: { hits, index: { tags: {} } }, feed });
    const hash = async () => { window.dispatchEvent(new HashChangeEvent('hashchange')); await flush(); };
    ctx.router.navigate(['world'], { view: 'market' }); await hash();
    const hero = root.querySelector('.sf-hero-img');
    expect(hero.style.getPropertyValue('--sf-ph')).toContain('radial-gradient(at 0 0, #111111');
    expect(hero.querySelector('img').loading).toBe('eager');
    expect(root.querySelector('.sf-glow-img').hasAttribute('data-tinted')).toBe(true);
    const card = root.querySelector('.sf-story[data-story], .sf-story');
    expect(root.querySelector('.sf-story-img').style.getPropertyValue('--sf-ph')).toContain('#444444');
    // An avatar draws nothing until its icon loads (no frame, no color), and it cannot be dragged out.
    const icon = card.querySelector('.extension-avatar-image');
    expect(icon.closest('.extension-avatar').dataset.state).toBe('loading');
    expect(icon.style.backgroundColor).toBe('');
    expect(icon.draggable).toBe(false);
    icon.dispatchEvent(new Event('load'));
    expect(icon.closest('.extension-avatar').dataset.state).toBe('loaded');
    icon.dispatchEvent(new Event('error'));
    expect(card.querySelector('.extension-avatar').dataset.state).toBe('mark');
    root.querySelector('.sf-story-open[data-story="bottle"]').click(); await hash();
    const figure = root.querySelector('.sf-story-reader .sf-article-shot');
    expect(figure.style.getPropertyValue('--sf-ph-color')).toBe('#abcdef');
    expect(figure.querySelector('img').loading).toBe('lazy');
  });
  it('keeps SVG avatars hidden until the first picture loads, or for a moment when none does', async () => {
    const hits = [
      { ...HITS.hits[0], name: 'cortico-world-bottle', displayName: '漂流瓶', description: '匿名信箱', icon: '/api/extensions/market-file?path=a%2F0123456789abcdef.svg' },
      { ...HITS.hits[0], name: 'cortico-world-parlor', displayName: '鲸语茶室', description: '牌桌' },
    ];
    const { root, ctx } = await openWorlds({ hits: { hits, index: { tags: {} } } });
    const hash = async () => { window.dispatchEvent(new HashChangeEvent('hashchange')); await flush(); };
    ctx.router.navigate(['world'], { view: 'market' }); await hash();
    const gate = root.querySelector('[data-sf-media]');
    expect(gate?.dataset.sfMedia).toBe('wait');
    expect(gate.querySelector('.sf-stage .extension-avatar-default')).not.toBe(null);
    // An SVG icon loading does not count; the first raster picture does.
    gate.querySelector('.extension-avatar-image[src*=".svg"]').dispatchEvent(new Event('load'));
    expect(gate.dataset.sfMedia).toBe('wait');
    root.querySelector('.sf-hero-img img').dispatchEvent(new Event('load'));
    expect(gate.dataset.sfMedia).toBeUndefined();
  });
  it('orders the shelves after the hero as the layout says, repeats a type, tints a shelf, picks packages by a query, and skips shelves it does not know', async () => {
    const hits = [
      { ...HITS.hits[0], name: 'cortico-world-bottle', displayName: '漂流瓶', description: '匿名信箱', tags: ['game'] },
      { ...HITS.hits[0], name: 'cortico-world-parlor', displayName: '鲸语茶室', description: '牌桌', tags: ['game'], certified: true },
      { ...HITS.hits[1], tags: [] },
    ];
    const pages = { discover: [
      { id: 'games', type: 'packages', title: '游戏', subtitle: '都带游戏标签', style: 'tiles', query: { tags: ['game'], sort: 'rated' } },
      { id: 'happening', type: 'happening' },
      { id: 'spot', type: 'spotlight', package: 'cortico-world-parlor' },
      { id: 'pair', type: 'collection', title: '一对', subtitle: '两个', packages: ['cortico-world-parlor', 'cortico-world-bottle'], style: 'ranked' },
      { id: 'certified', type: 'packages', title: 'Coo 认证', style: 'tiles', tint: '#3f7cff', color: '#2457d6', query: { certified: true } },
      // Only events: there are none, so the shelf is left out.
      { id: 'events', type: 'happening', kinds: ['event'], title: '限时活动' },
      { id: 'stories', type: 'happening', kinds: ['story'], title: '开发者说' },
      // A category this version does not know: nobody can tell which packages belong, so the shelf is left out.
      { id: 'future', type: 'packages', title: '未来', style: 'lockups', query: { category: 'space' } },
    ],
    // The same shelf can sit on a category page too; a category shelf keeps to that category.
    'category:game': [
      { id: 'pair', type: 'collection', title: '一对', subtitle: '两个', packages: ['cortico-world-parlor', 'cortico-world-bottle'], style: 'ranked' },
      { id: 'game-new', type: 'packages', title: '新游戏', style: 'lockups', query: { category: 'game', sort: 'new' } },
    ] };
    const rated = hits.map((hit, i) => ({ ...hit, rating: { up: 10 - i * 3, down: 0, comments: 0 } }));
    const { root, ctx } = await openWorlds({ hits: { hits: rated, index: { tags: { game: { label: '游戏' } }, categories: CATEGORIES } }, feed: { ...FEED, pages } });
    ctx.router.navigate(['world'], { view: 'market' }); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    const shelves = [...root.querySelectorAll('.sf-discover-content > .sf-shelf')];
    expect(shelves.map(box => box.querySelector('.sf-shelf-title').textContent)).toEqual(['游戏', '正在发生', '一对', 'Coo 认证', '开发者说']);
    expect(shelves[3].classList.contains('sf-panel')).toBe(true);
    expect(shelves[3].style.getPropertyValue('--sf-tint')).toBe('#3f7cff');
    expect(shelves[3].style.getPropertyValue('--sf-color')).toBe('#2457d6');
    expect(shelves[3].hasAttribute('data-color')).toBe(true);
    expect([...shelves[3].querySelectorAll('.sf-tile-open')].map(button => button.getAttribute('aria-label'))).toEqual(['鲸语茶室']);
    expect(shelves[0].classList.contains('sf-panel')).toBe(false);
    expect([...shelves[4].querySelectorAll('.sf-story-open')].map(button => button.dataset.story)).toEqual(['bottle']);
    // Only packages with every tag in the query, in the chart's order, drawn as tiles.
    expect(shelves[0].classList.contains('sf-tiles')).toBe(true);
    expect([...shelves[0].querySelectorAll('.sf-tile-open')].map(button => button.getAttribute('aria-label'))).toEqual(['漂流瓶', '鲸语茶室']);
    // The open button covers the whole tile; moving over the description passes the pointer on to it, so its hint
    // (the full text when cut short) shows there, as on a lockup, and leaving it takes the hint away.
    const tile = shelves[0].querySelector('.sf-tile'), open = tile.querySelector('.sf-tile-open'), desc = tile.querySelector('.sf-lockup-sub');
    const seen = [];
    for (const type of ['pointerover', 'pointerout']) desc.addEventListener(type, () => seen.push(type));
    desc.getBoundingClientRect = () => ({ left: 10, right: 100, top: 50, bottom: 60 });
    tile.querySelector('.sf-lockup-name').getBoundingClientRect = () => ({ left: 10, right: 100, top: 30, bottom: 45 });
    const move = (x, y) => open.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y, bubbles: true }));
    move(5, 5); expect(seen).toEqual([]);
    move(20, 55); move(30, 56); expect(seen).toEqual(['pointerover']);
    move(5, 5); expect(seen).toEqual(['pointerover', 'pointerout']);
    expect([...shelves[2].querySelectorAll('.sf-lockup')].map(row => row.dataset.rank)).toEqual(['1', '2']);
    // 「查看全部」 opens the catalog with the same tags and order.
    shelves[0].querySelector('.sf-more').click(); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    expect(root.querySelector('.world-catalog-actions select').value).toBe('rating');
    expect([...root.querySelectorAll('.world-catalog .extension-market-card')].map(card => card.dataset.name).sort()).toEqual(['cortico-world-bottle', 'cortico-world-parlor']);
    ctx.router.navigate(['world'], { view: 'market', section: 'categories', category: 'game' }); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    const page = [...root.querySelectorAll('.sf-category-page > .sf-shelf')];
    expect(page.map(box => box.querySelector('.sf-shelf-title').textContent)).toEqual(['一对', '新游戏']);
    expect([...page[1].querySelectorAll('.sf-lockup')].map(row => row.querySelector('.sf-lockup-name').textContent).sort()).toEqual(['漂流瓶', '鲸语茶室']);
  });
  it('filters the catalog by installation state and resets it with clear filters', async () => {
    const { root } = await openWorlds({ hits: { hits: HITS.hits.slice(0, 2) } });
    const segment = label => [...root.querySelectorAll('.world-catalog-installation button')].find(item => item.textContent === label);
    segment('已安装').click(); await flush();
    expect([...root.querySelectorAll('.world-catalog .extension-market-card')].map(card => card.dataset.name)).toEqual([HITS.hits[1].name]);
    segment('未安装').click(); await flush();
    expect([...root.querySelectorAll('.world-catalog .extension-market-card')].map(card => card.dataset.name)).toEqual([HITS.hits[0].name]);
    root.querySelector('.world-market [aria-label="清除筛选"]').click(); await flush();
    expect(root.querySelectorAll('.world-catalog .extension-market-card')).toHaveLength(2);
  });
  it('groups the catalog by function tags and lists the remaining tags under their group', async () => {
    const index = { tags: { game: { label: '游戏' }, im: { label: '即时通讯' }, experimental: { label: '实验性', style: 'notice' } }, categories: CATEGORIES };
    const hits = [{ ...HITS.hits[0], tags: ['im', 'experimental'] }, { ...HITS.hits[1], tags: ['game'] }];
    const { root } = await openWorlds({ hits: { hits, index } });
    const category = id => root.querySelector(`.world-catalog-categories [data-category="${id}"]`);
    // The categories run in one row above the list, each with its icon; the sidebar keeps the other filters.
    expect(category('game').closest('.world-catalog-chipbar')).not.toBe(null);
    // The row sits right above the search field.
    expect(category('game').closest('.world-catalog-chipbar').nextElementSibling.classList.contains('extension-toolbar')).toBe(true);
    expect(root.querySelector('.world-catalog-filters .world-catalog-categories')).toBe(null);
    expect(category('game').querySelector('svg')).not.toBe(null);
    expect(category('game').textContent).toBe('玩游戏');
    // The categories and their names come from the index; one without packages is hidden.
    expect([...root.querySelectorAll('.world-catalog-categories button')].map(button => button.dataset.category)).toEqual(['all', ...CATEGORIES.map(entry => entry.id), 'other']);
    expect(category('web').hidden).toBe(true);
    const sidebarTags = [...root.querySelectorAll('.world-catalog-filters .extension-tagbar .extension-tag')].map(tag => tag.textContent);
    expect(sidebarTags.some(text => text.startsWith('游戏') || text.startsWith('即时通讯'))).toBe(false);
    expect([...root.querySelectorAll('.world-catalog-filters .extension-tagbar-label')].map(label => label.textContent)).toContain('注意事项');
    category('game').click(); await flush();
    expect([...root.querySelectorAll('.world-catalog .extension-market-card')].map(card => card.dataset.name)).toEqual([HITS.hits[1].name]);
    root.querySelector('.world-market [aria-label="清除筛选"]').click(); await flush();
    expect(root.querySelectorAll('.world-catalog .extension-market-card')).toHaveLength(2);
    expect(category('all').getAttribute('aria-pressed')).toBe('true');
  });
  it('takes a category the index adds later, with a plain icon and the catch-all picture, and drops a remembered one the index no longer has', async () => {
    const index = { tags: { study: { label: '学习' } }, categories: [{ id: 'study', label: '学习', hint: '和 Coo 一起学', tags: ['study'] }] };
    const hits = [{ ...HITS.hits[0], tags: ['study'] }, { ...HITS.hits[1], tags: [] }];
    window.sessionStorage.setItem('cortico.extensions.v3:' + window.location.origin, JSON.stringify({ world: { catalogCategory: 'chat' } }));
    const { root, ctx } = await openWorlds({ hits: { hits, index } });
    expect(root.querySelector('.world-catalog-categories [aria-pressed="true"]').dataset.category).toBe('all');
    expect([...root.querySelectorAll('.world-catalog-categories button:not([hidden])')].map(button => button.textContent)).toEqual(['全部', '学习', '其他']);
    ctx.router.navigate(['world'], { view: 'market', section: 'categories' }); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    const card = root.querySelector('.sf-category[data-category="study"]');
    expect(card.querySelector('.sf-category-name').textContent).toBe('学习');
    expect(card.querySelector('.sf-category-hint').textContent).toBe('和 Coo 一起学');
    expect(card.querySelector('.sf-category-art svg')).not.toBe(null);
    expect(card.dataset.tone).toBe('green');
    // An address naming a category the index does not have goes back to the grid.
    ctx.router.navigate(['world'], { view: 'market', section: 'categories', category: 'chat' }); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    expect(ctx.router.route.query.category).toBeUndefined();
    expect(root.querySelector('.sf-category-grid')).not.toBe(null);
  });
  it('filters by platform from 支持平台, the first group, and names the pick above the list', async () => {
    const hits = [{ ...HITS.hits[0], os: ['win32'] }, { ...HITS.hits[1], os: ['!win32'] }];
    const { root } = await openWorlds({ hits: { hits, index: { tags: {} } } });
    const labels = [...root.querySelectorAll('.world-catalog-filters .extension-tagbar-label')].map(label => label.textContent);
    expect(labels[0]).toBe('支持平台');
    const row = name => [...root.querySelectorAll('.world-catalog-filters .extension-tag.is-platform')].find(node => node.textContent.startsWith(name));
    expect(['Windows', 'macOS', 'Linux'].map(name => row(name).querySelector('.extension-tag-count').textContent)).toEqual(['1', '1', '1']);
    row('macOS').click(); await flush();
    expect([...root.querySelectorAll('.world-catalog .extension-market-card')].map(card => card.dataset.name)).toEqual([HITS.hits[1].name]);
    expect(row('macOS').getAttribute('aria-pressed')).toBe('true');
    expect([...root.querySelectorAll('.extension-active-item')].map(node => node.textContent)).toContain('macOS');
    row('macOS').click(); await flush();
    expect(root.querySelectorAll('.world-catalog .extension-market-card')).toHaveLength(2);
  });
  it('shows a sidebar tag without a hint in full on hover only while a word of it is cut', async () => {
    const index = { tags: { lengthy: { label: 'Lengthy caution', style: 'notice' } } };
    const { root } = await openWorlds({ hits: { hits: [{ ...HITS.hits[0], tags: ['lengthy'] }], index } });
    const row = root.querySelector('.world-catalog-filters .extension-tagbar .extension-tag.is-exclusion');
    const shown = () => { row.dispatchEvent(new PointerEvent('pointerover')); return row.title; };
    expect(row.querySelector('.extension-tag-help')).toBeNull();
    expect(shown()).toBe('');
    // The test window has no layout: the first word is made wider than its box.
    const word = row.querySelector('.extension-tag-word');
    Object.defineProperties(word, { scrollWidth: { value: 120 }, clientWidth: { value: 80 } });
    expect(shown()).toBe('Lengthy caution');
  });
  it('keeps each word of a sidebar tag whole, puts the question mark after the last one and restores the name when the row is left', async () => {
    const index = { tags: { experimental: { label: 'Experimental feature', style: 'notice', hint: 'Still changing' } } };
    const { root } = await openWorlds({ hits: { hits: [{ ...HITS.hits[0], tags: ['experimental'] }], index } });
    const row = root.querySelector('.world-catalog-filters .extension-tagbar .extension-tag.is-exclusion');
    const name = row.querySelector('.extension-tag-name');
    expect(name.textContent).toBe('Experimental feature');
    expect([...name.querySelectorAll('.extension-tag-word')].map(word => word.textContent)).toEqual(['Experimental', 'feature']);
    expect(name.querySelector('.extension-tag-tail .extension-tag-word').textContent).toBe('feature');
    expect(name.querySelector('.extension-tag-word + .extension-tag-help')).not.toBeNull();
    expect(row.getAttribute('aria-description')).toBe('Still changing');
    // jsdom has no layout: every box is empty, so nothing is cut and only the structure is checked.
    const hadRect = 'getBoundingClientRect' in Range.prototype;
    if (!hadRect) Range.prototype.getBoundingClientRect = () => new DOMRect();
    try { row.dispatchEvent(new PointerEvent('pointerenter')); } finally { if (!hadRect) delete Range.prototype.getBoundingClientRect; }
    expect(row.classList.contains('is-hinting')).toBe(true);
    expect(name.textContent).toBe('Experimental feature');
    row.dispatchEvent(new PointerEvent('pointerleave'));
    expect(row.classList.contains('is-hinting')).toBe(false);
    expect(name.querySelector('.extension-tag-tail .extension-tag-word').textContent).toBe('feature');
    expect(root.querySelector('.extension-market-card .extension-tag-help')).toBeNull();
    // Clicking redraws the sidebar under the pointer: the new row shows its mark without waiting for a pointerenter.
    const rowAt = () => root.querySelector('.world-catalog-filters .extension-tagbar .extension-tag.is-exclusion');
    const originalPoint = document.elementFromPoint;
    document.elementFromPoint = () => rowAt().querySelector('.extension-tag-word');
    if (!hadRect) Range.prototype.getBoundingClientRect = () => new DOMRect();
    try {
      row.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 5, clientY: 5 }));
      row.click(); await flush();
      expect(rowAt()).not.toBe(row);
      expect(rowAt().classList.contains('is-excluded')).toBe(true);
      expect(rowAt().classList.contains('is-hinting')).toBe(true);
      rowAt().click(); await flush();
    } finally {
      if (originalPoint) document.elementFromPoint = originalPoint; else delete document.elementFromPoint;
      if (!hadRect) delete Range.prototype.getBoundingClientRect;
    }
  });
  it.each(['world', 'provider'])('keeps %s market nodes, focus and scrolling when the install source changes', async kind => {
    const { root, ctx } = await openWorlds();
    if (kind === 'provider') await switchTo(ctx, kind);
    const fold = root.querySelector('.world-manual'); fold.open = true; fold.dispatchEvent(new Event('toggle'));
    const scroll = root.querySelector('.world-catalog-scroll'); scroll.scrollTop = 60;
    const firstCard = root.querySelector('.extension-market-card');
    const input = fold.querySelector('input');
    for (const [label, field, placeholder] of [['从本机目录安装', '扩展项目目录', ''], ['从 npm 安装', '包名与版本', `@scope/cortico-${kind}-demo@1.2.3`]]) {
      input.value = 'old input'; input.dispatchEvent(new Event('input'));
      const choice = button(fold, label); choice.focus(); choice.click(); await flush();
      expect(document.activeElement).toBe(choice);
      expect(root.querySelector('.world-manual')).toBe(fold);
      expect(fold.open).toBe(true);
      expect(root.querySelector('.extension-market-card')).toBe(firstCard);
      expect(scroll.scrollTop).toBe(60);
      expect(fold.querySelector('input')).toBe(input);
      expect(input.getAttribute('aria-label')).toBe(field);
      expect(input.placeholder).toBe(placeholder);
      expect(input.value).toBe('');
      expect(fold.querySelector('.extension-manual-folder').disabled).toBe(label === '从 npm 安装');
      expect(fold.querySelectorAll('.extension-install-help>[aria-hidden=false]')).toHaveLength(1);
    }
  });
  it('shows a restart in progress as a spinner beside the button without a status line', async () => {
    const list = { extensions: [{ name: 'late', kind: 'world', state: 'pending-restart' }] };
    const { root } = await openWorlds({ list });
    root.querySelector('.world-restart-footer .extension-restart').click(); await flush();
    answer(true); await flush(100);
    expect(root.querySelector('.world-restart-footer').classList.contains('is-restarting')).toBe(true);
    expect(root.querySelector('.world-restart-footer .extension-restart').disabled).toBe(true);
    expect(root.querySelector('.world-list-feedback').textContent).toBe('');
  });
  it('orders row controls from the sidebar switch to power and opens configuration on a row click', async () => {
    const { root, ctx } = await openWorlds({}, { worlds: true, extensions: true, worldActivation: true, worldVisibility: true, restart: true, supervised: true });
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    const row = [...root.querySelectorAll('.world-blade')].find(item => item.dataset.key === 'alpha-mod');
    expect([...row.querySelectorAll('.world-blade-actions button')].map(item => item.dataset.slot)).toEqual(['sidebar', 'remove', 'visibility', 'power']);
    expect([...row.querySelectorAll('.world-blade-identity h3 button')].map(item => item.className)).toEqual(['world-name']);
    // Rows with fewer controls pack them to the right, with no gap at the end.
    const slots = (item) => [...item.querySelectorAll('.world-blade-actions button')].map(button => button.style.getPropertyValue('--slot'));
    expect(slots(row)).toEqual(['1', '2', '3', '4']);
    const failed = [...root.querySelectorAll('.world-blade')].find(item => item.dataset.key === 'beta-mod');
    expect(slots(failed).at(-1)).toBe('4');
    row.querySelector('.world-blade-identity code').click(); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    expect(decodeURIComponent(window.location.hash)).toBe('#/provider/world:alpha');
  });
  it('filters My World by name and state, and keeps a named, collapsed group across reloads', async () => {
    const { root, ctx } = await openWorlds();
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    const visible = () => [...root.querySelectorAll('.world-ready-list .world-library-entry:not(.is-filtered-out)')].map(entry => entry.dataset.key);
    const search = root.querySelector('.world-library-tools input[type=search]');
    search.value = '甲'; search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(visible()).toEqual(['alpha-mod']);
    expect(root.querySelector('.world-library-entry').classList.contains('is-movable')).toBe(false);
    expect(root.querySelector('.world-no-matches').hidden).toBe(true);
    search.value = '不存在的名字'; search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(visible()).toEqual([]);
    expect(root.querySelector('.world-no-matches').hidden).toBe(false);
    search.value = ''; search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(root.querySelector('.world-ready-list .world-library-entry').classList.contains('is-movable')).toBe(true);
    button(root.querySelector('.world-library-tools'), '新建分组').click(); await flush();
    const rename = root.querySelector('.world-group-rename');
    rename.value = '聊天'; rename.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    root.querySelector('.world-group-toggle').click(); await flush();
    const saved = lastLayout();
    expect(Object.values(saved.groups)).toEqual([expect.objectContaining({ name: '聊天', collapsed: true, items: [] })]);
    expect(saved.top[0]).toMatch(/^group:/);
  });
  it('ends a drag the window or the page walks away from, so the pointer shows again', async () => {
    const { root, ctx, lifecycle } = await openWorlds();
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    const pointer = (type, target, y) => { const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: 10, clientY: y }); Object.defineProperty(event, 'pointerId', { value: 1 }); target.dispatchEvent(event); };
    const lift = () => { pointer('pointerdown', root.querySelector('.world-ready-list .world-library-entry .world-blade'), 10); pointer('pointermove', window, 400); };
    const hidden = () => document.documentElement.classList.contains('is-list-dragging');
    lift(); expect(hidden()).toBe(true);
    window.dispatchEvent(new Event('blur'));
    expect(hidden()).toBe(false);
    expect(root.querySelector('.world-drag-copy')).toBeNull();
    lift(); expect(hidden()).toBe(true);
    lives.splice(lives.indexOf(lifecycle), 1); lifecycle.dispose();
    expect(hidden()).toBe(false);
  });
  it('drags a row with the pointer: a lifted copy, no cursor, and the click after the drop opens nothing', async () => {
    const { root, ctx } = await openWorlds();
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    const order = () => [...root.querySelectorAll('.world-ready-list .world-library-entry')].map(entry => entry.dataset.key);
    const [first, ...rest] = order();
    expect(rest.length).toBeGreaterThan(0);
    const pointer = (type, target, y) => { const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: 10, clientY: y }); Object.defineProperty(event, 'pointerId', { value: 1 }); target.dispatchEvent(event); };
    const row = root.querySelector(`.world-ready-list .world-library-entry[data-key="${first}"] .world-blade-state, .world-ready-list .world-library-entry[data-key="${first}"] .world-blade`);
    const hash = window.location.hash;
    pointer('pointerdown', row, 10);
    pointer('pointermove', window, 12);
    expect(root.querySelector('.world-drag-copy')).toBeNull();
    pointer('pointermove', window, 400);
    expect(root.querySelector('.world-drag-copy')).not.toBeNull();
    expect(document.documentElement.classList.contains('is-list-dragging')).toBe(true);
    expect(root.querySelector(`.world-library-entry[data-key="${first}"]`).classList.contains('is-dragging')).toBe(true);
    pointer('pointerup', window, 400);
    // The drop re-renders the rows; the click lands on the live one.
    root.querySelector(`.world-ready-list .world-library-entry[data-key="${first}"] .world-blade`).click(); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    expect(window.location.hash).toBe(hash);
    expect(root.querySelector('.world-drag-copy')).toBeNull();
    expect(document.documentElement.classList.contains('is-list-dragging')).toBe(false);
    // jsdom lays nothing out, so the drop lands after the last row.
    expect(order()).toEqual([...rest, first]);
  });
  it("moves a row by its avatar like the rest of the card, without opening the info or dragging the picture out", async () => {
    const { root, ctx } = await openWorlds();
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    const order = () => [...root.querySelectorAll('.world-ready-list .world-library-entry')].map(entry => entry.dataset.key);
    const [first, ...rest] = order();
    const pointer = (type, target, y) => { const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: 10, clientY: y }); Object.defineProperty(event, 'pointerId', { value: 1 }); target.dispatchEvent(event); };
    const avatar = root.querySelector(`.world-ready-list .world-library-entry[data-key="${first}"] .world-library-item`);
    for (const img of root.querySelectorAll('.world-avatar img')) expect(img.draggable).toBe(false);
    pointer('pointerdown', avatar.querySelector('.world-avatar'), 10);
    pointer('pointermove', window, 400);
    expect(root.querySelector(`.world-library-entry[data-key="${first}"]`).classList.contains('is-dragging')).toBe(true);
    pointer('pointerup', window, 400);
    avatar.click(); await flush();
    expect(document.querySelector('.extension-detail')).toBeNull();
    expect(order()).toEqual([...rest, first]);
  });
  describe('a World on another device', () => {
    const LINKED = { worlds: true, extensions: true, worldActivation: true, worldVisibility: true, link: true, restart: true, supervised: true };
    const linked = (over = {}) => ({ id: 'handset', package: { name: 'cortico-world-handset', version: '0.4.0', displayName: '手机', description: '让 Coo 用这部手机' }, connected: true, hub: { id: 'h1', app: 'Fixture app', device: '客厅的平板' }, ...over });
    const HANDSET = { id: 'handset', label: '手机', status: 'active', visible: true };
    const rowOf = root => root.querySelector('.world-blade[data-world="handset"]');
    const go = async (ctx, query) => { ctx.router.navigate(['world'], query); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush(); };

    it('names the device, keeps the switches of a World added here, and leaves the uninstall to the device', async () => {
      const { root, ctx } = await openWorlds({ list: { extensions: [] }, worlds: [HANDSET], linked: [linked()] }, LINKED);
      await go(ctx);
      const row = rowOf(root);
      expect(row.querySelector('.world-place').textContent).toBe(worldStrings.onDevice('客厅的平板'));
      expect(root.querySelector('.world-library-item img').getAttribute('src')).toBe('/api/link/worlds/handset/icon?v=0.4.0');
      for (const slot of ['visibility', 'power']) expect(row.querySelector(`[data-slot="${slot}"]`).hasAttribute('aria-disabled')).toBe(false);
      const remove = row.querySelector('.iobtn-remove');
      expect(remove.getAttribute('aria-disabled')).toBe('true');
      expect(remove.title).toBe(worldStrings.uninstallOnDevice('客厅的平板'));
      remove.click(); await flush();
      expect(document.querySelector('.confirm-card')).toBeNull();
    });

    it('with a Core on another machine, a World this app installed here is managed here, and one over there says where it is', async () => {
      const pack = (name, id, place) => ({ name, spec: '^1.0.0', version: '1.0.0', installedVersion: '1.0.0', kind: 'world', webUiClient: false, loaded: true, state: 'loaded', worldId: id, label: id, place });
      const { root, ctx } = await openWorlds({
        list: { extensions: [pack('cortico-world-handset', 'handset', 'hub'), pack('cortico-world-far', 'far', 'core')] },
        worlds: [{ ...HANDSET, status: 'inactive' }, { id: 'far', label: 'far', status: 'inactive', visible: true }], linked: [linked()],
      }, LINKED);
      await go(ctx);
      expect(rowOf(root).querySelector('.world-place')).toBeNull();
      expect(rowOf(root).querySelector('.iobtn-remove').getAttribute('aria-disabled')).not.toBe('true');
      expect(root.querySelector('.world-blade[data-world="far"] .world-place').textContent).toBe(worldStrings.onCoreMachine);
    });

    it('treats the desktop pet, which the app runs beside Core, as part of the app', async () => {
      const pet = { id: 'desktop-pet', package: { name: 'cortico-world-coopanion', version: '1.0.0' }, connected: false, hub: { id: 'local', app: '', device: '' } };
      const { root, ctx } = await openWorlds({ list: { extensions: [] }, worlds: [{ id: 'desktop-pet', label: '桌宠', status: 'active', visible: true }], linked: [pet] }, LINKED);
      await go(ctx);
      const row = root.querySelector('.world-blade[data-world="desktop-pet"]');
      expect(row.querySelector('.world-place')).toBeNull();
      for (const slot of ['remove', 'visibility', 'power']) expect(row.querySelector(`[data-slot="${slot}"]`).getAttribute('aria-disabled')).toBe('true');
    });

    it('takes the World of an unconnected device off after asking, and says why when that fails', async () => {
      const worlds = [{ ...HANDSET, status: 'inactive' }];
      const over = { list: { extensions: [] }, worlds, linked: [linked({ connected: false })], takeOffStatus: 500, onTakeOff: () => { worlds.length = 0; over.linked = []; } };
      const { root, ctx } = await openWorlds(over, LINKED);
      await go(ctx);
      const place = rowOf(root).querySelector('.world-place');
      expect(place.textContent).toContain(worldStrings.deviceOffline);
      expect(place.title).toBe(worldStrings.offlineNote('客厅的平板'));
      const takeOff = async () => {
        rowOf(root).querySelector('.iobtn-remove').click(); await flush();
        expect(document.querySelector('.confirm-card').textContent).toContain(worldStrings.takeOffBody('客厅的平板'));
        answer(true); await flush(100);
      };
      await takeOff();
      expect(document.querySelector('.extension-problem').textContent).toContain('磁盘已满');
      expect(rowOf(root)).not.toBeNull();
      over.takeOffStatus = 200;
      await takeOff();
      expect(calls.filter(call => call.url.startsWith('/api/link/worlds/')).map(call => call.url)).toEqual(['/api/link/worlds/handset/remove', '/api/link/worlds/handset/remove']);
      expect(rowOf(root)).toBeNull();
    });

    it('lists the World and its rail page once a device connects while the page is open', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      try {
        const over = { list: { extensions: [] }, worlds: [], linked: [] };
        stub(over);
        window.history.replaceState(null, '', '#/world');
        const context = mkCtx(LINKED); lives.push(context.lifecycle);
        const refreshNav = vi.fn(async () => {});
        mountWorlds({ ...context.ctx, refreshNav }); await flush();
        expect(rowOf(context.root)).toBeNull();
        expect(refreshNav).not.toHaveBeenCalled();
        over.worlds = [HANDSET]; over.linked = [linked()];
        await vi.advanceTimersByTimeAsync(3000); await flush(60);
        expect(rowOf(context.root).querySelector('.world-place')).not.toBeNull();
        expect(refreshNav).toHaveBeenCalled();
      } finally { vi.useRealTimers(); }
    });

    it('marks the package on its card, in the storefront and in its details, with nothing to install here', async () => {
      const hit = { ...HITS.hits[0], name: 'cortico-world-handset', displayName: '手机', rating: { up: 5, down: 0, comments: 0 } };
      const detail = { ...DETAIL, name: hit.name, problems: ['这个版本装不上'] };
      const { root, ctx } = await openWorlds({ list: { extensions: [] }, worlds: [HANDSET], linked: [linked()], hits: { hits: [hit], index: { tags: {}, categories: CATEGORIES } }, detail }, LINKED);
      const where = extensionStrings.onDevice('客厅的平板');
      const card = root.querySelector('.extension-market-card');
      expect(card.classList.contains('is-installed')).toBe(true);
      expect(card.querySelector('.extension-device')).toBeNull();
      expect(card.querySelector('.extension-get').getAttribute('aria-label')).toBe(where);
      await go(ctx, { view: 'market', section: 'charts' });
      const ranked = root.querySelector('.sf-rank-card');
      expect(ranked.querySelector('.sf-rank-desc').textContent).toBe(hit.description);
      expect(ranked.querySelector('.extension-get').getAttribute('aria-label')).toBe(where);
      ranked.querySelector('.sf-rank-open').click(); await flush(60);
      const box = document.querySelector('.extension-detail');
      expect(box.querySelector('.extension-get').getAttribute('aria-label')).toBe(where);
      expect(box.querySelector('.extension-get').getAttribute('aria-description')).toBe(extensionStrings.onDeviceNote);
      expect(box.querySelector('.extension-detail-sub').textContent).toBe('cortico-world-handset@0.4.0');
      expect(box.querySelectorAll('.extension-history > div').length).toBe(2);
      expect(box.querySelector('.extension-version-action')).toBeNull();
      expect(box.querySelector('.extension-cta-problem')).toBeNull();
      // the mark leads to the World's row, as an installed package's does
      card.querySelector('.extension-get').click(); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
      expect(ctx.router.route.query.view).toBeUndefined();
      expect(document.activeElement).toBe(rowOf(root));
      expect(calls.some(call => call.url === '/api/extensions/install')).toBe(false);
    });

    it('shows what the device says of a package that is not published', async () => {
      const { root, ctx } = await openWorlds({ list: { extensions: [] }, worlds: [HANDSET], linked: [linked()], detailStatus: 404 }, LINKED);
      await go(ctx);
      rowOf(root).querySelector('button.world-name').click(); await flush(60);
      const box = document.querySelector('.extension-detail');
      expect(box.querySelector('.extension-detail-name').textContent).toBe('手机');
      expect(box.querySelector('.extension-intro').textContent).toBe('让 Coo 用这部手机');
      expect(box.textContent).not.toContain('npm 没有这个包');
    });
  });
  it('keeps a built-in World on and visible: its hide and power controls are greyed', async () => {
    const worlds = [{ id: 'core', label: 'Core', status: 'active', visible: true }];
    const { root, ctx } = await openWorlds({ worlds }, { worlds: true, extensions: true, worldActivation: true, worldVisibility: true, restart: true, supervised: true });
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    const row = [...root.querySelectorAll('.world-blade')].find(item => item.dataset.key === 'world:core');
    for (const slot of ['visibility', 'power']) expect(row.querySelector(`[data-slot="${slot}"]`).getAttribute('aria-disabled')).toBe('true');
    row.querySelector('[data-slot="power"]').click(); await flush();
    expect(document.querySelector('.modal')).toBeNull();
    expect(calls.some(call => call.url === '/api/worlds/activation')).toBe(false);
  });
  it('hands the layout this window kept to a deployment that has none, and leaves the old record', async () => {
    const legacy = JSON.stringify({ top: ['group:g', 'world:builtin'], groups: { g: { id: 'g', name: 'G', collapsed: true, items: ['alpha-mod'] } } });
    window.localStorage.setItem('coopanion.world-groups.v1', legacy);
    try {
      await openWorlds();
      expect(lastLayout().groups).toEqual(JSON.parse(legacy).groups);
      expect(lastLayout().top.slice(-2)).toEqual(['group:g', 'world:builtin']);
      expect(window.localStorage.getItem('coopanion.world-groups.v1')).toBe(legacy);
    } finally { window.localStorage.removeItem('coopanion.world-groups.v1'); }
  });
  it("uses the deployment's layout over the one this window kept", async () => {
    window.localStorage.setItem('coopanion.world-groups.v1', JSON.stringify({ top: ['group:old'], groups: { old: { name: 'Old', items: [] } } }));
    try {
      await openWorlds({ layoutStored: { top: ['group:new'], groups: { new: { id: 'new', name: 'New', collapsed: false, items: ['alpha-mod'] } } } });
      expect(Object.keys(lastLayout().groups)).toEqual(['new']);
    } finally { window.localStorage.removeItem('coopanion.world-groups.v1'); }
  });
  it('never saves over a layout file that could not be read, and says changes are not kept', async () => {
    const { root, ctx } = await openWorlds({ layoutReadError: 'Unexpected token' });
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    button(root.querySelector('.world-library-tools'), '新建分组').click(); await flush();
    expect(lastLayout()).toBeUndefined();
    expect(root.querySelector('.world-list-feedback').textContent).toContain('Unexpected token');
    expect(document.querySelector('.toast')).toBeNull();
  });
  it('reports a save the deployment refused', async () => {
    await openWorlds({ layoutSaveStatus: 500, layoutStored: { top: [], groups: {} } });
    expect(lastLayout()).toBeDefined();
    await vi.waitFor(() => expect(document.querySelector('.toast.bad')?.textContent).toContain('磁盘已满'));
  });
  it('takes back only the new name when renaming a group fails, and still saves what was changed meanwhile', async () => {
    const over = { layoutStored: { version: 1, top: ['group:g'], groups: { g: { id: 'g', name: '旧名', collapsed: false, items: ['alpha-mod'] } } } };
    const { root, ctx } = await openWorlds(over);
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush(100);
    const sent = () => calls.filter(call => call.url === '/api/worlds/layout' && call.method === 'POST');
    const before = sent().length;
    root.querySelector(`.world-group-action[aria-label="${worldStrings.renameGroup}"]`).click();
    const input = root.querySelector('.world-group-rename');
    over.layoutSaveStatus = 500;
    input.value = '新名'; input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    root.querySelector('.world-group-toggle').click();
    expect(sent()).toHaveLength(before + 1);
    over.layoutSaveStatus = 200; // read as the first reply is made: see `stub`
    await flush(100);
    expect(lastLayout().groups.g).toMatchObject({ name: '旧名', collapsed: true });
    expect(root.querySelector('.world-group-name').textContent).toBe('旧名');
  });
  it('importing groups ends the notice that the stored ones could not be read', async () => {
    const { root, ctx } = await openWorlds({ layoutReadError: 'Unexpected token' });
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    let picker; const pick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function () { picker = this; });
    root.querySelector('.world-group-menu-button').click(); button(document.querySelector('.world-group-menu'), '导入分组').click(); pick.mockRestore();
    const imported = { version: 1, top: ['group:chat'], groups: { chat: { id: 'chat', name: '聊天', collapsed: false, items: ['alpha-mod'] } } };
    Object.defineProperty(picker, 'files', { configurable: true, value: [new File([JSON.stringify(imported)], 'world-layout.json')] });
    picker.dispatchEvent(new Event('change')); await vi.waitFor(() => expect(document.querySelector('.modal')).not.toBeNull()); answer(true);
    await vi.waitFor(() => expect(root.querySelector('.world-group-name')?.textContent).toBe('聊天'));
    expect(root.querySelector('.world-list-feedback').textContent).toBe('');
  });
  it('still sends a change made just before the page is left', async () => {
    const { root, ctx, lifecycle } = await openWorlds();
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    button(root.querySelector('.world-library-tools'), '新建分组').click();
    lives.splice(lives.indexOf(lifecycle), 1); lifecycle.dispose(); await flush();
    expect(Object.values(lastLayout().groups)).toHaveLength(1);
  });
  /** Opens the ⋯ menu beside 新建分组 and picks `label`. */
  const pickGroupAction = (root, label) => {
    root.querySelector('.world-group-menu-button').click();
    button(document.querySelector('.world-group-menu'), label).click();
  };
  it('exports the groups and order with the installed extensions only', async () => {
    const stored = { top: ['group:g', 'world:builtin'], groups: { g: { id: 'g', name: 'G', collapsed: true, items: ['alpha-mod', 'gone-mod'] } } };
    const { root } = await openWorlds({ layoutStored: stored });
    let blob, name;
    vi.stubGlobal('URL', Object.assign(Object.create(URL), { createObjectURL: (b) => { blob = b; return 'blob:layout'; }, revokeObjectURL: () => {} }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { name = this.download; });
    try {
      pickGroupAction(root, '导出分组');
      expect(name).toBe('world-layout.json');
      const file = JSON.parse(await blob.text());
      expect(file).toMatchObject({ version: 1, groups: { g: { ...stored.groups.g, items: ['alpha-mod'] } } });
      expect(file.top.slice(-2)).toEqual(stored.top);
      expect(document.querySelector('.world-group-menu').hidden).toBe(true);
      // The helper revokes the URL on the next turn, while the stub is still in place.
      await new Promise(resolve => setTimeout(resolve, 0));
    } finally { click.mockRestore(); }
  });
  it('imports a file once confirmed, keeps extensions not installed here, and counts them', async () => {
    const { root } = await openWorlds();
    let picker;
    const pick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function () { picker = this; });
    try { pickGroupAction(root, '导入分组'); } finally { pick.mockRestore(); }
    const imported = { version: 1, top: ['group:chat'], groups: { chat: { id: 'chat', name: '聊天', collapsed: false, items: ['other-mod', 'alpha-mod'] } } };
    Object.defineProperty(picker, 'files', { configurable: true, value: [new File([JSON.stringify(imported)], 'world-layout.json')] });
    picker.dispatchEvent(new Event('change')); await flush();
    answer(true); await flush();
    expect(lastLayout().groups.chat.items).toEqual(['other-mod', 'alpha-mod']);
    expect([...root.querySelectorAll('.world-group-name')].map(node => node.textContent)).toEqual(['聊天']);
    expect(document.querySelector('.toast').textContent).toContain('1 个扩展');
  });
  it('leaves the layout alone when the file is not JSON or the import is cancelled', async () => {
    const { root } = await openWorlds();
    const before = calls.length;
    let picker;
    const pick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function () { picker = this; });
    try { pickGroupAction(root, '导入分组'); } finally { pick.mockRestore(); }
    const choose = async (text) => { Object.defineProperty(picker, 'files', { configurable: true, value: [new File([text], 'x.json')] }); picker.dispatchEvent(new Event('change')); await flush(); };
    await choose('{ not json');
    expect(document.querySelector('.toast.bad').textContent).toContain('不是有效的 JSON');
    await choose(JSON.stringify({ top: [], groups: {} }));
    answer(false); await flush();
    expect(calls.slice(before).some(call => call.url === '/api/worlds/layout' && call.method === 'POST')).toBe(false);
  });
  it('sends nothing when the page opens with no record anywhere, or on the layout the deployment already holds', async () => {
    await openWorlds();
    expect(lastLayout()).toBeUndefined();
    lives.splice(0).forEach(life => life.dispose());
    await openWorlds({ layoutStored: { top: [], groups: {} } });
    const stored = lastLayout();
    lives.splice(0).forEach(life => life.dispose()); calls.length = 0;
    await openWorlds({ layoutStored: stored });
    expect(lastLayout()).toBeUndefined();
  });
  it('recounts a group after one of its rows moves out', async () => {
    stub({ layoutStored: { top: ['group:g', 'world:builtin'], groups: { g: { id: 'g', name: 'G', collapsed: false, items: ['alpha-mod', 'delta-mod'] } } } }); window.history.replaceState(null, '', '#/world');
    const context = mkCtx({ worlds: true, extensions: true, worldActivation: true, restart: true, supervised: true }); lives.push(context.lifecycle);
    mountWorlds(context.ctx); await flush();
    const root = context.root;
    expect(root.querySelector('.world-group-count').textContent).toBe(String(root.querySelectorAll('.world-group-list .world-library-entry').length));
  });
  it('records the World page order for the sidebar, groups opened up in place', async () => {
    window.localStorage.removeItem('coopanion.world-nav-order.v1');
    stub({ layoutStored: { top: ['group:g', 'world:builtin'], groups: { g: { id: 'g', name: 'G', collapsed: true, items: ['alpha-mod', 'delta-mod'] } } } }); window.history.replaceState(null, '', '#/world');
    const context = mkCtx({ worlds: true, extensions: true, worldActivation: true, restart: true, supervised: true }); lives.push(context.lifecycle);
    mountWorlds(context.ctx); await flush();
    const shown = [...context.root.querySelectorAll('.world-library-list .world-blade[data-world]')].map(row => `world:${row.dataset.world}`);
    expect(shown.length).toBeGreaterThan(1);
    expect(JSON.parse(window.localStorage.getItem('coopanion.world-nav-order.v1'))).toEqual(shown);
    window.localStorage.removeItem('coopanion.world-nav-order.v1');
  });
  it('hides an active World from the sidebar and remembers it', async () => {
    window.localStorage.removeItem('coopanion.world-nav-hidden.v1');
    const { root, ctx } = await openWorlds({}, { worlds: true, extensions: true, worldActivation: true, worldVisibility: true, restart: true, supervised: true });
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    let fired = 0; window.addEventListener('coopanion:world-nav-hidden', () => fired++, { once: true });
    root.querySelector('.world-blade[data-world="alpha"] [data-slot="sidebar"]').click(); await flush();
    expect(JSON.parse(window.localStorage.getItem('coopanion.world-nav-hidden.v1'))).toEqual(['world:alpha']);
    expect(fired).toBe(1);
    expect(root.querySelector('.world-blade[data-world="alpha"] [data-slot="sidebar"]').getAttribute('aria-label')).toBe('左栏显示');
    window.localStorage.removeItem('coopanion.world-nav-hidden.v1');
  });
  it('shows a failed switch beside its control instead of a status line', async () => {
    const { root, ctx } = await openWorlds({ worlds: [{ id: 'alpha', label: '甲扩展', status: 'inactive' }] }, { worlds: true, extensions: true, worldActivation: true, restart: true, supervised: true });
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    vi.stubGlobal('fetch', (url, init) => Promise.resolve(String(url) === '/api/worlds/activation' ? new Response(JSON.stringify({ error: 'World 启动失败' }), { status: 500, headers: { 'Content-Type': 'application/json' } }) : new Response(JSON.stringify(String(url) === '/api/worlds' ? { worlds: [{ id: 'alpha', label: '甲扩展', status: 'inactive' }] } : { extensions: LIST.extensions, dir: '' }), { status: 200, headers: { 'Content-Type': 'application/json' } })));
    root.querySelector('.world-blade[data-world="alpha"] [data-slot="power"]').click(); await flush(100);
    const problem = [...document.querySelectorAll('.extension-problem')].find(el => !el.classList.contains('hidden'));
    expect(problem.textContent).toContain('World 启动失败');
    expect(root.querySelector('.world-list-feedback').textContent).toBe('');
  });
  it('keeps a load failure to its state and opens the reason in the error popover', async () => {
    const { root, ctx } = await openWorlds();
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    const row = [...root.querySelectorAll('.world-blade')].find(item => item.dataset.key === 'beta-mod');
    expect(row.querySelector('.world-blade-note')).toBeNull();
    row.querySelector('.world-state-problem').click();
    const problem = [...document.querySelectorAll('.extension-problem')].find(el => !el.classList.contains('hidden'));
    expect(problem.textContent).toContain('默认导出不是 WorldDefinition');
  });
  it("opens extension info from a World's name", async () => {
    const { root, ctx } = await openWorlds();
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    [...root.querySelectorAll('.world-blade')].find(item => item.dataset.key === 'alpha-mod').querySelector('button.world-name').click(); await flush();
    expect(document.querySelector('.extension-detail')).not.toBeNull();
  });
  it("opens extension info from a World's avatar; one with no package shows its row", async () => {
    const { root, ctx } = await openWorlds();
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    const avatar = key => [...root.querySelectorAll('.world-library-item')].find(item => item.dataset.key === key);
    avatar('world:builtin').click(); await flush();
    expect(document.querySelector('.extension-detail')).toBeNull();
    expect(avatar('world:builtin').getAttribute('aria-current')).toBe('true');
    avatar('alpha-mod').click(); await flush();
    expect(document.querySelector('.extension-detail')).not.toBeNull();
  });
  it('greys out an unavailable uninstall and names the reason', async () => {
    const { root, ctx } = await openWorlds();
    ctx.router.navigate(['world']); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush();
    const remove = [...root.querySelectorAll('.world-blade')].find(item => item.dataset.key === 'world:builtin').querySelector('.iobtn-remove');
    expect(remove.getAttribute('aria-disabled')).toBe('true');
    expect(remove.title).toBe(extensionStrings.builtinNote);
    remove.click(); await flush();
    expect(document.querySelector('.modal')).toBeNull();
  });
  it('excludes caution tags for good, lists them above the cards and lets them back from there', async () => {
    const key = 'cortico.extensions.exclusions.v1:' + location.origin;
    localStorage.removeItem(key);
    try {
      const index = { tags: { unsafe: { label: '不安全', style: 'warning' }, game: { label: '游戏' } } };
      const hits = [{ ...HITS.hits[0], tags: ['unsafe', 'game'] }, { ...HITS.hits[1], tags: ['game'] }];
      const cards = root => [...root.querySelectorAll('.world-catalog .extension-market-card')].map(card => card.dataset.name);
      const first = await openWorlds({ hits: { hits, index } });
      first.root.querySelector('.world-market [aria-label="隐藏带警示标签的扩展"]').click(); await flush();
      expect(cards(first.root)).toEqual([HITS.hits[1].name]);
      // A new session still excludes it, and the sidebar keeps its row so it can be let back.
      window.sessionStorage.clear();
      const { root } = await openWorlds({ hits: { hits, index } });
      expect(cards(root)).toEqual([HITS.hits[1].name]);
      expect([...root.querySelectorAll('.world-catalog-filters .extension-tag.is-excluded')].map(tag => tag.textContent)).toEqual(['不安全1']);
      expect(root.querySelector('.extension-active-row .extension-active-note').textContent).toBe('隐藏了 1 个');
      root.querySelector('.extension-active-item.is-excluded').click(); await flush();
      expect(cards(root)).toHaveLength(2);
      expect(root.querySelector('.extension-active-filters').hidden).toBe(true);
    } finally { localStorage.removeItem(key); }
  });
  it('adds a tag clicked on a card to the selection, within the current category', async () => {
    const index = { tags: { game: { label: '游戏' } } };
    const { root } = await openWorlds({ hits: { hits: [{ ...HITS.hits[0], tags: ['game'] }, HITS.hits[1]], index } });
    root.querySelector('.world-catalog .extension-market-card .extension-tag').click(); await flush();
    expect(root.querySelector('.world-catalog-categories [data-category="all"]').getAttribute('aria-pressed')).toBe('true');
    expect([...root.querySelectorAll('.extension-active-row .extension-active-item')].map(item => item.textContent)).toEqual(['游戏']);
    expect(root.querySelectorAll('.world-catalog .extension-market-card')).toHaveLength(1);
  });
  it('shows a filtered empty state when caution tags hide every package, and restores the cards when cleared', async () => {
    const key = 'cortico.extensions.exclusions.v1:' + location.origin;
    localStorage.removeItem(key);
    try {
      const index = { tags: { unsafe: { label: '不安全', style: 'warning' } } };
      const { root } = await openWorlds({ hits: { hits: [{ ...HITS.hits[0], tags: ['unsafe'] }], index } });
      root.querySelector('.world-market [aria-label="隐藏带警示标签的扩展"]').click(); await flush();
      expect(marketCards(root).querySelector('.extension-empty-coo')).not.toBeNull();
      expect(marketCards(root).textContent).not.toContain(extensionStrings.noPackages);
      root.querySelector('.extension-active-item.is-excluded').click(); await flush();
      expect(marketCards(root).querySelector('.extension-market-card').dataset.name).toBe(HITS.hits[0].name);
    } finally { localStorage.removeItem(key); }
  });
  it('keeps runtime controls available when the catalog capability is absent', async () => {
    const { root } = await openWorlds({}, { worlds: true, worldActivation: true });
    expect(root.querySelector('.world-workspace').dataset.view).toBe('mine');
    expect(root.querySelectorAll('.pagetab')).toHaveLength(1);
    expect(root.querySelector('.world-blade').classList.contains('is-configurable')).toBe(true);
    root.querySelector('[aria-label="启用 World"]').click(); await flush();
    expect(calls.find(call => call.url === '/api/worlds/activation').body).toEqual({ id: 'builtin', enabled: true });
    expect(calls.some(call => call.url.startsWith('/api/extensions'))).toBe(false);
  });
});


describe('extension feedback ownership', () => {
  const response = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  it('keeps installation success and the list read failure reason until refresh recovers', async () => {
    const state = { onInstall: () => { state.listStatus = 503; } }; stub(state);
    const { root } = mount(); await flush();
    cardOf(root, 'found-mod').querySelector('.extension-get').click(); await flush(100);
    const feedback = root.querySelector('.world-catalog > .extension-list-feedback');
    expect(feedback.textContent).toContain(extensionStrings.completed(extensionStrings.installedAction, 'found-mod'));
    expect(feedback.textContent).toContain(extensionStrings.listLoadFailed('Unavailable'));
    expect(cardOf(root, 'found-mod')).not.toBeNull();
    state.listStatus = 200; feedback.querySelector('button').click(); await flush(100);
    expect(feedback.textContent).toBe('');
  });
  it('returns a late detail install failure to its market card after the detail page closes', async () => {
    stub(); const original = globalThis.fetch; let fail;
    vi.stubGlobal('fetch', (url, init) => String(url) === '/api/extensions/install'
      ? new Promise(resolve => { fail = () => resolve(response({ error: 'download interrupted' }, 503)); })
      : original(url, init));
    const { root } = mount(); await flush();
    cardOf(root, 'found-mod').click(); await flush();
    document.querySelector('.extension-detail .extension-get').click(); await flush();
    root.querySelector('.world-detail-page .sf-reader-back').click();
    fail(); await flush(100);
    expect(root.querySelector('.world-detail-page').hidden).toBe(true);
    expect(document.querySelector('.extension-problem:not(.hidden)')?.textContent).toContain('download interrupted');
    expect(cardOf(root, 'found-mod').querySelector('.extension-get').disabled).toBe(false);
    expect(root.querySelector('.world-list-feedback').textContent).toBe('');
  });
  it('keeps the listed cards and paging when a search refresh fails, and retries the search above them', async () => {
    stub(); const original = globalThis.fetch; let broken = false;
    vi.stubGlobal('fetch', (url, init) => broken && String(url).startsWith('/api/extensions/search')
      ? Promise.resolve(response({ error: 'catalog unavailable' }, 503)) : original(url, init));
    const { root } = mount(); await flush();
    const size = root.querySelector('.extension-size select'); size.value = '10'; size.dispatchEvent(new Event('change'));
    button(root.querySelector('.extension-pager'), COMMON.nextPage).click();
    const listed = () => [...marketCards(root).querySelectorAll('.extension-market-card')].map(card => card.dataset.name);
    const before = listed();
    broken = true; root.querySelector('[aria-label="刷新"]').click(); await flush(100);
    const problem = () => root.querySelector('.world-catalog > .extension-list-feedback .extension-list-problem');
    expect(problem().textContent).toContain('catalog unavailable');
    expect(listed()).toEqual(before);
    expect(marketCards(root).querySelector('.extension-empty')).toBeNull();
    expect(root.querySelector('.extension-pager').hidden).toBe(false);
    broken = false; problem().querySelector('button').click(); await flush(100);
    expect(problem()).toBeNull();
    expect(listed()).toEqual(before);
  });
  it('recovers World and extension list failures independently without losing existing rows', async () => {
    const state = { listStatus: 503, worldStatus: 503 }; stub(state);
    const { root } = mount(); await flush();
    button(root, '我的 World').click(); await vi.waitFor(() => expect(root.querySelector('.world-workspace').dataset.view).toBe('mine'));
    const feedback = root.querySelector('.world-list-feedback');
    expect(feedback.querySelectorAll('.extension-list-problem')).toHaveLength(2);
    state.worldStatus = 200;
    [...feedback.querySelectorAll('.extension-list-problem')].find(node => node.textContent.includes('Environment')).querySelector('button').click(); await flush();
    expect(feedback.querySelectorAll('.extension-list-problem')).toHaveLength(1);
    expect(root.querySelectorAll('.world-blade')).toHaveLength(2);
    state.listStatus = 200; feedback.querySelector('button').click(); await flush(100);
    expect(feedback.textContent).toBe('');
    expect(root.querySelectorAll('.world-blade').length).toBeGreaterThan(2);
  });
  it('preserves the real detail layout on metadata failure and retries when reopened', async () => {
    const state = { detailStatus: 503 }; stub(state);
    const { root } = mount(); await flush(); cardOf(root, 'found-mod').click(); await flush();
    const detail = document.querySelector('.extension-detail');
    expect(detail.querySelector('.extension-intro').textContent).toContain('搜到的');
    expect(detail.querySelector('.extension-detail-information').textContent).toContain('npm 没有这个包');
    expect(detail.querySelector('.extension-detail-information table')).toBeNull();
    root.querySelector('.world-detail-page .sf-reader-back').click(); state.detailStatus = 200;
    cardOf(root, 'found-mod').click(); await flush();
    expect(document.querySelector('.extension-detail-information').textContent).toContain('MIT');
    expect(document.querySelector('.extension-detail-information').textContent).not.toContain('npm 没有这个包');
  });
  it.each(['world', 'provider'])('anchors manual validation failures inside the %s market', async kind => {
    stub(); const { root, ctx } = mount(); await flush();
    if (kind === 'provider') await switchTo(ctx, 'provider');
    const fold = root.querySelector('.world-manual'); fold.open = true;
    button(fold, extensionStrings.check).click(); await flush();
    expect(document.querySelector('.extension-problem:not(.hidden)')?.textContent).toContain(extensionStrings.invalidInput);
    expect(fold.querySelector('.msgline').textContent).toBe('');
    const input = fold.querySelector('input'); input.value = 'sample-package'; input.dispatchEvent(new Event('input'));
    button(fold, extensionStrings.check).click(); await flush();
    expect(fold.querySelector('.msgline').textContent).toContain('sample-package');
    expect(document.querySelector('.extension-problem:not(.hidden)')).toBeNull();
    input.value = ''; input.dispatchEvent(new Event('input')); button(fold, extensionStrings.check).click(); await flush();
    button(fold, extensionStrings.local).click(); await flush();
    expect(document.querySelector('.extension-problem:not(.hidden)')).toBeNull();
  });
});


describe('social feedback and popover boundaries', () => {
  it('keeps vote, logout and comment failures with their detail controls and preserves the draft', async () => {
    stub({ hits: { hits: [{ ...HITS.hits[0], rating: { up: 2, down: 0, comments: 0 } }], index: { tags: { sample: { label: 'Sample' } } } } });
    const original = globalThis.fetch;
    vi.stubGlobal('fetch', (url, init) => {
      const path = String(url), method = init?.method ?? 'GET';
      const body = path === '/api/extensions/github' ? { login: 'example-account' }
        : path === '/api/extensions/vote' ? { error: 'vote unavailable' }
        : path === '/api/extensions/github/logout' ? { error: 'logout unavailable' }
        : path.startsWith('/api/extensions/comments') ? method === 'GET' ? { comments: [] } : { error: 'comment unavailable' } : null;
      return body ? Promise.resolve(new Response(JSON.stringify(body), { status: body.error ? 503 : 200 })) : original(url, init);
    });
    const { root } = mount(); await flush(); cardOf(root, 'found-mod').click(); await flush();
    const detail = document.querySelector('.extension-detail');
    detail.querySelector('[aria-label="喜欢"]').click(); await flush();
    expect(document.querySelector('.extension-problem:not(.hidden)')?.textContent).toContain('vote unavailable');
    expect(detail.querySelector('[aria-label="喜欢"]').getAttribute('aria-pressed')).toBe('false');
    button(detail, extensionStrings.githubLogout).click(); await flush();
    expect(document.querySelector('.extension-problem:not(.hidden)')?.textContent).toContain('logout unavailable');
    const input = detail.querySelector('textarea'); input.value = 'A draft to keep';
    button(detail, extensionStrings.commentSubmit).click(); await flush();
    expect(input.value).toBe('A draft to keep');
    expect(document.querySelector('.extension-problem:not(.hidden)')?.textContent).toContain('comment unavailable');
    expect(detail.querySelector('.extension-comment-status').hasChildNodes()).toBe(false);
    expect(root.querySelector('.world-list-feedback').textContent).toBe('');
  });
  it('keeps popovers within the content column and removes them when their control disappears', async () => {
    const { problemPopover } = await import('../console/base/ui/problem.ts');
    const life = new Lifecycle(() => {}); lives.push(life);
    const content = document.createElement('section'); content.className = 'world-catalog-scroll';
    const control = document.createElement('button'); content.append(control); document.body.append(content);
    content.getBoundingClientRect = () => ({ left: 400, right: 900, width: 500 });
    control.getBoundingClientRect = () => ({ left: 415, right: 445, top: 80, bottom: 110, width: 30, height: 30 });
    const problems = problemPopover(document, life.signal);
    const box = document.querySelector('.extension-problem');
    box.getBoundingClientRect = () => ({ width: 300, height: 80 });
    problems.show(control, 'A long error');
    expect(parseFloat(box.style.left)).toBeGreaterThanOrEqual(400);
    expect(parseFloat(box.style.left) + 300).toBeLessThanOrEqual(900);
    content.hidden = true; await flush();
    expect(box.classList.contains('hidden')).toBe(true);
    content.hidden = false; problems.show(control, 'Another error'); control.remove(); await flush();
    expect(box.classList.contains('hidden')).toBe(true);
  });
});


describe('feedback across re-renders and background reads', () => {
  const visibleProblem = () => document.querySelector('.extension-problem:not(.hidden)');
  const toMine = async root => { button(root, worldStrings.myWorlds).click(); await vi.waitFor(() => expect(root.querySelector('.world-workspace').dataset.view).toBe('mine')); };
  const refresh = root => root.querySelector(`.world-market [aria-label="${extensionStrings.refresh.replace(/^↻\s*/, '')}"]`);
  /** Answers `path` only when the returned function is called. */
  function hold(path) {
    const original = globalThis.fetch; let release, held = false;
    vi.stubGlobal('fetch', (url, init) => {
      if (held || String(url) !== path) return original(url, init);
      held = true; return new Promise(resolve => { release = () => resolve(original(url, init)); });
    });
    return () => release();
  }
  it('keeps a removal refusal beside its row while the World list re-renders', async () => {
    const list = { dir: LIST.dir, extensions: [{ ...LIST.extensions[0], enabled: false }] };
    const worlds = [{ id: 'alpha', label: '甲扩展', status: 'inactive' }];
    stub({ list, worlds });
    const { root } = mount(); await flush(); await toMine(root);
    root.querySelector('.world-blade[data-key="alpha-mod"] .iobtn-remove').click(); await flush();
    // The World becomes active while the confirmation is open; its list answers only after the refusal shows.
    list.extensions[0].enabled = true; worlds[0].status = 'active';
    const release = hold('/api/worlds');
    answer(true); await flush(100);
    expect(visibleProblem()?.textContent).toContain(extensionStrings.removeInUse);
    release(); await flush(100);
    expect(root.querySelector('.world-blade[data-key="alpha-mod"]').dataset.state).toBe('attached');
    expect(visibleProblem()?.textContent).toContain(extensionStrings.removeInUse);
    expect(calls.some(call => call.url === '/api/extensions/uninstall')).toBe(false);
  });
  it("keeps a failed World's reason open across a re-render and closes it once the World loads", async () => {
    const list = structuredClone(LIST);
    stub({ list, updates: { updates: [{ name: 'alpha-mod', installedVersion: '1.0.0', latestVersion: '1.1.0', problems: [] }], errors: [] } });
    const release = hold('/api/extensions/updates');
    const { root } = mount(); await flush(); await toMine(root);
    root.querySelector('.world-blade[data-key="beta-mod"] .world-state-problem').click();
    expect(visibleProblem()?.textContent).toContain('默认导出不是 WorldDefinition');
    release(); await flush(100);
    expect(root.querySelector('.world-name-update')).not.toBeNull();
    expect(visibleProblem()?.textContent).toContain('默认导出不是 WorldDefinition');
    // The extension list reloads with the package loaded.
    Object.assign(list.extensions[1], { state: 'loaded', loaded: true, reason: undefined });
    refresh(root).click(); await flush(100);
    expect(root.querySelector('.world-blade[data-key="beta-mod"] .world-state-problem')).toBeNull();
    expect(visibleProblem()).toBeNull();
  });
  it('restores positions after a reload when the World list answers before the extension list', async () => {
    const key = `coopanion.world-layout:${window.location.origin}`;
    window.sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), scroll: 12, positions: [['alpha-mod', 90]] }));
    const animations = [];
    const original = Element.prototype.animate;
    Element.prototype.animate = function(frames) { animations.push({ element: this, frames }); return { cancel() {}, finished: Promise.resolve() }; };
    try {
      stub(); const release = hold('/api/extensions');
      const { root } = mount(); await flush();
      expect(calls.some(call => call.url === '/api/worlds')).toBe(true);
      release(); await flush(100);
      expect(root.querySelector('.world-library-list').scrollTop).toBe(12);
      const entry = root.querySelector('.world-library-entry[data-key="alpha-mod"]');
      expect(animations.some(a => a.element === entry && a.frames[0].transform === 'translateY(90px)')).toBe(true);
    } finally { if (original) Element.prototype.animate = original; else delete Element.prototype.animate; }
  });
  it('keeps installed providers in the provider market when the search fails', async () => {
    stub(); const original = globalThis.fetch;
    vi.stubGlobal('fetch', (url, init) => String(url).startsWith('/api/extensions/search')
      ? Promise.resolve(new Response(JSON.stringify({ error: 'registry unreachable' }), { status: 503 })) : original(url, init));
    const { root, ctx } = mount(); await flush();
    await switchTo(ctx, 'provider');
    expect(root.querySelector('.world-catalog > .extension-list-feedback .extension-list-problem').textContent).toContain('registry unreachable');
    cardOf(root, 'gamma-prov').click(); await flush();
    expect(document.querySelector('.extension-detail')).not.toBeNull();
  });
  it('shows incomplete results and unread market data above the catalog, where they stay, each with its retry', async () => {
    stub({ hits: { ...HITS, partial: true, index: { tags: {}, error: 'index unreachable' } } });
    const { root } = mount(); await flush();
    const lines = () => [...root.querySelectorAll('.extension-list-feedback .extension-list-problem > span')].map(node => node.textContent);
    expect(lines()).toEqual([extensionStrings.indexFailed('index unreachable'), extensionStrings.partial]);
    expect(visibleProblem()).toBeNull();
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(lines()).toContain(extensionStrings.partial);
  });
  it('says the shown market data is from last time when the market cannot be reached now', async () => {
    stub({ hits: { ...HITS, index: { tags: {}, stale: 'pages unreachable' } } });
    const { root } = mount(); await flush();
    expect(root.querySelector('.extension-list-feedback .extension-list-problem > span').textContent).toBe(extensionStrings.indexStale('pages unreachable'));
  });
  it('shows a failed update check above the catalog with its retry and clears it when a check succeeds', async () => {
    const over = { updateStatus: 503 }; stub(over);
    const { root } = mount(); await flush();
    const problem = () => root.querySelector('.world-catalog > .extension-list-feedback .extension-list-problem');
    expect(problem().querySelector('span').textContent).toBe(extensionStrings.updateCheckFailed('npm unavailable'));
    expect(visibleProblem()).toBeNull();
    over.updateStatus = 200; problem().querySelector('button').click(); await flush(100);
    expect(problem()).toBeNull();
  });
  it('says the page waits for a manual start beside the restart control', async () => {
    stub();
    const { root } = mount({ extensions: true, restart: true, supervised: false }); await flush(); await toMine(root);
    button(root.querySelector('.world-restart-footer'), extensionStrings.restartProcess).click(); await flush();
    answer(true); await flush();
    expect(root.querySelector('.world-restart-status').textContent).toBe(extensionStrings.restartManual);
    expect(visibleProblem()).toBeNull();
  });
  it('shows the provider market waiting for the new process after a reload during a restart', async () => {
    stub();
    window.sessionStorage.setItem('cortico.extensions.v3:' + location.origin + ':restart', JSON.stringify(LIFE));
    const { root, ctx } = mount(); await flush();
    await switchTo(ctx, 'provider');
    expect(root.querySelector('.extension-catalog-restart > .msgline').textContent).toBe(extensionStrings.reloadWait);
    expect(root.querySelector('.extension-restart').disabled).toBe(true);
  });
  it('shows a failed World list read above the catalog in the market view', async () => {
    const over = { worldStatus: 503, listStatus: 503 }; stub(over);
    const { root } = mount(); await flush();
    const above = root.querySelector('.world-market .sf-stage > .world-list-feedback');
    expect(above.closest('[inert], [hidden]')).toBeNull();
    // The catalog shows the extension list's own failure; the World list's shows here once.
    expect(above.querySelectorAll('.extension-list-problem')).toHaveLength(1);
    expect(above.textContent).toContain(worldStrings.listLoadFailed('Environment file missing'));
    over.worldStatus = 200; above.querySelector('button').click(); await flush();
    expect(above.textContent).toBe('');
  });
  it('opens errors that come into view together one at a time, each beside its own card', async () => {
    stub(); const original = globalThis.fetch; const held = [];
    vi.stubGlobal('fetch', (url, init) => {
      if (String(url) !== '/api/extensions/install') return original(url, init);
      const { name } = JSON.parse(init.body);
      return new Promise(resolve => held.push(() => resolve(new Response(JSON.stringify({ error: `${name} failed` }), { status: 503 }))));
    });
    const { root, ctx } = mount(); await flush();
    const view = async query => { ctx.router.navigate(['world'], query); window.dispatchEvent(new HashChangeEvent('hashchange')); await flush(); };
    cardOf(root, 'found-mod').querySelector('.extension-get').click();
    cardOf(root, 'filler-0').querySelector('.extension-get').click(); await flush();
    await view();
    held.forEach(release => release()); await flush(100);
    expect(visibleProblem()).toBeNull();
    await view({ view: 'market', section: 'all' });
    expect(visibleProblem()?.textContent).toContain('found-mod failed');
    expect(visibleProblem().textContent).not.toContain('filler-0 failed');
    visibleProblem().querySelector('.extension-problem-close').click();
    await view(); await view({ view: 'market', section: 'all' });
    expect(visibleProblem()?.textContent).toContain('filler-0 failed');
  });
  it('names the GitHub account retry and reloads the account from it', async () => {
    stub({ hits: { hits: [{ ...HITS.hits[0], rating: { up: 0, down: 0, comments: 0 } }], index: { tags: { sample: { label: 'Sample' } } } } });
    const original = globalThis.fetch; let accountStatus = 503;
    vi.stubGlobal('fetch', (url, init) => {
      const path = String(url);
      if (path === '/api/extensions/github') return Promise.resolve(new Response(JSON.stringify(accountStatus === 200 ? {} : { error: 'GitHub unreachable' }), { status: accountStatus }));
      if (path.startsWith('/api/extensions/comments')) return Promise.resolve(new Response(JSON.stringify({ comments: [] })));
      return original(url, init);
    });
    const { root } = mount(); await flush(); cardOf(root, 'found-mod').click(); await flush();
    const retry = button(document.querySelector('.extension-detail'), extensionStrings.githubRetry);
    expect(retry.getAttribute('aria-description')).toBe('GitHub unreachable');
    accountStatus = 200; retry.click(); await flush();
    expect(button(document.querySelector('.extension-detail'), extensionStrings.githubLogin)).toBeTruthy();
  });
  it('links GitHub in the sign-in step and keeps the waiting line at the bottom', async () => {
    stub({ hits: { hits: [{ ...HITS.hits[0], rating: { up: 0, down: 0, comments: 0 } }], index: { tags: { sample: { label: 'Sample' } } } } });
    const original = globalThis.fetch;
    vi.stubGlobal('fetch', (url, init) => {
      const path = String(url);
      if (path === '/api/extensions/github') return Promise.resolve(new Response(JSON.stringify({})));
      if (path === '/api/extensions/github/login') return Promise.resolve(new Response(JSON.stringify({ userCode: 'ABCD-1234', verificationUri: 'https://github.com/login/device', expiresIn: 900, interval: 5 })));
      if (path.startsWith('/api/extensions/comments')) return Promise.resolve(new Response(JSON.stringify({ comments: [] })));
      return original(url, init);
    });
    const { root } = mount(); await flush(); cardOf(root, 'found-mod').click(); await flush();
    button(document.querySelector('.extension-detail'), extensionStrings.githubLogin).click(); await flush();
    const box = document.querySelector('.extension-login');
    // No separate open button: the word GitHub in the step is the link, opening in a new window.
    expect(box.querySelector('a.btn')).toBeNull();
    const link = box.querySelector('.extension-login-step a');
    expect([link.textContent, link.getAttribute('href'), link.target]).toEqual(['GitHub', 'https://github.com/login/device', '_blank']);
    expect(box.querySelector('.extension-login-step').textContent).toBe(extensionStrings.githubStep);
    expect([...box.children].at(-1).className).toBe('extension-login-status');
    expect(box.querySelector('.extension-login-status').textContent).toBe(extensionStrings.githubWaiting);
  });
  it('a sign-in that breaks off while it waits says why with a retry that asks for a new code', async () => {
    stub({ hits: { hits: [{ ...HITS.hits[0], rating: { up: 0, down: 0, comments: 0 } }], index: { tags: { sample: { label: 'Sample' } } } } });
    const original = globalThis.fetch; let codes = 0;
    vi.stubGlobal('fetch', (url, init) => {
      const path = String(url);
      const reply = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
      if (path === '/api/extensions/github') return codes ? reply({ error: 'account unreadable' }, 502) : reply({});
      if (path === '/api/extensions/github/login') return reply({ userCode: `CODE-${++codes}`, verificationUri: 'https://github.com/login/device', expiresIn: 900, interval: 1 });
      if (path.startsWith('/api/extensions/comments')) return reply({ comments: [] });
      return original(url, init);
    });
    const { root } = mount(); await flush(); cardOf(root, 'found-mod').click(); await flush();
    button(document.querySelector('.extension-detail'), extensionStrings.githubLogin).click(); await flush();
    const box = document.querySelector('.extension-login');
    const problem = () => box.querySelector('.extension-list-problem');
    await vi.waitFor(() => expect(problem()?.textContent).toContain('account unreadable'), { timeout: 3000 });
    expect(box.querySelector('.extension-login-code')).toBeNull();
    problem().querySelector('button').click(); await flush();
    expect(problem()).toBeNull();
    expect(box.querySelector('.extension-login-code').textContent).toContain('CODE-2');
  });
});

describe('comment replies', () => {
  const reply = (n, at) => ({ id: 'r' + n, author: 'u' + n, body: 'reply ' + n, createdAt: at });
  async function openWith(comments) {
    stub({ hits: { hits: [{ ...HITS.hits[0], rating: { up: 0, down: 0, comments: 9 } }], index: { tags: { sample: { label: 'Sample' } } } } });
    const original = globalThis.fetch;
    vi.stubGlobal('fetch', (url, init) => String(url).startsWith('/api/extensions/comments') ? Promise.resolve(new Response(JSON.stringify({ comments }))) : original(url, init));
    const { root } = mount(); await flush(); cardOf(root, 'found-mod').click(); await flush();
    return document.querySelector('.extension-comments');
  }
  const texts = section => [...section.querySelectorAll('.extension-comment-replies > .extension-comment')].map(node => node.querySelector('.extension-comment-head b').textContent);
  it('shows the first two replies of a long thread and the rest behind a button, in place', async () => {
    const replies = Array.from({ length: 5 }, (_, i) => reply(i + 1, `2026-12-0${i + 1}T00:00:00Z`));
    const section = await openWith([{ id: 'c1', author: 'top', body: 'hello', createdAt: '2026-12-01T00:00:00Z', replies }]);
    expect(texts(section)).toEqual(['u1', 'u2']);
    const expand = section.querySelector('.extension-comment-more-replies');
    expect(expand.textContent).toBe('展开其余 3 条回复');
    expand.click(); await flush();
    expect(texts(section)).toEqual(['u1', 'u2', 'u3', 'u4', 'u5']);
    expect(section.querySelector('.extension-comment-more-replies')).toBeNull();
  });
  it('shows three replies without folding one away', async () => {
    const replies = Array.from({ length: 3 }, (_, i) => reply(i + 1, `2026-12-0${i + 1}T00:00:00Z`));
    const section = await openWith([{ id: 'c1', author: 'top', body: 'hello', createdAt: '2026-12-01T00:00:00Z', replies }]);
    expect(texts(section)).toEqual(['u1', 'u2', 'u3']);
    expect(section.querySelector('.extension-comment-more-replies')).toBeNull();
  });
  it('turns comment pages, keeps the ones read, and counts the pages once the last has come', async () => {
    stub({ hits: { hits: [{ ...HITS.hits[0], rating: { up: 0, down: 0, comments: 7 } }], index: { tags: { sample: { label: 'Sample' } } } } });
    const original = globalThis.fetch, asked = [];
    const comment = n => ({ id: 'c' + n, author: 'a' + n, body: 'body ' + n, createdAt: '2026-12-01T00:00:00Z' });
    vi.stubGlobal('fetch', (url, init) => {
      if (!String(url).startsWith('/api/extensions/comments')) return original(url, init);
      const cursor = new URL(String(url), 'http://x').searchParams.get('cursor'); asked.push(cursor);
      const page = cursor ? { comments: [comment(6), comment(7)], total: 7 } : { comments: [1, 2, 3, 4, 5].map(comment), total: 7, next: 'p2' };
      return Promise.resolve(new Response(JSON.stringify(page)));
    });
    const { root } = mount(); await flush(); cardOf(root, 'found-mod').click(); await flush();
    const section = document.querySelector('.extension-comments'), nav = section.querySelector('.extension-comment-pager');
    const authors = () => [...section.querySelectorAll('.extension-comment-list > .extension-comment .extension-comment-head b')].map(node => node.textContent);
    const press = label => buttons(nav).find(node => node.textContent.trim() === label).click();
    expect(authors()).toEqual(['a1', 'a2', 'a3', 'a4', 'a5']);
    // Before the last page has come, only the page shows.
    expect(nav.hidden).toBe(false); expect(nav.textContent).toContain('上一页1下一页');
    press('下一页'); await flush();
    expect(authors()).toEqual(['a6', 'a7']);
    expect(nav.textContent).toContain('2 / 2');
    expect(buttons(nav).find(node => node.textContent.trim() === '下一页').disabled).toBe(true);
    press('上一页'); await flush();
    expect(authors()).toEqual(['a1', 'a2', 'a3', 'a4', 'a5']);
    expect(asked).toEqual([null, 'p2']);
  });
  it('counts the pages from the start when the list gives its page size', async () => {
    stub({ hits: { hits: [{ ...HITS.hits[0], rating: { up: 0, down: 0, comments: 12 } }], index: { tags: { sample: { label: 'Sample' } } } } });
    const original = globalThis.fetch;
    const comment = n => ({ id: 'c' + n, author: 'a' + n, body: 'body ' + n, createdAt: '2026-12-01T00:00:00Z' });
    vi.stubGlobal('fetch', (url, init) => {
      if (!String(url).startsWith('/api/extensions/comments')) return original(url, init);
      const cursor = new URL(String(url), 'http://x').searchParams.get('cursor');
      const page = cursor ? { comments: [6, 7, 8, 9, 10].map(comment), total: 12, pageSize: 5, next: 'p3' } : { comments: [1, 2, 3, 4, 5].map(comment), total: 12, pageSize: 5, next: 'p2' };
      return Promise.resolve(new Response(JSON.stringify(page)));
    });
    const { root } = mount(); await flush(); cardOf(root, 'found-mod').click(); await flush();
    const nav = document.querySelector('.extension-comment-pager');
    expect(nav.textContent).toContain('1 / 3');
    buttons(nav).find(node => node.textContent.trim() === '下一页').click(); await flush();
    expect(nav.textContent).toContain('2 / 3');
    expect(buttons(nav).find(node => node.textContent.trim() === '下一页').disabled).toBe(false);
  });
  it('offers a retry when the first page fails to load, and shows the comments once it reads', async () => {
    stub({ hits: { hits: [{ ...HITS.hits[0], rating: { up: 0, down: 0, comments: 1 } }], index: { tags: { sample: { label: 'Sample' } } } } });
    const original = globalThis.fetch;
    let down = true;
    vi.stubGlobal('fetch', (url, init) => {
      if (!String(url).startsWith('/api/extensions/comments')) return original(url, init);
      return Promise.resolve(down
        ? new Response(JSON.stringify({ error: 'offline' }), { status: 503 })
        : new Response(JSON.stringify({ comments: [{ id: 'c1', author: 'a1', body: 'hello', createdAt: '2026-12-01T00:00:00Z' }], total: 1 })));
    });
    const { root } = mount(); await flush(); cardOf(root, 'found-mod').click(); await flush();
    const section = document.querySelector('.extension-comments'), status = section.querySelector('.extension-comment-status');
    expect(status.textContent).toContain('评论读取失败');
    down = false;
    buttons(status).find(node => node.textContent.trim() === '重试').click(); await flush();
    expect(status.hasChildNodes()).toBe(false);
    expect(section.querySelector('.extension-comment-list .extension-comment-head b').textContent).toBe('a1');
  });
  it('stays on the page gone back to while the next one was still reading, and reads it once', async () => {
    stub({ hits: { hits: [{ ...HITS.hits[0], rating: { up: 0, down: 0, comments: 12 } }], index: { tags: { sample: { label: 'Sample' } } } } });
    const original = globalThis.fetch, asked = [];
    const comment = n => ({ id: 'c' + n, author: 'a' + n, body: 'body ' + n, createdAt: '2026-12-01T00:00:00Z' });
    let release;
    vi.stubGlobal('fetch', (url, init) => {
      if (!String(url).startsWith('/api/extensions/comments')) return original(url, init);
      const cursor = new URL(String(url), 'http://x').searchParams.get('cursor'); asked.push(cursor);
      const reply = page => Promise.resolve(new Response(JSON.stringify(page)));
      if (!cursor) return reply({ comments: [1, 2, 3, 4, 5].map(comment), total: 12, next: 'p2' });
      if (cursor === 'p2') return reply({ comments: [6, 7, 8, 9, 10].map(comment), total: 12, next: 'p3' });
      return new Promise(resolve => { release = () => resolve(new Response(JSON.stringify({ comments: [comment(11), comment(12)], total: 12 }))); });
    });
    const { root } = mount(); await flush(); cardOf(root, 'found-mod').click(); await flush();
    const section = document.querySelector('.extension-comments'), nav = section.querySelector('.extension-comment-pager');
    const authors = () => [...section.querySelectorAll('.extension-comment-list > .extension-comment .extension-comment-head b')].map(node => node.textContent);
    const button = label => buttons(nav).find(node => node.textContent.trim() === label);
    button('下一页').click(); await flush();
    expect(authors()[0]).toBe('a6');
    button('下一页').click(); await flush();
    // Page 3 is reading: 下一页 stays off on page 2, and having turned meanwhile, page 3 coming does not take over.
    button('上一页').click(); await flush();
    expect(authors()[0]).toBe('a1');
    button('下一页').click(); await flush();
    expect(authors()[0]).toBe('a6');
    expect(button('下一页').disabled).toBe(true);
    release(); await flush();
    expect(authors()[0]).toBe('a6');
    expect(nav.textContent).toContain('2 / 3');
    expect(asked).toEqual([null, 'p2', 'p3']);
  });
});

describe('risk warning before adding', () => {
  const index = { tags: { unsafe: { label: '不安全', style: 'warning', hint: '模型能借它执行任意命令。' }, game: { label: '游戏' } } };
  const hits = { hits: [{ ...HITS.hits[0], tags: ['unsafe', 'game'], note: '能读写任意文件', displayName: '搜到的扩展' }, ...HITS.hits.slice(1)], index };
  // The check answers with the risk, read from the market data on the server, not from the listed card.
  const risk = { 'found-mod': { warnings: [{ id: 'unsafe', label: '不安全', hint: '模型能借它执行任意命令。' }], note: '能读写任意文件' } };
  const dialog = () => [...document.querySelectorAll('.modal')].at(-1);
  const press = text => buttons(dialog()).find(node => node.textContent.trim() === text).click();
  const added = () => calls.filter(call => call.url === '/api/extensions/install');
  it('asks with the risk tags and the note before adding from a card, and adds nothing when declined', async () => {
    stub({ hits, risk }); const { root } = mount(); await flush();
    filterMarket(root, 'found');
    const control = () => cardOf(root, '搜到的扩展').querySelector('.extension-get');
    control().click(); await flush();
    expect(calls.filter(call => call.url === '/api/extensions/check')).toHaveLength(1);
    expect(dialog().querySelector('.modaltitle').textContent).toBe('这个 World 带有风险标签');
    expect(dialog().textContent).toContain('“搜到的扩展”');
    // Each warning tag with what it means; then the official note.
    expect([...dialog().querySelectorAll('.extension-risk-tags li')].map(row => row.textContent)).toEqual(['不安全模型能借它执行任意命令。']);
    expect([...dialog().querySelectorAll('.extension-risk-note > *')].map(node => node.textContent)).toEqual(['官方注释', '能读写任意文件']);
    press('取消'); await flush();
    expect(added()).toHaveLength(0);
    expect(control().disabled).toBe(false);
    control().click(); await flush(); press('仍要添加'); await flush();
    expect(added().map(call => call.body)).toEqual([{ name: 'found-mod', version: '3.1.0' }]);
  });
  it('asks before a manual install by name too, since the check knows the package without the list', async () => {
    stub({ hits: { hits: [], index: { tags: {} } }, risk }); const { root } = mount(); await flush();
    const fold = root.querySelector('.world-manual'); fold.open = true; fold.dispatchEvent(new Event('toggle'));
    const input = root.querySelector('.world-manual input'); input.value = 'found-mod'; input.dispatchEvent(new Event('input'));
    root.querySelector('.extension-manual-install').click(); await flush();
    expect(dialog().querySelector('.modaltitle').textContent).toBe('这个 World 带有风险标签');
    press('仍要添加'); await flush();
    expect(added()).toHaveLength(1);
  });
  it('asks once, with the risk warning, when adding an earlier release of a package not yet installed', async () => {
    stub({ hits, risk }); const { root } = mount(); await flush();
    filterMarket(root, 'found');
    cardOf(root, '搜到的扩展').click(); await flush();
    document.querySelector('.extension-version-action[data-version="3.0.0"]').click(); await flush();
    expect(document.querySelectorAll('.modal')).toHaveLength(1);
    expect(dialog().querySelector('.modaltitle').textContent).toBe('这个 World 带有风险标签');
    press('仍要添加'); await flush();
    expect(added().map(call => call.body.version)).toEqual(['3.0.0']);
  });
  it('adds a package without risk tags without asking', async () => {
    stub({ hits: { hits: HITS.hits, index } }); const { root } = mount(); await flush();
    filterMarket(root, 'found');
    cardOf(root, 'found-mod').querySelector('.extension-get').click(); await flush();
    expect(document.querySelector('.modal')).toBeNull();
    expect(added()).toHaveLength(1);
  });
});
