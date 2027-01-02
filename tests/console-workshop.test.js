// @vitest-environment jsdom
/** The dress page's Workshop tab against a faked desktop-pet World. The window language is set before the modules load. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

localStorage.setItem('cortico.console.language', 'zh');
const { createConsoleUi } = await import('../console/base/ui/index.ts');
const { Lifecycle } = await import('../console/base/lifecycle.ts');
const { Router } = await import('../console/base/router.ts');
const { dressPage } = await import('../console/features/dress/index.ts');
const { disposeThemeStudio, getThemeStudio } = await import('../console/base/theme/studio.ts');
const { S } = await import('../console/features/dress/workshop/strings.ts');
const { S: MARKET } = await import('../console/advanced/features/extensions/strings.ts');
const { S: COMMON } = await import('../console/base/ui/strings.ts');

const item = (id, over = {}) => ({
  id, title: `T${id}`, description: '', author: { id: '1', name: 'A' }, preview: null, screenshots: [], tags: ['Girl', 'Everyone'],
  created: 1, updated: 2, subscribers: 3, votesUp: 4, votesDown: 1, favorites: 5, visitors: 90, comments: 2, bytes: 1000, url: `https://steam.test/${id}`, visibility: 'public', ...over,
});
const PACK = { id: 'robot', name: '机器人', version: '1.0.0', bytes: 2048, title: '机器人', description: '', tags: ['Robot'], features: ['Sounds'], cover: null, license: '', notes: [] };
const ON = { state: 'connected', optional: true, person: { id: '1', name: '纸灯笼', picture: null, url: 'https://steam.test/me' } };
let lives, calls, world;

/** Opens the dress page at `address`; `world` answers the World's methods, and may be changed as the test goes. */
async function open(address, over = {}) {
  calls = [];
  world = {
    state: () => ({ dressUrl: 'http://127.0.0.1:7797/dress', workshop: true }),
    'workshop.status': () => ({ account: ON, items: {}, publishing: null }),
    'workshop.discover': () => ({ shelves: [{ kind: 'trend', items: [item('31')], more: { sort: 'trend' } }] }),
    'workshop.browse': () => ({ items: [item('31'), item('32')], total: 2 }),
    'workshop.item': ({ id }) => item(id),
    'workshop.attitude': () => ({ vote: null, favorite: false }),
    'workshop.others': () => [],
    'workshop.mine': () => [],
    'workshop.publishable': () => [PACK],
    'workshop.drafts': () => [],
    ...over,
  };
  vi.stubGlobal('fetch', async (url, init) => {
    const method = Object.keys(world).find((m) => decodeURIComponent(String(url)).endsWith(`/${m}`));
    if (!method) return new Response('null');
    const [arg] = JSON.parse(init.body ?? '{"args":[]}').args;
    calls.push([method, arg]);
    try { return new Response(JSON.stringify(await world[method](arg) ?? null)); }
    catch (err) { return new Response(JSON.stringify({ error: String(err) }), { status: 500 }); }
  });
  window.history.replaceState(null, '', address);
  const root = document.createElement('div');
  document.body.append(root);
  const lifecycle = new Lifecycle(() => {});
  lives.push(lifecycle);
  const ui = createConsoleUi({ memo: { get: () => null, set() {} }, overlayHost: document.body, signal: lifecycle.signal, doc: document });
  const router = new Router({ win: window, confirmLeave: async () => false, onError: (err) => { throw err; } });
  lifecycle.own(router.start());
  await dressPage.mount({ ui, root, lifecycle, signal: lifecycle.signal, router, route: router.route, capabilities: {}, onError() {} });
  const find = (sel, text) => [...root.querySelectorAll(sel)].find((el) => !el.closest('[hidden]') && (text === undefined || (el.classList.contains('ws-act') ? el.getAttribute('aria-label').split(/：|: /)[0] : el.textContent.trim()) === text));
  const see = (sel, text) => vi.waitFor(() => { const el = find(sel, text); expect(el, `${sel} ${text ?? ''}`).toBeTruthy(); return el; });
  return { root, router, find, see, asked: (method) => calls.filter(([m]) => m === method).map(([, arg]) => arg) };
}
beforeEach(() => {
  lives = [];
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  HTMLElement.prototype.scrollIntoView = vi.fn();
  HTMLElement.prototype.scrollTo = vi.fn();
});
afterEach(() => { lives.forEach((l) => l.dispose()); vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe('the dress page', () => {
  it('has no Workshop tab when the app lends the World none, whatever the address says', async () => {
    const p = await open('#/dress/workshop', { state: () => ({ dressUrl: 'http://127.0.0.1:7797/dress', workshop: false }) });
    expect(p.root.querySelector('.dress-workshop').hidden).toBe(true);
    expect(p.find('iframe').src).not.toContain('workshop=1');
    expect(calls.map(([m]) => m)).toEqual(['state']);
  });
});

describe('the window\'s colours on the dress page', () => {
  it('follow the record when it changes, not while a choice made here is still being saved', async () => {
    const record = (mode) => ({ defaultScheme: 'coo', theme: { version: 1, selectedId: 'coo', mode, customThemes: [] } });
    let mode = 'light';
    await open('#/dress', { theme: () => record(mode) });
    const reads = () => calls.filter(([m]) => m === 'theme').length;
    const next = async () => { const n = reads(); await vi.waitFor(() => expect(reads()).toBeGreaterThan(n), { timeout: 3000 }); await new Promise((ok) => setTimeout(ok, 20)); };
    await next();
    disposeThemeStudio();
    getThemeStudio({ save: () => new Promise(() => {}) }).setMode('dark');
    await next();
    expect(getThemeStudio().snapshot().mode).toBe('dark');
    mode = 'dark';
    await next();
    mode = 'light';
    await next();
    expect(getThemeStudio().snapshot().mode).toBe('light');
  }, 15000);
});

describe('the Workshop', () => {
  it('subscribes and then offers to wear the item', async () => {
    let state;
    const p = await open('#/dress/workshop', {
      'workshop.status': () => ({ account: ON, items: state ? { 31: { state, done: 1, total: 4 } } : {}, publishing: null }),
      'workshop.subscribe': () => { state = 'downloading'; return world['workshop.status'](); },
    });
    (await p.see('.ws-act', S.subscribe)).click();
    expect((await p.see('.ws-act', S.downloadingShare(25))).disabled).toBe(true);
    state = 'ready';
    await vi.waitFor(() => expect(p.find('.ws-act', S.wear)).toBeTruthy(), { timeout: 3000 });
  });

  it('asks for the connection to Steam first, and shows what the address names once it is there', async () => {
    let account = { state: 'closed', optional: true, link: 'steam://open/main' };
    const leave = vi.fn();
    vi.stubGlobal('open', leave);
    const p = await open('#/dress/workshop?section=mine', {
      'workshop.status': () => ({ account, items: {}, publishing: null }),
      'workshop.connect': () => { account = { state: 'refused', optional: true }; return world['workshop.status'](); },
      'workshop.disconnect': () => { account = { state: 'off', optional: true }; return world['workshop.status'](); },
    });
    (await p.see('.ws-gate .btn', S.connecting.closed.action)).click();
    expect(leave).toHaveBeenCalledWith('steam://open/main', '_blank', 'noopener');
    await p.see('.ws-gate .btn', S.connecting.refused.action);
    expect(p.find('.sf-nav-item')).toBeUndefined();
    expect(p.asked('workshop.mine')).toHaveLength(0);
    account = ON;
    const me = await vi.waitFor(() => { const el = p.find('.ws-account'); expect(el).toBeTruthy(); return el; }, { timeout: 4000 });
    expect(me.textContent).toContain('纸灯笼');
    await vi.waitFor(() => expect(p.asked('workshop.mine')).toHaveLength(1));

    me.click();
    [...document.querySelectorAll('.action-menu button')].find((b) => b.textContent === S.disconnect).click();
    await p.see('.ws-gate .btn', S.connecting.off.action);
    expect(p.find('.ws-account')).toBeUndefined();
  }, 10000);

  it('reads the lists again for another account', async () => {
    let account = ON;
    const p = await open('#/dress/workshop', { 'workshop.status': () => ({ account, items: {}, publishing: null }), 'workshop.connect': () => null });
    await p.see('.ws-act', S.subscribe);
    account = { ...ON, person: { ...ON.person, id: '2' } };
    await vi.waitFor(() => expect(p.asked('workshop.discover')).toHaveLength(2), { timeout: 7000 });
  }, 10000);

  it('does not hand one account\'s open form to another', async () => {
    let account = ON;
    const p = await open('#/dress/workshop?section=mine&publish=robot', { 'workshop.status': () => ({ account, items: {}, publishing: null }) });
    await p.see('.ws-source select');
    account = { ...ON, person: { ...ON.person, id: '2' } };
    await vi.waitFor(() => expect(p.asked('workshop.publishable')).toHaveLength(2), { timeout: 7000 });
  }, 10000);

  it('says why nothing shows while the World does not answer, and goes on once it does', async () => {
    let down = true;
    const p = await open('#/dress/workshop', { 'workshop.status': () => { if (down) throw new Error('no answer'); return { account: ON, items: {}, publishing: null }; } });
    await vi.waitFor(() => expect(p.find('.ws-gate')?.textContent).toContain('no answer'));
    down = false;
    await vi.waitFor(() => expect(p.find('.ws-act', S.subscribe)).toBeTruthy(), { timeout: 4000 });
    expect(p.find('.ws-gate')).toBeUndefined();
  }, 10000);

  it('lets a retry that failed the same way be tried again', async () => {
    const p = await open('#/dress/workshop', {
      'workshop.status': () => ({ account: ON, items: { 31: { state: 'failed', done: 0, total: 0, problem: 'P' } }, publishing: null }),
      'workshop.subscribe': () => world['workshop.status'](),
    });
    const retry = await p.see('.ws-act', COMMON.retry);
    retry.click();
    await vi.waitFor(() => { expect(p.asked('workshop.subscribe')).toHaveLength(1); expect(retry.disabled).toBe(false); });
  });

  it('does not let a state read before an action undo what the action answered', async () => {
    let answer;
    const slow = new Promise((ok) => { answer = ok; });
    let first = true;
    const p = await open('#/dress/workshop', {
      'workshop.status': () => { if (!first) return slow; first = false; return { account: ON, items: {}, publishing: null }; },
      'workshop.subscribe': () => ({ account: ON, items: { 31: { state: 'ready', done: 1, total: 1 } }, publishing: null }),
    });
    (await p.see('.ws-act', S.subscribe)).click();
    await p.see('.ws-act', S.wear);
    answer({ account: ON, items: {}, publishing: null });
    await new Promise((ok) => setTimeout(ok, 20));
    expect(p.find('.ws-act', S.wear)).toBeTruthy();
  });

  it('asks for one kind of character at a time, and for several tags of the other groups', async () => {
    const p = await open('#/dress/workshop?section=all');
    for (const tag of ['Girl', 'Robot', 'Pixel', 'Anime', 'Sounds', 'Outfits']) {
      (await p.see('button', S.tags[tag])).click();
      await vi.waitFor(() => expect(p.find('button', S.tags[tag]).getAttribute('aria-pressed')).toBe('true'));
    }
    await vi.waitFor(() => expect(p.asked('workshop.browse').at(-1).tags).toEqual(['Robot', 'Anime', 'Pixel', 'Outfits', 'Sounds']));
    expect(p.router.route.query).toMatchObject({ section: 'all' });
  });

  const type = (el, words) => { el.value = words; el.dispatchEvent(new Event('input', { bubbles: true })); };

  it('searches for what was typed together with a tag picked before its time was up', async () => {
    const p = await open('#/dress/workshop?section=all');
    await p.see('button', S.tags.Robot);
    type(p.root.querySelector('.sf-all input[type=search]'), '猫');
    p.find('button', S.tags.Robot).click();
    await vi.waitFor(() => expect(p.asked('workshop.browse').at(-1)).toMatchObject({ text: '猫', tags: ['Robot'], sort: 'relevance' }));
  });

  it('does not come back to 全部 for a search typed just before it was left', async () => {
    const p = await open('#/dress/workshop?section=all');
    await p.see('button', S.tags.Robot);
    const search = p.root.querySelector('.sf-all input[type=search]');
    type(search, '猫');
    p.router.navigate(['dress', 'workshop'], {});
    await new Promise((ok) => setTimeout(ok, 450));
    expect(p.router.route.query).toEqual({});
    p.router.navigate(['dress', 'workshop'], { section: 'all' });
    await vi.waitFor(() => expect(search.value).toBe(''));
  });

  it('keeps an item\'s page open when a search typed before it is carried out', async () => {
    const p = await open('#/dress/workshop?section=all');
    await p.see('button', S.tags.Robot);
    type(p.root.querySelector('.sf-all input[type=search]'), '猫');
    p.router.navigate(['dress', 'workshop'], { section: 'all', item: '31' });
    await vi.waitFor(() => expect(p.router.route.query).toEqual({ section: 'all', item: '31', text: '猫' }));
  });

  it('keeps the filters folded once they were folded', async () => {
    const side = (p) => p.root.querySelector('.sf-all .world-catalog-filters'), toggle = (p) => p.root.querySelector(`[aria-label="${MARKET.filterSidebar}"]`);
    const p = await open('#/dress/workshop?section=all');
    expect(side(p).hidden).toBe(false);
    toggle(p).click();
    const again = await open('#/dress/workshop?section=all');
    expect([side(again).hidden, toggle(again).getAttribute('aria-expanded')]).toEqual([true, 'false']);
    toggle(again).click();
  });

  it('names what is picked over the list, and drops one or all of it there', async () => {
    const p = await open('#/dress/workshop?section=all&tag=Robot,Pixel&subscribed=no');
    const chosen = () => [...p.root.querySelectorAll('.extension-active-item')].map((b) => b.textContent);
    await vi.waitFor(() => expect(chosen()).toEqual([S.notSubscribed, S.tags.Robot, S.tags.Pixel]));
    p.find('.extension-active-item', S.tags.Pixel).click();
    await vi.waitFor(() => expect(chosen()).toEqual([S.notSubscribed, S.tags.Robot]));
    const clear = p.root.querySelector(`[aria-label="${MARKET.clearFilters}"]`);
    clear.click();
    await vi.waitFor(() => expect(p.router.route.query).toEqual({ section: 'all' }));
    expect(p.root.querySelector('.extension-active-filters').hidden).toBe(true);
    expect([clear.disabled, clear.title]).toEqual([true, MARKET.noFilters]);
  });

  it('hides mature items until the button in the toolbar lets them in', async () => {
    const p = await open('#/dress/workshop?section=all');
    await vi.waitFor(() => expect(p.asked('workshop.browse')).toHaveLength(1));
    const button = p.root.querySelector(`[aria-label="${S.hideMature}"]`);
    expect([button.getAttribute('aria-pressed'), p.asked('workshop.browse')[0].mature]).toEqual(['true', undefined]);
    button.click();
    await vi.waitFor(() => expect(p.asked('workshop.browse').at(-1).mature).toBe(true));
    expect(button.getAttribute('aria-pressed')).toBe('false');
  });

  it('shows as many items to a page as picked, from the first page, and keeps the choice', async () => {
    const answer = { 'workshop.browse': () => ({ items: [item('1')], total: 75 }) };
    const p = await open('#/dress/workshop?section=all&page=2', answer);
    await vi.waitFor(() => expect(p.asked('workshop.browse').at(-1)).toMatchObject({ page: 2, size: 30 }));
    const size = p.root.querySelector('.extension-size select');
    size.value = '50';
    size.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect(p.asked('workshop.browse').at(-1)).toMatchObject({ page: 1, size: 50 }));
    expect(p.root.querySelector('.page-of').textContent).toBe('1 / 2');
    const again = await open('#/dress/workshop?section=all', answer);
    await vi.waitFor(() => expect(again.asked('workshop.browse').at(-1)).toMatchObject({ size: 50 }));
    const back = again.root.querySelector('.extension-size select');
    back.value = '30';
    back.dispatchEvent(new Event('change', { bubbles: true }));
  });

  it('pages through a list, starts a new choice at its first page, and leaves a page that is gone', async () => {
    const p = await open('#/dress/workshop?section=all&page=9', { 'workshop.browse': ({ page }) => ({ items: page > 3 ? [] : [item(`${page}1`)], total: 75 }) });
    const pages = () => p.asked('workshop.browse').map((ask) => ask.page);
    await vi.waitFor(() => expect(p.root.querySelector('.page-of')?.textContent).toBe('3 / 3'));
    expect(p.find('button', COMMON.nextPage).disabled).toBe(true);
    p.find('button', COMMON.prevPage).click();
    await vi.waitFor(() => expect(p.root.querySelector('.page-of')?.textContent).toBe('2 / 3'));
    p.find('button', S.tags.Robot).click();
    await vi.waitFor(() => expect(p.router.route.query).toEqual({ section: 'all', tag: 'Robot' }));
    expect(pages()).toEqual([9, 3, 2, 1]);
  });

  it('opens the others with a tag from an item\'s page', async () => {
    const p = await open('#/dress/workshop?item=31');
    (await p.see('.ws-detail .extension-tag', S.tags.Girl)).click();
    await vi.waitFor(() => expect(p.router.route.query).toEqual({ section: 'all', tag: 'Girl' }));
  });

  it('says so when Steam no longer has the item of the address', async () => {
    const p = await open('#/dress/workshop?item=31', { 'workshop.item': () => null });
    await p.see('.ws-detail > .ws-none > p', S.itemGone);
    expect(p.find('button', COMMON.retry)).toBeUndefined();
  });

  it('starts 我发布的 with the way to the form, also while nothing is published', async () => {
    const p = await open('#/dress/workshop?section=mine');
    await p.see('.ws-grid > .ws-new', S.publishNew);
    expect(p.find('.ws-none')).toBeUndefined();
  });

  it('says why a list did not come, and reads it again', async () => {
    let down = true;
    const p = await open('#/dress/workshop?section=all', { 'workshop.browse': () => { if (down) throw new Error('offline'); return { items: [item('31')], total: 1 }; } });
    await vi.waitFor(() => expect(p.root.querySelector('.sf-all .read-feedback').textContent).toMatch(new RegExp(`offline.*${COMMON.retry}$`)));
    down = false;
    p.find('button', COMMON.retry).click();
    await p.see('.ws-card');
  });

  it('publishes once what Steam needs is there', async () => {
    const p = await open('#/dress/workshop?section=mine&publish=robot', {
      'workshop.publishable': () => [{ ...PACK, cover: 'data:image/png;base64,AA==' }],
      'workshop.publish': () => ({ account: ON, items: {}, publishing: { title: '机器人', state: 'uploading', share: 0 } }),
    });
    const send = await p.see('button', S.send);
    expect(send.disabled).toBe(true);
    expect(p.find('button', S.send).title).toBe(S.lacks([S.groups.style, S.groups.source]));
    const fixed = p.find('.ws-pick button', S.tags.Sounds);
    expect([fixed.disabled, fixed.getAttribute('aria-pressed')]).toEqual([true, 'true']);
    const license = p.root.querySelector(`.ws-form [placeholder="${S.licenseHint}"]`);
    license.value = 'CC BY 4.0';
    license.dispatchEvent(new Event('input', { bubbles: true }));
    for (const tag of ['Cartoon', 'Original']) p.find('.ws-pick button', S.tags[tag]).click();
    expect(send.disabled).toBe(false);
    send.click();
    await vi.waitFor(() => expect(p.router.route.query).toEqual({ section: 'mine' }));
    expect(p.asked('workshop.publish')).toEqual([{ pack: 'robot', license: 'CC BY 4.0', title: '机器人', description: '', tags: expect.arrayContaining(['Robot', 'Cartoon', 'Original', 'Everyone']), visibility: 'private', cover: 'data:image/png;base64,AA==' }]);
  });

  it('adds, removes and orders an item\'s other pictures, and sends them only when they changed', async () => {
    const [A, B] = ['https://steam.test/a', 'https://steam.test/b'];
    const mine = item('31', { tags: ['Robot', 'Cartoon', 'Original', 'Everyone'], preview: 'data:image/png;base64,AA==', screenshots: [A, B] });
    const p = await open('#/dress/workshop?section=mine&update=31', { 'workshop.mine': () => [mine], 'workshop.saveDraft': () => {} });
    await p.see('.ws-shot');
    const shown = () => [...p.root.querySelectorAll('.ws-shot img')].map((i) => i.src);
    expect(shown()).toEqual([A, B]);
    // the second onto the first's place, where a pointer over the page's corner is
    const second = p.root.querySelectorAll('.ws-shot')[1];
    const point = (type, target, x) => target.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: -1 }), { pointerId: 1 }));
    point('pointerdown', second, 50); point('pointermove', window, 0); point('pointerup', window, 0);
    expect(shown()).toEqual([B, A]);
    expect([...p.root.querySelectorAll('.ws-shot-open')].map((b) => b.getAttribute('aria-label'))).toEqual([S.screenshotAt(1), S.screenshotAt(2)]);
    p.router.navigate(['dress', 'workshop'], {});
    await new Promise((ok) => setTimeout(ok, 20));
    expect(p.router.route.query.update).toBe('31');
    p.root.querySelectorAll('.ws-shot .is-danger')[1].click();
    p.find('button', S.saveDraft).click();
    await vi.waitFor(() => expect(p.asked('workshop.saveDraft')).toMatchObject([{ item: '31', screenshots: [B] }]));
  });

  it('keeps what is filled in as a draft when asked to, and takes it up again', async () => {
    let kept;
    const p = await open('#/dress/workshop?section=mine&publish=robot', {
      'workshop.drafts': () => (kept ? [{ ...kept, key: 'pack:robot', at: 1 }] : []),
      'workshop.saveDraft': (draft) => { kept = draft; },
    });
    const title = () => vi.waitFor(() => { const el = p.root.querySelector('.ws-form input:not([type=file])'); expect(el).toBeTruthy(); return el; });
    type(await title(), '铁皮');
    // neither kept nor sent: not left without a word, and nothing kept by itself
    p.router.navigate(['dress', 'workshop'], {});
    await new Promise((ok) => setTimeout(ok, 20));
    expect(p.router.route.query.publish).toBe('robot');
    expect(p.asked('workshop.saveDraft')).toEqual([]);
    p.find('button', S.saveDraft).click();
    const card = await p.see('.ws-draft');
    expect(kept).toMatchObject({ pack: 'robot', title: '铁皮' });
    expect(card.querySelector('.sf-lockup-name').textContent).toBe('铁皮');
    card.querySelector('.sf-tile-open').click();
    await vi.waitFor(async () => expect((await title()).value).toBe('铁皮'));
    // nothing changed since: it can be left
    p.router.navigate(['dress', 'workshop'], {});
    await vi.waitFor(() => expect(p.router.route.query.publish).toBeUndefined());
  });

  it('stays on the form when the draft could not be kept', async () => {
    const p = await open('#/dress/workshop?section=mine&publish=robot', { 'workshop.saveDraft': () => { throw new Error('disk full'); } });
    (await p.see('button', S.saveDraft)).click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('disk full'));
    expect(p.router.route.query.publish).toBe('robot');
  });

  it('shows on the draft\'s card how far its upload is, and why it failed', async () => {
    const draft = { key: 'pack:robot', pack: 'robot', title: '铁皮', description: '', tags: [], visibility: 'private', at: 1 };
    let publishing = { title: '铁皮', draft: 'pack:robot', state: 'uploading', share: .42 };
    const p = await open('#/dress/workshop?section=mine', { 'workshop.drafts': () => [draft], 'workshop.status': () => ({ account: ON, items: {}, publishing }) });
    await p.see('.ws-draft .sf-lockup-sub', S.uploadingShare(42));
    expect(p.root.querySelector('.ws-draft .sf-tile-open').disabled).toBe(true);
    publishing = { ...publishing, state: 'failed', problem: '空间不够' };
    await p.see('.ws-draft.is-failed .sf-lockup-sub', S.uploadFailed);
    expect(p.root.querySelector('.ws-draft.is-failed .sf-lockup-sub').title).toBe('空间不够');
    expect(p.root.querySelector('.ws-draft .ws-act').hidden).toBe(false);
  });

  it('says on the item\'s card that Steam wants its terms accepted, until they were opened', async () => {
    let publishing = { title: '铁皮', draft: 'item:31', state: 'done', share: 1, id: '31', agreementUrl: 'https://steam.test/terms' };
    const status = () => ({ account: ON, items: {}, publishing });
    const p = await open('#/dress/workshop?section=mine', { 'workshop.mine': () => [item('31'), item('32')], 'workshop.status': status, 'workshop.dismissPublishing': () => { publishing = null; return status(); } });
    await p.see('.ws-published .sf-lockup-sub', S.waitsForTerms);
    const [terms, other] = p.root.querySelectorAll('.ws-published .ws-card .ws-act');
    expect([terms.hidden, other.hidden]).toEqual([false, true]);
    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    terms.click();
    expect(opened.mock.calls[0][0]).toBe('https://steam.test/terms');
    await vi.waitFor(() => expect(terms.hidden).toBe(true));
    opened.mockRestore();
  });

  it('keeps saying so where Steam tells of it, until it says they were accepted', async () => {
    let waits = true;
    const publishing = { title: '铁皮', draft: 'item:31', state: 'done', share: 1, id: '31', agreementUrl: 'https://steam.test/terms' };
    const p = await open('#/dress/workshop?section=mine', { 'workshop.mine': () => [item('31')], 'workshop.status': () => ({ account: ON, items: {}, termsWanted: waits, publishing: { ...publishing, agreementUrl: waits ? publishing.agreementUrl : undefined } }) , 'workshop.dismissPublishing': () => ({ account: ON, items: {}, publishing: null }) });
    await p.see('.ws-published .sf-lockup-sub', S.waitsForTerms);
    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    p.root.querySelector('.ws-published .ws-card .ws-act').click();
    opened.mockRestore();
    expect(p.asked('workshop.dismissPublishing')).toEqual([]);
    waits = false;
    await vi.waitFor(() => expect(p.find('.ws-published .sf-lockup-sub', S.waitsForTerms)).toBeUndefined(), { timeout: 7000 });
    await vi.waitFor(() => expect(p.asked('workshop.dismissPublishing').length).toBeGreaterThan(0));
  }, 10_000);

  it('does not publish before Steam\'s terms are accepted, and does once they are', async () => {
    let waits = true;
    const p = await open('#/dress/workshop?section=mine&publish=robot', { 'workshop.status': () => ({ account: ON, items: {}, publishing: null, termsWanted: waits }) });
    const send = await p.see('button', S.send);
    await vi.waitFor(() => expect(send.title).toContain(S.acceptance));
    expect(send.disabled).toBe(true);
    expect(p.find('.ws-terms a').textContent).toBe(S.accept);
    waits = false;
    await vi.waitFor(() => expect(send.title).not.toContain(S.acceptance), { timeout: 7000 });
    expect(p.find('.ws-terms a').textContent).toBe(S.agreement);
  }, 10_000);

  it('shows a vote and a favourite at once, and takes one back that Steam refused', async () => {
    let refuses = false;
    const say = () => { if (refuses) throw new Error('Steam 太忙'); };
    const p = await open('#/dress/workshop?item=31', { 'workshop.attitude': () => ({ vote: 'down', favorite: false }), 'workshop.vote': say, 'workshop.favorite': say });
    await p.see('.ws-social .is-mine');
    const [up, down, heart] = p.root.querySelectorAll('.ws-social button'), shown = () => [up, down, heart].map((b) => `${b.textContent}${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}`);
    expect(shown()).toEqual(['4', '1*', '5']);
    up.click();
    await vi.waitFor(() => expect(shown()).toEqual(['5*', '0', '5']));
    // one press is told at a time
    const told = () => new Promise((done) => setTimeout(done, 50));
    await told();
    heart.click();
    await told();
    expect(shown()).toEqual(['5*', '0', '6*']);
    // the same vote is not sent again: Steam takes none back
    up.click();
    await told();
    refuses = true;
    down.click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('Steam 太忙'));
    expect(shown()).toEqual(['5*', '0', '6*']);
    expect(p.asked('workshop.favorite')).toEqual([{ id: '31', on: true }]);
    expect(p.asked('workshop.vote')).toEqual([{ id: '31', up: true }, { id: '31', up: false }]);
  });

  it('shows the author\'s other items, and nothing in their place when there are none', async () => {
    const p = await open('#/dress/workshop?item=31', { 'workshop.others': ({ id }) => (id === '31' ? [item('32')] : []) });
    (await p.see('.ws-others .sf-tile-open')).click();
    await vi.waitFor(() => expect(p.router.route.query.item).toBe('32'));
    await vi.waitFor(() => expect(p.asked('workshop.others')).toHaveLength(2));
    expect(p.find('.ws-others')).toBeUndefined();
  });

  it('deletes the person\'s own item once asked, and lists theirs again without it', async () => {
    let mine = [item('31', { title: '铁皮' })];
    const p = await open('#/dress/workshop?section=mine&item=31', { 'workshop.mine': () => mine, 'workshop.remove': () => { mine = []; return { account: ON, items: {}, publishing: null }; } });
    await p.see('.ws-more');
    const entries = [...document.querySelectorAll('.action-menu [role=menuitem]')].map((el) => el.textContent);
    expect(entries).toContain(S.remove);
    expect(entries).not.toContain(S.report);
    [...document.querySelectorAll('.action-menu button')].find((b) => b.textContent === S.remove).click();
    const yes = await vi.waitFor(() => { const b = document.querySelector('.modal .btn.danger, [role=alertdialog] .danger, dialog .danger'); expect(b).toBeTruthy(); return b; });
    expect(p.asked('workshop.remove')).toEqual([]);
    yes.click();
    await vi.waitFor(() => expect(p.router.route.query).toEqual({ section: 'mine' }));
    await vi.waitFor(() => expect(p.find('.ws-published .ws-card')).toBeUndefined());
  });

  it('offers to report another\'s item, not to delete it', async () => {
    const p = await open('#/dress/workshop?item=31', { 'workshop.item': ({ id }) => item(id, { author: { id: '9', name: 'B' } }) });
    await p.see('.ws-more');
    const entries = [...document.querySelectorAll('.action-menu [role=menuitem]')].map((el) => el.textContent);
    expect([entries.includes(S.report), entries.includes(S.remove)]).toEqual([true, false]);
  });

  it('updates an item whose pack is not on this computer, its files kept', async () => {
    const mine = item('31', { title: '旧名', tags: ['Robot', 'Cartoon', 'Original', 'Everyone', 'Sounds'], preview: 'data:image/png;base64,AA==' });
    const p = await open('#/dress/workshop?section=mine', { 'workshop.mine': () => [mine], 'workshop.info': () => ({ facts: [{ id: 'license', label: '', value: 'CC BY 4.0' }], told: [], chars: 0 }), 'workshop.publish': () => ({ account: ON, items: {}, publishing: null }) });
    (await p.see('.ws-published .ws-corner')).click();
    const send = await p.see('button', S.sendUpdate);
    expect(p.router.route.query).toEqual({ section: 'mine', update: '31' });
    const which = p.find('.ws-source select');
    expect([...which.options].map((o) => o.textContent)).toEqual([S.keepFiles, '机器人 1.0.0（2.0 KB）']);
    expect(which.value).toBe('');
    // the license is in the files that stay: shown as they say it, and not to be changed
    const license = [...p.root.querySelectorAll('.ws-form .fieldrow')].find((row) => row.textContent.startsWith(S.license)).querySelector('input');
    await vi.waitFor(() => expect(license.value).toBe('CC BY 4.0'));
    expect([license.disabled, license.title]).toEqual([true, S.licenseFixed]);
    // the files change, what is filled in stays
    const title = p.root.querySelector('.ws-form input:not([type=file])');
    title.value = '新名';
    title.dispatchEvent(new Event('input', { bubbles: true }));
    which.value = 'robot';
    which.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect(p.root.querySelector('.ws-source select')).not.toBe(which));
    expect(p.root.querySelector(`[placeholder="${S.licenseHint}"]`).disabled).toBe(false);
    expect(p.root.querySelector('.ws-form input:not([type=file])').value).toBe('新名');
    const again = p.find('.ws-source select');
    again.value = '';
    again.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect(p.find('.ws-source select')).not.toBe(again));
    expect(send.isConnected).toBe(false);
    p.find('button', S.sendUpdate).click();
    await vi.waitFor(() => expect(p.asked('workshop.publish')).toEqual([{ item: '31', title: '新名', description: '', tags: expect.arrayContaining(['Robot', 'Cartoon', 'Original', 'Everyone']), visibility: 'public' }]));
  });

  it('shows the form without a pack, imports one from it and keeps what was filled in', async () => {
    let packs = [];
    const p = await open('#/dress/workshop?section=mine&publish=', { 'workshop.publishable': () => packs });
    const frame = p.root.querySelector('iframe'), asked = vi.fn();
    vi.spyOn(frame.contentWindow, 'postMessage').mockImplementation(asked);
    frame.dispatchEvent(new Event('load'));
    const none = await p.see('.ws-source select');
    expect([none.disabled, none.selectedOptions[0].textContent]).toEqual([true, S.noPacks]);
    expect([p.find('button', S.send).disabled, p.find('button', S.saveDraft).disabled, p.find('button', S.send).title]).toEqual([true, true, S.lacks([S.pack])]);
    const words = p.root.querySelector('.ws-form textarea');
    words.value = '我写的介绍';
    words.dispatchEvent(new Event('input', { bubbles: true }));
    p.find('button', S.importPack).click();
    await vi.waitFor(() => expect(asked).toHaveBeenCalledWith({ type: 'companion:import' }, 'http://127.0.0.1:7797'));
    p.find('.ws-pick button', S.tags.Mature).click();
    packs = [PACK];
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'companion:imported', packs: ['robot'] }, source: frame.contentWindow, origin: 'http://127.0.0.1:7797' }));
    await vi.waitFor(() => expect(p.find('.ws-source select')?.value).toBe('robot'));
    expect([p.root.querySelector('.ws-form input.field, .ws-form input[type=text]')?.value, p.root.querySelector('.ws-form textarea').value]).toEqual(['机器人', '我写的介绍']);
    // the pack's tags come in beside the rating picked before it
    expect(['Robot', 'Mature', 'Everyone'].map((t) => p.find('.ws-pick button', S.tags[t]).getAttribute('aria-pressed'))).toEqual(['true', 'true', 'false']);
    expect(p.find('button', S.saveDraft).disabled).toBe(false);
  });

  it('lists the person\'s items again each time the section is entered, not when a sheet over it closes', async () => {
    const p = await open('#/dress/workshop?section=mine', { 'workshop.mine': () => [item('31', { visibility: 'private' })] });
    (await p.see('.ws-published .sf-tile-open')).click();
    await vi.waitFor(() => expect(p.router.route.query.item).toBe('31'));
    p.router.navigate(['dress', 'workshop'], { section: 'mine' });
    await vi.waitFor(() => expect(p.router.route.query.item).toBeUndefined());
    expect(p.asked('workshop.mine')).toHaveLength(1);
    p.router.navigate(['dress', 'workshop'], {});
    await p.see('.sf-discover .ws-card');
    p.router.navigate(['dress', 'workshop'], { section: 'mine' });
    await vi.waitFor(() => expect(p.asked('workshop.mine')).toHaveLength(2));
  });
});
