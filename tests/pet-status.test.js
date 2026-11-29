import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { balancedWidth, clamp, f, ICONS, layBeside, linked, tailAt, tailLine } from '../packages/cortico-world-desktop-pet/web/ui.js';
import { COO_CSS, mini, normalizeSkin, skinCss } from '../packages/cortico-world-desktop-pet/web/coo/coo.js';
import { t } from '../packages/cortico-world-desktop-pet/web/i18n.js';
import { SIZE, scaleSlider, sizeEcho } from '../packages/cortico-world-desktop-pet/web/scale-slider.js';
import { sameLook as realSameLook } from '../packages/cortico-world-desktop-pet/web/looks.js';
import { restyle, springSize, swapIn, swapOut } from '../packages/cortico-world-desktop-pet/web/swap-motion.js';
import { tipOf, tipWithoutNote } from '../packages/cortico-world-desktop-pet/web/hints.js';
import { motionLevel, setMotionChoice, watchMotion } from '../packages/cortico-world-desktop-pet/web/motion-level.js';
import { cssMs, growFrom } from '../packages/cortico-world-desktop-pet/web/motion-frames.js';
import { showHide } from '../packages/cortico-world-desktop-pet/web/show-hide.js';

const WEB = new URL('../packages/cortico-world-desktop-pet/web/', import.meta.url);
const source = readFileSync(new URL('pet-app.js', WEB), 'utf8').replace(/^import .*;$/gm, '');
const html = readFileSync(new URL('pet.html', WEB), 'utf8');
const pages = [];
afterEach(() => { for (const p of pages.splice(0)) p.close(); });

/** Run the actual page with a quiet socket and body; the test advances the page's frame clock. */
function page({ host = false, hash = '', speech = {}, sfx = {}, fetchLooks = async () => [], sameLook = (a, b) => a === b } = {}) {
  const dom = new JSDOM(html, { url: `http://127.0.0.1/pet${hash}`, runScripts: 'outside-only' });
  const win = dom.window;
  pages.push(win);
  // `host`: true for a pet window that lends nothing, or the window's own petHost
  if (host) win.petHost = host === true ? {} : host;
  const sockets = [];
  const bodyChanges = [];
  const body = {
    layout: { busy: false, facing: 1, cursor: '', x: 450, side: { x: 450, y: 350, reach: 40 }, bubble: { x: 500, y: 400 }, box: { x: 400, y: 300, w: 100, h: 100 } },
    set: (change) => bodyChanges.push(change), cue() {}, talk() {},
  };
  win.requestAnimationFrame = () => 0;
  // scale-slider.js is imported here, in the test's own globals: its frames come from there
  globalThis.requestAnimationFrame ??= () => 0;
  win.fetch = async () => ({ json: async () => [] });
  win.WebSocket = class {
    readyState = 1;
    sent = [];
    constructor(url) { this.url = new URL(url); sockets.push(this); }
    send(data) { this.sent.push(JSON.parse(data)); }
  };
  win.deps = {
    applyTheme: (theme) => { win.document.documentElement.dataset.theme = theme; }, balancedWidth, clamp, f, ICONS, layBeside, tailAt, tailLine, linked: (text, n) => linked(text, n, win.document),
    COO_CSS, mini, normalizeSkin, skinCss,
    createSfx: () => ({ unlock() {}, pop() {}, alert() {}, babble() {}, blub() {}, configure() {}, set() {}, setPan() {}, listenStart() {}, listenEnd() {}, select() {}, tick() {}, ...sfx }),
    createSpeech: () => ({ configure() {}, begin() {}, reveal() { return false; }, stop() {}, active: false, ...speech }),
    textSteps: () => 1,
    loadBody: async () => body, body,
    t, language: () => 'zh', useLanguage: async () => {},
    // the tab's stage (stage.js) is decoration the activity bubble does not depend on
    lightWall() {}, dressFloor() {}, modeButton: () => ({ show() {} }), glowColor: () => null, setGlow() {}, bindAppearance() {}, announcePainted() {},
    createMic: () => ({ start() {}, stop() {} }),
    // the test advances the page's clock itself (`step`)
    runFrames() {},
    fetchLooks, lookAvailable: () => true, lookPicture: () => '', sameLook,
    SIZE, scaleSlider, sizeEcho, restyle, springSize, swapIn, swapOut,
    // hover hints (hints.js) are not what these tests look at
    mountHints() {}, tipOf, tipWithoutNote,
    motionLevel, setMotionChoice, watchMotion, cssMs, growFrom, showHide,
  };
  win.eval(`const { applyTheme, balancedWidth, clamp, f, ICONS, layBeside, tailAt, tailLine, linked, COO_CSS, mini, normalizeSkin, skinCss, createSfx, createSpeech, textSteps, loadBody, t, language, useLanguage, lightWall, dressFloor, modeButton, glowColor, setGlow, bindAppearance, announcePainted, createMic, runFrames, fetchLooks, lookAvailable, lookPicture, sameLook, SIZE, scaleSlider, sizeEcho, restyle, springSize, swapIn, swapOut, mountHints, tipOf, tipWithoutNote, motionLevel, setMotionChoice, watchMotion, cssMs, growFrom, showHide } = window.deps;\n${source}\nbody = window.deps.body; window.page = { onOrder, openInput, openMenu, closeMenu, closeBubble, stepLend, clicksPass, stepWheel, stepSlider, stepFade, inputRects, setBottom, cursor, step: (dt) => { T += dt; stepDialog(dt); stepTalkRead(dt); stepLines(); stepStatus(); layout(dt); }, interactive: () => bubble.matches(UI_SELECTOR), lines: () => lines, overUi: (el) => el.matches(UI_SELECTOR), REPLIED_FADE, UNANSWERED_FADE, MAX_LINES, LINE_FADE };`);
  return { ...win.page, bubble: win.document.querySelector('#bubble'), bodyChanges, doc: win.document, sockets, win };
}

describe('pet page connection', () => {
  it('uses the launch credential and reconnects a replaced desktop window', async () => {
    const p = page({ host: true, hash: '#key=launch-credential' });
    await expect.poll(() => p.sockets.length).toBe(1);
    expect(p.sockets[0].url.searchParams.get('key')).toBe('launch-credential');
    expect(p.sockets[0].url.searchParams.get('host')).toBe('window');
    p.sockets[0].onopen();
    p.sockets[0].onclose({ code: 4000 });
    await expect.poll(() => p.sockets.length).toBe(2);
    expect(p.sockets[1].url.href).toBe(p.sockets[0].url.href);
  });

  it('keeps a replaced browser tab disconnected and omits a fragment credential', async () => {
    const p = page({ hash: '#key=unused' });
    await expect.poll(() => p.sockets.length).toBe(1);
    expect(p.sockets[0].url.searchParams.get('key')).toBeNull();
    expect(p.sockets[0].url.searchParams.get('host')).toBe('tab');
    const timers = [];
    p.win.setTimeout = (fn) => { timers.push(fn); return 0; };
    p.sockets[0].onclose({ code: 4000 });
    for (const timer of timers) timer();
    expect(p.sockets).toHaveLength(1);
  });
});
describe('the talk key and the voice reading a bubble', () => {
  const LINE = '一二三四五六七八九十一二三四五六七八九十';
  const reading = () => {
    const heard = { begun: [], revealed: 0, stopped: 0, babbled: 0 };
    return {
      heard,
      sfx: { babble: () => { heard.babbled++; } },
      speech: { active: true, begin: (text) => heard.begun.push(text), reveal: () => { heard.revealed++; return true; }, stop: () => { heard.stopped++; } },
    };
  };
  const say = (p, id, text) => p.onOrder({ t: 'say', id, beats: [{ text }] });
  const typed = (p) => p.bubble.querySelector('.b-text').textContent.length;

  it('stops the voice at the press and types the rest of the line without sound', () => {
    const { heard, ...voice } = reading();
    const p = page(voice);
    say(p, 'a', LINE); p.step(.01); p.step(.2);
    const revealed = heard.revealed, shown = typed(p);
    expect(revealed).toBeGreaterThan(0);
    p.onOrder({ t: 'talk-key', down: true });
    expect(heard.stopped).toBe(1);
    p.step(.2);
    expect(heard.revealed).toBe(revealed);
    expect(heard.babbled).toBe(0);
    expect(typed(p)).toBeGreaterThan(shown);
  });

  it('keeps a line silent that starts while the key is down, and reads the next one after it lets go', () => {
    const { heard, ...voice } = reading();
    const p = page(voice);
    p.onOrder({ t: 'talk-key', down: true });
    say(p, 'a', '一二三');
    for (let i = 0; i < 12; i++) p.step(1);
    expect(heard.begun).toEqual([]);
    expect(heard.babbled).toBe(0);
    p.onOrder({ t: 'talk-key', down: false });
    say(p, 'b', '四五六'); p.step(.01); p.step(.2);
    expect(heard.begun).toEqual(['四五六']);
  });

  it('keeps a line waiting at the press silent after the key lets go', () => {
    const { heard, ...voice } = reading();
    const p = page(voice);
    say(p, 'a', LINE); p.step(.01); p.step(.2);
    say(p, 'b', '四五六');
    p.onOrder({ t: 'talk-key', down: true });
    p.onOrder({ t: 'talk-key', down: false });
    for (let i = 0; i < 12; i++) p.step(1);
    expect(heard.begun).toEqual([LINE]);
    expect(heard.babbled).toBe(0);
  });

  it('forgets a held key when the socket closes, since its release can no longer arrive', async () => {
    const { heard, ...voice } = reading();
    const p = page(voice);
    await expect.poll(() => p.sockets.length).toBe(1);
    p.onOrder({ t: 'talk-key', down: true });
    p.sockets[0].onclose({ code: 1006 });
    say(p, 'a', LINE); p.step(.01); p.step(.2);
    expect(heard.begun).toEqual([LINE]);
  });
});

describe('hovering a timed bubble', () => {
  const show = (p) => p.onOrder({ t: 'say', id: 's', beats: [{ text: 'Read this' }] });
  const advance = (p, frames) => { for (let i = 0; i < frames; i++) p.step(.05); };

  it('lets a line close when it grows under a stationary pointer', () => {
    const p = page();
    let left = 60;
    p.bubble.getBoundingClientRect = () => ({ left, right: 100, top: 10, bottom: 40 });
    p.cursor.at = { x: 30, y: 20 };
    show(p);
    advance(p, 4);
    expect(p.bubble.hidden).toBe(false);
    left = 10;
    p.cursor.at = { x: 30, y: 20 };
    advance(p, 80);
    expect(p.bubble.hidden).toBe(true);
  });

  it('lets a line close when the cursor report drops out under a stationary pointer', () => {
    const p = page();
    p.bubble.getBoundingClientRect = () => ({ left: 10, right: 100, top: 10, bottom: 40 });
    p.cursor.at = null;
    show(p);
    advance(p, 2);
    p.cursor.at = { x: 30, y: 20 };
    advance(p, 4);
    p.cursor.at = null;
    advance(p, 1);
    p.cursor.at = { x: 30, y: 20 };
    advance(p, 80);
    expect(p.bubble.hidden).toBe(true);
  });

  it('holds a line after the pointer enters until it leaves', () => {
    const p = page();
    p.bubble.getBoundingClientRect = () => ({ left: 10, right: 100, top: 10, bottom: 40 });
    p.cursor.at = { x: 5, y: 20 };
    show(p);
    advance(p, 4);
    p.cursor.at = { x: 30, y: 20 };
    advance(p, 80);
    expect(p.bubble.hidden).toBe(false);
    p.cursor.at = { x: 110, y: 20 };
    advance(p, 80);
    expect(p.bubble.hidden).toBe(true);
  });

  it('lets a guide step with nothing to answer end on time with the pointer inside it', () => {
    const p = page();
    p.bubble.getBoundingClientRect = () => ({ left: 10, right: 100, top: 10, bottom: 40 });
    p.cursor.at = { x: 5, y: 20 };
    p.onOrder({ t: 'dialog', id: 'd', text: 'Read this' });
    advance(p, 4);
    p.cursor.at = { x: 30, y: 20 };
    advance(p, 80);
    expect(p.bubble.hidden).toBe(true);
  });
});

describe('a fixed speech hold', () => {
  it('holds each typed-out part of a line for its seconds, and only for the automatic hold with a question waiting behind', () => {
    const p = page();
    const holdSec = 3;
    p.onOrder({ t: 'prefs', sayBubbleHoldSec: holdSec });
    p.onOrder({ t: 'say', id: 's', beats: [{ text: 'First' }, { text: 'Next' }] });
    // the part types out within the second step, where its hold starts
    p.step(.01); p.step(1);
    p.step(holdSec - .1);
    expect(p.bubble.textContent).toBe('First');
    p.step(.2); p.step(1);
    expect(p.bubble.textContent).toBe('Next');
    p.onOrder({ t: 'ask', id: 'q', question: 'Go on?', options: ['Yes'] });
    // the automatic hold of a line's last part at bubble speed 1, as stepDialog sets it
    const auto = 1.6 + 'Next'.length * .07;
    p.step(auto - .1);
    expect(p.bubble.textContent).toBe('Next');
    p.step(.2); p.step(.01);
    expect(p.bubble.classList.contains('ask')).toBe(true);
  });
});

describe('bubbles fitted again', () => {
  it('a size changed while a line types keeps what is typed of it, and the line types on', () => {
    const p = page();
    p.onOrder({ t: 'say', id: 's', beats: [{ text: 'A line long enough to be typed for a while' }] });
    p.step(.01); p.step(.5);
    const typed = p.bubble.querySelector('.b-text').textContent;
    expect(typed.length).toBeGreaterThan(0);
    p.onOrder({ t: 'prefs', bubbleSize: 1.2, fontSize: 1.3 });
    expect(p.bubble.querySelector('.b-text').textContent).toBe(typed);
    p.step(3);
    expect(p.bubble.querySelector('.b-text').textContent).toBe('A line long enough to be typed for a while');
  });
});

const read = { kind: 'read', text: '在看', detail: '日记.md' };
const think = { kind: 'think', text: '' };
const show = (p, status) => p.onOrder({ t: 'status', status });

describe('activity in the shared speech bubble', () => {
  it('shows activity by default and applies the switch without changing the thinking face', () => {
    const p = page();
    show(p, think); p.step(1);
    expect(p.bubble.getAttribute('aria-label')).toBe(t('status.thinking'));
    expect(p.bubble.hidden).toBe(false);
    expect(p.bodyChanges).toContainEqual({ thinking: true, status: 'think' });
    p.onOrder({ t: 'prefs', statusBubble: false }); p.step(.01);
    expect(p.bubble.hidden).toBe(true);
    p.onOrder({ t: 'prefs', statusBubble: true }); p.step(.01);
    expect(p.bubble.getAttribute('aria-label')).toBe(t('status.thinking'));
    expect(p.bubble.hidden).toBe(false);
    expect(p.bodyChanges.filter(c => 'thinking' in c)).toEqual([{ thinking: true, status: 'think' }]);
  });

  it('applies init and prefs to the body immediately, but waits .6 seconds before showing thought', () => {
    const p = page();
    p.onOrder({ t: 'init', status: think, statusBubble: true });
    expect(p.bodyChanges).toContainEqual({ thinking: true, status: 'think' });
    p.step(.59);
    expect(p.bubble.hidden).toBe(true);
    p.step(.02);
    expect(p.bubble.getAttribute('aria-label')).toBe(t('status.thinking'));
    expect(p.bubble.classList.contains('status')).toBe(true);
    p.onOrder({ t: 'prefs', status: think, statusBubble: false });
    p.step(.01);
    expect(p.bubble.hidden).toBe(true);
    expect(p.bodyChanges.filter(c => 'thinking' in c)).toEqual([{ thinking: true, status: 'think' }]);
  });

  it('never flashes thought for a quick reply', () => {
    const p = page();
    show(p, think); p.step(.18);
    show(p, null); p.step(1);
    expect(p.bubble.hidden).toBe(true);
  });

  it('holds each activity for 1.2 seconds, then replaces it or fades for .2 seconds', () => {
    const p = page();
    show(p, read); p.step(.01);
    show(p, { kind: 'write', text: '在写' }); p.step(1.19);
    expect(p.bubble.dataset.kind).toBe('read');
    p.step(.02);
    expect(p.bubble.dataset.kind).toBe('write');
    show(p, null); p.step(1.19);
    expect(p.bubble.classList.contains('fading')).toBe(false);
    p.step(.02);
    expect(p.bubble.classList.contains('fading')).toBe(true);
    p.step(.21);
    expect(p.bubble.hidden).toBe(true);
  });

  it('updates detail and count in place without restarting the icon', () => {
    const p = page();
    show(p, read); p.step(.01);
    const icon = p.bubble.querySelector('svg');
    show(p, { ...read, detail: '<记忆>.md', count: 3 }); p.step(.01);
    expect(p.bubble.querySelector('svg')).toBe(icon);
    expect(p.bubble.textContent).toBe('在看 · <记忆>.md 和另外 2 个');
    expect(p.bubble.querySelector('记忆')).toBeNull();
  });

  it('speech takes the same element immediately, stays above incoming status and returns to the latest activity', () => {
    const p = page();
    show(p, read); p.step(.01);
    expect(p.interactive()).toBe(false);
    p.onOrder({ t: 'say', id: 's', beats: [{ text: '你好', actions: [], anchors: [] }] });
    p.step(.01);
    expect(p.bubble.classList.contains('say')).toBe(true);
    expect(p.bubble.classList.contains('status')).toBe(false);
    expect(p.bubble.hasAttribute('aria-label')).toBe(false);
    expect(p.interactive()).toBe(true);
    show(p, { kind: 'search', text: '在搜' }); p.step(.01);
    expect(p.bubble.classList.contains('say')).toBe(true);
    expect(p.doc.querySelectorAll('.status')).toHaveLength(0);
    p.closeBubble(); p.step(.01);
    expect(p.bubble.dataset.kind).toBe('search');
    expect(p.interactive()).toBe(false);
  });

  it('turns an address in speech into a link once it has typed out', () => {
    const p = page();
    p.onOrder({ t: 'say', id: 's', beats: [{ text: '来 https://github.com/Pal-AI-Lab/Coopanion 点星', actions: [], anchors: [] }] });
    p.step(.01); p.step(.5);
    expect(p.bubble.querySelector('a')).toBeNull();
    p.step(3);
    expect(p.bubble.querySelector('a')?.getAttribute('href')).toBe('https://github.com/Pal-AI-Lab/Coopanion');
  });

  it.each(['ask', 'confirm', 'dialog', 'input', 'listen'])('%s takes priority over activity', (kind) => {
    const p = page();
    show(p, read); p.step(.01);
    if (kind === 'input') p.openInput();
    else if (kind === 'listen') p.onOrder({ t: 'listen', phase: 'start' });
    else if (kind === 'dialog') p.onOrder({ t: 'dialog', id: 'd', text: '你好', input: { kind: 'text', submit: '好' } });
    else p.onOrder({ t: kind, id: 'q', question: '继续吗', options: ['继续'] });
    p.step(.01);
    show(p, think); p.step(.7);
    expect(p.bubble.hidden || !p.bubble.classList.contains('status')).toBe(true);
    p.onOrder({ t: 'prefs', status: think, statusBubble: false }); p.step(.01);
    if (kind !== 'listen') expect(p.bubble.hidden).toBe(false);
  });
});

describe("the person's lines above Coo", () => {
  const up = (p) => p.lines().filter((l) => l.fadeAt === null);
  const said = (p, text, cursor) => p.onOrder({ t: 'said', via: 'chat', text, images: 0, cursor });

  it("a line stays while Coo works on it and while its reply is typed, and fades REPLIED_FADE seconds after the reply is written out, before the reply closes", () => {
    const p = page();
    p.onOrder({ t: 'listen', phase: 'start' });
    p.onOrder({ t: 'listen', phase: 'heard', text: '今天天气怎么样' });
    show(p, think);
    // thinking for longer than an unanswered line lasts
    p.step(p.UNANSWERED_FADE + 1);
    expect(up(p)).toHaveLength(1);
    p.onOrder({ t: 'say', id: 's', beats: [{ text: '晴天', actions: [], anchors: [] }] });
    show(p, null);
    p.step(.01);
    expect(p.bubble.classList.contains('say')).toBe(true);
    for (let i = 0; i < 200 && p.bubble.querySelector('.b-text')?.textContent !== '晴天'; i++) { p.step(.05); expect(up(p)).toHaveLength(1); }
    p.step(p.REPLIED_FADE - .1);
    expect(up(p)).toHaveLength(1);
    p.step(.2);
    expect(up(p)).toHaveLength(0);
    expect(p.bubble.hidden).toBe(false);
  });

  it('holds MAX_LINES lines at most: past it the oldest fades even while Coo works on it, and the newest stays', () => {
    const p = page();
    show(p, think);
    for (let i = 1; i <= p.MAX_LINES + 1; i++) { said(p, `第 ${i} 句`, i); p.step(.01); }
    expect(up(p).map((l) => l.cursor)).toEqual(Array.from({ length: p.MAX_LINES }, (_, i) => i + 2));
  });

  it('a click closes a settled line, which then lets the pointer through; a line being heard closes only by its cancel button', () => {
    const p = page();
    said(p, '在吗', 1);
    p.onOrder({ t: 'listen', phase: 'start' });
    p.step(.01);
    const [sent, heard] = p.lines();
    heard.el.click();
    expect(heard.fadeAt).toBeNull();
    expect(p.overUi(sent.el)).toBe(true);
    sent.el.click();
    expect(sent.fadeAt).not.toBeNull();
    expect(p.overUi(sent.el)).toBe(false);
  });

  it('stacks the lines above Coo, the newest lowest, with no side picked from where Coo faces', () => {
    const p = page();
    show(p, think);
    for (let i = 1; i <= 3; i++) { said(p, `第 ${i} 句`, i); p.step(.01); }
    const tops = p.lines().map((l) => parseFloat(l.el.style.top));
    expect(tops.every((top) => top < 400)).toBe(true);
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    // centred over Coo's head (the body's layout.bubble.x; jsdom lays everything out zero wide)
    expect(p.lines().map((l) => l.el.style.left)).toEqual(['500px', '500px', '500px']);
    expect(p.doc.querySelector('#trail')).toBeNull();
  });

  it('with a fixed hold a line fades that many seconds after it settled, even while Coo still works on it', () => {
    const p = page();
    const holdSec = 3;
    p.onOrder({ t: 'prefs', saidBubbleHoldSec: holdSec });
    show(p, think);
    said(p, '在吗', 1);
    p.step(holdSec - .1);
    expect(up(p)).toHaveLength(1);
    p.step(.2);
    expect(up(p)).toHaveLength(0);
  });

  it('with the switch off nothing typed or sent stays, and a heard line fades once it is settled', () => {
    const p = page();
    said(p, '留着', 1); p.step(.01);
    p.onOrder({ t: 'prefs', saidBubbles: false });
    expect(up(p)).toHaveLength(0);
    said(p, '在吗', 2);
    expect(p.lines().filter((l) => l.cursor === 2)).toHaveLength(0);
    p.onOrder({ t: 'listen', phase: 'start' });
    expect(up(p)).toHaveLength(1);
    p.onOrder({ t: 'listen', phase: 'heard', text: '今天天气怎么样' });
    expect(up(p)).toHaveLength(0);
  });
});

describe('recording transcript bubbles', () => {
  it('updates only the original visible settled line without completing twice or reviving dismissed lines', () => {
    let completed = 0;
    const p = page({ sfx: { listenEnd: () => { completed++; } } });
    p.onOrder({ t: 'prefs', saidBubbles: true });
    const heard = (id) => p.onOrder({ t: 'listen', phase: 'heard', recordingId: id, text: 'Recording sent' });
    const update = (id, text) => p.onOrder({ t: 'listen', phase: 'recording-text', recordingId: id, text });
    p.onOrder({ t: 'listen', phase: 'start' });
    heard('first');
    const first = p.lines()[0], settledAt = first.settledAt;
    p.step(.1);
    p.onOrder({ t: 'listen', phase: 'start' });
    const second = p.lines()[1];
    update('first', 'first words');
    expect(p.lines()).toHaveLength(2);
    expect(first.text).toBe('first words');
    expect(first.el.textContent).toContain('first words');
    expect(first.settledAt).toBe(settledAt);
    expect(second.live).toBe(true);
    expect(completed).toBe(1);
    heard('second');
    expect(p.lines()[1]).toBe(second);
    update('second', 'second words');
    expect(second.text).toBe('second words');
    expect(completed).toBe(2);
    first.el.click();
    expect(first.fadeAt).not.toBeNull();
    update('first', 'dismissed');
    update('unknown', 'never received');
    expect(first.text).toBe('first words');
    expect(p.lines()).toHaveLength(2);
    expect(completed).toBe(2);
  });
});

describe('look wheel over the dress button', () => {
  /** A dress button on the page at (0, 0), which jsdom lays out with no size. */
  function dressButton(p) {
    const b = p.doc.querySelector('.menu').appendChild(p.doc.createElement('button'));
    b.dataset.action = 'dress';
    Object.defineProperty(b, 'offsetParent', { value: p.doc.body });
  }
  const flush = () => new Promise((resolve) => setTimeout(resolve));
  async function frames(p, n = 5) { for (let i = 0; i < n; i++) { p.stepWheel(); await flush(); } }
  const over = (p) => { p.cursor.at = { x: 0, y: 0 }; };
  const off = (p) => { p.cursor.at = { x: 900, y: 900 }; };
  const wheel = (p) => p.doc.querySelector('#wheel');

  it.each([
    ['an empty list', async () => []],
    ['a failed read', async () => { throw new Error('read failed'); }],
  ])('reads the favourites once per hover after %s (the number of reads is the behavior)', async (_, answer) => {
    let reads = 0;
    const p = page({ fetchLooks: () => { reads++; return answer(); } });
    dressButton(p);
    over(p);
    await frames(p);
    expect(reads).toBe(1);
    expect(wheel(p).hidden).toBe(true);
    off(p);
    await frames(p, 1);
    over(p);
    await frames(p);
    expect(reads).toBe(2);
  });

  it('never shows with the size slider, also when the slider opened while the favourites were being read', async () => {
    let answer;
    const p = page({ host: true, fetchLooks: () => new Promise((resolve) => { answer = resolve; }) });
    p.onOrder({ t: 'prefs', hoverButtons: ['size'] });
    dressButton(p);
    over(p);
    await frames(p, 1);
    p.doc.querySelector('#tools [data-action="size"]').click();
    answer([{ id: 'a', name: 'a', skin: {} }]);
    const sizer = p.doc.querySelector('.head-slider[data-kind="size"]');
    const open = (el) => !el.hidden && !el.classList.contains('leaving');
    for (let i = 0; i < 5; i++) {
      await frames(p, 1);
      expect(open(sizer) && open(wheel(p))).toBe(false);
    }
  });

  it('leaves a pinned slider in place over a dress button, dragged or let go, without reading the favourites (the number of reads is the behavior)', async () => {
    let reads = 0;
    const p = page({ host: true, fetchLooks: async () => { reads++; return [{ id: 'a', name: 'a', skin: {} }]; } });
    p.onOrder({ t: 'prefs', hoverButtons: ['size'] });
    dressButton(p);
    p.doc.querySelector('#tools [data-action="size"]').click();
    const bar = p.doc.querySelector('.head-slider[data-kind="size"] .pet-scale');
    bar.setPointerCapture = () => {};
    bar.dispatchEvent(new p.win.MouseEvent('pointerdown', { clientX: 10, button: 0, buttons: 1, bubbles: true }));
    over(p);
    await frames(p);
    expect(reads).toBe(0);
    expect(wheel(p).hidden).toBe(true);
    // let go with the pointer still on the dress button: the pinned slider keeps the place
    bar.dispatchEvent(new p.win.MouseEvent('pointerup', { clientX: 10, button: 0, bubbles: true }));
    await frames(p);
    expect(reads).toBe(0);
    expect(wheel(p).hidden).toBe(true);
    expect(p.doc.querySelector('.head-slider[data-kind="size"]').classList.contains('leaving')).toBe(false);
  });

  it('reads again when the pointer left while a bubble was showing', async () => {
    let reads = 0;
    const p = page({ fetchLooks: async () => { reads++; return []; } });
    dressButton(p);
    over(p);
    await frames(p);
    p.bubble.hidden = false;
    off(p);
    await frames(p, 1);
    over(p);
    p.bubble.hidden = true;
    await frames(p);
    expect(reads).toBe(2);
  });

  it('keeps the look it opened on at the head of the row after a favourite of another size is put on', async () => {
    const fox = { figure: 'coo', palette: 'fox' };
    const p = page({ fetchLooks: async () => [{ id: 'a', name: 'a', skin: fox, scale: 2 }], sameLook: realSameLook });
    dressButton(p);
    over(p);
    await frames(p);
    expect([...wheel(p).children].map((b) => b.classList.contains('worn'))).toEqual([true, false]);
    // the favourite goes on at its size and the row closes, as when the dress button moved from under the pointer
    p.onOrder({ t: 'prefs', skin: fox, scale: 2 });
    off(p);
    p.step(1);
    await frames(p, 1);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(wheel(p).hidden).toBe(true);
    over(p);
    await frames(p);
    expect([...wheel(p).children].map((b) => [b.classList.contains('worn'), b.classList.contains('on')])).toEqual([[true, false], [false, true]]);
  });

  it('opens the row with one read when there are favourites', async () => {
    let reads = 0;
    const p = page({ fetchLooks: async () => { reads++; return [{ skin: {} }]; } });
    dressButton(p);
    over(p);
    await frames(p);
    expect(reads).toBe(1);
    expect(wheel(p).hidden).toBe(false);
  });
});

describe('the size the body is drawn at', () => {
  const drawnS = (p) => p.bodyChanges.filter((c) => c.bounds).at(-1)?.bounds.S;

  it('follows the size setting on the desktop and stays at size 1 in a tab, as a preview', () => {
    const desk = page({ host: true });
    desk.onOrder({ t: 'prefs', scale: 3 });
    expect(drawnS(desk)).toBeCloseTo(.42 * 3);
    const tab = page();
    tab.onOrder({ t: 'prefs', scale: 3 });
    tab.step(1);
    expect(drawnS(tab)).toBeCloseTo(.42);
  });
});

describe('the size slider pinned by a click on its button', () => {
  const sizerEl = (p) => p.doc.querySelector('.head-slider[data-kind="size"]');
  const shown = (p) => !sizerEl(p).hidden && !sizerEl(p).classList.contains('leaving');

  it('stays open with the pointer away until a press elsewhere, and a second click closes it', () => {
    const p = page({ host: true });
    p.onOrder({ t: 'prefs', hoverButtons: ['size'] });
    const button = p.doc.querySelector('#tools [data-action="size"]');
    button.click();
    expect(shown(p)).toBe(true);
    expect(button.classList.contains('on')).toBe(true);
    p.cursor.at = null;
    for (let i = 0; i < 6; i++) { p.step(.5); p.stepSlider(); }
    expect(shown(p)).toBe(true);
    p.doc.body.dispatchEvent(new p.win.MouseEvent('pointerdown', { bubbles: true }));
    expect(shown(p)).toBe(false);
    expect(button.classList.contains('on')).toBe(false);
    expect(button.classList.contains('off')).toBe(false);
    button.click();
    expect(shown(p)).toBe(true);
    button.click();
    expect(shown(p)).toBe(false);
  });

  it('stays while the pointer crosses the transparency button, which takes the place only when clicked', () => {
    const p = page({ host: true });
    p.onOrder({ t: 'prefs', hoverButtons: ['size', 'fade'] });
    const size = p.doc.querySelector('#tools [data-action="size"]'), fade = p.doc.querySelector('#tools [data-action="fade"]');
    // jsdom lays nothing out: the transparency button is placed by hand
    Object.defineProperty(fade, 'offsetParent', { value: p.doc.body });
    fade.getBoundingClientRect = () => ({ left: 100, right: 138, top: 100, bottom: 138 });
    const fader = p.doc.querySelector('.head-slider[data-kind="fade"]');
    size.click();
    p.cursor.at = { x: 119, y: 119 };
    for (let i = 0; i < 4; i++) { p.step(.2); p.stepSlider(); }
    expect([shown(p), fader.hidden]).toEqual([true, true]);
    fade.click();
    expect([shown(p), fader.hidden, fade.classList.contains('on')]).toEqual([false, false, true]);
  });

  it('gives the place up at once to a confirmation, the pointer still on the pet', () => {
    const p = page({ host: true });
    p.onOrder({ t: 'prefs', hoverButtons: ['size'] });
    p.doc.querySelector('#tools [data-action="size"]').click();
    p.cursor.at = { x: 450, y: 350 };
    p.onOrder({ t: 'confirm', id: 'c', question: 'Go on?', options: ['Yes', 'No'] });
    p.step(.1);
    p.stepSlider();
    expect([p.bubble.hidden, p.bubble.classList.contains('ask'), shown(p)]).toEqual([false, true, false]);
  });

  it('keeps the thinking bubble away while it shows, and brings it back once it goes if Coo still thinks', () => {
    const p = page({ host: true });
    p.onOrder({ t: 'prefs', hoverButtons: ['size'], statusBubble: true });
    const size = p.doc.querySelector('#tools [data-action="size"]');
    size.click();
    p.onOrder({ t: 'status', status: { kind: 'think', text: '' } });
    p.step(1);
    expect(p.bubble.hidden).toBe(true);
    size.click();
    p.step(.1);
    expect([p.bubble.hidden, p.bubble.classList.contains('status')]).toEqual([false, true]);
  });

  it("holds back what Coo says while the pointer is on the pet's controls, and lets it take the place once the pointer is gone", () => {
    const p = page({ host: true });
    p.onOrder({ t: 'prefs', hoverButtons: ['size'] });
    p.doc.querySelector('#tools [data-action="size"]').click();
    // on the body, among the pet's controls
    p.cursor.at = { x: 450, y: 350 };
    p.onOrder({ t: 'say', id: 's', beats: [{ text: 'Later' }] });
    p.step(1);
    expect(p.bubble.hidden).toBe(true);
    // the pointer gone, the line comes and the pinned slider gives way
    p.cursor.at = { x: 900, y: 900 };
    p.step(.1);
    p.stepSlider();
    expect([p.bubble.hidden, p.bubble.classList.contains('say'), shown(p)]).toEqual([false, true, false]);
  });
});

describe('the size slider opened by hovering its button', () => {
  it('stays while the pointer is among the pet\'s controls, on the body or another hover button, and goes once it is off them', () => {
    const p = page({ host: true });
    p.onOrder({ t: 'prefs', hoverButtons: ['size', 'chat'] });
    const tools = p.doc.querySelector('#tools'), button = tools.querySelector('[data-action="size"]');
    // jsdom lays nothing out: the size button is at the page's top left
    Object.defineProperty(button, 'offsetParent', { value: p.doc.body });
    const sizerEl = p.doc.querySelector('.head-slider[data-kind="size"]');
    const shown = () => !sizerEl.hidden && !sizerEl.classList.contains('leaving');
    /** The pointer at `at` for two seconds, longer than the slider waits once the pointer is off the controls. */
    const rest = (at) => { p.cursor.at = at; for (let i = 0; i < 4; i++) { p.step(.5); p.stepSlider(); } };
    p.cursor.at = { x: 0, y: 0 };
    p.stepSlider();
    expect(shown()).toBe(true);
    // on the body (its box is 400–500 × 300–400), on the way up to the slider
    rest({ x: 450, y: 350 });
    expect(shown()).toBe(true);
    // on the hover buttons, right of the body
    tools.hidden = false;
    tools.getBoundingClientRect = () => ({ left: 600, right: 650, top: 300, bottom: 400 });
    rest({ x: 625, y: 380 });
    expect(shown()).toBe(true);
    p.cursor.at = { x: 900, y: 900 };
    p.step(.5);
    p.stepSlider();
    expect(shown()).toBe(false);
  });
});

describe('the transparency', () => {
  const opacity = (p) => p.doc.documentElement.style.getPropertyValue('--pet-opacity');
  /** A pet window that says when the transparency during full screen holds, through `fullscreen(on)`. */
  const desk = () => {
    let told = () => {};
    const p = page({ host: { onFullscreenFade: (cb) => { told = cb; }, fadeWhenFullscreen() {} } });
    return { ...p, fullscreen: (on) => told(on) };
  };
  const sent = (p) => p.sockets.flatMap((s) => s.sent).filter((m) => m.t === 'prefs' || m.t === 'control');
  const key = (p, el, k) => el.dispatchEvent(new p.win.KeyboardEvent('keydown', { key: k, bubbles: true }));

  it('fades the body to the setting on screen, the full screen one while it holds, and keeps it while the typing box is open', () => {
    const p = desk();
    p.onOrder({ t: 'prefs', fade: 30, fullscreenFade: 60 });
    p.stepFade();
    expect(Number(opacity(p))).toBeCloseTo(.7);
    p.fullscreen(true);
    p.stepFade();
    expect(Number(opacity(p))).toBeCloseTo(.4);
    p.openInput();
    p.stepFade();
    expect(Number(opacity(p))).toBeCloseTo(.4);
    p.closeBubble();
    p.fullscreen(false);
    p.stepFade();
    expect(Number(opacity(p))).toBeCloseTo(.7);
  });

  it('leaves a browser tab opaque', () => {
    const p = page();
    p.onOrder({ t: 'prefs', fade: 30 });
    p.stepFade();
    expect(opacity(p)).toBe('');
  });

  it('its slider sets the setting on screen, the usual one or the one during full screen, and sends it', async () => {
    const p = desk();
    await expect.poll(() => p.sockets.length).toBe(1);
    p.onOrder({ t: 'prefs', hoverButtons: ['fade'], fade: 30, fullscreenFade: 60 });
    p.doc.querySelector('#tools [data-action="fade"]').click();
    const bar = p.doc.querySelector('.head-slider[data-kind="fade"] .pet-scale');
    expect(bar.getAttribute('aria-valuemax')).toBe('95');
    key(p, bar, 'ArrowRight');
    p.fullscreen(true);
    key(p, bar, 'ArrowLeft');
    expect(sent(p)).toEqual([{ t: 'prefs', fade: 35 }, { t: 'prefs', fullscreenFade: 55 }]);
    // the knob shows the one on screen
    expect(p.doc.querySelector('.head-slider[data-kind="fade"] .hs-value').textContent).toBe('55%');
  });
});

describe('the sliders over the head, frame by frame', () => {
  /** A pet window with the size and transparency buttons side by side (jsdom lays nothing out). */
  const desk = () => {
    const p = page({ host: true });
    p.onOrder({ t: 'prefs', hoverButtons: ['size', 'fade'] });
    for (const [id, left] of [['size', 0], ['fade', 100]]) {
      const b = p.doc.querySelector(`#tools [data-action="${id}"]`);
      Object.defineProperty(b, 'offsetParent', { value: p.doc.body });
      b.getBoundingClientRect = () => ({ left, right: left + 40, top: 0, bottom: 40 });
    }
    return p;
  };
  const state = (p, kind) => {
    const el = p.doc.querySelector(`.head-slider[data-kind="${kind}"]`), c = el.classList;
    return el.hidden ? 'hidden' : c.contains('leaving') ? 'leaving' : c.contains('entering') ? 'entering' : 'shown';
  };
  /** The states of both sliders over `n` frames with the pointer at `at`. */
  const rest = (p, at, n = 8) => {
    p.cursor.at = at;
    const seen = [];
    for (let i = 0; i < n; i++) { p.step(1 / 60); p.stepSlider(); seen.push(`${state(p, 'size')}/${state(p, 'fade')}`); }
    return [...new Set(seen)];
  };

  it('opens once and holds still while the pointer rests on its button', () => {
    const p = desk();
    expect(rest(p, { x: 20, y: 20 })).toEqual(['entering/hidden']);
  });

  it('moving to the other button, the one there leaves with its animation as the other enters with its own', async () => {
    const p = desk();
    rest(p, { x: 20, y: 20 });
    expect(rest(p, { x: 120, y: 20 }, 1)).toEqual(['leaving/entering']);
    await new Promise((r) => setTimeout(r, 200));
    expect(rest(p, { x: 120, y: 20 })).toEqual(['hidden/entering']);
    expect(rest(p, { x: 20, y: 20 }, 1)).toEqual(['entering/leaving']);
  });

  it('a slider pinned by a click stays with the other kind hovered, gives the place up to it clicked, and each bar keeps its own range', () => {
    const p = desk();
    const size = p.doc.querySelector('#tools [data-action="size"]'), fade = p.doc.querySelector('#tools [data-action="fade"]');
    size.click();
    expect(size.classList.contains('on')).toBe(true);
    expect(rest(p, { x: 120, y: 20 }, 1)).toEqual(['entering/hidden']);
    expect(size.classList.contains('on')).toBe(true);
    fade.click();
    expect(rest(p, { x: 120, y: 20 }, 1)).toEqual(['leaving/entering']);
    expect([size.classList.contains('on'), fade.classList.contains('on')]).toEqual([false, true]);
    const max = (kind) => p.doc.querySelector(`.head-slider[data-kind="${kind}"] .pet-scale`).getAttribute('aria-valuemax');
    expect([max('size'), max('fade')]).toEqual(['10', '95']);
  });

  it('unpinned by a click with the pointer still on its button, it stays until the pointer goes', () => {
    const p = desk();
    const size = p.doc.querySelector('#tools [data-action="size"]');
    rest(p, { x: 20, y: 20 });
    size.click();
    size.click();
    expect(size.classList.contains('on')).toBe(false);
    expect(rest(p, { x: 20, y: 20 })).toEqual(['entering/hidden']);
    expect(rest(p, { x: 900, y: 900 }, 30).at(-1)).toBe('leaving/hidden');
  });
});

describe('the computer use button', () => {
  const sent = (p) => p.sockets.flatMap((s) => s.sent).filter((m) => m.t === 'prefs' || m.t === 'control');

  it('shows whether computer use is on; on, a click switches it off, and off, a click asks for the settings window\'s switch', async () => {
    const p = page({ host: true });
    await expect.poll(() => p.sockets.length).toBe(1);
    p.onOrder({ t: 'prefs', hoverButtons: ['cua'], cua: { on: false, canOpen: false } });
    expect(p.doc.querySelector('#tools [data-action="cua"]')).toBeNull();
    p.onOrder({ t: 'prefs', cua: { on: true, canOpen: true } });
    const button = p.doc.querySelector('#tools [data-action="cua"]');
    expect(button.getAttribute('aria-pressed')).toBe('true');
    button.click();
    expect(button.getAttribute('aria-pressed')).toBe('false');
    button.click();
    expect(sent(p)).toEqual([{ t: 'prefs', cua: false }, { t: 'control', action: 'cua' }]);
  });

  it('switches computer use on as well once the risks were confirmed', async () => {
    const p = page({ host: true });
    await expect.poll(() => p.sockets.length).toBe(1);
    p.onOrder({ t: 'prefs', hoverButtons: ['cua'], cua: { on: false, confirmed: true, canOpen: true } });
    const button = p.doc.querySelector('#tools [data-action="cua"]');
    expect(button.getAttribute('aria-label')).toBe(t('action.cuaOff'));
    button.click();
    expect(button.getAttribute('aria-pressed')).toBe('true');
    button.click();
    expect(sent(p)).toEqual([{ t: 'prefs', cua: true }, { t: 'prefs', cua: false }]);
  });

  it('in the menu, its tile shows computer use off once a click switched it off', () => {
    const p = page({ host: true });
    p.onOrder({ t: 'prefs', hoverButtons: ['cua'], cua: { on: true, canOpen: true } });
    p.openMenu();
    const tile = p.doc.querySelector('.menu [data-action="cua"]');
    tile.click();
    expect(tile.getAttribute('aria-pressed')).toBe('false');
  });
});

describe('the voice button', () => {
  it('is muted while voice input is on and the recognizer is not ready, as a hover button and in the menu alike', () => {
    const p = page({ host: true });
    p.onOrder({ t: 'prefs', hoverButtons: ['voice'], voice: { enabled: true, ready: false } });
    p.openMenu();
    const hover = p.doc.querySelector('#tools [data-action="voice"]'), tile = p.doc.querySelector('.menu [data-action="voice"]');
    expect([hover.classList.contains('waiting'), tile.classList.contains('waiting')]).toEqual([true, true]);
    p.onOrder({ t: 'prefs', voice: { enabled: true, ready: true } });
    expect([hover.classList.contains('waiting'), tile.classList.contains('waiting')]).toEqual([false, false]);
  });
});

describe("closing Coo's line with a click", () => {
  const beat = (text) => ({ text, actions: [], anchors: [] });
  const click = (p, el = p.bubble) => el.dispatchEvent(new p.win.MouseEvent('click', { bubbles: true }));

  it('ends the whole line: the voice stops, the later beats never show, and the next line follows', async () => {
    let stopped = 0;
    const p = page({ speech: { stop: () => { stopped++; } } });
    await expect.poll(() => p.sockets.length).toBe(1);
    p.onOrder({ t: 'say', id: 'a', beats: [beat('第一段'), beat('第二段')] });
    p.onOrder({ t: 'say', id: 'b', beats: [beat('下一句')] });
    p.step(.01); p.step(.5);
    expect(p.bubble.textContent).toBe('第一段');
    const before = stopped;
    click(p);
    expect(stopped).toBe(before + 1);
    expect(p.bubble.classList.contains('fading')).toBe(true);
    // a second click while it fades changes nothing
    click(p);
    expect(stopped).toBe(before + 1);
    // the World hears of it once, so its queue counts from now
    expect(p.sockets.flatMap((s) => s.sent).filter((m) => m.t === 'skipped')).toEqual([{ t: 'skipped', id: 'a' }]);
    p.step(p.LINE_FADE); p.step(.01); p.step(1);
    expect(p.bubble.textContent).toBe('下一句');
    expect(p.bubble.classList.contains('fading')).toBe(false);
  });

  it('opens a link in the line without closing it', () => {
    const p = page();
    p.onOrder({ t: 'say', id: 's', beats: [beat('来 https://example.com 看看')] });
    p.step(.01); p.step(3);
    click(p, p.bubble.querySelector('a'));
    p.step(p.LINE_FADE);
    expect(p.bubble.hidden).toBe(false);
    expect(p.bubble.classList.contains('fading')).toBe(false);
  });

  it('leaves a question alone: only its close button or an answer ends it', () => {
    const p = page();
    p.onOrder({ t: 'ask', id: 'q', question: '继续吗', options: ['继续'] });
    p.step(.01); p.step(1);
    click(p);
    p.step(p.LINE_FADE);
    expect(p.bubble.classList.contains('ask')).toBe(true);
    expect(p.bubble.hidden).toBe(false);
  });
});

describe('the alert for a confirmation', () => {
  it('plays once when a confirmation shows, and a question opens with the plain pop', () => {
    const played = [];
    const p = page({ sfx: { alert: () => played.push('alert'), pop: () => played.push('pop') } });
    p.onOrder({ t: 'confirm', id: 'k', question: '可以吗', options: ['可以', '不行'] });
    p.step(.01); p.step(2);
    expect(played).toEqual(['alert']);
    p.bubble.querySelector('.b-close').click();
    p.onOrder({ t: 'ask', id: 'q', question: '继续吗', options: ['继续'] });
    p.step(.01); p.step(2);
    expect(played).toEqual(['alert', 'pop']);
  });
});

describe('a countdown in the activity bubble', () => {
  const clock = (p) => {
    let now = 0;
    p.win.Date.now = () => now;
    return (seconds) => { now += seconds * 1000; p.step(.01); };
  };
  const wait = { kind: 'wait', text: '在等待', endsAt: 3000 };

  it('shows the whole seconds left and drops the number when they run out', () => {
    const p = page();
    const pass = clock(p);
    show(p, wait); pass(0);
    expect(p.bubble.textContent).toBe(`在等待 · ${t('status.seconds', { seconds: 3 })}`);
    pass(1.2);
    expect(p.bubble.textContent).toBe(`在等待 · ${t('status.seconds', { seconds: 2 })}`);
    pass(2);
    expect(p.bubble.textContent).toBe('在等待');
  });

  it('keeps counting when only the number of calls beside it changes', () => {
    const p = page();
    const pass = clock(p);
    show(p, wait); pass(0);
    pass(1.2);
    show(p, { ...wait, count: 2 }); pass(0);
    expect(p.bubble.textContent).toBe(`在等待 · ${t('status.seconds', { seconds: 2 })}${t('status.more', { others: 1 })}`);
  });

  it('keeps the seconds out of what a screen reader hears, so it is read once', () => {
    const p = page();
    const pass = clock(p);
    show(p, wait); pass(0);
    const read = () => {
      const text = p.bubble.querySelector('.status-text').cloneNode(true);
      for (const hidden of text.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
      return [p.bubble.getAttribute('aria-label'), text.textContent];
    };
    const first = read();
    pass(1.2);
    expect(read()).toEqual(first);
    expect(first).toEqual(['在等待', '在等待']);
  });

  it('counts to the end it was given, however late the status arrives', () => {
    const p = page();
    const pass = clock(p);
    pass(1.5);
    show(p, wait); pass(0);
    expect(p.bubble.textContent).toBe(`在等待 · ${t('status.seconds', { seconds: 2 })}`);
  });

  it('keeps counting while a line holds the bubble', () => {
    const p = page();
    const pass = clock(p);
    p.onOrder({ t: 'say', id: 's', beats: [{ text: '好', actions: [], anchors: [] }] });
    pass(0);
    show(p, wait);
    pass(1.5);
    p.closeBubble(); pass(0);
    expect(p.bubble.textContent).toBe(`在等待 · ${t('status.seconds', { seconds: 2 })}`);
  });
});

describe('click-through paused', () => {
  const setup = async () => {
    const lent = [];
    const p = page({ host: { lendClicks: (on) => lent.push(on), clickThrough() {} } });
    await expect.poll(() => p.sockets.length).toBe(1);
    p.sockets[0].onopen();
    p.onOrder({ t: 'prefs', clickThrough: true, hoverButtons: ['chat', 'through'] });
    return { p, lent };
  };

  it('the right-click menu opened while the key was held keeps clicks on the pet until it closes', async () => {
    const { p, lent } = await setup();
    expect(p.clicksPass()).toBe(true);
    p.onOrder({ t: 'throughPause', on: true });
    expect(lent).toEqual([true]);
    p.openMenu();
    p.onOrder({ t: 'throughPause', on: false });
    p.stepLend();
    expect([lent, p.clicksPass()]).toEqual([[true], false]);
    p.closeMenu();
    p.stepLend();
    expect([lent, p.clicksPass()]).toEqual([[true, false], true]);
  });

  it('a lost connection lets go of a held key, whose release would never arrive', async () => {
    const { p, lent } = await setup();
    p.onOrder({ t: 'throughPause', on: true });
    p.sockets[0].onclose({ code: 1006 });
    p.stepLend();
    expect(lent).toEqual([true, false]);
  });

  it('the click-through button in the menu turns it off and on through the World', async () => {
    const { p } = await setup();
    p.onOrder({ t: 'throughPause', on: true });
    p.openMenu();
    p.doc.querySelector('.menu .m-tile[data-action="through"]').click();
    p.onOrder({ t: 'prefs', clickThrough: false });
    p.doc.querySelector('.menu .m-tile[data-action="through"]').click();
    expect(p.sockets[0].sent.filter((m) => 'clickThrough' in m)).toEqual([{ t: 'prefs', clickThrough: false }, { t: 'prefs', clickThrough: true }]);
  });
});

describe('drawing the action buttons', () => {
  it('keeps an unchanged icon, so a press on it still clicks when the button is redrawn before the release', async () => {
    const p = page({ host: { clickThrough() {} } });
    await expect.poll(() => p.sockets.length).toBe(1);
    p.sockets[0].onopen();
    p.onOrder({ t: 'prefs', hoverButtons: ['size', 'sound'], sound: true });
    const icon = (id) => p.doc.querySelector(`.tools [data-action="${id}"] .ic svg`);
    const size = icon('size'), sound = icon('sound');
    expect(size).not.toBeNull();
    // the size slider opening redraws the button, as other prefs from the World redraw them all
    p.onOrder({ t: 'prefs', scale: 1.2, sound: false });
    expect(icon('size')).toBe(size);
    expect(icon('sound')).not.toBe(sound);
  });

  it('the second click of a double click leaves a slider pinned by the first', async () => {
    const p = page({ host: { clickThrough() {} } });
    await expect.poll(() => p.sockets.length).toBe(1);
    p.sockets[0].onopen();
    p.onOrder({ t: 'prefs', hoverButtons: ['size'] });
    const size = () => p.doc.querySelector('.tools [data-action="size"]');
    const click = (detail) => size().dispatchEvent(new p.win.MouseEvent('click', { bubbles: true, detail }));
    click(1);
    expect(size().classList.contains('on')).toBe(true);
    click(2);
    expect(size().classList.contains('on')).toBe(true);
    click(1);
    expect(size().classList.contains('on')).toBe(false);
  });
});

describe('the right-click menu', () => {
  const tiles = (p) => [...p.doc.querySelectorAll('.menu .m-tile')].map((b) => b.dataset.action);

  it('holds the hover buttons picked, the same ones the pointer brings up, beside the run controls', () => {
    const p = page({ host: true });
    p.onOrder({ t: 'prefs', hoverButtons: ['chat', 'theme'], bot: { controls: true } });
    p.openMenu();
    expect(tiles(p)).toEqual(['chat', 'theme']);
    expect(p.doc.querySelectorAll('.menu .m-rail .tool').length).toBe(3);
  });

  it('holds only the run controls with no hover buttons picked, and does not open with nothing to show', () => {
    const p = page({ host: true });
    p.onOrder({ t: 'prefs', hoverButtons: [], bot: { controls: true } });
    p.openMenu();
    expect(tiles(p)).toEqual([]);
    expect(p.doc.querySelector('.menu .m-grid').hidden).toBe(true);
    expect(p.doc.querySelectorAll('.menu .m-rail .tool').length).toBe(3);
    const bare = page({ host: true });
    bare.onOrder({ t: 'prefs', hoverButtons: [] });
    bare.openMenu();
    expect(bare.doc.querySelector('#menu').hidden).toBe(true);
  });

  it('lays its buttons out as the hover buttons are, mirrored alike when the body is near the right edge', () => {
    for (const x of [450, 1000]) {
      const p = page({ host: true });
      p.win.deps.body.layout.x = x;
      p.onOrder({ t: 'prefs', hoverButtons: ['chat', 'voice', 'theme', 'roam'] });
      const tools = p.doc.querySelector('#tools');
      tools.hidden = false;
      p.step(.1);
      const hover = { direction: tools.style.direction, dx: tools.style.getPropertyValue('--dx') };
      p.openMenu();
      const grid = p.doc.querySelector('.menu .m-grid');
      expect({ direction: grid.style.direction, dx: grid.style.getPropertyValue('--dx') }, `body at ${x}`).toEqual(hover);
      expect(hover.direction, `body at ${x}`).toBe(x > 900 ? 'rtl' : '');
    }
  });
});

describe('a step that picks several cards', () => {
  it('lights cards up to the most, waits for one before it can be confirmed, and answers with them in order', async () => {
    const p = page();
    p.onOrder({ t: 'dialog', id: 'd', text: '挑几个', input: { kind: 'pick', confirm: '好', max: 2, value: [2, 9], options: [{ label: 'A' }, { label: 'B' }, { label: 'C' }] } });
    p.step(.01); p.step(3); p.step(.1);
    const cards = [...p.bubble.querySelectorAll('.d-card')], ok = p.bubble.querySelector('.d-pill.primary');
    const lit = () => cards.map((c) => c.classList.contains('on'));
    expect(lit()).toEqual([false, false, true]);
    cards[0].click();
    expect(lit()).toEqual([true, false, true]);
    // at the most: the card not lit waits
    expect(cards[1].disabled).toBe(true);
    cards[0].click(); cards[2].click();
    expect(ok.disabled).toBe(true);
    cards[2].click(); cards[0].click();
    await expect.poll(() => p.sockets.length).toBe(1);
    ok.click();
    expect(p.sockets.at(-1).sent.find((m) => m.t === 'dialog')).toMatchObject({ id: 'd', picked: [0, 2] });
  });
});

describe('typed text past its cap', () => {
  const fill = (p, field, text) => { field.value = text; field.dispatchEvent(new p.win.Event('input')); };
  const sent = (p) => p.sockets.flatMap((s) => s.sent);
  const submit = (form) => form.requestSubmit();

  it('the typing box keeps the text, sends nothing and points to the chat page while it takes the text', async () => {
    const p = page();
    await expect.poll(() => p.sockets.length).toBe(1);
    p.onOrder({ t: 'prefs', bot: { name: 'Coo', buttons: { chat: true }, textMax: { box: 10, chat: 20 } } });
    p.openInput();
    const form = p.bubble.querySelector('form'), box = form.querySelector('textarea');
    const count = form.querySelector('.b-count'), limit = p.bubble.querySelector('.b-limit'), expand = p.bubble.querySelector('.b-expand');

    fill(p, box, '一二三四五六七八九十');
    expect(count.hidden).toBe(true);
    expect(limit.hidden).toBe(true);

    fill(p, box, '一二三四五六七八九十一二');
    expect(form.classList.contains('over')).toBe(true);
    expect(count.textContent).toBe('12 / 10');
    expect(limit.textContent).toBe(t('bubble.tooLongForBox', { over: 2 }));
    expect(expand.disabled).toBe(false);
    submit(form);
    expect(sent(p).filter((m) => m.t === 'text')).toEqual([]);
    expect(box.value).toBe('一二三四五六七八九十一二');

    fill(p, box, 'x'.repeat(21));
    expect(limit.textContent).toBe(t('bubble.tooLong', { over: 11 }));
    expect(expand.disabled).toBe(true);

    fill(p, box, '  短句  ');
    expect(count.hidden).toBe(true);
    submit(form);
    expect(sent(p).filter((m) => m.t === 'text')).toEqual([{ t: 'text', text: '短句' }]);
  });

  it('a dialog field longer than its cap is not settled', async () => {
    const p = page();
    await expect.poll(() => p.sockets.length).toBe(1);
    p.onOrder({ t: 'dialog', id: 'd', text: '填写 Key', input: { kind: 'text', submit: '好', maxLength: 5 } });
    p.step(.01); p.step(3); p.step(.1);
    const form = p.bubble.querySelector('.d-field'), field = form.querySelector('input');
    const count = form.querySelector('.b-count');
    fill(p, field, 'abcde');
    expect(count.hidden).toBe(true);
    fill(p, field, 'abcdefg');
    expect(count.hidden).toBe(false);
    expect(count.textContent).toBe('7 / 5');
    submit(form);
    expect(sent(p).filter((m) => m.t === 'dialog')).toEqual([]);
    fill(p, field, 'abcde');
    submit(form);
    expect(sent(p).find((m) => m.t === 'dialog')).toMatchObject({ id: 'd', text: 'abcde' });
  });
});

describe('bubble close, input reflow and send button', () => {
  /** Minimal Web Animations implementation on JSDOM elements so growFrom and getAnimations behave as in a browser. */
  function installWaapi(win) {
    const active = new Map();
    const listOf = (el) => active.get(el) ?? [];
    const remove = (el, anim) => {
      const list = active.get(el);
      if (!list) return;
      const i = list.indexOf(anim);
      if (i >= 0) list.splice(i, 1);
      if (!list.length) active.delete(el);
    };
    const all = [];
    win.Element.prototype.animate = function animate(keyframes, options) {
      const target = this;
      let resolve, reject;
      const finished = new Promise((res, rej) => { resolve = res; reject = rej; });
      // prevent unhandled rejection notices when a test cancels an animation not awaited elsewhere
      finished.catch(() => {});
      const anim = {
        effect: { target },
        keyframes,
        options,
        playState: 'running',
        cancelled: false,
        finished,
        cancel() {
          if (anim.playState === 'idle') return;
          anim.playState = 'idle';
          anim.cancelled = true;
          remove(target, anim);
          reject(new Error('AbortError'));
        },
        finish() {
          if (anim.playState !== 'running') return;
          anim.playState = 'finished';
          remove(target, anim);
          resolve(anim);
        },
      };
      if (!active.has(target)) active.set(target, []);
      active.get(target).push(anim);
      all.push(anim);
      return anim;
    };
    win.Element.prototype.getAnimations = function getAnimations({ subtree = false } = {}) {
      const out = [...listOf(this)];
      if (subtree) for (const el of this.querySelectorAll('*')) out.push(...listOf(el));
      return out;
    };
    return { all, activeOf: (el) => [...listOf(el)] };
  }

  /** Simulated layout box for openInput: natural sizes respond to `.tall`, locked width and active width animations. */
  function bindInputLayout(p, waapi) {
    const form = p.bubble.querySelector('form');
    const input = form.querySelector('textarea');
    const track = p.bubble.querySelector('.b-track');
    let lineCount = 1;
    let maxRows = 6;
    let singleWidth = 160;
    const tallWidth = 300;
    const rowH = 20;
    input.style.lineHeight = `${rowH}px`;
    const activeWidth = () => {
      const a = waapi.activeOf(p.bubble).find((x) => x.keyframes?.[0]?.width);
      if (!a) return null;
      return Math.round((parseFloat(a.keyframes[0].width) + parseFloat(a.keyframes[1].width)) / 2);
    };
    const activeHeight = () => {
      const a = waapi.activeOf(form).find((x) => x.keyframes?.[0]?.height);
      if (!a) return null;
      return Math.round((parseFloat(a.keyframes[0].height) + parseFloat(a.keyframes[1].height)) / 2);
    };
    Object.defineProperty(p.bubble, 'offsetWidth', {
      configurable: true,
      get: () => activeWidth() ?? (form.classList.contains('tall') ? tallWidth : singleWidth),
    });
    Object.defineProperty(p.bubble, 'offsetHeight', {
      configurable: true,
      get: () => form.offsetHeight + 24,
    });
    p.bubble.getBoundingClientRect = () => ({
      left: 100, top: 100, right: 100 + p.bubble.offsetWidth, bottom: 100 + p.bubble.offsetHeight,
      width: p.bubble.offsetWidth, height: p.bubble.offsetHeight,
    });
    Object.defineProperty(form, 'offsetHeight', {
      configurable: true,
      get: () => activeHeight() ?? (Math.min(lineCount, maxRows) * rowH + 8 + (form.classList.contains('tall') ? 31 : 7)),
    });
    Object.defineProperty(input, 'offsetWidth', {
      configurable: true,
      get: () => {
        if (input.style.width) return parseFloat(input.style.width);
        return (form.classList.contains('tall') ? tallWidth : singleWidth) - 30;
      },
    });
    Object.defineProperty(input, 'clientHeight', {
      configurable: true,
      get: () => Math.min(lineCount, maxRows) * rowH + 8,
    });
    Object.defineProperty(input, 'scrollHeight', {
      configurable: true,
      get: () => {
        // when width is locked to the narrow empty width (130px) while non-empty text sits inside, it wraps to 2 rows
        const lockedNarrow = input.style.width && parseFloat(input.style.width) <= 130 && input.value.length >= 6;
        const rows = lockedNarrow ? Math.max(2, lineCount) : lineCount;
        return rows * rowH + 8;
      },
    });
    input.getBoundingClientRect = () => ({
      left: 112, top: 112, right: 112 + input.offsetWidth, bottom: 112 + input.clientHeight,
      width: input.offsetWidth, height: input.clientHeight,
    });
    track.getBoundingClientRect = () => ({ left: 410, top: 130, right: 416, bottom: 130, width: 6, height: 0 });
    const edit = (value, { rows = 1, width = singleWidth } = {}) => {
      input.dispatchEvent(new p.win.Event('beforeinput', { bubbles: true }));
      input.value = value;
      lineCount = rows;
      singleWidth = width;
      input.dispatchEvent(new p.win.Event('input', { bubbles: true }));
    };
    return { form, input, track, edit };
  }

  it('closes a bubble with a ghost behind #bubble, cancels its WAAPI animations and keeps it out of UI_SELECTOR and inputRects', () => {
    const p = page({ host: true });
    const waapi = installWaapi(p.win);
    p.openInput();
    const { edit } = bindInputLayout(p, waapi);
    edit('第一行\n第二行', { rows: 2 });
    const bubbleAnims = waapi.activeOf(p.bubble);
    expect(bubbleAnims).toHaveLength(1);

    p.closeBubble();

    const ghost = p.doc.querySelector('.bubble.leaving');
    expect(ghost).not.toBeNull();
    // ghost sits before #bubble in DOM order so an immediately reopened bubble paints above it
    expect(ghost.nextElementSibling).toBe(p.bubble);
    expect(ghost.style.width).toBe('230px');
    expect(ghost.querySelector('textarea').value).toBe('第一行\n第二行');
    // script WAAPI animations on #bubble are cancelled after leaveBubble reads the current size
    expect(bubbleAnims[0].cancelled).toBe(true);
    expect(waapi.activeOf(p.bubble)).toEqual([]);
    // leaving ghost never blocks pointer hit-testing or Wayland input rects
    expect(p.overUi(ghost)).toBe(false);
    ghost.getBoundingClientRect = () => ({ left: 100, top: 100, right: 330, bottom: 190, width: 230, height: 90 });
    expect(p.inputRects()).toEqual([]);
  });

  it('skips leaving ghosts for fading lines and at low motion', () => {
    const p = page();
    p.onOrder({ t: 'say', id: 's', beats: [{ text: '点掉这一句' }] });
    p.step(.01); p.step(1);
    p.bubble.dispatchEvent(new p.win.MouseEvent('click', { bubbles: true }));
    expect(p.bubble.classList.contains('fading')).toBe(true);
    p.step(p.LINE_FADE);
    expect(p.bubble.hidden).toBe(true);
    expect(p.doc.querySelector('.bubble.leaving')).toBeNull();

    p.onOrder({ t: 'prefs', motion: 'low' });
    p.openInput();
    p.closeBubble();
    expect(p.doc.querySelector('.bubble.leaving')).toBeNull();
  });

  it('unlocks input width before measuring scrollHeight when retyping during a multiline shrink', async () => {
    const p = page();
    const waapi = installWaapi(p.win);
    p.openInput();
    const { form, input, edit } = bindInputLayout(p, waapi);

    edit('第一行\n第二行', { rows: 2 });
    expect(form.classList.contains('tall')).toBe(true);
    for (const a of [...waapi.all]) a.finish();
    await new Promise((r) => setTimeout(r, 0));

    // clear multiline text: shrink animation starts and locks input.style.width to the narrow empty width
    edit('', { rows: 1, width: 160 });
    expect(form.classList.contains('tall')).toBe(false);
    expect(waapi.activeOf(p.bubble)).toHaveLength(1);
    expect(input.style.width).toBe('130px');

    // retype single-line text before the 280ms shrink ends: must unlock width before reading scrollHeight
    edit('这是一行普通文本', { rows: 1, width: 220 });
    expect(form.classList.contains('tall')).toBe(false);
  });

  it('continues width motion when typing mid-transition, and stays quiet on plain single-line edits', async () => {
    const p = page();
    const waapi = installWaapi(p.win);
    p.openInput();
    const { form, edit } = bindInputLayout(p, waapi);

    // normal single-line typing widens naturally without starting a bubble width animation
    edit('hello', { rows: 1, width: 180 });
    expect(form.classList.contains('tall')).toBe(false);
    expect(waapi.activeOf(p.bubble)).toEqual([]);

    // wrapping to two lines starts a bubble width animation (180 -> 300, midpoint 240)
    edit('hello\nworld', { rows: 2 });
    expect(form.classList.contains('tall')).toBe(true);
    const first = waapi.activeOf(p.bubble)[0];
    expect(first.keyframes).toEqual([{ width: '180px' }, { width: '300px' }]);

    // typing another char mid-animation continues smoothly from the mid-transition width (240 -> 300)
    edit('hello\nworld!', { rows: 2 });
    expect(first.cancelled).toBe(true);
    const resumed = waapi.activeOf(p.bubble)[0];
    expect(resumed).toBeDefined();
    expect(resumed.keyframes).toEqual([{ width: '240px' }, { width: '300px' }]);

    // once settled, further edits on the same tall layout do not restart width animation
    for (const a of [...waapi.all]) a.finish();
    await new Promise((r) => setTimeout(r, 0));
    edit('hello\nworld!!', { rows: 2 });
    expect(waapi.activeOf(p.bubble)).toEqual([]);
  });

  it('hides the external scrollbar while the input box height animates and draws it once settled', async () => {
    const p = page();
    const waapi = installWaapi(p.win);
    p.openInput();
    const { form, input, track, edit } = bindInputLayout(p, waapi);

    edit('1\n2\n3\n4\n5\n6\n7\n8', { rows: 8 });
    expect(waapi.activeOf(form)).toHaveLength(1);
    expect(track.hidden).toBe(true);

    for (const a of [...waapi.all]) a.finish();
    await new Promise((r) => setTimeout(r, 0));

    expect(track.hidden).toBe(false);
    expect(parseFloat(track.style.height)).toBeGreaterThanOrEqual(24);
    expect(input.classList.contains('scrolls')).toBe(true);
  });

  it('uses the round arrow icon with accessible labels on both typing and question own-answer send buttons, and anchors bubbles by bottom edge', () => {
    const p = page();
    const expectedIcon = p.doc.createElement('div');
    expectedIcon.innerHTML = ICONS.send;
    p.openInput();
    const inputBtn = p.bubble.querySelector('button[type="submit"]');
    expect(inputBtn.innerHTML).toBe(expectedIcon.innerHTML);
    expect(inputBtn.getAttribute('aria-label')).toBe(t('bubble.send'));
    expect(inputBtn.getAttribute('title')).toBe(t('bubble.send'));
    expect(inputBtn.textContent).toBe('');

    p.closeBubble();
    p.onOrder({ t: 'ask', id: 'q', question: '要什么', options: ['A'], own: true });
    p.step(.01); p.step(2); p.step(.01);
    const ownBtn = p.bubble.querySelector('.b-own button[type="submit"]');
    expect(ownBtn.innerHTML).toBe(expectedIcon.innerHTML);
    expect(ownBtn.getAttribute('aria-label')).toBe(t('bubble.send'));
    expect(ownBtn.getAttribute('title')).toBe(t('bubble.send'));
    expect(ownBtn.textContent).toBe('');

    const el = p.doc.createElement('div');
    expect(p.setBottom(el, 300, 80)).toBe(220);
    expect(el.style.top).toBe('auto');
    expect(el.style.bottom).toBe(`${p.win.innerHeight - 300}px`);
    expect(p.setBottom(el, 40, 80)).toBe(8);
    expect(el.style.top).toBe('8px');
    expect(el.style.bottom).toBe('auto');
  });
});
