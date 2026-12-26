/**
 * The pet page. Connects to the World over `/socket?role=pet`, runs the body of the figure pack the
 * skin names (Coo's or another, in a sandboxed frame, body-host.js), and turns World orders (say,
 * ask, walk, act, listen, and the steps of an app's conversation) into bubbles and motion. It
 * reports back only what happened on screen: arrivals, answers, touches, typed text, and 16 kHz
 * microphone audio while voice input is on.
 *
 * In the pet window (`window.petHost` from the preload) the page is transparent and the
 * window ignores the mouse except over the figure, a bubble, the menu or the hover buttons.
 * Colors follow the World's `theme` through `data-theme` on the root element, and text the app
 * language (i18n.js): the one stamped on the page, then the one the World's prefs carry.
 */
import { applyTheme, balancedWidth, clamp, CONTROL_GAP, f, fitsRight, holdControls, ICONS, layBeside, linked, previewFit, shrinkToBox, tailAt, tailLine } from './ui.js';
import { language, nameIn, t, useLanguage } from './i18n.js';
import { createSfx } from './sound.js';
import { createSpeech, textSteps } from './speech.js';
import { COO_CSS, PALETTES, colorOf, normalizeSkin, skinCss } from './coo/coo.js';
import { loadBody } from './body-host.js';
import { createLoadNote } from './load-note.js';
import { fetchLooks, lookAvailable, lookPicture, sameLook } from './looks.js';
import { SIZE, scaleSlider, sizeEcho } from './scale-slider.js';
import { RESTYLE_MS, SWAP_MS, restyle, springSize, swapIn, swapOut } from './swap-motion.js';
import { HALO_STRENGTH, accentColors, announcePainted, bubbleCss, dressFloor, glowColor, hiddenOnWall, lightWall, modeButton, setGlow } from './stage.js';
import { melts, oklab, rgbOf } from './near-colour.js';
import { bindAppearance } from './appearance.js';
import { createMic } from './mic.js';
import { RESTING_FPS, runFrames } from './frame-loop.js';
import { approachShare, cssMs, growFrom } from './motion-frames.js';
import { showHide } from './show-hide.js';
import { motionLevel, setMotionChoice, watchMotion } from './motion-level.js';
import { mountHints, tipOf, tipWithoutNote } from './hints.js';

const $ = (s) => document.querySelector(s);
const host = window.petHost || null;
const windowKey = host ? new URLSearchParams(location.hash.slice(1)).get('key') : null;
document.body.classList.add(host ? 'desk' : 'tab');

const stage = $('#stage');
const bubble = $('#bubble'), menu = $('#menu');
const tools = $('#tools'), wheel = $('#wheel');
// Coo's drawing classes for the look wheel's pictures; the bubbles and buttons take their colours from Coo's palette
// another pack's body sets the theme color instead (accentStyle, after skinStyle so it wins)
const cooStyle = document.createElement('style'), skinStyle = document.createElement('style'), accentStyle = document.createElement('style');
// the bubbles' colours of a pack that names its own (bubbleCss)
const bubbleStyle = document.createElement('style');
cooStyle.textContent = COO_CSS;
document.head.append(cooStyle, skinStyle, accentStyle, bubbleStyle);

const prefs = {
  roam: 'calm', sound: true, theme: document.documentElement.dataset.theme, scale: 1, bubbleSize: 1, fontSize: 1, bubbleSpeed: 1, sayBubbleHoldSec: 0, glow: 7, user: '', mic: false, micDevice: '', bot: null,
  /** Voice input: switched on, recognizer ready, why not, how to talk, and the mode in force. */
  voice: { enabled: false, ready: false, detail: null, hint: '', mode: 'hold' },
  /** The actions shown as buttons beside the pet on hover. */
  hoverButtons: ['chat', 'voice'],
  rememberPosition: false,
  /** Double-clicking the pet opens the typing box. */
  doubleClickChat: false,
  statusBubble: true,
  /** What the person typed, said or sent from the chat page stays above Coo (see lines); off, speech shows only while it is heard. */
  saidBubbles: true,
  /** Seconds a settled line stays; 0 = until its reply closes (see lines). */
  saidBubbleHoldSec: 0,
  /** Draw at the moving frame rate while the body rests too. */
  /** Frames a second while the body moves; 0 follows the display. */
  frameRate: 60,
  lockFrameRate: false,
  /** How transparent the body and its bubbles are, in percent, as usual and during full screen (stepFade). */
  fade: 0, fullscreenFade: 0,
  /** Computer use is on; the person confirmed its risks, so the button turns it on too; the app can show its switch. */
  cua: { on: false, confirmed: false, canOpen: false },
  /** Every click passes through the pet (the tray's "click through"): no hover buttons, and a bubble under the cursor does not wait. */
  clickThrough: false,
};
// in a tab (the settings window's preview) the page is its own stage: a wall that answers the pointer, a floor with icons, a night/day button
const modeBtn = host ? null : modeButton(document.body, () => prefs.theme, (theme) => applyPrefs({ theme }));
if (!host) {
  lightWall(document.body, document.documentElement);
  dressFloor($('.floor'));
  // the settings window lends its theme color (--host-accent): the light's color when the body's pack names none
  bindAppearance(document, window);
}
/** The pack on screen, as /api/figures lists it: its colors light the wall in a tab. */
let shownPack = null;
const lightFor = (s) => {
  if (!host) setGlow(document.body, glowColor(shownPack, s));
  const a = accentColors(shownPack, s);
  accentStyle.textContent = a ? `html:root{--skin-eye:${a.light}}@media (prefers-color-scheme: dark){html:root:not([data-theme="light"]){--skin-eye:${a.dark}}}html:root[data-theme="dark"]{--skin-eye:${a.dark}}` : '';
  bubbleStyle.textContent = bubbleCss(shownPack, s);
};

const sfx = createSfx();
// on the desktop the hints name the hover buttons, over whatever lies behind: they close on their own
mountHints(document, { autoClose: !!host });
// Coo's speech stands in for the babble while it is on; its units move the mouth
const speech = createSpeech(sfx, { onUnit: () => body?.talk() });
/** The talk key is listening: no line makes a sound until it lets go. */
let talkKeyDown = false;
if (host) sfx.unlock();
else ['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, () => sfx.unlock(), { capture: true }));

/**
 * Where the floor is, as the window process says: `below`, the page pixels the window reaches below the work area,
 * over a taskbar (a figure may draw there); `rise`, how far a bar that hid at the bottom reaches above the window's
 * bottom now; `clip`, the figure is not drawn over that bar.
 */
const floor = { below: 0, rise: 0, clip: false };
/**
 * The rise as the floor follows it: it closes on the reported one at RISE_RATE a second (motion-frames.js
 * `approachShare`: 63% in a 20th of a second, at once at low motion), smoothing the steps a bar comes out and hides
 * in (about 30 a second).
 */
let riseShown = 0;
const RISE_RATE = 20;
const floorGap = () => (host ? 2 + floor.below + riseShown : 48);
/** The lowest the menu, the hover buttons, the sliders and the look wheel reach: the top of a bar that is out, else the window's bottom. */
const uiBottom = () => innerHeight - (riseShown > 0 ? floor.below + riseShown : 0);
/** Whether page point `p` is over a bar the figure is not drawn over. */
const overBar = (p) => floor.clip && p.y >= uiBottom();
const clipFigure = () => { stage.style.clipPath = floor.clip && riseShown > 0 ? `inset(0 0 ${f(innerHeight - uiBottom())}px 0)` : ''; };
/** Moves the shown rise toward the reported one; true while it moved. */
function stepRise(dt) {
  if (riseShown === floor.rise) return false;
  riseShown += (floor.rise - riseShown) * approachShare(RISE_RATE, dt);
  if (Math.abs(floor.rise - riseShown) < .5) riseShown = floor.rise;
  clipFigure();
  return true;
}
/** The size the body is drawn at: `prefs.scale` reached on a spring (swap-motion.js), so a new size grows or shrinks into place. */
const drawnScale = springSize(1);
/** Whether a size has come from the World yet: the first one is taken at once, without the spring. */
let scaleSeen = false;
/** The scale of a body at size 1. */
const BASE_S = .42;
/**
 * In a tab (the settings window's 开始 preview, or the page opened in a browser) the body is drawn at size 1 whatever the
 * size setting, as the dressing page's preview is, and smaller when it would not fit there (ui.js `previewFit`): the
 * setting is the desktop window's, and a large one would not fit. `tabS` is that scale, `tabPack` the pack it fits.
 */
let tabS = BASE_S, tabPack = null;
const tabRoom = () => Math.max(1, Math.min(innerWidth, innerHeight - floorGap()));
const tabFit = (pack) => previewFit(BASE_S, tabRoom(), pack.intrinsicScale);
const bounds = (S = host ? BASE_S * drawnScale.value : tabS) => ({ W: innerWidth, H: innerHeight, floorY: innerHeight - floorGap(), S });
/**
 * The body on screen (body-host.js), null until the first one is ready, and the words it does (its pack's
 * vocab, by id). `T` is the page's clock, in seconds of frames drawn.
 */
let body = null, words = new Map(), T = 0;
/** Where the body last said it is (body-host.js `layout`), or null. */
const at = () => body?.layout ?? null;
/** What the body is told of the page: talking orders hold its roaming off, and these states. */
const bodyState = { listening: false, thinking: false, thoughtShown: true, dialogOpen: false, optionCount: 0, still: false, status: null, motion: 'system' };
const holdRoam = (seconds) => body?.set({ hold: seconds });
host?.onFloor?.((next) => {
  Object.assign(floor, next);
  clipFigure();
  body?.set({ bounds: bounds() });
});
// the window reads the windows on its display only while the body on screen asks for them (`watchWindows`)
host?.onWindows?.((desk) => body?.setWindows(desk));
let fittedWidth = innerWidth;
addEventListener('resize', () => {
  if (!host && tabPack) tabS = tabFit(tabPack);
  body?.set({ bounds: bounds() });
  // a bubble is capped 20px inside the window's width
  if (innerWidth !== fittedWidth) { fittedWidth = innerWidth; refitBubbles(); }
  // the World reads walk targets and drop spots against the stage the pet is on now
  send({ t: 'hello', screen: { w: innerWidth, h: innerHeight } });
});

/* ---------- connection ---------- */
let ws = null, backoff = 500, watching = false;
function send(msg) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function connect() {
  const params = new URLSearchParams({ role: 'pet', host: host ? 'window' : 'tab' });
  if (windowKey) params.set('key', windowKey);
  ws = new WebSocket(`ws://${location.host}/socket?${params}`);
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => { backoff = 500; watching = false; send({ t: 'hello', screen: { w: innerWidth, h: innerHeight }, host: host ? 'window' : 'tab' }); reportVisibility(); };
  ws.onmessage = (e) => { try { onOrder(JSON.parse(e.data)); } catch (err) { console.error(err); } };
  ws.onclose = (e) => {
    ws = null;
    stopMic();
    talkKeyDown = false;
    // a key let go of while the World was away never reports its release
    pauseHeld = false;
    // the World gave up on these steps when the page went; it asks again once the page is back
    dropDialogs();
    setStatus(null);
    if (e.code === 4000 && !host) return;
    setTimeout(connect, backoff);
    backoff = Math.min(8000, backoff * 2);
  };
}
/** The pet window says whether it is shown: hidden from its menu or the tray, it stays connected. */
let windowShown = true;
function reportVisibility() { if (host) send({ t: 'visibility', hidden: !windowShown }); }
// the page itself always reads as visible (its window does not throttle it): the window process says when it is hidden
host?.onShown?.((shown) => { windowShown = shown; sfx.setShown(shown); reportVisibility(); if (!shown) pinSlider(null); });
/** Clicks pass through because a fullscreen window covers the pet's display and the setting says so; the window process decides. */
let fullscreenThrough = false;
host?.onFullscreenThrough?.((on) => { fullscreenThrough = on; });
/** The click-through pause key is held; the World says when it activates and is let go. */
let pauseHeld = false;
/**
 * Clicks reach the pet despite click-through while the click-through pause key is held, and while something begun
 * with the mouse or waiting on the person is under way: the typing box, a question or a confirmation, the right-click
 * menu, the look wheel or a pinned slider open, the body held, a slider or the typing box's scrollbar dragged. Each
 * of those ends on its own, a click elsewhere or the window losing focus included.
 */
const openNow = (el) => !el.hidden && !leaving(el);
const clicksLent = () => pauseHeld || (!!item && item.kind !== 'say') || openNow(menu) || openNow(wheel) || pinned !== null
  || pressing || barHeld || sliding();
/** Every click passes through the pet right now, by the tray or the fullscreen setting, unless they are lent. */
const clicksPass = () => (prefs.clickThrough || fullscreenThrough) && !clicksLent();
/** Tells the window process each time clicksLent changes; it lifts its click-through lock meanwhile. */
let lentTold = false;
function stepLend() {
  const on = clicksLent();
  if (on === lentTold) return;
  lentTold = on;
  host?.lendClicks?.(on);
}
/** The transparency during full screen holds: its setting is on and a fullscreen window covers the display; the window process decides. */
let fullscreenFaded = false;
host?.onFullscreenFade?.((on) => { fullscreenFaded = on; refreshSlider(); });

/* ---------- OBS overlay: while the window streams, each frame drawn is reported with the part it sends, the pet and its bubbles ---------- */
let overlayOn = false;
/** The body's box with room for its halo and what floats above its head; null with no body. */
function bodyRoom() {
  const b = at()?.box;
  if (!b) return null;
  // the halo reaches about 40% of the body's width out; emotes and z's float up to its height above; a pack's effects as far as it says
  const reach = (shownPack?.effects?.reach ?? 0) * 256 * bounds().S;
  const side = Math.max(24, .4 * b.w, reach), top = Math.max(48, b.h, reach);
  return { x: b.x - side, y: b.y - top, width: b.w + 2 * side, height: b.h + top + side };
}
/** The rect that holds all of `parts`, cut to the page; null when none of it is on the page. */
function onPage(parts) {
  const x = Math.max(0, Math.min(...parts.map((r) => r.x))), y = Math.max(0, Math.min(...parts.map((r) => r.y)));
  const right = Math.min(innerWidth, Math.max(...parts.map((r) => r.x + r.width))), bottom = Math.min(innerHeight, Math.max(...parts.map((r) => r.y + r.height)));
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : null;
}
/** The body's room joined with the bubbles shown; null with no body. */
function overlayRect() {
  const room = bodyRoom();
  if (!room) return null;
  const parts = [room];
  for (const el of [bubble, noteEl, ...lines.map((l) => l.el)]) if (!el.hidden) parts.push(partRect(el));
  return onPage(parts);
}
host?.onOverlay?.((on) => { overlayOn = on; });

/* ---------- portrait: a picture of the body alone, which the World asks for when the bot looks at itself ---------- */
/** What the page draws over the stage: the bubbles, the menu's two sides, the hover buttons, the look wheel, the slider over the head and the hover hint. */
const OVER_STAGE = '.bubble, .menu > *, .tools, .wheel, .head-slider, .hint';
/**
 * The longest the picture waits for the page's next frame, and then for the display, in milliseconds each: a dozen
 * display refreshes at 60 a second. A page that gets no refresh (its window wholly covered) goes on after it.
 */
const PORTRAIT_FRAME_MS = 200;
/** Waiting for the page's next frame (the frame loop calls them once it has stepped the orders and the body). */
const afterFrame = [];
/** Resolves when `wait` calls back, after PORTRAIT_FRAME_MS at the latest. */
const soon = (wait) => new Promise((done) => { const timer = setTimeout(done, PORTRAIT_FRAME_MS); wait(() => { clearTimeout(timer); done(); }); });
const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
/**
 * Answers the World's `portrait` order with the body's room as the window draws it, `{ png, width, height }`,
 * or with `failed` and why: `tab` (a browser tab has no window to take it from), `hidden` (the window is hidden, so
 * the body is not drawn), `no-body` (no figure is on the page) or `capture`.
 *
 * Orders reach the body on the page's frames, so the picture is of the page's next frame: an action ordered just
 * before it is in the picture once the body has started it. What the page draws over the stage and reaches into
 * the room is not drawn in the frame taken, and is back in the next.
 */
async function takePortrait(id) {
  const fail = (failed) => send({ t: 'portrait', id, failed });
  if (!host?.portrait) return fail('tab');
  if (!windowShown) return fail('hidden');
  await soon((done) => afterFrame.push(done));
  const room = bodyRoom(), rect = room && onPage([room]);
  if (!rect) return fail('no-body');
  const over = [...document.querySelectorAll(OVER_STAGE)].filter((el) => !el.closest('[hidden]') && overlaps(shadowed(partRect(el)), rect));
  for (const el of over) el.style.visibility = 'hidden';
  // the picture is of the body as it is drawn, whatever its transparency on screen
  stage.style.transition = 'none';
  stage.style.opacity = '1';
  try {
    // by the second refresh the display has what the body drew for that frame, without what was over it
    await soon((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const shot = await host.portrait(rect);
    if (shot) send({ t: 'portrait', id, ...shot }); else fail('capture');
  } catch {
    fail('capture');
  } finally {
    for (const el of over) el.style.visibility = '';
    stage.style.opacity = '';
    void stage.offsetWidth;
    stage.style.transition = '';
  }
}
/** One picture at a time: a second order waits until the first has put back what it left out. */
let portraits = Promise.resolve();
// the text is in before anything is shown
void useLanguage().then(() => { document.title = t('pet.title'); host?.setLanguage?.(language()); connect(); });

/*
 * ---------- the body: a figure pack (src/packs.ts; Coo is one) run in a sandboxed frame ----------
 * The World hears which body is on screen (`figure`), so the bot is told of a switch, and of a pack that
 * would not load or broke while running (no usable WebGL, a missing texture, a bug in its code). The body on
 * screen then stays (`kept`); with none, Coo stands in. A body just loaded also says which words of its
 * vocabulary it knows (`words`, null when it does not say).
 */
let skin = normalizeSkin(null), wanted = null;
function reportFigure(id, ok, reason, scheme, known) {
  send({ t: 'figure', id, ok, ...(!ok && body ? { kept: true } : {}), ...(scheme ? { scheme } : {}), ...(reason ? { reason } : {}), ...(known !== undefined ? { words: known } : {}) });
}
const noteEl = $('#note'), note = createLoadNote(noteEl);
/** The installed packs, as last read for a switch. */
let packs = [];
/** Says over the body's head what became of the figure `id`, as the text `key` puts it. */
const noteFigure = (key, id) => { noteFor = 0; note.show(id, t(key, { name: nameIn(packs.find((p) => p.id === id)?.name) || id })); };
function bodyFailed(id, err) {
  console.error(err);
  if (body?.pack === id) {
    // it broke on screen and its frame is gone: the next body starts where it stood
    firstX = at()?.x ?? firstX;
    firstY = at()?.y ?? null;
    endWalks();
    body = null;
  }
  reportFigure(id, false, String(err?.message ?? err));
  // another figure is on its way
  if (wanted !== id) return;
  noteFigure('figure.failed', id);
  // when Coo itself will not run there is nothing left to show
  wanted = body?.pack ?? 'coo';
  if (!body && id !== 'coo') void applyFigure({ ...skin, figure: 'coo' });
}
/** Where a body that takes no other's place stands: the first one at the spot the World remembered (`restorePosition`), facing the middle of the screen; `firstY` for one off the floor. */
let firstX = null, firstY = null;
/** Where the first body stands with no spot remembered, as a share of the width. */
const FIRST_AT = .7;
/**
 * The body being loaded, `{ figure, stop }`: skins of that figure that come meanwhile wait for it (`skin` holds the latest),
 * another figure cancels it.
 */
let loading = null;
async function showFigure(s) {
  if (wanted !== s.figure) note.clear();
  wanted = s.figure;
  if (loading?.figure === s.figure) return;
  loading?.stop.abort();
  loading = null;
  // a pick changed while the same pack is on screen fades in, with a dip; Coo's picks are its skin
  if (body?.pack === s.figure) {
    body.set({ skin: s });
    const look = JSON.stringify(s);
    if (shownLook && look !== shownLook) { restyle(body, stage); smoothFor(RESTYLE_MS); }
    shownLook = look;
    if (s.figure !== 'coo') await body.setScheme(s.scheme, { fade: .45 });
    // a look picked while this one was loading is the one on screen, and reports itself
    if (shownLook !== look) return;
    lightFor(s);
    reportFigure(s.figure, true, null, s.figure === 'coo' ? null : s.scheme);
    return;
  }
  const mine = loading = { figure: s.figure, stop: new AbortController() };
  try {
    await swapBody(s, mine.stop.signal);
  } catch (err) {
    // what fails once another figure was picked is nobody's concern
    if (!mine.stop.signal.aborted) throw err;
  } finally { if (loading === mine) loading = null; }
}
/** How often a loaded body looks whether the one it takes the place of was let go of, in ms. */
const HELD_POLL_MS = 50;
/** The look last put on the body on screen, so a look that comes again (a reconnect's `init`) is not animated. */
let shownLook = null;
/** Until when (performance.now(), ms) the page draws at the moving rate though the body stands: a switch is under way. */
let smoothUntil = -Infinity;
const smoothFor = (ms) => { smoothUntil = Math.max(smoothUntil, performance.now() + ms); };
/** Until when (performance.now(), ms) the body has no halo: a figure switch is under way. */
let haloAfter = -Infinity;
async function swapBody(s, signal) {
  packs = await (await fetch('/api/figures')).json();
  if (signal.aborted) return;
  const pack = packs.find((p) => p.id === s.figure);
  if (!pack) throw new Error(t('figure.notInstalled'));
  const was = at();
  const x = was?.x ?? firstX ?? innerWidth * FIRST_AT, y = was ? was.y : firstY;
  const holder = {};
  const next = await loadBody({
    layer: $('#figureLayer'), pack, signal, theme: prefs.theme, bounds: host ? bounds() : bounds(tabFit(pack)),
    // the new body stands where the old one stood; the first one drops in
    start: { x, ...(typeof y === 'number' ? { y } : {}), facing: was?.facing ?? (x < innerWidth / 2 ? 1 : -1), enter: body ? undefined : 'drop', skin: s, scheme: s.scheme },
    onEvent: (kind, d) => { if (body === holder.body) onBody(kind, d); },
    onSound: (name, kind, ...args) => { if (body === holder.body) sfx.play(name, kind, ...args); },
    onError: (err) => { if (body === holder.body) bodyFailed(pack.id, err); },
    onSlow: () => noteFigure('figure.slow', pack.id),
  });
  if (!next) return;
  holder.body = next;
  // a body in the person's hand is let go of first; what was picked of this figure while it loaded is on it before it shows
  while (pressing || (skin !== s && skin.figure === pack.id)) {
    if (pressing) await new Promise((r) => setTimeout(r, HELD_POLL_MS));
    else {
      s = skin;
      next.set({ skin: s });
      if (pack.id !== 'coo') await next.setScheme(s.scheme);
    }
    if (signal.aborted) return;
  }
  const now = at(), old = body;
  if (!host) { tabPack = pack; tabS = tabFit(pack); }
  // the new body comes in at the size it is put on at; the switch carries the change of size (swap-motion.js)
  const ratio = host ? prefs.scale / drawnScale.value : 1;
  drawnScale.jump(prefs.scale);
  // the window, the theme and the old body's place may have changed while this one was loading
  next.set({ roam: prefs.roam, theme: prefs.theme, ...bodyState, bounds: bounds() });
  if (now) next.place(now.x, now.facing, now.y);
  endWalks();
  // the old body fades out as the new one fades in; the first one drops in as it is
  body = next;
  shownLook = JSON.stringify(s);
  if (note.figure === pack.id) note.clear();
  if (old) {
    haloAfter = performance.now() + SWAP_MS;
    next.setHalo(0, 0);
    swapOut(old, stage, ratio);
    swapIn(next, stage, now ?? next.layout, ratio);
    smoothFor(SWAP_MS);
  }
  host?.watchWindows?.(next.needsWindows);
  words = new Map(pack.vocab.map((w) => [w.id, w]));
  shownPack = pack;
  lightFor(s);
  sfx.usePack(pack.base, pack.sounds, pack.voice);
  reportFigure(s.figure, true, null, s.figure === 'coo' ? null : s.scheme, next.words);
}
/** Whether another figure is on its way to the screen. */
const switching = () => !!body && !!wanted && body.pack !== wanted;
async function applyFigure(s) {
  try { await showFigure(s); } catch (err) { bodyFailed(s.figure, err); return; }
  // a size that waited for a figure that did not come
  if (!switching() && drawnScale.target !== prefs.scale) toSize(prefs.scale);
}
/** Draws the body at `v`: on the spring, or at once when motion is low. */
function toSize(v) {
  if (!lowMotion()) { drawnScale.set(v); return; }
  drawnScale.jump(v);
  body?.set({ bounds: bounds() });
}

/**
 * The pet window puts the pet where it stood when the World last stopped (`startX`, a share of the window
 * width, and `startY` of its height for a body that stood off the floor) from the first `init` only; after a reconnect it stays where it is. While `rememberPosition` is on it
 * reports where the pet stands each time the body changes mode, so the World holds the place of its last stop.
 */
let restored = false, sentX = null, sentY = null;
function restorePosition(startX, startY) {
  sentX = null;
  if (restored) return;
  restored = true;
  // She starts facing the middle of the screen, so a pet
  // resting on the right half is not turned away from the likely interaction area.
  if (host && typeof startX === 'number') {
    firstX = startX * innerWidth;
    firstY = typeof startY === 'number' ? startY * innerHeight : null;
    body?.place(firstX, firstX < innerWidth / 2 ? 1 : -1, firstY ?? undefined);
  }
}
function reportPosition() {
  const l = at();
  if (!host || !prefs.rememberPosition || !l) return;
  const x = l.x / innerWidth, y = typeof l.y === 'number' ? l.y / innerHeight : null;
  if (sentX !== null && Math.abs(x - sentX) * innerWidth < 1 && (y === null) === (sentY === null) && Math.abs((y ?? 0) - (sentY ?? 0)) * innerHeight < 1) return;
  sentX = x; sentY = y;
  send({ t: 'position', x, ...(y !== null ? { y } : {}) });
}

/** The skin as the config has it while a dialog card dresses the body in another (`tryOn`); null otherwise. */
let worn = null;
function putOn(s) { skin = s; skinStyle.textContent = skinCss(skin); void applyFigure(skin); }
/** A dialog card's skin on the body, over the config's, until the step ends (`takeOff`). */
function tryOn(patch) {
  worn ??= skin;
  putOn(normalizeSkin({ ...worn, ...patch }));
}
/** Ends a card's try-on: `keep` leaves it on (it was the answer, and the config takes it next), else the config's skin comes back. */
function takeOff(keep) {
  if (!worn) return;
  const was = worn;
  worn = null;
  if (!keep) putOn(was);
}

function applyPrefs(p) {
  // while a card is tried on, the config's skin waits until the step ends
  if (p.skin) { if (worn) worn = normalizeSkin(p.skin); else putOn(normalizeSkin(p.skin)); }
  if (p.roam) { prefs.roam = p.roam; body?.set({ roam: p.roam }); }
  if (typeof p.sound === 'boolean') { prefs.sound = p.sound; sfx.set(p.sound); }
  if (p.sounds && typeof p.sounds === 'object') sfx.configure({ kinds: p.sounds, snoreSeconds: p.sounds.snoreSeconds, panByPosition: p.sounds.panByPosition, volume: p.sounds.volume });
  if (p.speech && typeof p.speech === 'object') speech.configure(p.speech);
  if (p.theme === 'dark' || p.theme === 'light') { prefs.theme = p.theme; applyTheme(p.theme); modeBtn?.show(p.theme); body?.set({ theme: p.theme }); }
  if (typeof p.glow === 'number') prefs.glow = p.glow;
  if (typeof p.scale === 'number') {
    if (!scaleSeen) { scaleSeen = true; prefs.scale = p.scale; drawnScale.jump(p.scale); body?.set({ bounds: bounds() }); refreshSlider(); }
    else sizeHeard.heard(p.scale, SLIDERS.size.bar.active || !!sliderState.timers.size);
  }
  for (const key of ['fade', 'fullscreenFade']) if (typeof p[key] === 'number') fadeHeard[key].heard(p[key], fadeKey() === key && (SLIDERS.fade.bar.active || !!sliderState.timers.fade));
  if (typeof p.fadeWhenFullscreen === 'boolean') host?.fadeWhenFullscreen?.(p.fadeWhenFullscreen);
  if (p.cua && typeof p.cua === 'object') prefs.cua = { on: p.cua.on === true, confirmed: p.cua.confirmed === true, canOpen: p.cua.canOpen === true };
  const sized = [prefs.bubbleSize, prefs.fontSize];
  if (typeof p.bubbleSize === 'number') { prefs.bubbleSize = p.bubbleSize; sizeVar('--bubble-size', p.bubbleSize); }
  if (typeof p.fontSize === 'number') { prefs.fontSize = p.fontSize; sizeVar('--bubble-font', p.fontSize); }
  if (item?.kind === 'input') item.fitHint?.();
  if (sized[0] !== prefs.bubbleSize || sized[1] !== prefs.fontSize) refitBubbles();
  if (typeof p.bubbleSpeed === 'number') prefs.bubbleSpeed = p.bubbleSpeed;
  if (typeof p.sayBubbleHoldSec === 'number') prefs.sayBubbleHoldSec = p.sayBubbleHoldSec;
  if (typeof p.rememberPosition === 'boolean') { prefs.rememberPosition = p.rememberPosition; reportPosition(); }
  if (typeof p.user === 'string') prefs.user = p.user;
  if (typeof p.micDevice === 'string' && p.micDevice !== prefs.micDevice) { prefs.micDevice = p.micDevice; stopMic(); }
  if (typeof p.mic === 'boolean') { prefs.mic = p.mic; p.mic && !watching ? startMic() : stopMic(); }
  if (p.voice && typeof p.voice === 'object') prefs.voice = { ...prefs.voice, ...p.voice };
  if (typeof p.doubleClickChat === 'boolean') prefs.doubleClickChat = p.doubleClickChat;
  if (typeof p.statusBubble === 'boolean') { prefs.statusBubble = p.statusBubble; setBody({ thoughtShown: p.statusBubble }); }
  if (typeof p.saidBubbles === 'boolean') { prefs.saidBubbles = p.saidBubbles; if (!p.saidBubbles) for (const line of lines) if (!line.live) fadeLine(line); }
  if (typeof p.saidBubbleHoldSec === 'number') prefs.saidBubbleHoldSec = p.saidBubbleHoldSec;
  if (typeof p.lockFrameRate === 'boolean') prefs.lockFrameRate = p.lockFrameRate;
  if (typeof p.motion === 'string') {
    if (globalThis.window?.document) setMotionChoice(globalThis.window, p.motion);
    setBody({ motion: p.motion });
  }
  if (typeof p.frameRate === 'number' && p.frameRate >= 0) prefs.frameRate = p.frameRate;
  // the window process does the hiding and the passing through; the page only passes the settings on
  if (typeof p.hideWhenFullscreen === 'boolean') host?.hideWhenFullscreen?.(p.hideWhenFullscreen);
  if (typeof p.passWhenFullscreen === 'boolean') host?.passWhenFullscreen?.(p.passWhenFullscreen);
  if (typeof p.overTaskbar === 'boolean') host?.overTaskbar?.(p.overTaskbar);
  if (typeof p.hideFromCapture === 'boolean') host?.hideFromCapture?.(p.hideFromCapture);
  if (typeof p.clickThrough === 'boolean') { prefs.clickThrough = p.clickThrough; host?.clickThrough?.(p.clickThrough); }
  if (Array.isArray(p.hoverButtons)) prefs.hoverButtons = p.hoverButtons.filter((id) => typeof id === 'string' && id in ACTIONS);
  if (p.bot) { prefs.bot = p.bot; if (!menu.hidden && !menu.querySelector('.m-rail.confirm')) renderMenuRail(); }
  if (typeof p.language === 'string' && p.language !== language()) void switchLanguage(p.language);
  if ('status' in p) setStatus(p.status);
  refreshButtons();
}

/** Sets a bubble size factor on the page (pet.css); at 1 it is unset, so the bubbles are drawn exactly as pet.css writes them. */
function sizeVar(name, k) {
  if (k === 1) document.documentElement.style.removeProperty(name);
  else document.documentElement.style.setProperty(name, String(k));
}

/** A new app language: what is drawn from the page's own text is drawn again; bubbles already up keep theirs. */
async function switchLanguage(code) {
  await useLanguage(code);
  document.title = t('pet.title');
  host?.setLanguage?.(code);
  if (!menu.hidden && !menu.querySelector('.m-rail.confirm')) renderMenuRail();
  refreshButtons();
}

function onOrder(m) {
  switch (m.t) {
    case 'init': restorePosition(m.startX, m.startY); applyPrefs(m); if (!host) announcePainted(); break;
    case 'prefs': applyPrefs(m); break;
    case 'watching': watching = true; stopMic(); break;
    // the settings window's 「在桌面上隐藏」: the same as the menu's 「隐藏」
    case 'hide': host?.hide?.(); break;
    case 'type': openTyping(); break;
    case 'throughPause': pauseHeld = m.on === true; stepLend(); break;
    case 'say': dropAsks(); queue.push({ kind: 'say', id: m.id, beats: m.beats, i: -1 }); holdRoam(20); break;
    case 'ask': dropAsks(); queue.push({ kind: 'ask', id: m.id, question: m.question, options: m.options || [], own: m.own !== false }); holdRoam(20); break;
    case 'confirm': dropAsks(); rushLines(); queue.push({ kind: 'ask', confirm: true, id: m.id, question: m.question, options: m.options, own: false }); holdRoam(20); break;
    case 'walk': walk(m); break;
    case 'move': walk(m); break;
    case 'walk-stop': body?.stopWalk(m.id); break;
    case 'ask-close': closeAsk(m.id); break;
    case 'act': acts.push(...m.actions); holdRoam(20); break;
    case 'portrait': portraits = portraits.then(() => takePortrait(m.id)); break;
    case 'listen': onListen(m); break;
    case 'talk-key': hushForTalkKey(m.down === true); break;
    // a message sent from the chat page, once the bot has it, and one taken back before delivery
    case 'said': if (prefs.saidBubbles) addLine('chat', typeof m.text === 'string' ? m.text : '', false, { images: Number(m.images) || 0, cursor: m.cursor ?? null }); break;
    case 'said-withdrawn': withdrawLine(m.cursor); break;
    case 'status': setStatus(m.status); break;
    case 'dialog': queue.push({ kind: 'dialog', id: m.id, d: m }); holdRoam(20); break;
    case 'dialog-update': updateDialog(m); break;
    case 'dialog-close': endDialog(m.id); break;
  }
}

/** Tells the body of a change in the page's states (listening, thinking, a bubble that wants it to stay put). */
function setBody(change) {
  if (Object.entries(change).every(([k, v]) => bodyState[k] === v)) return;
  Object.assign(bodyState, change);
  body?.set(change);
}

/* ---------- body events → World ---------- */
const walkTargets = new Map();
function onBody(kind, d) {
  if (kind === 'arrived' || kind === 'interrupted') {
    if (!d.walkId || !walkTargets.has(d.walkId)) return;
    walkTargets.delete(d.walkId);
    const y = typeof d.y === 'number' ? d.y : at()?.y;
    send({ t: kind, walkId: d.walkId, x: (typeof d.x === 'number' ? d.x : at()?.x ?? 0) / innerWidth, ...(typeof y === 'number' ? { y: y / innerHeight } : {}), by: d.by });
  } else if (kind === 'touch') {
    send({ t: 'touch', ...d });
    if (d.kind === 'grab') closeMenu();
  } else if (kind === 'mode') {
    reportPosition();
  } else if (kind === 'done') {
    // a word that ends on its own (a walk across the screen) lets the next one start at once
    if (d.word === actWord) actUntil = T;
  }
}

/** The body on screen goes: what it was walking to it will not reach. */
function endWalks() {
  for (const walkId of [...walkTargets.keys()]) onBody('interrupted', { walkId, by: 'figure changed' });
}

/** A walk to a default target, or a `move` to one of the pack's own, which the body is handed as the World sent it. */
function walk(m) {
  holdRoam(20);
  if (!body) { send({ t: 'interrupted', walkId: m.id, x: .5, by: 'none' }); return; }
  walkTargets.set(m.id, true);
  if (m.t === 'move') { body.move(m.move, m.id); return; }
  const x = m.to === 'cursor' ? (pointerSeen ? lastPointer.x : innerWidth / 2) : clamp(Number(m.to), 0, 1) * innerWidth;
  body.walk(x, !!m.run, m.id);
}

/* ---------- actions: words of the body's vocabulary, one after another ---------- */
const acts = [];
/** When the word playing lets the next one start (its `seconds`, or its `done`), and which word it is. */
let actUntil = 0, actWord = null;
function stepActs() {
  if (T < actUntil || !acts.length) return;
  const l = at();
  if (!l || l.busy) return;
  const a = acts.shift();
  if (a === FIREWORKS) lightFireworks(l); else body.do(a);
  actWord = a;
  actUntil = T + (words.get(a)?.seconds ?? 1);
  holdRoam(15);
}
/** The New Year fireworks, a word `act` orders carry only while the World offers it: a picture above and behind Coo, kept inside the window. */
const FIREWORKS = 'fireworks_2027', FIREWORKS_W = 520, FIREWORKS_H = 310;
/** A little past the 6.3 s the picture takes to fade out on its own. */
const FIREWORKS_MS = 6500;
function lightFireworks(l) {
  const img = document.createElement('img');
  img.className = 'fireworks';
  img.src = '/web/new-year-2027.svg';
  img.width = FIREWORKS_W;
  img.height = FIREWORKS_H;
  img.style.left = clamp(l.x - FIREWORKS_W / 2, 0, innerWidth - FIREWORKS_W) + 'px';
  img.style.top = clamp(l.box.y + l.box.h / 2 - FIREWORKS_H, 0, innerHeight - FIREWORKS_H) + 'px';
  stage.prepend(img);
  setTimeout(() => img.remove(), FIREWORKS_MS);
}

/* ---------- say / ask ---------- */
const queue = [];
let item = null;
/** Where typing pauses: sentence and clause marks, Latin and full-width (Chinese and Japanese share 。、). */
const PAUSE = /[,.!?;:…，。！？；：、]/, SILENT = /[\s,.!?;:…，。！？；：、「」『』()（）]/;

/** Lines queued ahead of a World's confirmation type at RUSH times the speed without voice or babble, and stay RUSH_HOLD seconds a beat. */
const RUSH = 6, RUSH_HOLD = 1;
function rushLines() {
  for (const q of [item, ...queue]) {
    if (q?.kind !== 'say' || q.rush) continue;
    q.rush = true;
    if (q === item) { speech.stop(); if (q.beatDone) q.holdUntil = Math.min(q.holdUntil, T + RUSH_HOLD); }
  }
}

/** A newer question replaces the bot's open one; a World's confirmation stays until answered. */
function dropAsks() {
  for (let i = queue.length - 1; i >= 0; i--) if (queue[i].kind === 'ask' && !queue[i].confirm) queue.splice(i, 1);
  if (item && item.kind === 'ask' && !item.answered && !item.confirm) closeBubble();
}

function openBubble(kind, html) {
  item.cursorAt = cursor.at;
  item.cursorHolding = false;
  bubble.className = 'bubble ' + kind;
  bubble.style.maxWidth = '';
  bubble.removeAttribute('aria-label');
  delete bubble.dataset.kind; delete bubble.dataset.icon;
  bubble.innerHTML = html;
  bubble.hidden = false;
  void bubble.offsetWidth;
  bubble.classList.add('pop');
}
/**
 * Coo's bubble for a line of `text`, as narrow as the whole line allows (ui.js balancedWidth): the line types into it,
 * the bubble growing as it goes and wrapping where the whole line wraps; the caret is measured in, so it does not
 * push a word down while typing.
 */
function fitLine(text) {
  const p = bubble.querySelector('.b-text');
  p.textContent = text;
  p.append(Object.assign(document.createElement('span'), { className: 'caret' }));
  bubble.style.maxWidth = balancedWidth(bubble) + 'px';
  p.replaceChildren();
}
const isCssAnimation = (a) => a instanceof CSSAnimation || a instanceof CSSTransition;
/**
 * A copy of the bubble shrinks toward its tail and fades where it stood (pet.css `.bubble.leaving`), so the bubble
 * itself is free at once for the next one. None at low motion, or for a bubble still hidden or already fading out.
 */
function leaveBubble() {
  if (bubble.hidden || bubble.classList.contains('fading') || lowMotion()) return;
  const ghost = bubble.cloneNode(true);
  ghost.removeAttribute('id');
  ghost.classList.remove('pop');
  ghost.classList.add('leaving');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  // a copy carries neither what was typed (the fields' values) nor the sizes still growing (growFrom's animations):
  // both are copied as shown
  const parts = [bubble, ...bubble.querySelectorAll('*')], copies = [ghost, ...ghost.querySelectorAll('*')];
  for (const a of bubble.getAnimations?.({ subtree: true }) ?? []) {
    const i = parts.indexOf(a.effect?.target);
    if (i < 0 || isCssAnimation(a)) continue;
    copies[i].style.width = `${parts[i].offsetWidth}px`;
    copies[i].style.height = `${parts[i].offsetHeight}px`;
  }
  const fields = parts.filter((el) => el.matches('textarea, input'));
  for (const el of fields) copies[parts.indexOf(el)].value = el.value;
  bubble.before(ghost);
  for (const el of fields) copies[parts.indexOf(el)].scrollTop = el.scrollTop;
  setTimeout(() => ghost.remove(), POP_OUT_MS() + 60);
}
function closeBubble() {
  releaseKeys(item);
  barHeld = false;
  // a step taken off the bubble unanswered puts back the skin a card tried on
  if (item?.kind === 'dialog') { talk.motion = null; takeOff(false); }
  leaveBubble();
  for (const a of bubble.getAnimations?.({ subtree: true }) ?? []) if (!isCssAnimation(a)) a.cancel();
  bubble.hidden = true; bubble.innerHTML = '';
  // the lines it answered fade a moment after (stepLines)
  if (item) item.endedAt = T;
  item = null;
  speech.stop();
}

/**
 * The typing key: the typing box, as a double-click opens it, or the one already open. The pet window
 * takes the keyboard from the window in front and gives it back when the box closes (releaseKeys).
 */
function openTyping() {
  if (item?.kind !== 'input') openInput();
  // a question waiting on an answer keeps the bubble
  if (item?.kind !== 'input') return;
  // again for a box already open: the keyboard may have gone back to another window meanwhile
  if (host?.grabFocus) { item.grabbed = true; host.grabFocus(); }
  setTimeout(() => bubble.querySelector('textarea')?.focus(), 30);
}

/**
 * While a question's options are up, the pet window takes the keyboard so 1–9 pick one right
 * away, and gives it back to the window that had it once the question is answered or gone.
 */
function grabKeys(it) {
  if (!host?.grabFocus || !it.options.length) return;
  it.grabbed = true;
  host.grabFocus();
}
function releaseKeys(it) {
  if (!it?.grabbed) return;
  it.grabbed = false;
  host.releaseFocus();
}

/**
 * The column that hangs off the right side of a bubble with a close button (pet.css .b-side): a small round × drawn as
 * the hover buttons are, and for the typing box, under it, the text's scrollbar. Every bubble with a × has it. The ×
 * is drawn, not typed: a font's × sits off its line's middle, and so off the button's.
 */
const CROSS = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6"/></svg>';
function sideColumn(label, titled = false, scrollbar = false) {
  const l = esc(label);
  return `<div class="b-side"><button class="b-close" type="button" aria-label="${l}"${titled ? ` title="${l}"` : ''}>${CROSS}</button>${scrollbar ? '<div class="b-track" aria-hidden="true" hidden><i class="b-thumb"></i></div>' : ''}</div>`;
}
/** Pixels a bubble's side column (sideColumn) takes past its right edge: its width and the 2.5px border plus 8.5px gap before it (pet.css .b-side). */
function sideRoom(el) {
  const side = el.querySelector(':scope > .b-side');
  return side ? side.offsetWidth + 11 : 0;
}
/** The bubble's rect together with its side column's, which hangs outside it, as a plain object. */
function bubbleRect() {
  const r = bubble.getBoundingClientRect(), s = bubble.querySelector(':scope > .b-side')?.getBoundingClientRect() ?? r;
  const left = Math.min(r.left, s.left), top = Math.min(r.top, s.top), right = Math.max(r.right, s.right), bottom = Math.max(r.bottom, s.bottom);
  return { left, top, right, bottom, x: left, y: top, width: right - left, height: bottom - top };
}

function startItem(it) {
  item = it;
  if (it.kind === 'say' || it.kind === 'ask') answerLines(it);
  if (it.kind === 'dialog') { openDialog(it); return; }
  if (it.kind === 'ask') {
    openBubble('ask', `${sideColumn(t('bubble.close'))}<p class="b-text"></p><div class="b-opts" hidden></div>`);
    bubble.querySelector('.b-close').addEventListener('click', () => dismissAsk());
    it.text = it.question; it.shown = 0; it.acc = 0; it.optsShown = false;
    if (!it.confirm) sfx.pop();
    else {
      sfx.alert();
      // the bubble stays where it opened while Coo moves; the World counts the wait from now
      const a = at()?.bubble ?? { x: innerWidth / 2, y: innerHeight };
      it.pinX = a.x; it.pinY = a.y;
      send({ t: 'confirm-shown', id: it.id });
    }
  }
}

/**
 * Compare both cursor positions with the same rectangle so the bubble's animation cannot start a hover. A hover
 * starts only from a known position outside the bubble: a frame without one (the window turning click-through
 * reports a pointerleave) keeps the last known position and the hold as they were.
 */
function heldByCursor(it) {
  const p = cursor.at;
  if (!p) return false;
  const previous = it.cursorAt;
  it.cursorAt = p;
  if (bubble.hidden || clicksPass()) {
    it.cursorHolding = false;
    return false;
  }
  const r = bubbleRect();
  it.cursorHolding = inRect(p, r) && (it.cursorHolding || (!!previous && !inRect(previous, r)));
  return it.cursorHolding;
}

/**
 * A click on a line's bubble, away from its links, ends the whole line as the person's own lines close: its voice
 * stops and its later beats are dropped. On a question still typing, the click writes the rest of it out without the
 * voice, and its options follow in the next frame (stepDialog).
 */
bubble.addEventListener('click', (e) => {
  if (bubble.hidden || e.target.closest('a')) return;
  if (item?.kind === 'ask' && item.shown < item.text.length) {
    speech.stop();
    item.shown = item.text.length;
    bubble.querySelector('.b-text').replaceChildren(linked(item.text, item.shown));
    return;
  }
  if (item?.kind !== 'say' || item.skippedAt !== undefined) return;
  item.skippedAt = T;
  send({ t: 'skipped', id: item.id });
  speech.stop();
  sfx.tick();
  bubble.classList.add('fading');
});

/**
 * The place over the head is held by the look wheel or a slider, not folding away: the activity bubble, drawn in the
 * same place, waits for it to go (stepStatus) and shows then if the activity is still going on.
 */
const headShown = () => headTaken(null);
/**
 * The look wheel or a slider over the head is in use: dragged, or the pointer still among the pet's controls. What Coo
 * says, asks or shows waits meanwhile (stepDialog) and comes once the person is done, nothing dropped. One left
 * showing with the pointer gone (a pinned slider) gives way to it as before. A confirmation waits for nothing: with
 * one queued, the lines before it and then it take the place at once, so it is never held past its time.
 */
function headInUse() {
  const el = HEAD.find((o) => !o.el.hidden && !leaving(o.el))?.el;
  return !!el && (sliding() || amongControls(cursor.at, el));
}

function stepDialog(dt) {
  if (!item && queue.length && at() && !at().busy && (!headInUse() || queue.some((q) => q.confirm))) startItem(queue.shift());
  const it = item;
  if (!it) return;
  if (it.kind === 'say') {
    if (it.skippedAt !== undefined) { if (T - it.skippedAt >= LINE_FADE) closeBubble(); return; }
    const held = heldByCursor(it);
    if (it.i < 0 || it.beatDone) {
      if (it.beatDone) {
        if (held) it.holdUntil += dt;
        // a question or guide card waiting behind the line ends a fixed hold where the automatic one would
        const cut = !it.rush && queue.some((q) => q.kind === 'ask' || q.kind === 'dialog') ? it.extraHold : 0;
        if (T < it.holdUntil - cut) return;
      }
      it.i++;
      it.beatDone = false;
      if (it.i >= it.beats.length) { closeBubble(); return; }
      const b = it.beats[it.i];
      let lead = 0;
      for (const a of b.actions || []) { acts.push(a); lead = .45; }
      it.shown = 0; it.acc = 0; it.fired = 0; it.startAt = T + lead;
      if (b.text) { openBubble('say', '<p class="b-text"></p>'); fitLine(b.text); sfx.pop(); } else { bubble.hidden = true; }
      return;
    }
    const b = it.beats[it.i];
    if (T < it.startAt) return;
    if (!b.text) { it.beatDone = true; it.holdUntil = T + .8 / prefs.bubbleSpeed; it.extraHold = 0; return; }
    typeText(it, b.text, dt, b.anchors || []);
    if (it.shown >= b.text.length && !it.beatDone) {
      it.beatDone = true;
      const last = it.i === it.beats.length - 1;
      // the lines this answers fade a moment after its last line is written out (stepLines)
      if (last) it.writtenAt ??= T;
      const auto = (last ? 1.6 + b.text.length * .07 : .9 + b.text.length * .03) / prefs.bubbleSpeed;
      it.holdUntil = T + (it.rush ? RUSH_HOLD : prefs.sayBubbleHoldSec || auto);
      it.extraHold = Math.max(0, prefs.sayBubbleHoldSec - auto);
    }
    return;
  }
  if (it.kind === 'ask') {
    if (it.shown < it.text.length) { typeText(it, it.text, dt, []); return; }
    if (!it.optsShown) { it.optsShown = true; showOptions(it); }
  }
  if (it.kind === 'dialog') stepTalk(it, dt);
}

/** The talk key starts listening: the sound stops at once, and the lines up or waiting go on without it. */
function hushForTalkKey(down) {
  talkKeyDown = down;
  if (!down) return;
  speech.stop();
  for (const q of [item, ...queue]) if (q) q.hushed = true;
}

function typeText(it, text, dt, anchors) {
  const p = bubble.querySelector('.b-text');
  if (!p || it.shown >= text.length) return;
  if (talkKeyDown) it.hushed = true;
  if (it.spoken !== text && !it.rush && !it.hushed) { it.spoken = text; speech.begin(text); }
  // with speech, each pause mark waits its own time, letters type faster, and the voice makes the sound;
  // estimateSeconds in src/script.ts mirrors these steps, this rate and the holds in stepDialog
  const spoken = speech.active && !it.hushed;
  it.acc += dt * 20 * prefs.bubbleSpeed * (it.rush ? RUSH : 1);
  while (it.acc >= 1 && it.shown < text.length) {
    const ch = text[it.shown++];
    it.acc -= spoken ? textSteps(ch) : PAUSE.test(ch) ? 5 : 1;
    if (spoken) speech.reveal(it.shown - 1);
    else if (!SILENT.test(ch) && !it.rush && !it.hushed) { sfx.babble(ch); body?.talk(); }
    while (it.fired < anchors.length && anchors[it.fired].at <= it.shown) acts.push(...anchors[it.fired++].actions);
  }
  if (it.marks?.length) p.innerHTML = marked(text, it.shown, it.marks);
  else p.replaceChildren(linked(text, it.shown));
}

/** The first `n` characters of `text`, escaped, with every one of `words` in it wrapped for the theme color. */
function marked(text, n, words) {
  const on = new Array(text.length).fill(false);
  for (const w of words) {
    if (!w) continue;
    for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + w.length)) on.fill(true, i, i + w.length);
  }
  let out = '', open = false;
  for (let i = 0; i < n; i++) {
    if (on[i] !== open) { out += on[i] ? '<b class="d-mark">' : '</b>'; open = on[i]; }
    out += esc(text[i]);
  }
  return open ? out + '</b>' : out;
}

/** The own answer's cap: the bubble's, though the World takes more. */
const OWN_MAX = 200;
/**
 * A text field with a cap of `max` characters (of the trimmed text, as the World counts them). Past the cap the text
 * stays in the field, the form gets `over`, `count` shows and the caller does not send. `painted(over, n)` follows
 * each repaint. Returns the repaint, which gives how many characters are over.
 */
function capField(form, field, count, max, painted) {
  const paint = () => {
    const n = field.value.trim().length, over = Math.max(0, n - max);
    count.hidden = !over;
    count.textContent = `${n} / ${max}`;
    count.title = over ? t('bubble.tooLong', { over }) : '';
    form.classList.toggle('over', over > 0);
    painted?.(over, n);
    return over;
  };
  field.addEventListener('input', paint);
  paint();
  return paint;
}
function shake(form) { form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake'); }

function showOptions(it) {
  const box = bubble.querySelector('.b-opts');
  it.options.forEach((label, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'b-opt';
    b.innerHTML = i < 9 ? `<kbd>${i + 1}</kbd><span></span>` : '<span></span>';
    b.querySelector('span').textContent = label;
    b.style.animationDelay = (i * .07) + 's';
    b.addEventListener('click', () => answer(b, { index: i }));
    box.appendChild(b);
    setTimeout(() => sfx.blub(), i * 70);
  });
  if (it.own) {
    const form = document.createElement('form');
    form.className = 'b-own';
    form.innerHTML = `<input type="text" autocomplete="off" placeholder="${esc(t('bubble.ownPlaceholder'))}" aria-label="${esc(t('bubble.ownLabel'))}"><span class="b-count" hidden></span><button type="submit" aria-label="${esc(t('bubble.send'))}" title="${esc(t('bubble.send'))}">${ICONS.send}</button>`;
    form.style.animationDelay = (it.options.length * .07) + 's';
    const capped = capField(form, form.querySelector('input'), form.querySelector('.b-count'), OWN_MAX);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = form.querySelector('input'), v = input.value.trim();
      if (!v) { input.focus(); return; }
      if (capped()) { shake(form); input.focus(); return; }
      answer(form, { text: v });
    });
    box.appendChild(form);
  }
  box.hidden = false;
  grabKeys(it);
}

function answer(node, a) {
  const it = item;
  if (!it || it.kind !== 'ask' || it.answered) return;
  it.answered = true;
  sfx.select();
  node.classList.add('chosen');
  bubble.querySelectorAll('.b-opt, .b-own').forEach((n) => { if (n !== node) n.classList.add('dim'); });
  send(it.confirm ? { t: 'confirmed', id: it.id, index: a.index } : { t: 'answer', askId: it.id, ...a });
  // the bubble stays a moment longer; the keyboard goes back now
  releaseKeys(it);
  body?.cue('cheer');
  setTimeout(() => { if (item === it) closeBubble(); }, 700);
}
/** The question was answered elsewhere (the chat page): it leaves the queue or the bubble without an answer from here. */
function closeAsk(id) {
  for (let i = queue.length - 1; i >= 0; i--) if (queue[i].kind === 'ask' && queue[i].id === id) queue.splice(i, 1);
  if (item && item.kind === 'ask' && item.id === id && !item.answered) { item.answered = true; closeBubble(); }
}
function dismissAsk() {
  const it = item;
  if (!it || it.kind !== 'ask' || it.answered) return;
  it.answered = true;
  send(it.confirm ? { t: 'confirmed', id: it.id, index: null } : { t: 'answer', askId: it.id, dismissed: true });
  closeBubble();
}

/* ---------- an app's conversation: one step at a time in Coo's bubble ---------- */
/** How Coo moves while a step's choice cards are up, around the spot the bubble is pinned to. */
const talk = { motion: null, next: 0 };
/** Pixels Coo strays either side of the bubble while showing a motion. */
const TALK_RANGE = 240;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function dropDialogs() {
  for (let i = queue.length - 1; i >= 0; i--) if (queue[i].kind === 'dialog') queue.splice(i, 1);
  if (item?.kind === 'dialog') closeBubble();
}

function openDialog(it) {
  const d = it.d;
  const dots = Array.isArray(d.step) ? Array.from({ length: d.step[1] }, (_, i) => `<i class="${i + 1 < d.step[0] ? 'past' : i + 1 === d.step[0] ? 'on' : ''}"></i>`).join('') : '';
  const back = typeof d.back === 'string' && d.back ? `<button class="d-back" type="button">${esc(d.back)}</button>` : '';
  openBubble('talk', `${d.closable ? sideColumn(t('bubble.skip'), true) : ''}${dots || back ? `<div class="d-top">${back}<span class="d-dots">${dots}</span></div>` : ''}<p class="b-text"></p><div class="d-body" hidden></div>`);
  bubble.querySelector('.b-close')?.addEventListener('click', () => settleDialog(it, { closed: true }));
  bubble.querySelector('.d-back')?.addEventListener('click', () => settleDialog(it, { back: true }));
  for (const a of d.actions || []) acts.push(a);
  it.text = d.text || ''; it.shown = 0; it.acc = 0; it.bodyShown = false; it.readUntil = 0;
  it.marks = Array.isArray(d.marks) ? d.marks.filter((w) => typeof w === 'string') : [];
  sfx.pop();
}

function stepTalk(it, dt) {
  if (it.shown < it.text.length) { typeText(it, it.text, dt, []); return; }
  if (it.bodyShown) return;
  it.bodyShown = true;
  if (!it.d.input) { it.readUntil = T + (1.4 + it.text.length * .05) / prefs.bubbleSpeed; return; }
  showDialogInput(it);
}

/** A step with nothing to answer ends once its line has been read; the pointer over it does not hold it, so the guide keeps its pace. */
function stepTalkRead() {
  const it = item;
  if (it?.kind !== 'dialog' || it.d.input || !it.readUntil) return;
  if (T > it.readUntil) settleDialog(it, { done: true });
}

function showDialogInput(it) {
  const body = bubble.querySelector('.d-body'), input = it.d.input;
  if (!body) return;
  if (input.kind === 'buttons') {
    if (input.keys) body.insertAdjacentHTML('beforeend', `<div class="d-keys"><kbd class="d-key${input.taps > 1 ? ' taps' : ''}">${esc(input.keys)}</kbd>${input.taps > 1 ? `<span class="d-taps">×${Number(input.taps)}</span>` : ''}</div>`);
    const row = Object.assign(document.createElement('div'), { className: 'd-row' });
    input.options.forEach((o, i) => row.appendChild(pill(o.label, o.primary, () => settleDialog(it, { index: i }), o.hover)));
    body.appendChild(row);
  } else if (input.kind === 'choices') {
    const cards = Object.assign(document.createElement('div'), { className: input.list ? 'd-cards list' : 'd-cards' });
    const extra = Array.isArray(input.more?.options) ? input.more.options : [];
    const all = [...input.options, ...extra];
    const pick = (i, speak) => {
      it.value = i;
      cards.querySelectorAll('.d-card').forEach((c) => c.classList.toggle('on', Number(c.dataset.i) === i));
      const o = all[i];
      // the bubble stays put from here on, so the cards do not run off while Coo shows how it moves
      if (it.pinX === undefined) { const a = at()?.bubble ?? { x: innerWidth / 2, y: innerHeight }; it.pinX = a.x; it.pinY = a.y; }
      talk.motion = o?.motion ?? null; talk.next = 0;
      if (o?.skin) tryOn(o.skin);
      if (speak && o?.line) { it.text = o.line; it.shown = 0; it.acc = 0; }
      if (speak && o?.actions) acts.push(...o.actions);
    };
    const card = (o, k, onClick) => {
      const c = document.createElement('button');
      // the card's own colour, else the eye colour of the palette it tries on
      const pal = PALETTES.find((p) => p.id === o.skin?.palette);
      const tint = o.tint ?? (pal ? { light: pal.l[1], dark: pal.d[1] } : null);
      c.type = 'button'; c.className = tint ? 'd-card tint' : 'd-card';
      if (tint) { c.style.setProperty('--tint-l', tint.light); c.style.setProperty('--tint-d', tint.dark); }
      c.style.animationDelay = (k * .07) + 's';
      const image = typeof o.image === 'string' && o.image.startsWith('data:image/') ? `<img class="d-cardimg" alt="" src="${esc(o.image)}">` : '';
      c.innerHTML = `${image || (o.icon && ICONS[o.icon] ? `<span class="d-cardic ic-${esc(o.icon)}">${ICONS[o.icon]}</span>` : '')}<span class="d-cardlbl">${esc(o.label)}</span>${o.note ? `<span class="d-cardnote">${esc(o.note)}</span>` : ''}${o.level ? `<b class="d-level">${esc(o.level)}</b>` : ''}`;
      c.addEventListener('click', () => { sfx.tick(); onClick(); });
      cards.appendChild(c);
      setTimeout(() => sfx.blub(), k * 70);
      return c;
    };
    const add = (from, to, k0) => { for (let i = from; i < to; i++) card(all[i], k0 + i - from, () => pick(i, true)).dataset.i = String(i); };
    const start = typeof input.value === 'number' ? input.value : 0;
    const folded = extra.length > 0 && start < input.options.length;
    add(0, folded ? input.options.length : all.length, 0);
    if (folded) {
      const more = card(input.more, input.options.length, () => {
        // the "more" card gives its place to the first of the rest, and the cards grow to the new rows instead of jumping there
        const from = cards.offsetHeight;
        more.remove();
        add(input.options.length, all.length, 0);
        pick(input.options.length, false);
        const grow = growFrom(cards, { h: from }, { duration: 320, easing: 'cubic-bezier(.3,1.1,.5,1)', overshoots: true });
        if (grow) {
          cards.classList.add('unfolding');
          void grow.finished.finally(() => cards.classList.remove('unfolding'));
        }
      });
    }
    body.appendChild(cards);
    const row = Object.assign(document.createElement('div'), { className: input.hint ? 'd-row d-foot-row' : 'd-row' });
    if (input.hint) {
      const h = input.hint, at = h.text.indexOf(h.mark);
      const mark = `<b>${ICONS[h.icon] ?? ''}${esc(h.mark)}</b>`;
      row.insertAdjacentHTML('beforeend', `<span class="d-hint">${at < 0 ? esc(h.text) : esc(h.text.slice(0, at)) + mark + esc(h.text.slice(at + h.mark.length))}</span>`);
    }
    row.appendChild(pill(input.confirm, true, () => settleDialog(it, { index: it.value ?? 0 })));
    body.appendChild(row);
    pick(start, false);
  } else if (input.kind === 'pick') {
    // any number of cards lit, from min to max; at max the cards not lit wait until one is put out
    const cards = Object.assign(document.createElement('div'), { className: 'd-cards pick' });
    const max = Math.max(1, Number(input.max) || 1), min = Math.max(0, Math.min(max, Number(input.min ?? 1)));
    const on = new Set((Array.isArray(input.value) ? input.value : []).filter((i) => Number.isInteger(i) && i >= 0 && i < input.options.length).slice(0, max));
    const row = Object.assign(document.createElement('div'), { className: 'd-row d-foot-row' });
    const count = Object.assign(document.createElement('span'), { className: 'd-hint' });
    const ok = pill(input.confirm, true, () => settleDialog(it, { picked: [...on].sort((a, b) => a - b) }));
    const paint = () => {
      cards.querySelectorAll('.d-card').forEach((c) => {
        const lit = on.has(Number(c.dataset.i));
        c.classList.toggle('on', lit);
        c.setAttribute('aria-pressed', String(lit));
        c.disabled = !lit && on.size >= max;
      });
      count.textContent = `${on.size}/${max}`;
      ok.disabled = on.size < min;
      ok.classList.toggle('need', on.size < min);
    };
    input.options.forEach((o, i) => {
      const c = document.createElement('button');
      c.type = 'button'; c.className = 'd-card'; c.dataset.i = String(i);
      c.style.animationDelay = (i * .05) + 's';
      c.innerHTML = `${o.icon && ICONS[o.icon] ? `<span class="d-cardic ic-${esc(o.icon)}">${ICONS[o.icon]}</span>` : ''}<span class="d-cardlbl">${esc(o.label)}</span>`;
      c.addEventListener('click', () => {
        sfx.tick();
        if (on.has(i)) on.delete(i); else if (on.size < max) on.add(i);
        paint();
      });
      cards.appendChild(c);
      setTimeout(() => sfx.blub(), i * 50);
    });
    body.appendChild(cards);
    row.append(count, ok);
    body.appendChild(row);
    paint();
  } else if (input.kind === 'text') {
    const form = Object.assign(document.createElement('form'), { className: 'd-field' });
    form.innerHTML = `<input type="${input.secret ? 'password' : 'text'}" autocomplete="off" spellcheck="false">${input.secret ? `<button class="d-peek" type="button" aria-label="${esc(t('bubble.peek'))}" title="${esc(t('bubble.peek'))}">${ICONS.eye}</button>` : ''}<span class="b-count" hidden></span><button class="d-send" type="submit"></button>`;
    const field = form.querySelector('input');
    field.placeholder = input.placeholder || '';
    field.value = input.value || '';
    const capped = capField(form, field, form.querySelector('.b-count'), Number(input.maxLength) || 200);
    if (Array.isArray(input.suggestions) && input.suggestions.length && !input.secret) {
      const list = document.createElement('datalist');
      list.id = `d-list-${it.id}`;
      for (const s of input.suggestions) list.appendChild(Object.assign(document.createElement('option'), { value: String(s) }));
      form.appendChild(list);
      field.setAttribute('list', list.id);
    }
    field.setAttribute('aria-label', it.text);
    form.querySelector('.d-send').textContent = input.submit;
    form.querySelector('.d-peek')?.addEventListener('click', (e) => {
      const show = field.type === 'password';
      field.type = show ? 'text' : 'password';
      e.currentTarget.innerHTML = show ? ICONS.eyeOff : ICONS.eye;
      field.focus();
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = field.value.trim();
      if (!v || capped()) { shake(form); field.focus(); return; }
      settleDialog(it, { text: v });
    });
    body.appendChild(form);
    if (input.link || input.alt) {
      const row = Object.assign(document.createElement('div'), { className: 'd-links' });
      if (input.link) {
        const a = Object.assign(document.createElement('a'), { className: 'd-link', href: input.link.url, target: '_blank', rel: 'noopener' });
        a.innerHTML = `<span></span>${ICONS.external}`;
        a.querySelector('span').textContent = input.link.label;
        row.appendChild(a);
      }
      if (input.alt) {
        const b = Object.assign(document.createElement('button'), { type: 'button', className: 'd-alt', textContent: input.alt });
        b.addEventListener('click', () => settleDialog(it, { alt: true }));
        row.appendChild(b);
      }
      body.appendChild(row);
    }
    // the window takes the keyboard so the box can be typed in right away
    host?.focus?.();
    setTimeout(() => field.focus(), 30);
  } else if (input.kind === 'progress') {
    body.innerHTML = `<div class="d-bar${typeof it.progress === 'number' ? '' : ' wait'}"><i></i></div><div class="d-barlbl"><span></span><b></b></div>`;
    body.querySelector('.d-barlbl span').textContent = input.label || '';
    drawProgress(it);
  }
  body.hidden = false;
  body.querySelector('.d-send, .d-pill.primary')?.focus?.({ preventScroll: true });
}

/** A button; with `hover`, that label replaces `label` while the button is pointed at or focused, and names it to screen readers. */
function pill(label, primary, onClick, hover) {
  const b = Object.assign(document.createElement('button'), { type: 'button', className: `d-pill${primary ? ' primary' : ''}`, textContent: label });
  if (hover) {
    b.classList.add('swap');
    b.setAttribute('aria-label', hover);
    b.innerHTML = `<span class="d-pill-rest">${esc(label)}</span><span class="d-pill-hover">${esc(hover)}</span>`;
  }
  b.addEventListener('click', onClick);
  return b;
}

function drawProgress(it) {
  const bar = bubble.querySelector('.d-bar');
  if (!bar) return;
  const p = it.progress;
  bar.classList.toggle('wait', typeof p !== 'number');
  bar.querySelector('i').style.width = typeof p === 'number' ? `${Math.round(clamp(p, 0, 1) * 100)}%` : '';
  bubble.querySelector('.d-barlbl b').textContent = typeof p === 'number' ? `${Math.floor(clamp(p, 0, 1) * 100)}%` : '';
}

function updateDialog(m) {
  const it = item?.kind === 'dialog' && item.id === m.id ? item : queue.find((q) => q.kind === 'dialog' && q.id === m.id);
  if (!it) return;
  if ('progress' in m) it.progress = m.progress;
  if (typeof m.text === 'string') {
    it.d = { ...it.d, text: m.text };
    if (it === item) { it.text = m.text; it.shown = 0; it.acc = 0; }
  }
  if (it === item) drawProgress(it);
}

function endDialog(id) {
  const i = queue.findIndex((q) => q.kind === 'dialog' && q.id === id);
  if (i >= 0) queue.splice(i, 1);
  if (item?.kind === 'dialog' && item.id === id) closeBubble();
}

function settleDialog(it, answer) {
  if (item !== it || it.answered) return;
  it.answered = true;
  send({ t: 'dialog', id: it.id, ...answer });
  takeOff('index' in answer);
  if (answer.done) { closeBubble(); return; }
  sfx.select();
  bubble.querySelectorAll('button, input').forEach((n) => { n.disabled = true; });
  if ('index' in answer) bubble.querySelectorAll('.d-pill')[answer.index]?.classList.add('chosen');
  // the chosen button shows a moment; the app's next step waits in the queue meanwhile
  setTimeout(() => { if (item === it) closeBubble(); }, 260);
}

/** Coo shows the picked card's motion near the pinned bubble: standing still, strolling, or running about. */
function stepTalkMotion() {
  const it = item;
  if (it?.kind !== 'dialog') return;
  holdRoam(20);
  const l = at();
  if (!talk.motion || it.pinX === undefined || !l || l.busy || T < talk.next || l.mode !== 'idle') return;
  const home = it.pinX, R = Math.min(TALK_RANGE, innerWidth * .25);
  if (talk.motion === 'still') {
    if (Math.abs(l.x - home) > 30) body.walk(home, false, 0);
    talk.next = T + 1;
    return;
  }
  const run = talk.motion === 'run';
  if (run && Math.random() < .3 && words.has('hop')) { body.do('hop'); talk.next = T + .5; return; }
  // to the other side of the bubble each time, so every move is plain to see
  const x = l.x < home ? home + R * (.4 + Math.random() * .6) : home - R * (.4 + Math.random() * .6);
  body.walk(clamp(x, 40, innerWidth - 40), run, 0);
  talk.next = T + (run ? .1 : 1.2 + Math.random() * 1.2);
}

/* ---------- typed input: the hover button, or double-click when switched on ---------- */
/**
 * Pictures pasted into the box are fitted as the chat page fits them (console/base/ui/images.ts): only ever
 * shrunk, the long edge to IMAGE_EDGE; one still past IMAGE_BYTES is encoded again as JPEG. The box holds
 * BOX_IMAGES, one row of thumbnails; the chat page takes more.
 */
const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const IMAGE_EDGE = 2048, IMAGE_BYTES = 6 * 1024 * 1024, BOX_IMAGES = 4;

/** One pasted picture as `{ name, mime, base64, bytes, width, height }`; a picture that cannot be used rejects with the note to show. */
async function fitImage(file) {
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error(t('bubble.imageUnreadable')); }
  try {
    const name = file.name || 'image';
    const scale = Math.min(1, IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale)), height = Math.max(1, Math.round(bitmap.height * scale));
    if (scale === 1 && file.size <= IMAGE_BYTES) return { name, mime: file.type, base64: await base64Of(file), bytes: file.size, width, height };
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);
    const encode = (mime, quality) => new Promise((resolve) => canvas.toBlob(resolve, mime, quality));
    // canvas has no GIF encoder
    let mime = file.type === 'image/gif' ? 'image/png' : file.type;
    let blob = await encode(mime);
    if (blob && blob.size > IMAGE_BYTES && mime !== 'image/jpeg') { mime = 'image/jpeg'; blob = await encode(mime, .85); }
    if (!blob) throw new Error(t('bubble.imageUnreadable'));
    if (blob.size > IMAGE_BYTES) throw new Error(t('bubble.imageTooLarge', { mb: IMAGE_BYTES / 1048576 }));
    return { name, mime, base64: await base64Of(blob), bytes: blob.size, width, height };
  } finally {
    bitmap.close();
  }
}
function base64Of(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(t('bubble.imageUnreadable')));
    reader.onload = () => { const url = String(reader.result); resolve(url.slice(url.indexOf(',') + 1)); };
    reader.readAsDataURL(blob);
  });
}

function openInput() {
  closeMenu();
  if (item && item.kind === 'ask' && !item.answered) return;
  if (item) closeBubble();
  const it = item = { kind: 'input', images: [], pending: 0, pasted: 0 };
  const expand = prefs.bot?.buttons?.chat
    ? `<button class="b-expand" type="button" aria-label="${esc(t('bubble.expand'))}" title="${esc(t('bubble.expand'))}">${ICONS.expand}</button>`
    : '';
  openBubble('ask', `${sideColumn(t('bubble.close'), false, true)}<div class="b-imgs" hidden></div><form class="b-own b-type"><textarea rows="1" autocomplete="off" placeholder="${esc(t('bubble.typePlaceholder'))}" aria-label="${esc(t('bubble.typeLabel'))}"></textarea><span class="b-acts"><span class="b-count" hidden></span>${expand}<button type="submit" aria-label="${esc(t('bubble.send'))}" title="${esc(t('bubble.send'))}">${ICONS.send}</button></span></form><span class="b-hint b-limit" role="status" hidden></span><span class="b-hint b-note" hidden></span>`);
  const form = bubble.querySelector('form'), input = form.querySelector('textarea');
  const tray = bubble.querySelector('.b-imgs'), note = bubble.querySelector('.b-note');
  let shown = null, moving = [], wideAnim = null, heightAnim = null;
  // the scrollbar outside the box (pet.css .b-track): its track runs from under the close button to the text's bottom,
  // hidden while the field's height is animating so it never reaches past the bubble's moving edge
  const track = bubble.querySelector('.b-track'), thumb = track.querySelector('.b-thumb');
  const drawBar = () => {
    const over = input.scrollHeight - input.clientHeight;
    track.hidden = !!heightAnim || over <= 1;
    // text cut off at an edge fades out there (pet.css `.b-own textarea.scrolls`)
    input.classList.toggle('scrolls', !track.hidden);
    input.classList.toggle('more-above', !track.hidden && input.scrollTop > 1);
    input.classList.toggle('more-below', !track.hidden && input.scrollTop < over - 1);
    if (track.hidden) return;
    // the rects are scaled while the bubble pops in (pet.css bubble-in): the gap between them is turned back into pixels
    const scale = bubble.getBoundingClientRect().width / bubble.offsetWidth || 1;
    const h = Math.max(24, (input.getBoundingClientRect().bottom - track.getBoundingClientRect().top) / scale);
    const th = Math.max(16, h * input.clientHeight / input.scrollHeight);
    track.style.height = `${h}px`;
    thumb.style.height = `${th}px`;
    thumb.style.top = `${(h - th) * input.scrollTop / over}px`;
  };
  input.addEventListener('scroll', drawBar);
  bubble.addEventListener('animationend', drawBar, { once: true });
  // the wheel over the scrollbar scrolls the text, as over the system's own
  track.addEventListener('wheel', (e) => { e.preventDefault(); input.scrollTop += e.deltaY; }, { passive: false });
  // dragged, the thumb moves the text with it; a press on the track pages toward it. The window keeps the mouse
  // while the thumb is held (barHeld), though the pointer leaves the bubble.
  track.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    if (e.target !== thumb) {
      const r = thumb.getBoundingClientRect();
      input.scrollTop += (e.clientY < r.top ? -1 : 1) * input.clientHeight * .9;
      return;
    }
    const y0 = e.clientY, top0 = input.scrollTop;
    const h = track.clientHeight - thumb.offsetHeight, over = input.scrollHeight - input.clientHeight;
    barHeld = true; track.classList.add('held');
    track.setPointerCapture(e.pointerId);
    const move = (m) => { input.scrollTop = top0 + (m.clientY - y0) * (h > 0 ? over / h : 0); };
    // let go, or the capture lost (the bubble closed under the pointer: closeBubble lets the mouse go as well)
    const end = () => {
      barHeld = false; track.classList.remove('held');
      track.removeEventListener('pointermove', move);
      track.removeEventListener('lostpointercapture', end);
    };
    track.addEventListener('pointermove', move);
    track.addEventListener('lostpointercapture', end);
  });
  // the hint keeps to one row in every language, so the box does not shrink by a row at the first key: the field is
  // as wide as the hint, and the bubble goes past its usual widest when the hint needs it (sizes that change while
  // the box is open fit it again, applyPrefs)
  it.fitHint = () => {
    // measured on one row, as the empty box shows it: past it the row wraps and has no overflow to read
    const tall = form.classList.contains('tall');
    form.classList.remove('tall');
    const probe = document.createElement('span');
    probe.style.cssText = `position:absolute; visibility:hidden; white-space:pre; font:${getComputedStyle(input).font}`;
    probe.textContent = input.placeholder;
    document.body.append(probe);
    // the row keeps clear of the buttons beside it by its right padding (pet.css .b-type)
    form.style.setProperty('--acts-w', `${form.querySelector('.b-acts').offsetWidth}px`);
    input.style.minWidth = `${Math.ceil(probe.getBoundingClientRect().width + parseFloat(getComputedStyle(input).paddingRight)) + 1}px`;
    probe.remove();
    bubble.style.removeProperty('max-width');
    // the row's own overflow: what sticks out of it into the bubble's padding does not widen the bubble's scroll width
    const over = form.scrollWidth - form.clientWidth;
    if (over > 0) bubble.style.maxWidth = `min(${bubble.offsetWidth + over}px, calc(100vw - 20px - ${sideRoom(bubble)}px))`;
    form.classList.toggle('tall', tall);
    drawBar();
  };
  it.fitHint();
  // past the box's cap the text stays and is not sent; the chat page takes up to its own, longer cap
  const boxMax = prefs.bot?.textMax?.box ?? 500, chatMax = prefs.bot?.textMax?.chat ?? 4000;
  const limit = bubble.querySelector('.b-limit'), expandButton = bubble.querySelector('.b-expand');
  const capped = capField(form, input, form.querySelector('.b-count'), boxMax, (over, n) => {
    const movable = !!expandButton && n <= chatMax;
    limit.hidden = !over;
    limit.textContent = !over ? '' : t(movable ? 'bubble.tooLongForBox' : 'bubble.tooLong', { over });
    expandButton?.classList.toggle('nudge', over > 0 && movable);
    if (expandButton) expandButton.disabled = n > chatMax;
  });
  const say = (text) => { note.textContent = text || ''; note.hidden = !text; };
  const draw = () => {
    tray.hidden = !it.images.length;
    tray.replaceChildren(...it.images.map((img) => {
      const cell = document.createElement('span');
      cell.className = 'b-img';
      cell.innerHTML = `<img alt="" src="data:${esc(img.mime)};base64,${img.base64}"><button type="button" aria-label="${esc(t('bubble.removeImage'))}" title="${esc(t('bubble.removeImage'))}">×</button>`;
      cell.querySelector('button').addEventListener('click', () => { it.images.splice(it.images.indexOf(img), 1); say(''); draw(); input.focus(); });
      return cell;
    }));
    drawBar();
  };
  // An edit that changes the rows grows or shrinks the field to its new height, and one that starts or leaves a
  // second row (`tall`) the bubble to its new width as well (pet.css .b-type), over --motion-slow without overshoot;
  // at low motion it is there at once. The text keeps its final width and is cut at the moving edge, and the frame
  // loop runs at full rate meanwhile so the bubble's placement keeps up with its size. The sizes it starts from are
  // taken on `beforeinput`, while the screen still shows them.
  input.addEventListener('beforeinput', () => { shown = { h: form.offsetHeight, w: bubble.offsetWidth, tall: form.classList.contains('tall') }; });
  const unlock = () => { form.style.removeProperty('overflow'); input.style.removeProperty('width'); input.style.removeProperty('flex'); };
  const stopMotion = () => {
    const hadWide = !!wideAnim && wideAnim.playState !== 'finished' && wideAnim.playState !== 'idle';
    for (const a of moving) a.cancel();
    moving = [];
    wideAnim = null;
    heightAnim = null;
    unlock();
    return hadWide;
  };
  const settle = () => {
    moving = [];
    wideAnim = null;
    heightAnim = null;
    unlock();
    drawBar();
  };
  const reflow = (was, hadWide) => {
    if (!was) return;
    const root = document.documentElement, duration = cssMs(root, '--motion-slow', 280);
    const timing = { duration, easing: getComputedStyle(root).getPropertyValue('--motion-return').trim() || 'ease-out' };
    const textWidth = input.offsetWidth;
    const wide = hadWide || was.tall !== form.classList.contains('tall') ? growFrom(bubble, { w: was.w }, timing) : undefined;
    if (wide) { input.style.width = `${textWidth}px`; input.style.flex = 'none'; }
    const tall = growFrom(form, { h: was.h }, timing);
    wideAnim = wide ?? null;
    heightAnim = tall ?? null;
    const batch = [wide, tall].filter(Boolean);
    moving = batch;
    if (!batch.length) return;
    // clipped and not scrollable: a scrollable field would scroll the caret into view, the buttons in its corner with it
    form.style.overflow = 'clip';
    smoothFor(duration + 50);
    Promise.all(batch.map((a) => a.finished)).then(() => { if (moving === batch && item === it) settle(); }, () => {});
  };
  // text past one row takes the field's whole width (pet.css `.b-type.tall`), until it is cleared: going back to one row
  // as soon as it fits beside the buttons would swing the layout to and fro at the edge
  input.addEventListener('input', () => {
    const was = shown;
    shown = null;
    const hadWide = stopMotion();
    if (!input.value) form.classList.remove('tall');
    // more than a row and a half, with the textarea's 4px padding above and below: a second row has begun
    else if (input.scrollHeight > parseFloat(getComputedStyle(input).lineHeight) * 1.5 + 8) form.classList.add('tall');
    reflow(was, hadWide);
    drawBar();
    // the bubble's width followed the text: placed again now, it widens on both sides on this frame, not first to the right
    layout();
  });
  // Enter sends, Shift+Enter starts a new line; Enter that confirms an input method's text does neither
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
  });
  // a paste that carries pictures adds them and leaves the text as it was, as the chat page does
  input.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files ?? [])].filter((f) => IMAGE_MIMES.includes(f.type));
    if (!files.length) return;
    e.preventDefault();
    if (it.images.length + it.pending + files.length > BOX_IMAGES) { say(t('bubble.tooManyImages', { max: BOX_IMAGES })); return; }
    say(prefs.bot?.imagesSeen === false ? t('bubble.imagesUnseen', { bot: prefs.bot.name || 'Coo' }) : '');
    for (const file of files) {
      // the order is the paste's, though a big picture takes longer to fit
      const order = ++it.pasted;
      it.pending++;
      fitImage(file).then((img) => {
        if (item !== it) return;
        it.images.push({ ...img, order });
        it.images.sort((a, b) => a.order - b.order);
        draw();
      }, (err) => {
        if (item === it) say(err.message);
      }).finally(() => { it.pending--; });
    }
  });
  bubble.querySelector('.b-close').addEventListener('click', () => closeBubble());
  // the chat page takes longer text and more images; the draft goes with it
  bubble.querySelector('.b-expand')?.addEventListener('click', () => {
    send({ t: 'expand', text: input.value, images: it.images });
    closeBubble();
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (it.pending || (!v && !it.images.length)) return;
    if (capped()) { shake(form); return; }
    send({ t: 'text', text: v, ...(it.images.length ? { images: it.images.map(({ mime, base64, name }) => ({ mime, base64, name })) } : {}) });
    sfx.select(); body?.cue('cheer');
    closeBubble();
    if (prefs.saidBubbles) addLine('type', v, false, { images: it.images.length });
  });
  host?.focus?.();
  setTimeout(() => input.focus(), 30);
}

/* ---------- listening ---------- */
/** `line` is the episode's bubble in the stack (see below) while it is heard; `text` is settled, `interim` still being heard. */
const listen = { phase: null, line: null, text: '', interim: '' };
function onListen(m) {
  // the quick tap before a talk key is held: Coo perks up, and the hold that follows starts listening
  if (m.phase === 'ready') {
    if (listen.phase) return;
    sfx.tick();
    body?.cue('perk');
    return;
  }
  if (m.phase === 'start') {
    if (!listen.phase) sfx.listenStart();
    listen.phase = 'hearing';
    setBody({ listening: true });
    showHeard();
  } else if (m.phase === 'transcribing') {
    listen.phase = listen.phase || 'hearing';
    showHeard();
  } else if (m.phase === 'partial') {
    listen.text = m.text || '';
    listen.interim = m.interim || '';
    showHeard();
  } else if (m.phase === 'recording-text') {
    // An optional transcript belongs to a recording already delivered. Never reopen a
    // dismissed bubble, touch the current listening episode, or replay its completion.
    if (typeof m.recordingId !== 'string') return;
    const line = lines.find((l) => l.recordingId === m.recordingId && !l.live && l.fadeAt === null);
    if (line && typeof m.text === 'string' && m.text) {
      line.text = m.text;
      drawLine(line);
    }
  } else if (m.phase === 'heard') {
    const line = listen.line ?? addLine('voice', '', true);
    if (typeof m.recordingId === 'string') line.recordingId = m.recordingId;
    endListen();
    settleLine(line, m.text || '');
    if (!prefs.saidBubbles) fadeLine(line);
    sfx.listenEnd();
    body?.cue('heard');
  } else if (m.phase === 'none') {
    if (listen.line) dropLine(listen.line);
    endListen();
  }
}
function endListen() {
  listen.phase = null; listen.line = null; listen.text = ''; listen.interim = '';
  setBody({ listening: false });
}
/**
 * Draws what is being heard into the episode's bubble, the newest of the stack. `interim`, greyed, may still change.
 * The bubble is built once and then only updated, so a click on its cancel button is not lost to a redraw.
 */
function showHeard() {
  listen.line ??= addLine('voice', '', true);
  const el = listen.line.el, { text, interim } = listen;
  // the World drops what this bubble shows and closes it; with the talk key off (always) there is no capture to cancel
  el.querySelector('.b-cancel').hidden = prefs.voice.mode === 'always';
  el.querySelector('.fin').textContent = text;
  // a space only before Latin text that follows Latin text or ASCII punctuation; Chinese sentences run on
  el.querySelector('.interim').textContent = text && interim && /[A-Za-z0-9.,!?;:]$/.test(text) && /^[A-Za-z0-9]/.test(interim) ? ' ' + interim : interim;
  el.querySelector('.b-hint').textContent = t(text || interim ? 'heard.more' : 'heard.listening');
}

/*
 * ---------- what the person said: typed in the box, heard, or sent from the chat page ----------
 * Each line stays above Coo as a bubble of the heard kind (grey, no tail), the newest at the bottom. A line is
 * answered by the first speech or question Coo starts after it settled; until that reply's last line is written out
 * (and, for a line not answered yet, while Coo works or has speech queued) the line and those before it stay, and
 * they fade REPLIED_FADE seconds after that, before the reply's bubble closes, or after it closes if that comes first.
 * A line Coo does not answer fades UNANSWERED_FADE seconds after it was said.
 * With a fixed saidBubbleHoldSec a line fades that many seconds after it settled instead, whatever Coo does.
 * The stack holds at most MAX_LINES bubbles and MAX_ROWS rows of text: past either the oldest fades, answered
 * or not, and the newest always stays. A click fades a settled line at once; one still being heard has its cancel button.
 */
const REPLIED_FADE = .5, UNANSWERED_FADE = 8;
const MAX_LINES = 3, MAX_ROWS = 6;
/** Seconds a line takes to fade out (pet.css `.bubble.said`). */
const LINE_FADE = .4;
/** A settled line's mark, the icon of the way it came: the voice button's microphone, the chat page's arrows; typed in the box, none. */
const MARKS = { voice: ICONS.mic, chat: ICONS.expand };
/**
 * `src`: 'type' | 'voice' | 'chat'; `live` while being heard; `settledAt` on the page clock; `reply`, the item that
 * answers it; `fadeAt` once it fades; `ox`, `oy`, its eased offset from Coo's head; `images` and `cursor`, a chat line's.
 */
const lines = [];

function addLine(src, text, live = false, extra = {}) {
  const el = document.createElement('div');
  el.className = 'bubble heard said pop';
  el.setAttribute('role', 'status');
  document.body.append(el);
  const line = { el, src, text, live, settledAt: live ? null : T, reply: null, fadeAt: null, ox: null, oy: null, images: 0, cursor: null, ...extra };
  el.addEventListener('click', () => { if (!line.live && line.fadeAt === null) { sfx.tick(); fadeLine(line); } });
  if (live) {
    el.innerHTML = '<p class="b-text"><span class="fin"></span><span class="interim"></span><span class="caret" aria-hidden="true"></span></p><div class="b-foot"><span class="b-hint"></span><button class="b-cancel" type="button"></button></div>';
    el.querySelector('.b-cancel').textContent = t('heard.cancel');
    el.querySelector('.b-cancel').addEventListener('click', () => { sfx.tick(); send({ t: 'cancel' }); });
  } else drawLine(line);
  lines.push(line);
  return line;
}
function drawLine(line) {
  const mark = MARKS[line.src] ? `<span class="said-mark" aria-hidden="true">${MARKS[line.src]}</span>` : '';
  const images = line.images ? `<span class="b-hint">${line.text ? '' : mark}${esc(t('said.images', { count: line.images }))}</span>` : '';
  line.el.innerHTML = (line.text || !line.images ? `<p class="b-text">${mark}${esc(line.text)}</p>` : '') + images;
  fitSaid(line.el);
  line.el.title = t('bubble.close');
}
/** A settled line's bubble, as narrow as its text allows (ui.js balancedWidth), measured before `settled` clamps it to six rows. */
function fitSaid(el) {
  el.classList.remove('settled');
  el.style.maxWidth = balancedWidth(el) + 'px';
  el.classList.add('settled');
}
/**
 * The bubbles up fitted again to the sizes and the window they are drawn at now: their widths were measured at the
 * sizes they opened at, and kept, a line would wrap into one more row (or stay wider than it needs) once they change.
 */
function refitBubbles() {
  for (const line of lines) if (!line.live) fitSaid(line.el);
  const b = item?.kind === 'say' ? item.beats[item.i] : null;
  if (b?.text && !bubble.hidden && bubble.classList.contains('say')) {
    const p = bubble.querySelector('.b-text'), typed = [...p.childNodes];
    fitLine(b.text);
    p.replaceChildren(...typed);
  }
}
function settleLine(line, text) {
  line.live = false; line.text = text; line.settledAt = T;
  drawLine(line);
}
function fadeLine(line) {
  if (line.fadeAt !== null) return;
  line.fadeAt = T;
  line.el.classList.add('fading');
}
function dropLine(line) {
  line.el.remove();
  lines.splice(lines.indexOf(line), 1);
}
/** A chat-page message the person took back before delivery: its line goes. */
function withdrawLine(cursor) {
  const line = lines.find((l) => l.cursor === cursor);
  if (line) fadeLine(line);
}
/** Coo starts speaking or asking (`it`): the settled lines not answered yet are answered by it. */
function answerLines(it) {
  for (const line of lines) if (!line.live && !line.reply) line.reply = it;
}
/** Rows of text a line shows: its text (pet.css clamps it at MAX_ROWS), plus the image line. */
function rowsOf(line) {
  const p = line.el.querySelector('.b-text');
  const hint = line.images ? 1 : 0;
  if (!p) return Math.max(1, hint);
  const lh = parseFloat(getComputedStyle(p).lineHeight) || 20;
  return Math.max(1, Math.round(p.getBoundingClientRect().height / lh)) + hint;
}
function stepLines() {
  // Coo is still on it: working, or with speech queued
  const busy = !!status.wanted || queue.some((q) => q.kind === 'say' || q.kind === 'ask');
  let held = -1, answered = -1;
  lines.forEach((line, i) => {
    if (line.live) return;
    const r = line.reply;
    const done = r && Math.min(r.writtenAt ?? Infinity, r.endedAt ?? Infinity);
    if (r ? done === Infinity : busy) held = i;
    else if (r && T >= done + REPLIED_FADE) answered = i;
  });
  const hold = prefs.saidBubbleHoldSec;
  lines.forEach((line, i) => {
    if (line.fadeAt !== null || line.live) return;
    if (hold) { if (T >= line.settledAt + hold) fadeLine(line); }
    else if (i > held && (i <= answered || (!line.reply && T >= line.settledAt + UNANSWERED_FADE))) fadeLine(line);
  });
  const up = lines.filter((l) => l.fadeAt === null);
  let rows = up.reduce((n, l) => n + rowsOf(l), 0);
  while (up.length > 1 && (up.length > MAX_LINES || rows > MAX_ROWS)) {
    const line = up.shift();
    rows -= rowsOf(line);
    fadeLine(line);
  }
  for (const line of [...lines]) if (line.fadeAt !== null && T - line.fadeAt >= LINE_FADE) dropLine(line);
}

/* ---------- activity: the same bubble, with conversation always taking priority ---------- */
const status = { wanted: null, since: 0, shown: null, shownAt: 0, fadeAt: null };
function setStatus(next) {
  setBody({ thinking: next?.kind === 'think', status: next?.kind ?? null });
  const prev = status.wanted;
  if (prev?.kind === next?.kind && prev?.text === next?.text && prev?.detail === next?.detail && prev?.count === next?.count && prev?.endsAt === next?.endsAt) return;
  if (prev?.kind !== next?.kind) status.since = T;
  status.wanted = next;
}
function drawStatus(next, pop) {
  const icon = next.kind;
  if (!bubble.classList.contains('status') || bubble.dataset.icon !== icon) {
    bubble.className = 'bubble status';
    bubble.style.maxWidth = '';
    bubble.dataset.icon = icon;
    bubble.innerHTML = `<span class="status-icon">${ICONS[`status_${icon}`] || ICONS.status_work}</span><span class="status-text"></span>`;
  }
  bubble.dataset.kind = next.kind;
  const { head, left, tail } = statusParts(next);
  // the seconds left change every second; hidden from screen readers, the status is read once
  const seconds = document.createElement('span');
  seconds.setAttribute('aria-hidden', 'true');
  seconds.textContent = left;
  bubble.querySelector('.status-text').replaceChildren(head, seconds, tail);
  bubble.setAttribute('aria-label', next.kind === 'think' ? t('status.thinking') : head + tail);
  bubble.classList.remove('fading');
  bubble.hidden = false;
  if (pop) { bubble.classList.remove('pop'); void bubble.offsetWidth; bubble.classList.add('pop'); }
}
/** The status's words around the seconds left: a countdown shows the whole seconds left to `endsAt`, and nothing once they run out. */
function statusParts(s) {
  const seconds = s.endsAt === undefined ? 0 : Math.ceil((s.endsAt - Date.now()) / 1000);
  return {
    head: s.text + (s.endsAt === undefined && s.detail ? ` · ${s.detail}` : ''),
    left: seconds > 0 ? ` · ${t('status.seconds', { seconds })}` : '',
    tail: s.count > 1 ? t('status.more', { others: s.count - 1 }) : '',
  };
}
const statusLabel = (s) => Object.values(statusParts(s)).join('');
function stepStatus() {
  // Never replace dialogue with activity, including while a queued line waits for the body or for the place over the head.
  if (!prefs.statusBubble || (note.figure && noteFor < NOTE_FIRST) || listen.phase || item || queue.length || headShown()) {
    if (bubble.classList.contains('status')) bubble.hidden = true;
    status.shown = null; status.fadeAt = null;
    return;
  }
  if (status.fadeAt !== null && T - status.fadeAt >= .2) {
    bubble.hidden = true;
    status.shown = null; status.fadeAt = null;
  }
  const next = status.wanted, shown = status.shown;
  if (next?.kind === 'think' && T - status.since < .6) return;
  if (shown && next && shown.kind === next.kind && shown.text === next.text) {
    if (shown !== next || status.fadeAt !== null || (next.endsAt !== undefined && bubble.querySelector('.status-text')?.textContent !== statusLabel(next))) drawStatus(next, false);
    status.shown = next; status.fadeAt = null;
  } else if (!shown || T - status.shownAt >= 1.2) {
    if (next) {
      drawStatus(next, shown?.kind !== next.kind);
      status.shown = next; status.shownAt = T; status.fadeAt = null;
    } else if (shown && status.fadeAt === null) {
      status.fadeAt = T;
      bubble.classList.add('fading');
    }
  }
}

/* ---------- the note about a figure (load-note.js): over the head while nothing is said there ---------- */
/** How long the note comes before the activity bubble, in seconds shown; then it gives way to it, and goes for good when clicks pass through the pet and none can close it. */
const NOTE_FIRST = 10;
let noteFor = 0;
function stepNote(dt) {
  if (!note.figure) return;
  noteEl.hidden = !!(listen.phase || item || queue.length || headShown()) || !bubble.hidden;
  if (!noteEl.hidden) noteFor += dt;
  if (noteFor >= NOTE_FIRST && clicksPass()) note.clear();
}

/* ---------- microphone: open while `prefs.mic`, which the World turns on and off with a held talk key in hold mode ---------- */
const { start: startMic, stop: stopMic } = createMic({ prefs, send, sendAudio: (data) => { if (ws && ws.readyState === 1) ws.send(data); } });

/* ---------- actions: the menu's lower zone and the hover buttons draw from one list ---------- */
const ROAM_ORDER = ['off', 'calm', 'free'];
const roamName = (id) => (ROAM_ORDER.includes(id) ? t(`roam.${id}`) : '');
/** The voice button's badge: `auto` when listening all the time, else the talk key (`Alt×2`). */
const micBadge = () => (prefs.voice.mode === 'always' ? 'auto' : prefs.voice.key || 'key');
/** Most hover buttons shown beside the pet. */
const MAX_HOVER = 6;

/**
 * Every button the menu and the hover buttons can show, in the menu's order. `icon`, `state` and
 * `on` read the current prefs: `state` is the line that says what the button does and where it
 * stands, `on` lights a switch that is on (undefined for plain actions). `keep` leaves the menu
 * open after a click, so a switch shows its new state there.
 */
const ACTIONS = {
  chat: {
    icon: () => ICONS.chat,
    state: () => t(prefs.doubleClickChat ? 'action.chatDoubleClick' : 'action.chat'),
    run: () => openInput(),
  },
  voice: {
    keep: true,
    icon: () => (prefs.voice.enabled ? ICONS.mic : ICONS.micOff),
    badge: () => (prefs.voice.enabled ? micBadge() : ''),
    on: () => prefs.voice.enabled,
    // on, but the recognizer is not ready yet
    waiting: () => prefs.voice.enabled && !prefs.voice.ready,
    state: () => (!prefs.voice.enabled ? t('action.voiceOff')
      : !prefs.voice.ready ? t('action.voiceNotReady', { detail: prefs.voice.detail || t('action.voiceNoService') })
      : t('action.voiceOn', { mode: t(prefs.voice.mode === 'always' ? 'action.voiceAlways' : 'action.voiceKey'), hint: prefs.voice.hint || '' })),
    run: () => toggleVoice(),
  },
  roam: {
    keep: true,
    icon: () => ICONS[`roam_${prefs.roam}`] ?? ICONS.roam_calm,
    state: () => {
      const next = ROAM_ORDER[(ROAM_ORDER.indexOf(prefs.roam) + 1) % ROAM_ORDER.length];
      return t('action.roam', { name: roamName(prefs.roam), next: roamName(next) });
    },
    run: () => cycleRoam(),
  },
  // no `on`: both night and day draw a solid ring
  theme: {
    keep: true,
    icon: () => (prefs.theme === 'dark' ? ICONS.moon : ICONS.sun),
    state: () => t(prefs.theme === 'dark' ? 'action.themeDark' : 'action.themeLight'),
    run: () => toggleTheme(),
  },
  sound: {
    keep: true,
    icon: () => (prefs.sound ? ICONS.sound : ICONS.soundOff),
    on: () => prefs.sound,
    state: () => t(prefs.sound ? 'action.soundOn' : 'action.soundOff'),
    run: () => send({ t: 'prefs', sound: !prefs.sound }),
  },
  hide: {
    icon: () => ICONS.eyeOff, available: () => !!host?.hide,
    state: () => t('action.hide'),
    // the hint leaves out the note in brackets on bringing it back from the tray
    tip: () => tipWithoutNote(t('action.hide')),
    run: () => host.hide(),
  },
  // the tray's click-through as a switch: one click turns it on; while it is on, clicks reach this button only
  // with the click-through pause key held. The World tells the tray.
  through: {
    available: () => !!host?.clickThrough,
    keep: true,
    icon: () => ICONS.through,
    on: () => prefs.clickThrough,
    state: () => t(prefs.clickThrough ? 'action.throughOn' : 'action.throughOff'),
    tip: () => tipWithoutNote(ACTIONS.through.state()),
    run: () => send({ t: 'prefs', clickThrough: !prefs.clickThrough }),
  },
  size: {
    // hovering it shows the size slider for a moment (stepSlider); a click, or a tap where nothing hovers, pins it (pinSlider);
    // only on the desktop: a tab draws the body at one size
    available: () => !!host,
    keep: true,
    icon: () => ICONS.resize,
    // lit while pinned; no switch state otherwise, so it is not drawn as a switch turned off
    on: () => pinned === 'size' || undefined,
    state: () => t('action.size', { pct: Math.round(prefs.scale * 100) }),
    run: () => pinSlider(pinned === 'size' ? null : 'size'),
  },
  // the transparency slider, opened and pinned as the size slider is; it sets the transparency on screen (fadeKey);
  // only on the desktop, where the body fades
  fade: {
    available: () => !!host,
    keep: true,
    icon: () => ICONS.fade,
    on: () => pinned === 'fade' || undefined,
    state: () => t(fullscreenFaded ? 'action.fadeFullscreen' : 'action.fade', { pct: prefs[fadeKey()] }),
    run: () => pinSlider(pinned === 'fade' ? null : 'fade'),
  },
  dress: {
    icon: () => ICONS.shirt,
    state: () => t('action.dress'),
    // an embedding app that lends dressing shows its own dress page; otherwise the pet's dress window
    run: () => {
      if (prefs.bot?.buttons?.dress) send({ t: 'control', action: 'dress' });
      else if (host?.openDress) host.openDress();
      else window.open('/dress', '_blank');
    },
  },
  // a switch once the person confirmed the risks (on the 「习惯」 page, turning it on or adding this button); before that,
  // off, a click opens the settings window's switch, which shows the risks first
  cua: {
    available: () => prefs.cua.on || prefs.cua.confirmed || prefs.cua.canOpen,
    get keep() { return prefs.cua.on || prefs.cua.confirmed; },
    icon: () => (prefs.cua.on ? ICONS.computer : ICONS.computerOff),
    on: () => prefs.cua.on,
    state: () => t(prefs.cua.on ? 'action.cuaOn' : prefs.cua.confirmed ? 'action.cuaOff' : 'action.cuaOffAsk'),
    run: () => {
      if (!prefs.cua.on && !prefs.cua.confirmed) { send({ t: 'control', action: 'cua' }); return; }
      // shown at once; the World's next prefs confirm it
      const on = !prefs.cua.on;
      prefs.cua = { ...prefs.cua, on };
      send({ t: 'prefs', cua: on });
    },
  },
  worlds: {
    // only where the embedding app has a World list to show
    available: () => !!prefs.bot?.buttons?.worlds,
    icon: () => ICONS.boxes,
    state: () => t('action.worlds'),
    run: () => send({ t: 'control', action: 'worlds' }),
  },
};
const available = (id) => ACTIONS[id] && (ACTIONS[id].available?.() ?? true);

/** The markup each button's icon was last drawn with (drawAction). */
const drawnIcons = new WeakMap();
/**
 * One action as a button, as a hover button and in the menu alike: its icon, the badge, whether a switch is on, and whether
 * it waits for something not ready. The icon is replaced only when it changes: a press whose icon was swapped before the
 * release gets no click, and the size and transparency buttons are redrawn as their slider opens, which may be mid-press.
 */
function drawAction(b, id) {
  const a = ACTIONS[id], on = a.on?.();
  const badge = a.badge?.() ?? '';
  const ic = b.querySelector('.ic'), html = a.icon() + (badge ? `<b class="badge">${badge}</b>` : '');
  if (drawnIcons.get(ic) !== html) { ic.innerHTML = html; drawnIcons.set(ic, html); }
  b.classList.toggle('on', on === true);
  b.classList.toggle('off', on === false);
  b.classList.toggle('waiting', !!a.waiting?.());
  b.setAttribute('aria-label', a.state());
  b.dataset.tip = a.tip?.() ?? tipOf(a.state());
  if (on !== undefined) b.setAttribute('aria-pressed', String(on));
  else b.removeAttribute('aria-pressed');
}

function cycleRoam() {
  const roam = ROAM_ORDER[(ROAM_ORDER.indexOf(prefs.roam) + 1) % ROAM_ORDER.length];
  applyPrefs({ roam });
  send({ t: 'prefs', roam });
}

function toggleTheme() {
  const theme = prefs.theme === 'dark' ? 'light' : 'dark';
  applyPrefs({ theme });
  send({ t: 'prefs', theme });
}

function toggleVoice() {
  const on = !prefs.voice.enabled;
  // shown at once; the World's next prefs confirm it
  prefs.voice = { ...prefs.voice, enabled: on };
  refreshButtons();
  send({ t: 'prefs', mic: on });
}

/* ---------- menu: the run controls as round buttons on Coo's left, the hover buttons in columns on its right ---------- */
/** Most action buttons in one column, of the menu as of the hover buttons. */
const MENU_ROWS = 3;
/** The actions the menu shows: the hover buttons chosen in settings, the same ones the pointer brings up; none when none are. */
function menuActions() {
  return prefs.hoverButtons.filter(available).slice(0, MAX_HOVER);
}

function openMenu() {
  const ids = menuActions();
  // nothing to show: no hover buttons picked, and no run controls lent
  if (!ids.length && !prefs.bot?.controls) return;
  pinSlider(null);
  // the hover buttons showing become the menu's: each slides from where it stood to its tile, and only the rest pop out
  const was = new Map();
  if (!tools.hidden && !leaving(tools)) for (const b of tools.children) was.set(b.dataset.action, laidAt(b));
  toolsShow.hideNow();
  endHold();
  menu.innerHTML = '';
  const rail = Object.assign(document.createElement('div'), { className: 'm-rail' });
  const grid = Object.assign(document.createElement('div'), { className: 'm-grid' });
  grid.style.gridTemplateRows = `repeat(${Math.min(MENU_ROWS, Math.max(1, ids.length))}, auto)`;
  for (const id of ids) {
    const a = ACTIONS[id];
    const b = document.createElement('button');
    b.type = 'button'; b.setAttribute('role', 'menuitem');
    b.className = 'tool m-tile';
    b.dataset.action = id;
    b.innerHTML = '<span class="ic"></span>';
    drawAction(b, id);
    b.addEventListener('click', (e) => {
      if (repeatClick(e)) return;
      sfx.tick();
      // as the button was clicked: running it may change whether it keeps the menu open (computer use)
      const keep = a.keep;
      if (!keep) closeMenu();
      a.run();
      if (keep) drawAction(b, id);
    });
    grid.appendChild(b);
  }
  grid.hidden = !ids.length;
  menu.append(rail, grid);
  renderMenuRail();
  stagger(grid);
  // the buttons grow out of the body one after another; a rail redrawn later (settings, the quit question) does not replay it
  menuShow.show();
  // focused, so a click anywhere else blurs the window and folds the menu
  host?.focus?.();
  const l = at();
  if (l) placeMenu(l);
  for (const b of menu.querySelectorAll('.m-tile')) {
    const r = was.get(b.dataset.action);
    if (!r) continue;
    const n = laidAt(b);
    b.classList.add('from-tool');
    b.style.setProperty('--fx', r.x - n.x + 'px');
    b.style.setProperty('--fy', r.y - n.y + 'px');
  }
}
/** Where a button is laid out, in page pixels, leaving out the transforms and scale an animation or hover puts on it. */
function laidAt(b) {
  const p = b.offsetParent;
  return { x: (p?.offsetLeft ?? 0) + b.offsetLeft, y: (p?.offsetTop ?? 0) + b.offsetTop };
}

/** Where the controls around the body are held (ui.js `holdControls`); null while none of them is shown. */
let controlSpot = null;
/** A body being drawn at a new size is moving: the controls go with it, and are taken anew once the size settles. */
const spotOf = (l) => (controlSpot = holdControls(controlSpot, drawnScale.moving ? { ...l, moving: true } : l, body));

/** The run controls on the body's left and the actions on its right; the two swap when the right runs off the screen. */
function placeMenu(l) {
  const rail = menu.querySelector('.m-rail'), grid = menu.querySelector('.m-grid');
  if (!rail || !grid) return;
  const c = spotOf(l), { left, right } = c;
  const onRight = layBeside(grid, left, right, innerWidth);
  // whole pixels: the menu rides up and down with the body, and text at a fraction of a pixel snaps on its own, apart from its frame
  const y = (el) => { el.style.top = Math.round(clamp(c.y - el.offsetHeight / 2, 8, uiBottom() - el.offsetHeight - 8)) + 'px'; };
  y(grid);
  // the run controls hold their edge next to the body, so the quit question grows away from it
  // a long quit question (Japanese, Russian) that would run off the left edge stays on the screen
  if (onRight) { rail.style.left = 'auto'; rail.style.right = f(Math.min(innerWidth - rail.offsetWidth - 8, Math.max(8, innerWidth - left))) + 'px'; }
  else { rail.style.right = 'auto'; rail.style.left = f(Math.min(innerWidth - rail.offsetWidth - 8, right)) + 'px'; }
  // the buttons line up on the edge next to the body
  rail.style.alignItems = onRight ? 'flex-end' : 'flex-start';
  y(rail);
  // the run controls grow out of the body and fold back into it, as the grid does
  rail.style.setProperty('--dx', onRight ? '16px' : '-16px');
}

/**
 * The run controls the embedding app lends, as in the console's rail foot: settings, pause/resume,
 * and the power button at the bottom, which asks first.
 */
function renderMenuRail(confirmQuit = false) {
  const rail = menu.querySelector('.m-rail'), bot = prefs.bot || {};
  if (!rail) return;
  // the power button grows into the quit question and the question shrinks back into it
  const last = rail.lastElementChild;
  const was = last && !menu.hidden && rail.classList.contains('confirm') !== confirmQuit
    ? { w: last.offsetWidth, h: last.offsetHeight } : null;
  fillMenuRail(rail, bot, confirmQuit);
  if (was && rail.lastElementChild) growFrom(rail.lastElementChild, was, { duration: cssMs(document.documentElement, '--motion-base', 200), easing: 'ease' });
}

function fillMenuRail(rail, bot, confirmQuit) {
  rail.classList.toggle('confirm', confirmQuit);
  rail.innerHTML = '';
  rail.hidden = !bot.controls;
  const act = (iconHtml, label, fn, cls = 'tool', into = rail) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = cls; b.setAttribute('aria-label', label);
    // the rail's round buttons have only an icon; the quit question's buttons say what they do
    if (into === rail) b.dataset.tip = label;
    b.innerHTML = iconHtml;
    b.addEventListener('click', (e) => { e.stopPropagation(); sfx.tick(); fn(); });
    into.appendChild(b);
  };
  if (!bot.controls) return;
  // only the controls the embedding app lent; a server without `buttons` lends all three
  const has = bot.buttons ?? { pause: true, settings: true, quit: true };
  if (has.settings) act(ICONS.settings, t('menu.settings'), () => { closeMenu(); send({ t: 'control', action: 'settings' }); });
  if (has.pause) act(bot.paused ? ICONS.play : ICONS.pause, t(bot.paused ? 'menu.resume' : 'menu.pause'), () => send({ t: 'control', action: bot.paused ? 'resume' : 'pause' }), `tool run${bot.paused ? ' paused' : ''}`);
  if (!has.quit) return;
  if (!confirmQuit) { act(ICONS.power, bot.quitLabel, () => renderMenuRail(true), 'tool power'); return; }
  const ask = Object.assign(document.createElement('div'), { className: 'm-quit' });
  ask.appendChild(Object.assign(document.createElement('span'), { className: 'm-ask', textContent: bot.quitPrompt || '' }));
  act(ICONS.power, bot.quitLabel, () => { closeMenu(); send({ t: 'control', action: 'quit' }); }, 'q-act danger', ask);
  act(`<span>${esc(t('menu.cancel'))}</span>`, t('menu.cancel'), () => renderMenuRail(), 'q-act text', ask);
  rail.appendChild(ask);
  stagger(rail);
}
function closeMenu() {
  if (menu.hidden || leaving(menu)) return;
  menuShow.hide(POP_OUT_MS());
  // the hover buttons stay away until the pointer has left the body and them, and comes back
  toolsMuted = true;
  toolsUntil = 0;
}

/**
 * The second click of a double click on an action button, which does nothing: a quick second press would undo the
 * first at once (unpinning the slider just pinned, switching a sound back), as a hand that clicks twice by habit does.
 */
const repeatClick = (e) => e.detail > 1;

/** Redraws whatever shows an action: the open menu's tiles and the hover buttons. */
function refreshButtons() {
  for (const b of menu.querySelectorAll('.m-tile')) drawAction(b, b.dataset.action);
  renderTools();
}

/* ---------- hover buttons: the actions chosen in settings (chat and voice by default), beside the pet ---------- */
/** Seconds the buttons stay after the pointer leaves both the pet and them. */
const TOOLS_LINGER = .8;
/** Milliseconds the voice button is held before what was heard goes out. */
const HOLD_TO_SEND = 500;
let toolsUntil = 0;
/** Set when the menu closes or the body is pressed; cleared once the pointer is off the body, its surroundings and the hover buttons. */
let toolsMuted = false;
let toolIds = '';

function renderTools() {
  const ids = prefs.hoverButtons.filter(available).slice(0, MAX_HOVER);
  if (ids.join(',') !== toolIds) {
    toolIds = ids.join(',');
    endHold();
    tools.innerHTML = '';
    // up to three in a column, then a second column
    tools.style.gridTemplateRows = `repeat(${Math.min(MENU_ROWS, Math.max(1, ids.length))}, auto)`;
    for (const id of ids) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'tool'; b.dataset.action = id;
      b.innerHTML = '<span class="ic"></span>';
      if (id === 'voice') wireVoiceTool(b);
      else b.addEventListener('click', (e) => { if (repeatClick(e)) return; sfx.tick(); if (!ACTIONS[id].keep) toolsUntil = 0; ACTIONS[id].run(); refreshButtons(); });
      tools.appendChild(b);
    }
    stagger(tools);
  }
  for (const b of tools.children) drawAction(b, b.dataset.action);
}

/** A press shorter than HOLD_TO_SEND switches voice input; a longer one sends what was heard so far. */
const hold = { timer: 0, sent: false, el: null };
function endHold() {
  clearTimeout(hold.timer);
  hold.timer = 0;
  hold.el?.classList.remove('holding');
}
function wireVoiceTool(b) {
  b.style.setProperty('--hold', HOLD_TO_SEND + 'ms');
  b.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    hold.sent = false; hold.el = b;
    if (!prefs.voice.enabled || !prefs.voice.ready) return;
    b.classList.add('holding');
    hold.timer = setTimeout(() => {
      endHold();
      hold.sent = true;
      send({ t: 'commit' });
      sfx.select();
      b.classList.remove('sent'); void b.offsetWidth; b.classList.add('sent');
    }, HOLD_TO_SEND);
  });
  b.addEventListener('pointerup', (e) => {
    if (e.button !== 0) return;
    const sent = hold.sent;
    endHold();
    hold.sent = false;
    if (!sent) { toggleVoice(); sfx.tick(); }
  });
  b.addEventListener('pointerleave', () => { endHold(); hold.sent = true; });
  b.addEventListener('pointercancel', () => { endHold(); hold.sent = true; });
  // the pointer handlers act on mouse and touch; a click with no pointer is the keyboard
  b.addEventListener('click', (e) => { if (e.detail === 0) { toggleVoice(); sfx.tick(); } });
}

/** Where the cursor is, in page pixels, or null when it is off the page. */
const cursor = { at: null };
/** Pixels around the hover buttons that count as on them, as the gaps between them do. */
const TOOLS_MARGIN = 6;
/**
 * Pixels around the body's box where the cursor is still around the pet for the hover buttons: as far out as the
 * buttons sit and the margin that counts as on them, so the strip between a body and its buttons is covered while
 * the box narrows beside buttons held in place.
 */
const TOOLS_AROUND = CONTROL_GAP + TOOLS_MARGIN;
function overTools(p) {
  if (tools.hidden || leaving(tools)) return false;
  const r = tools.getBoundingClientRect(), m = TOOLS_MARGIN;
  return p.x >= r.left - m && p.x <= r.right + m && p.y >= r.top - m && p.y <= r.bottom + m;
}
/** Pops the hover buttons out of the body one after another, as the menu does, and folds them back into it before they go. */
function showTools(on) {
  if (on) {
    // back over them while they fold: they stay, without popping out again
    toolsShow.stay();
    if (!tools.hidden) return;
    toolsShow.show();
    const l = at();
    if (l) placeTools(l);
    return;
  }
  if (tools.hidden || leaving(tools)) return;
  endHold();
  toolsShow.hide(POP_OUT_MS());
}

/* ---------- popping in and out: the menu, the hover buttons and the look wheel ---------- */
/** Milliseconds the menu's buttons and the hover buttons take to fold back into the body (pet.css `--pop-out`; the other leaving animations read `--wheel-out`, `--slider-out` and `--return-time`). */
const POP_OUT_MS = () => cssMs(document.documentElement, '--pop-out', 160);
/** Longer than the last of the staggered `m-in`s, after which `entering` comes off. */
const POP_IN_MS = 600;
// the page runs without a window in the tests, where motion counts as full
const lowMotion = () => motionLevel(globalThis.window) === 'low';
if (globalThis.window?.document) watchMotion(globalThis.window);
/** The tails' line follows the width the border is drawn at, which changes with the display's scale (ui.js tailLine). */
function watchTailLine() {
  document.documentElement.style.setProperty('--tail-line', tailLine(devicePixelRatio || 1) + 'px');
  globalThis.matchMedia?.(`(resolution: ${devicePixelRatio || 1}dppx)`).addEventListener('change', watchTailLine, { once: true });
}
watchTailLine();
const leaving = (el) => el.classList.contains('leaving');
/** Numbers an element's buttons (`--i`), so they pop out one after another. */
function stagger(el) { [...el.children].forEach((b, i) => b.style.setProperty('--i', String(i))); }
/** Each pops in with its `entering` animation and out with `leaving`, taking no clicks meanwhile (show-hide.js). */
const menuShow = showHide(menu, { enterMs: () => POP_IN_MS });
const toolsShow = showHide(tools, { enterMs: () => POP_IN_MS });
/**
 * What opens over the head, one at a time: the look wheel and each slider, every one its own element with its own
 * animations. `close` plays its leaving animation.
 */
const HEAD = [];
/** `el` takes the place over the head: every other one there leaves with its animation as `el` enters with its own. */
function claimHead(el) { for (const o of HEAD) if (o.el !== el && !o.el.hidden && !leaving(o.el)) o.close(); }
/** Something other than `el` is in the place over the head, not leaving it. */
const headTaken = (el) => HEAD.some((o) => o.el !== el && !o.el.hidden && !leaving(o.el));
function stepTools() {
  // shown once the cursor is on the pet, and kept while it is anywhere around it (the gaps between a body's
  // parts included) or on the buttons, and a moment after it leaves; decided from where the cursor is now,
  // not from the last move event, which may be stale
  const p = cursor.at;
  const l = at();
  const on = sliding() || (!!p && (body?.hit(p) || overTools(p) || overWheel(p) || overSlider(p)));
  const around = on || (!!p && !!l && inRect(p, { left: l.box.x, right: l.box.x + l.box.w, top: l.box.y, bottom: l.box.y + l.box.h }, TOOLS_AROUND));
  if (!around) toolsMuted = false;
  if (!toolsMuted && (on || (around && T < toolsUntil))) toolsUntil = T + TOOLS_LINGER;
  const confirming = item?.kind === 'ask' && item.confirm && !item.answered;
  showTools(!clicksPass() && T < toolsUntil && l && !l.pressing && !l.busy && menu.hidden && !confirming && toolIds !== '');
  tools.querySelector('[data-action="voice"]')?.classList.toggle('live', listen.phase === 'hearing');
}

/* ---------- look wheel: hovering a dress button shows the looks in a row over the body, the one worn in the middle ---------- */
/** Seconds the wheel stays after the pointer leaves it and every dress button. */
const WHEEL_LINGER = .25;
/** Milliseconds the looks take to fold back into the middle (`.wheel.leaving` in pet.css). */
const WHEEL_OUT_MS = () => cssMs(document.documentElement, '--wheel-out', 140);
/** Pixels between two looks in the row, and how many show on each side of the middle one. */
const WHEEL_STEP = 54, WHEEL_SIDE = 3;
/** Opacity of a look by its distance from the middle. */
const WHEEL_FADE = [1, .55, .3, .12];
/** Milliseconds the row rests on a look before Coo puts it on. */
const WHEEL_APPLY_MS = 300;
/** Wheel delta that turns the row one look (a mouse notch is about 100; a touchpad sends many small ones). */
const WHEEL_NOTCH = 40;
/** `empty`: the last read found no looks to show; set until the pointer has left the dress buttons, so a hover reads them once. */
const wheelState = { items: [], at: 0, until: 0, timer: 0, acc: 0, opening: false, empty: false };
const wheelShow = showHide(wheel);

/**
 * The look worn, with its size, when the row last opened on one that is not a favourite. It leads the row until a look
 * outside the favourites is worn again, so the row can always turn back to it: also after the row closed because a
 * favourite of another size moved the dress button from under the pointer.
 */
let stash = null;

/**
 * The favourite looks to switch between (looks.js), leaving out those whose pack was uninstalled; none, none shown.
 * `stash` leads the row (dashed) while it is not among them.
 */
async function wheelItems() {
  const [saved, figures] = await Promise.all([fetchLooks(), fetch('/api/figures').then((r) => r.json()).catch(() => null)]);
  const list = Array.isArray(figures) ? figures : [], dark = prefs.theme === 'dark';
  const items = (saved ?? []).filter((l) => lookAvailable(l.skin, list))
    .map((l) => ({ skin: l.skin, scale: l.scale, on: wearing(l), html: lookPicture(l.skin, list, dark, l.scale) }));
  if (!items.length) return [];
  if (!items.some((i) => i.on)) stash = { skin, scale: prefs.scale };
  else if (stash && items.some((i) => sameLook(i.skin, stash.skin) && (i.scale ?? stash.scale) === stash.scale)) stash = null;
  // a pack uninstalled since: the look can no longer be put on
  if (stash && !lookAvailable(stash.skin, list)) stash = null;
  if (stash) items.unshift({ ...stash, on: wearing(stash), worn: true, html: lookPicture(stash.skin, list, dark, stash.scale) });
  return items;
}

/** Whether the pet wears `look` now: its skin, at its size when it keeps one. */
const wearing = (look) => sameLook(look.skin, skin) && (typeof look.scale !== 'number' || look.scale === prefs.scale);

async function openWheel() {
  // back over a dress button while the row folds away: it fans out again
  if (leaving(wheel)) { wheelShow.stay(); drawWheel(); return; }
  if (!wheel.hidden || wheelState.opening) return;
  // a slider being dragged keeps its place over the head: the row opens once it is let go
  if (sliding()) return;
  pinSlider(null);
  claimHead(wheel);
  wheelState.opening = true;
  const items = await wheelItems().catch(() => []);
  wheelState.opening = false;
  // something else took the place over the head while the favourites were read: one at a time
  if (headTaken(wheel)) return;
  if (!items.length) { wheelState.empty = true; return; }
  wheelState.items = items;
  wheelState.at = Math.max(0, items.findIndex((i) => i.on));
  wheelState.acc = 0;
  wheel.innerHTML = '';
  items.forEach((item, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = item.worn ? 'w-item worn' : 'w-item';
    b.innerHTML = item.html;
    // a press puts the look on at once, the one in the middle too (it may be the only one saved)
    b.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      spinTo(i, true);
    });
    wheel.appendChild(b);
  });
  wheel.style.width = (2 * WHEEL_SIDE + 1) * WHEEL_STEP + 'px';
  wheel.hidden = false;
  // the looks fan out from the middle one: drawn folded first, then let go to their places
  foldWheel();
  void wheel.offsetWidth;
  drawWheel();
  const l = at();
  if (l) placeWheel(l);
}

function closeWheel() {
  clearTimeout(wheelState.timer);
  wheelState.timer = 0;
  if (wheel.hidden || leaving(wheel)) return;
  // the looks fold back into the middle, then the row goes
  foldWheel();
  wheelShow.hide(WHEEL_OUT_MS());
}

HEAD.push({ el: wheel, close: closeWheel });

/** Every look gathered small and faint in the middle of the row: where it fans out from and folds back into. */
function foldWheel() {
  for (const b of wheel.children) {
    b.style.transform = 'translate(-50%, -50%) scale(.3)';
    b.style.opacity = '0';
    b.style.pointerEvents = 'none';
  }
}

function drawWheel() {
  [...wheel.children].forEach((b, i) => {
    const d = i - wheelState.at, n = Math.abs(d);
    b.style.transform = `translate(-50%, -50%) translateX(${d * WHEEL_STEP}px) scale(${Math.max(.6, 1 - .14 * n)})`;
    b.style.opacity = String(WHEEL_FADE[n] ?? 0);
    b.style.zIndex = String(10 - n);
    b.style.pointerEvents = n > WHEEL_SIDE ? 'none' : '';
    b.classList.toggle('on', d === 0);
  });
}

/** Puts on the look in the middle of the row, unless Coo wears it already. */
function wearWheel() {
  clearTimeout(wheelState.timer);
  wheelState.timer = 0;
  const item = wheelState.items[wheelState.at];
  if (!item || wearing(item)) return;
  // whole: the World lays what it is sent over the skin worn, and a look saved by an older version lacks fields
  const skin = normalizeSkin(item.skin), look = typeof item.scale === 'number' ? { skin, scale: item.scale } : { skin };
  void fetch('/api/skin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(look) }).catch(() => {});
}

/** Turns the row to look `i`; Coo puts it on at once (`now`, a click), or once the row rests there (the mouse wheel). */
function spinTo(i, now = false) {
  const n = clamp(i, 0, wheelState.items.length - 1);
  if (n === wheelState.at && !now) return;
  if (n !== wheelState.at) { wheelState.at = n; drawWheel(); }
  sfx.tick();
  clearTimeout(wheelState.timer);
  if (now) { wearWheel(); return; }
  wheelState.timer = setTimeout(wearWheel, WHEEL_APPLY_MS);
}

/** Centred over the body, just above its head. */
function placeWheel(l) {
  const c = spotOf(l), w = wheel.offsetWidth, h = wheel.offsetHeight;
  wheel.style.left = f(clamp(c.head.x - w / 2, 8, innerWidth - w - 8)) + 'px';
  wheel.style.top = f(clamp(c.top - h - 22, 8, uiBottom() - h - 8)) + 'px';
}

const inRect = (p, r, m = 0) => p.x >= r.left - m && p.x <= r.right + m && p.y >= r.top - m && p.y <= r.bottom + m;
function overWheel(p) { return !wheel.hidden && !leaving(wheel) && inRect(p, wheel.getBoundingClientRect(), 6); }
/** A button for action `id` on screen, in the menu or among the hover buttons, is under the pointer; not one folding away after a click. */
function overAction(p, id) {
  for (const b of document.querySelectorAll(`.menu:not(.leaving) [data-action="${id}"], .tools:not(.leaving) [data-action="${id}"]`)) {
    if (b.offsetParent && inRect(p, b.getBoundingClientRect(), 4)) return true;
  }
  return false;
}
/**
 * Whether a control a hover opened over the head (`el`, the look wheel or a slider, or none yet) waits on: the pointer is still
 * among the pet's controls, that is on the hover buttons, on the menu, or in the column the body's box and `el` span
 * together, `el` itself included. Its short linger counts only once the pointer has left them all, so going from one
 * button to another, or across a large body to the control over its head, does not close it.
 */
function amongControls(p, el) {
  if (!p) return false;
  if (overTools(p) || overMenu(p)) return true;
  const l = at();
  if (!l || !el || el.hidden || leaving(el)) return false;
  const r = el.getBoundingClientRect(), b = l.box;
  return inRect(p, { left: Math.min(r.left, b.x), right: Math.max(r.right, b.x + b.w), top: Math.min(r.top, b.y), bottom: Math.max(r.bottom, b.y + b.h) }, 6);
}

function stepWheel() {
  const p = cursor.at;
  const dress = !!p && overAction(p, 'dress');
  if (!dress) wheelState.empty = false;
  // a bubble over the pet (the typing box, a reply, a question) takes the wheel's place until it closes
  if (!bubble.hidden && !bubble.classList.contains('status')) { if (!wheel.hidden) closeWheel(); return; }
  if (amongControls(p, wheel)) wheelState.until = T + WHEEL_LINGER;
  // a pinned slider keeps the place over the head while the pointer crosses the dress button
  if (dress && wheel.hidden && !wheelState.empty && !clicksPass() && !pinned) void openWheel();
  if (!wheel.hidden && T > wheelState.until) closeWheel();
}
// the mouse wheel turns the row while it shows, over the row or over a dress button
document.addEventListener('wheel', (e) => {
  if (wheel.hidden || !e.target.closest?.('.wheel, [data-action="dress"]')) return;
  e.preventDefault();
  wheelState.acc += Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
  if (Math.abs(wheelState.acc) < WHEEL_NOTCH) return;
  spinTo(wheelState.at + Math.sign(wheelState.acc));
  wheelState.acc = 0;
  wheelState.until = T + WHEEL_LINGER;
}, { passive: false });

/* ---------- sliders over the head: hovering a size or transparency button shows its slider over the body, which follows it at once ---------- */
/** Seconds the slider stays after the pointer leaves it and every button of its kind. */
const SLIDER_LINGER = .35;
/** Milliseconds the slider takes to fold away (`.head-slider.leaving` in pet.css). */
const SLIDER_OUT_MS = () => cssMs(document.documentElement, '--slider-out', 140);
/** Milliseconds between the values sent to the World while the slider moves. */
const SLIDER_SEND_MS = 120;
/** The transparency range in percent (src/config.ts FADE_MAX, FADE_STEP). */
const FADE = { min: 0, soft: 95, max: 95, step: 5 };
/**
 * The slider a click on its button pinned, `size` or `fade`, or null. It stays until that button is clicked again, the
 * other slider's button is clicked, the pointer goes down anywhere else, the window loses focus (a click in another
 * program), Escape, or the menu or a bubble the person opened takes the place. Hovering the other slider's button or a
 * dress button meanwhile opens nothing.
 */
let pinned = null;
/** Until when the slider waits on; per kind, the send due while it moves; the wheel's travel toward a step. */
const sliderState = { until: 0, timers: { size: 0, fade: 0 }, acc: 0 };
const bar = (o) => scaleSlider(document, {
  ...o, label: '',
  widths: { collapsed: { width: 160, main: .86 }, expanded: { width: 240, main: .45 } },
  room: () => innerWidth - 120,
});
/**
 * Each slider: its bar, the value it shows, that value on the knob, and the bar's name. Each gets its own element in
 * the place over the head (`.head-slider[data-kind]`), so one taking over from another, or from the look wheel, plays
 * the leaving and entering animations; a slider added here gets a hover button of the same id.
 */
const SLIDERS = {
  size: {
    bar: bar({ ...SIZE, onInput: (v) => setSize(v), onChange: () => sendSlider('size') }),
    value: () => prefs.scale,
    text: (v) => `${Math.round(v * 100)}%`,
    label: () => t('action.sizeLabel'),
  },
  fade: {
    bar: bar({ ...FADE, format: (v) => `${v}%`, onInput: (v) => setFade(v), onChange: () => sendSlider('fade') }),
    value: () => prefs[fadeKey()],
    text: (v) => `${v}%`,
    label: () => t(fullscreenFaded ? 'action.fadeFullscreenLabel' : 'action.fadeLabel'),
  },
};
for (const [kind, s] of Object.entries(SLIDERS)) {
  s.el = Object.assign(document.createElement('div'), { className: 'head-slider', hidden: true });
  s.el.dataset.kind = kind;
  s.show = showHide(s.el, { enterMs: () => POP_IN_MS });
  s.valueEl = Object.assign(document.createElement('span'), { className: 'hs-value' });
  s.el.append(s.bar.el);
  s.bar.el.querySelector('.ps-thumb').append(s.valueEl);
  document.body.insertBefore(s.el, wheel.nextSibling);
  HEAD.push({ el: s.el, close: () => closeSlider(kind) });
}
/** The hover buttons that open a slider. */
const SLIDER_BUTTONS = Object.keys(SLIDERS).map((k) => `[data-action="${k}"]`).join(', ');
/** A slider is being dragged. */
const sliding = () => Object.values(SLIDERS).some((s) => s.bar.active);
/** The slider in the place over the head and not leaving it, or null. */
const shownSlider = () => Object.keys(SLIDERS).find((k) => !SLIDERS[k].el.hidden && !leaving(SLIDERS[k].el)) ?? null;
/** Values the World pushes, held while their slider is in use or newer values from it are on their way (scale-slider.js sizeEcho). */
const sizeHeard = sizeEcho((v) => { if (v === prefs.scale) return; prefs.scale = v; if (!switching()) toSize(v); refreshSlider(); });
const fadeHeard = Object.fromEntries(['fade', 'fullscreenFade'].map((key) => [key, sizeEcho((v) => { prefs[key] = v; refreshSlider(); })]));

function pinSlider(kind) {
  if (pinned === kind) return;
  const was = pinned;
  pinned = kind;
  if (kind) openSlider(kind);
  // unpinned with the pointer on its button, it stays as a hover holds it rather than leaving and coming straight back
  else if (!(cursor.at && overAction(cursor.at, was))) closeSlider();
  refreshButtons();
}
/** Draws the body at `v` now and sends it within SLIDER_SEND_MS. */
function setSize(v) {
  prefs.scale = v;
  toSize(v);
  refreshSlider();
  sliderState.timers.size ||= setTimeout(() => sendSlider('size'), SLIDER_SEND_MS);
}
/** Shows the transparency on screen at `v` from the next frame (stepFade) and sends it within SLIDER_SEND_MS. */
function setFade(v) {
  prefs[fadeKey()] = v;
  refreshSlider();
  sliderState.timers.fade ||= setTimeout(() => sendSlider('fade'), SLIDER_SEND_MS);
}
function sendSlider(kind) {
  clearTimeout(sliderState.timers[kind]);
  sliderState.timers[kind] = 0;
  if (kind === 'size') { sizeHeard.sent(prefs.scale); send({ t: 'prefs', scale: prefs.scale }); return; }
  const key = fadeKey();
  fadeHeard[key].sent(prefs[key]);
  send({ t: 'prefs', [key]: prefs[key] });
}
function refreshSlider() {
  for (const s of Object.values(SLIDERS)) {
    s.valueEl.textContent = s.text(s.value());
    s.bar.el.setAttribute('aria-label', s.label());
    if (!s.bar.active) s.bar.set(s.value());
  }
  for (const b of document.querySelectorAll(SLIDER_BUTTONS)) drawAction(b, b.dataset.action);
}

/** Opens the slider of `kind`; whatever else is over the head leaves as it enters (claimHead). */
function openSlider(kind) {
  const s = SLIDERS[kind];
  claimHead(s.el);
  refreshSlider();
  // hidden, or back over its button while it folds away: it enters again rather than jumping back
  if (s.el.hidden || leaving(s.el)) s.show.show();
  s.bar.relayout();
  const l = at();
  if (l) placeSlider(kind, l);
}
/** Closes the slider of `kind`, or every slider, unless it is being dragged. */
function closeSlider(kind) {
  for (const k of kind ? [kind] : Object.keys(SLIDERS)) {
    const s = SLIDERS[k];
    if (s.el.hidden || leaving(s.el) || s.bar.active) continue;
    s.show.hide(SLIDER_OUT_MS());
  }
}
/** Centred over the body's head, where the look wheel opens; held there as the other controls are (`holdControls`). */
function placeSlider(kind, l) {
  const el = SLIDERS[kind].el, w = el.offsetWidth, h = el.offsetHeight, { head } = spotOf(l);
  el.style.left = f(clamp(head.x - w / 2, 8, innerWidth - w - 8)) + 'px';
  // the slider's box holds the value's bubble over the knob: its bottom sits just over the head
  el.style.top = f(clamp(head.y - h - 10, 8, uiBottom() - h - 8)) + 'px';
}
/** The pointer is on the slider of `kind`, or on the one shown. */
function overSlider(p, kind = shownSlider()) {
  const el = kind && SLIDERS[kind].el;
  return !!el && !el.hidden && !leaving(el) && inRect(p, el.getBoundingClientRect(), 6);
}
function stepSlider() {
  const p = cursor.at;
  const over = (p && Object.keys(SLIDERS).find((k) => overAction(p, k))) ?? null;
  // a bubble over the pet (the typing box, a reply, a question) takes the slider's place until it closes; with every
  // click passing through the window it could not be used
  if ((!bubble.hidden && !bubble.classList.contains('status')) || clicksPass()) { pinSlider(null); closeSlider(); return; }
  // over another kind's button, its slider takes the place, unless the one there is held or pinned: a pinned slider
  // stays while the pointer crosses the other buttons, and gives way only to a click on another
  if (over && over !== shownSlider() && !sliding() && !pinned) openSlider(over);
  // decided after opening: the slider just opened waits on as the pointer rests on its button
  const shown = shownSlider();
  if (sliding() || pinned || amongControls(p, shown && SLIDERS[shown].el)) sliderState.until = T + SLIDER_LINGER;
  if (T > sliderState.until) closeSlider();
}
// the mouse wheel steps the slider over it or over a button of its kind, while it shows: up is larger
document.addEventListener('wheel', (e) => {
  const on = e.target.closest?.(`.head-slider, ${SLIDER_BUTTONS}`);
  const kind = on && (on.dataset.kind ?? on.dataset.action);
  if (!kind || kind !== shownSlider()) return;
  e.preventDefault();
  sliderState.acc += Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
  if (Math.abs(sliderState.acc) < WHEEL_NOTCH) return;
  SLIDERS[kind].bar.nudge(-Math.sign(sliderState.acc));
  sliderState.acc = 0;
  sliderState.until = T + SLIDER_LINGER;
  sfx.tick();
}, { passive: false });

/* ---------- transparency: the body and its bubbles, never the controls ---------- */
/** The transparency setting on screen now. */
const fadeKey = () => (fullscreenFaded ? 'fullscreenFade' : 'fade');
let opacityShown = 1;
/**
 * The body at the transparency on screen (pet.css --pet-opacity), whatever it does: talking, asking, held or with the
 * typing box open. The bubbles and the controls never take it. A tab draws the body opaque.
 */
function stepFade() {
  const o = !host ? 1 : 1 - prefs[fadeKey()] / 100;
  if (o === opacityShown) return;
  opacityShown = o;
  document.documentElement.style.setProperty('--pet-opacity', String(o));
}

/* ---------- pointer ---------- */
let pointerSeen = false;
const lastPointer = { x: 0, y: 0 };
/** Whether the page is on screen and drawing; the mouse is not taken while it is not. */
const FRAME_STALL_MS = 1000;
let lastFrameAt = performance.now();
const rendering = () => windowShown && document.visibilityState === 'visible' && performance.now() - lastFrameAt < FRAME_STALL_MS;
/** How often the wish for the mouse is renewed; the window process's lease is longer. */
const MOUSE_RENEW_MS = 500;
let interactive = null, renewedAt = -Infinity;
/**
 * `by`: which check decided, 'move' (the page's pointermove) or 'poll' (the window's cursor report).
 * `on` is a wish renewed as a lease; see host/mouse-lease.cjs.
 */
function setInteractive(on, by) {
  if (!host) return;
  const now = performance.now();
  const changed = interactive !== on;
  if (!changed && !(on && now - renewedAt >= MOUSE_RENEW_MS)) return;
  interactive = on;
  renewedAt = now;
  host.setInteractive(on);
  if (changed) logPointer('flip', by);
}

/**
 * Pointer diagnostics, one console line `[pointer] {json}` that reaches the run log: each time the
 * window switches between taking the mouse and passing it through, with what both checks last saw
 * (position, hit on the body or the UI, how long ago, and the pointerType of the move), and each
 * time the pointerType of the moves changes.
 */
const diag = { move: null, poll: null, type: '', types: new Set(), skipped: 0, lastAt: -Infinity, timer: 0, held: null };
/**
 * Fewest milliseconds between two lines; the lines in between are counted into the next one, and
 * the last of them is written once the gap has passed. A flickering pointer flips the window at
 * the cursor report rate (up to 66 a second) or faster; one line a second still names the check that
 * flipped it, and an hour of flicker stays under 3600 lines.
 */
const POINTER_LOG_EVERY_MS = 1000;
function logPointer(event, by) {
  const now = performance.now(), wait = POINTER_LOG_EVERY_MS - (now - diag.lastAt);
  diag.held = { event, by };
  if (wait <= 0) { writePointer(now); return; }
  diag.skipped++;
  diag.timer ||= setTimeout(() => { diag.skipped--; writePointer(performance.now()); }, wait);
}
/** What a check last saw, with how many milliseconds ago in place of when. */
function seen(s, now) {
  if (!s) return null;
  const { at, ...rest } = s;
  return { ...rest, ageMs: Math.round(now - at) };
}
function writePointer(now) {
  clearTimeout(diag.timer);
  diag.timer = 0;
  const c = at()?.side ?? { x: 0, y: 0 };
  console.log('[pointer] ' + JSON.stringify({
    ...diag.held, interactive, pressing: !!at()?.pressing,
    move: seen(diag.move, now), poll: seen(diag.poll, now),
    pet: { x: Math.round(c.x), y: Math.round(c.y) },
    types: [...diag.types], skipped: diag.skipped,
  }));
  diag.lastAt = now;
  diag.skipped = 0;
  diag.types.clear();
}

// the menu itself covers the whole page without taking clicks; its two columns are what can be pointed at
const UI_SELECTOR = '.bubble:not(.status):not(.fading):not(.leaving):not([hidden]), .menu:not([hidden]):not(.leaving) > *, .tools:not([hidden]):not(.leaving), .wheel:not([hidden]):not(.leaving), .head-slider:not([hidden]):not(.leaving)';
const overUi = (e) => e.target.closest && e.target.closest(UI_SELECTOR);

/**
 * In a Wayland session the window takes the mouse only over the rects reported here (host/input-shape.cjs),
 * sent from the frames when they change and at least every MOUSE_RENEW_MS: the body's hit circles inside its
 * box (body-host.js onBody), one strip per SHAPE_GRID row, and what UI_SELECTOR names, the hover buttons with
 * TOOLS_MARGIN around them. Every rect is rounded out to SHAPE_GRID, so a body breathing in place leaves the
 * shape as it is on most frames.
 */
let inputShape = false, shapeSent = '', shapeAt = -Infinity;
host?.onInputShape?.((on) => { inputShape = on; shapeSent = ''; });
const SHAPE_GRID = 8;
const gridDown = (v) => Math.floor(v / SHAPE_GRID) * SHAPE_GRID, gridUp = (v) => Math.ceil(v / SHAPE_GRID) * SHAPE_GRID;
function inputRects() {
  const out = [];
  const add = (x0, y0, x1, y1) => {
    if (x1 > x0 && y1 > y0) out.push({ x: gridDown(x0), y: gridDown(y0), width: gridUp(x1) - gridDown(x0), height: gridUp(y1) - gridDown(y0) });
  };
  const l = at();
  for (const c of l?.hit ?? []) {
    const b = l.box, top = Math.max(b.y, c.y - c.r), bottom = Math.min(b.y + b.h, c.y + c.r);
    for (let y0 = gridDown(top); y0 < bottom; y0 += SHAPE_GRID) {
      // as wide as the circle's widest chord in the row: on the centre line when the row holds it, else at its edge nearer to it
      const y1 = y0 + SHAPE_GRID, dy = Math.max(0, y0 - c.y, c.y - y1), half = Math.sqrt(c.r * c.r - dy * dy);
      add(Math.max(b.x, c.x - half), Math.max(top, y0), Math.min(b.x + b.w, c.x + half), Math.min(bottom, y1));
    }
  }
  for (const el of document.querySelectorAll(UI_SELECTOR)) {
    // a bubble's close button hangs outside it (sideColumn)
    const r = el === bubble ? bubbleRect() : el.getBoundingClientRect(), m = el === tools ? TOOLS_MARGIN : 0;
    add(r.left - m, r.top - m, r.right + m, r.bottom + m);
  }
  return out;
}
function stepInputShape() {
  if (!inputShape) return;
  const rects = inputRects(), key = JSON.stringify(rects), now = performance.now();
  if (key === shapeSent && now - shapeAt < MOUSE_RENEW_MS) return;
  shapeSent = key;
  shapeAt = now;
  host.setInputRects(rects);
}
document.addEventListener('pointermove', (e) => {
  pointerSeen = true;
  lastPointer.x = e.clientX; lastPointer.y = e.clientY;
  const p = { x: e.clientX, y: e.clientY };
  cursor.at = p;
  // a move carries the buttons that are really down: a press whose release was missed ends here
  if (pressing && e.buttons === 0) pressing = false;
  // while the window moves to another display, moves may come in either display's coordinates; the drag shifts over once it has moved
  if (!shifting) body?.pointer('move', { ...p, t: e.timeStamp });
  const hit = !overBar(p) && !!body?.hit(p), ui = !!overUi(e);
  diag.move = { at: performance.now(), type: e.pointerType, x: Math.round(p.x), y: Math.round(p.y), hit, ui };
  diag.types.add(e.pointerType);
  if (e.pointerType !== diag.type) {
    const first = !diag.type;
    diag.type = e.pointerType;
    if (!first) logPointer('type', 'move');
  }
  setInteractive(rendering() && (pressing || barHeld || sliding() || hit || ui), 'move');
  followDrag(p);
});
/**
 * The pet window also reports where the cursor is on its own, several times a second: a click-through
 * window may miss the move that takes the cursor off the pet (onto the taskbar, another screen),
 * and the hover buttons would then stay. While the window passes the mouse through, the reports
 * are also the body's pointer moves: on Windows such a window gets no moves at all.
 */
let polled = null;
host?.onCursor?.((p) => {
  // in a Wayland session the reports keep the spot where the cursor left the last X11 window; there the page's own pointer events place it
  if (!inputShape || !p) cursor.at = p;
  if (!p) {
    diag.poll = { at: performance.now(), off: true };
    if (!pressing && !sliding()) setInteractive(false, 'poll');
    if (polled && !pressing) body?.pointer('leave', {});
    polled = null;
    return;
  }
  if (!interactive && !pressing && (p.x !== polled?.x || p.y !== polled?.y)) {
    pointerSeen = true;
    lastPointer.x = p.x; lastPointer.y = p.y;
    body?.pointer('move', { ...p, t: performance.now() });
  }
  polled = p;
  const el = document.elementFromPoint(p.x, p.y);
  const hit = !overBar(p) && !!body?.hit(p), ui = !!el?.closest?.(UI_SELECTOR);
  diag.poll = { at: performance.now(), x: p.x, y: p.y, hit, ui };
  setInteractive(rendering() && (pressing || barHeld || sliding() || hit || ui), 'poll');
});
/** A press that began on the body and has not been let go of: the window keeps the mouse meanwhile. */
let pressing = false;
/** The typing box's scrollbar thumb is held (openInput): the window keeps the mouse meanwhile. */
let barHeld = false;
stage.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  closeMenu();
  const p = { x: e.clientX, y: e.clientY, t: e.timeStamp };
  body?.pointer('down', p);
  if (body?.hit(p)) {
    pressing = true; stage.setPointerCapture(e.pointerId); e.preventDefault();
    // a press plays with the pet: the hover buttons go and stay away until the pointer has left the body and comes back;
    // a touch has no hover, and the tap is how the buttons come up
    if (e.pointerType !== 'touch') { toolsMuted = true; toolsUntil = 0; }
  }
});
const up = (e) => { pressing = false; body?.pointer(e?.type === 'pointercancel' ? 'cancel' : 'up', { x: e?.clientX ?? lastPointer.x, y: e?.clientY ?? lastPointer.y, t: e?.timeStamp ?? performance.now() }); stage.style.cursor = ''; };
/**
 * Most milliseconds a move onto another display waits for the page to take the window's new size
 * (within a pixel: fractional scales round it). The size normally arrives a frame or two after
 * the move; the cap ends the wait when the window settled at some other size, and the pet then
 * stays inside whatever size the page has.
 */
const RESIZE_WAIT_MS = 1000;
/** Waits until the page has the window size `to` gives, or RESIZE_WAIT_MS has passed, then lays the stage out again. */
async function settleSize(to) {
  const t0 = performance.now();
  while ((Math.abs(innerWidth - to.w) > 1 || Math.abs(innerHeight - to.h) > 1) && performance.now() - t0 < RESIZE_WAIT_MS) {
    await new Promise((r) => requestAnimationFrame(r));
  }
  body?.set({ bounds: bounds() });
}
const outside = (p) => p.x < 0 || p.y < 0 || p.x >= innerWidth || p.y >= innerHeight;
/**
 * Moves the window onto the display under the cursor and returns what `followCursor` gives, or null when the
 * cursor is over the window's own display. The page draws blank from before the move until it has the new size:
 * a frame drawn in the old display's coordinates after the move shows at the new place. `moved(to)` runs as
 * soon as the window has moved, `settled(to)` once the page has the new size; the page shows again after it.
 */
async function moveToCursorDisplay(moved, settled) {
  if (!(await host.cursorElsewhere().catch(() => false))) return null;
  // opacity keeps the held stage under the pointer: with visibility hidden it misses the moves and the release
  document.body.style.opacity = '0';
  try {
    // the blank frame is on screen before the window moves
    for (let i = 0; i < 2; i++) await new Promise((r) => requestAnimationFrame(r));
    const to = await host.followCursor().catch(() => null);
    if (!to) return null;
    moved?.(to);
    await settleSize(to);
    settled?.(to);
    return to;
  } finally {
    document.body.style.opacity = '';
  }
}
/** A move of the window onto the display under the cursor, while one is under way. */
let following = null;
/** True from asking for that move until the drag has shifted into the new coordinates. */
let shifting = false;
/**
 * A drag carried past the window's edge: over another display the window moves there at once, so
 * the held pet stays in sight instead of being cut off at the edge until it is let go of.
 */
function followDrag(p) {
  if (following || at()?.mode !== 'drag' || !host?.followCursor || !outside(p)) return;
  shifting = true;
  following = moveToCursorDisplay((to) => { shifting = false; body?.shift(to.dx, to.dy); })
    .finally(() => { following = null; shifting = false; });
}
stage.addEventListener('pointerup', async (e) => {
  // the window was moving under the cursor: the release point is in the coordinates it left behind
  if (following) { await following; up(); return; }
  if (!outside({ x: e.clientX, y: e.clientY }) || at()?.mode !== 'drag' || !host?.followCursor) { up(e); return; }
  // let go of past the window's edge in one move: over another display the window follows and the pet drops there
  const to = await moveToCursorDisplay(() => { pressing = false; stage.style.cursor = ''; }, (to) => body?.drop({ x: to.x, y: to.y }));
  if (!to) up(e);
});
stage.addEventListener('pointercancel', up);
document.addEventListener('pointerleave', () => { cursor.at = null; body?.pointer('leave', {}); });
stage.addEventListener('dblclick', (e) => { if (prefs.doubleClickChat && body?.hit({ x: e.clientX, y: e.clientY })) openInput(); });
document.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (body?.hit({ x: e.clientX, y: e.clientY })) openMenu();
});
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('.menu, .wheel')) closeMenu();
  if (!e.target.closest(`.head-slider, ${SLIDER_BUTTONS}`)) pinSlider(null);
}, { capture: true });
// clicks off the figure pass through the window to what is underneath; the window losing focus is how they show here
window.addEventListener('blur', () => { closeMenu(); pinSlider(null); });
document.addEventListener('focusin', (e) => {
  if (e.target.matches?.('input, textarea')) host?.focus?.();
});
document.addEventListener('keydown', (e) => {
  // Escape and number keys belong to the input method while choosing a candidate.
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === 'Escape') {
    closeMenu();
    pinSlider(null);
    if (item && item.kind === 'ask') dismissAsk();
    else if (item && item.kind === 'input') closeBubble();
    return;
  }
  const typing = e.target.closest && e.target.closest('input, textarea');
  // the digit row or the number pad, whether or not Num Lock is on
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code) || /^([1-9])$/.exec(e.key);
  if (item && item.kind === 'ask' && item.optsShown && !item.answered && !typing && digit && !e.ctrlKey && !e.altKey && !e.metaKey) {
    e.preventDefault();
    const b = bubble.querySelectorAll('.b-opt')[+digit[1] - 1];
    if (b) b.click();
  }
});

/* ---------- layout ---------- */
/**
 * Puts `el`'s bottom edge at `bottom` px from the page's top, or its top 8px from the page's top when it is taller than
 * the room above; returns its top. Held by the bottom, a bubble whose height changes between two layouts (an animated
 * height, a typed row) grows and shrinks upward on that frame: placed by its top, it would hang a frame downward first.
 */
function setBottom(el, bottom, bh) {
  if (bottom - bh < 8) { el.style.top = '8px'; el.style.bottom = 'auto'; return 8; }
  el.style.top = 'auto';
  el.style.bottom = f(innerHeight - bottom) + 'px';
  return bottom - bh;
}
/** Coo's bubble above its head, moved over to the side it faces. */
function place(el, a, extraUp) {
  const bw = el.offsetWidth, bh = el.offsetHeight;
  // a close button hangs off the bubble's right side (sideColumn): it stays on the screen too
  const left = clamp(a.x - bw / 2 + (at()?.facing ?? 1) * 26, 10, Math.max(10, innerWidth - bw - 10 - sideRoom(el)));
  const top = setBottom(el, a.y - extraUp, bh);
  el.style.left = f(left) + 'px';
  el.style.setProperty('--tail', f(tailAt(bw, a.x - left, prefs.bubbleSize)) + 'px');
  return { left, top, bw, bh };
}
function placeTalk(it, a) {
  const bw = bubble.offsetWidth, bh = bubble.offsetHeight;
  // picked up, or still falling when the bubble opened, Coo takes the bubble along until it has landed, and it
  // stays where Coo came down; the hops and strolls of stepTalkMotion's demo (talk.motion) are Coo's own and leave it be
  const mode = at()?.mode;
  if (mode === 'drag' || (FLYING.has(mode) && !talk.motion)) it.carried = true;
  if (it.carried) { it.pinX = a.x; it.pinY = a.y; if (!FLYING.has(mode)) it.carried = false; }
  const left = clamp(it.pinX - bw / 2, 10, Math.max(10, innerWidth - bw - 10 - sideRoom(bubble)));
  const top = setBottom(bubble, it.pinY - 18 * prefs.bubbleSize, bh);
  bubble.style.left = f(left) + 'px';
  bubble.style.setProperty('--tail', f(tailAt(bw, a.x - left, prefs.bubbleSize)) + 'px');
  return { left, top, bw, bh };
}

/** Milliseconds a group of controls let go of glides back to its place (`.returning` in pet.css), and a margin. */
const RETURN_MS = () => cssMs(document.documentElement, '--return-time', 260);
/** Whether each group of controls was held last frame, and the timers that end its glide back. */
const heldGroups = new WeakMap(), returning = new WeakMap();
/**
 * One rule for every group of controls placed by the body (the hover buttons, the menu's two sides, the look wheel, the
 * size slider): while the pointer is on the group, or its slider is held, it holds still, so a look or a size put on from
 * it moves the body and not the control pointed at; let go, it glides back to its place, and follows the body again.
 */
function follow(els, pointed, place) {
  if (!els.length) { place(); return; }
  const was = heldGroups.get(els[0]) ?? false;
  heldGroups.set(els[0], pointed);
  if (pointed) return;
  if (was) glide(els);
  place();
}
/** Has the controls `els` glide to where they are put next, in RETURN_MS (`.returning` in pet.css); at low motion they move at once. */
function glide(els) {
  if (lowMotion()) return;
  for (const el of els) {
    el.classList.add('returning');
    clearTimeout(returning.get(el));
    returning.set(el, setTimeout(() => el.classList.remove('returning'), RETURN_MS() + 60));
  }
}
const menuParts = () => [menu.querySelector('.m-grid'), menu.querySelector('.m-rail')].filter(Boolean);
/** The pointer is on one of the menu's two sides (the menu itself covers the page without taking the pointer). */
function overMenu(p) { return !menu.hidden && !leaving(menu) && menuParts().some((el) => inRect(p, el.getBoundingClientRect(), 6)); }

/** Beside the body as the menu's buttons are, so opening the menu leaves each button where it was. */
function placeTools(l) {
  const { left, right, y } = spotOf(l);
  // near a screen edge the buttons go over to the body's other side: they glide across
  const side = String(fitsRight(tools.offsetWidth, right, innerWidth));
  if (tools.dataset.side && tools.dataset.side !== side) glide([tools]);
  tools.dataset.side = side;
  layBeside(tools, left, right, innerWidth);
  tools.style.top = f(clamp(y - tools.offsetHeight / 2, 8, uiBottom() - tools.offsetHeight - 8)) + 'px';
}
function layout(dt = 0) {
  const l = at();
  if (!l) {
    // no body has come yet: the note stands where the first one will
    if (!noteEl.hidden) place(noteEl, { x: firstX ?? innerWidth * FIRST_AT, y: bounds().floorY }, 18);
    return;
  }
  stage.style.cursor = l.cursor;
  // the sounds come from where Coo is on its display: screenX and availLeft (the left of the work area the pet window
  // covers) count from the same origin across all displays
  sfx.setPan(((screenX - screen.availLeft + l.x) / (screen.availWidth || innerWidth)) * 2 - 1);
  const p = cursor.at;
  const sliders = Object.values(SLIDERS).map((s) => s.el);
  if (tools.hidden && menu.hidden && wheel.hidden && sliders.every((el) => el.hidden)) { controlSpot = null; delete tools.dataset.side; }
  // taken anew while shown (the body came to rest, was picked up or landed): they glide there rather than jump
  else if (spotOf(l).taken) glide([tools, ...menuParts(), wheel, ...sliders].filter((el) => !el.hidden));
  if (!tools.hidden) follow([tools], !!p && overTools(p), () => placeTools(l));
  if (!menu.hidden) follow(menuParts(), !!p && overMenu(p), () => placeMenu(l));
  if (!wheel.hidden) follow([wheel], !!p && overWheel(p), () => placeWheel(l));
  for (const [kind, s] of Object.entries(SLIDERS)) {
    if (!s.el.hidden) follow([s.el], s.bar.active || (!!p && overSlider(p, kind)), () => placeSlider(kind, l));
  }
  const a = l.bubble;
  let sayBox = null;
  // choice cards and a World's confirmation keep their bubble where it was; its tail follows Coo along the bottom edge
  if (!bubble.hidden && item?.pinX !== undefined) sayBox = placeTalk(item, a);
  else if (!bubble.hidden || !noteEl.hidden) sayBox = place(noteEl.hidden ? bubble : noteEl, a, 18 * prefs.bubbleSize);
  placeLines(a, sayBox, dt);
}

/** From Coo's head to the newest line's bottom edge, and between lines, in pixels at bubble size 1. */
const LINES_UP = 46, LINES_GAP = 8;
/**
 * The person's lines above Coo: newest at the bottom, older ones above it, centred over Coo's own bubble (`box`)
 * while it is up and over Coo's head otherwise. Each line eases to its place over `dt`, so a new line pushes the
 * others up and a closed one is closed over; a fading line stays where it was.
 */
function placeLines(a, box, dt) {
  if (!lines.length) return;
  const W = innerWidth, size = prefs.bubbleSize, gap = LINES_GAP * size;
  const cx = box ? box.left + box.bw / 2 : a.x;
  let bottom = box ? box.top - gap : a.y - LINES_UP * size;
  // at low motion the stack takes its places at once
  const k = dt > 0 && !lowMotion() ? Math.min(1, dt * 12) : 1;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i], el = line.el;
    el.classList.toggle('older', i !== lines.length - 1);
    if (line.fadeAt === null || line.ox === null) {
      const bw = el.offsetWidth, bh = el.offsetHeight;
      const left = clamp(cx - bw / 2, 10, Math.max(10, W - bw - 10));
      const top = Math.max(8, bottom - bh);
      if (line.ox === null) { line.ox = left - a.x; line.oy = top - a.y; }
      else { line.ox += (left - a.x - line.ox) * k; line.oy += (top - a.y - line.oy) * k; }
      bottom = top - gap;
    }
    el.style.left = f(a.x + line.ox) + 'px';
    el.style.top = f(a.y + line.oy) + 'px';
  }
}

/* ---------- backdrop: a light gray halo when the body melts into what is behind it ---------- */
/** Seconds between looks at the screen around the body. */
const BACKDROP_EVERY = .8;
/** Share of such pixels around the body that turns the halo on (most of them), and the share it turns off below. */
const HALO_ON = .6, HALO_OFF = .45;
// a window host too old to sample the screen keeps the halo on; a browser tab goes by its own wall
const backdrop = { on: !!host && !host.sampleBackdrop, fixed: !!host && !host.sampleBackdrop, k: 0, busy: false, next: 0 };

/** The body's color as [r, g, b]: Coo's own, else `--skin-ink` (#rgb or #rrggbb). */
function inkRgb() {
  const own = skin.figure === 'coo' ? colorOf(skin, 'body', prefs.theme === 'dark') : null;
  return rgbOf(own ?? getComputedStyle(document.documentElement).getPropertyValue('--skin-ink'));
}
const inflate = (r, d) => ({ x: r.x - d, y: r.y - d, width: r.width + 2 * d, height: r.height + 2 * d });
const rectOf = (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
/** An element's rect, Coo's bubble's with its close button outside it (bubbleRect). */
const partRect = (el) => (el === bubble ? bubbleRect() : rectOf(el));
/** A bubble's rect with its shadow (0 8px 22px) and its tail below it, none of which is the screen behind. */
const shadowed = (r) => ({ x: r.x - 14, y: r.y - 14, width: r.width + 28, height: r.height + 14 + 36 });
/** Modes in which the body flies or is carried: a screen copy taken now would be of where it was a moment ago. */
const FLYING = new Set(['air', 'drag', 'land']);

/** Samples a ring around the body (past the halo's reach, minus the page's own bubbles) and flips the halo. */
async function probeBackdrop() {
  const l = at(), ink = inkRgb(), b = l?.box;
  if (!ink || !b || FLYING.has(l.mode)) return;
  const S = bounds().S;
  // the ring starts past the halo, so a wide one (prefs.glow) is not taken for the screen behind
  const near = inflate({ x: b.x, y: b.y, width: b.w, height: b.h }, Math.max(4 + 34 * S, 4 + 2 * prefs.glow)), far = inflate(near, 8 + 40 * S);
  const x = Math.max(0, far.x), y = Math.max(0, far.y);
  const rect = { x, y, width: Math.min(innerWidth, far.x + far.width) - x, height: Math.min(innerHeight, far.y + far.height) - y };
  const covers = [bubble, noteEl, ...(menu.hidden ? [] : menu.children), tools, wheel, ...lines.map((l) => l.el)].filter((el) => !el.hidden).map((el) => shadowed(partRect(el)));
  const px = await host.sampleBackdrop(rect, [near, ...covers]);
  // this platform cannot read the screen cheaply: the halo just stays
  if (px === null) { backdrop.on = true; backdrop.fixed = true; return; }
  const n = px.length / 3;
  if (n < 24) return;
  const body = oklab(ink);
  let same = 0;
  for (let i = 0; i < px.length; i += 3) {
    if (melts(oklab([px[i], px[i + 1], px[i + 2]]), body)) same++;
  }
  const share = same / n;
  // while the page's own bubbles cover part of the ring the halo may come on, but does not go off
  if (backdrop.on && covers.length) return;
  backdrop.on = backdrop.on ? share >= HALO_OFF : share > HALO_ON;
}
function stepBackdrop(dt) {
  const now = performance.now() / 1000;
  if (!host && now >= backdrop.next) { backdrop.on = hiddenOnWall(skin, prefs.theme === 'dark'); backdrop.next = now + BACKDROP_EVERY; }
  if (host?.sampleBackdrop && prefs.glow > 0 && !backdrop.fixed && !backdrop.busy && now >= backdrop.next && document.visibilityState === 'visible') {
    backdrop.busy = true;
    probeBackdrop().catch(() => {}).finally(() => { backdrop.busy = false; backdrop.next = performance.now() / 1000 + BACKDROP_EVERY; });
  }
  const k = backdrop.k + ((backdrop.on ? 1 : 0) - backdrop.k) * Math.min(1, dt * 6);
  backdrop.k = k < .005 ? 0 : k;
  // the body is in its own frame: it takes the halo as a CSS filter
  // none during a figure switch: the halo cuts the body's frame window down to its surroundings, and a window that moves
  // with the new body's size would move the point the switch scales it from
  body?.setHalo(performance.now() < haloAfter ? 0 : backdrop.k * HALO_STRENGTH, prefs.glow);
}

/* ---------- loop ---------- */
/** Frames a second while the window is hidden: the World hears of an arrival within a tenth of a second. */
const HIDDEN_FPS = 10;
/** The last error the frame loop logged, so one that keeps recurring is reported once, not per frame. */
let frameErr = null;
/**
 * Frames whose timestamp was not past the one before (no time to step), and when that was last logged (ms):
 * where these timestamps come from is not known yet. Logged at most once a minute, with the count so far. The first frame is
 * left out: the loop starts its count at the page's clock, which may be ahead of the first frame's timestamp.
 */
let stalls = 0, stallLoggedAt = -Infinity, framed = false;
/**
 * Frames per second: `prefs.frameRate` while the body moves (its layout's `moving`), changes figure, look or size, and
 * always while `lockFrameRate` is on, RESTING_FPS otherwise; a frame rate of 0, or one above the display's, draws on every display refresh. Each frame
 * redraws what changed in the figure, so the window's CPU and GPU time grows with this rate.
 *
 * While the pet window is hidden, frames come at HIDDEN_FPS: the clock, the orders, the bubbles' text and the body's
 * motion go on, so a walk still arrives and a line still runs out, but the body is not drawn, nothing on the stage is
 * placed, the screen behind is not sampled and the streaming layer gets no frames.
 *
 * Each frame advances the clock by the time since the frame before, in steps (frame-loop.js); the page's orders and
 * the body take every step, and only the last one is drawn.
 */
function frame(steps, now, last) {
  const drawn = windowShown;
  if (framed && now <= last) {
    stalls++;
    if (performance.now() - stallLoggedAt > 60_000) {
      stallLoggedAt = performance.now();
      console.warn(`[pet] 帧时间戳没有前进(累计 ${stalls} 次):now=${now} 上一帧=${last} 页面=${document.visibilityState} 焦点=${document.hasFocus()} 模式=${at()?.mode ?? '-'}`);
    }
  }
  framed = true;
  try {
    steps.forEach((dt, i) => {
      T += dt;
      stepActs();
      stepDialog(dt);
      stepTalkRead(dt);
      stepTalkMotion();
      stepLines();
      stepStatus();
      stepNote(dt);
      const optionCount = item?.kind === 'ask' && !item.confirm && item.optsShown && !item.answered ? item.options.length : 0;
      setBody({ dialogOpen: !!item || !!listen.phase, optionCount, still: !menu.hidden });
      const resized = drawnScale.step(dt);
      if (stepRise(dt) || resized) body?.set({ bounds: bounds() });
      body?.tick(dt, drawn && i === steps.length - 1);
    });
    const l = at();
    if (!host && l && !l.moving && !l.pressing) {
      const S = shrinkToBox(tabS, tabRoom(), l.box);
      if (S !== tabS) { tabS = S; body.set({ bounds: bounds() }); }
    }
    if (drawn) {
      const dt = steps.reduce((a, b) => a + b, 0);
      stepBackdrop(dt);
      stepTools();
      stepWheel();
      stepSlider();
      stepFade();
      stepLend();
      layout(dt);
      stepInputShape();
      // the frame's own time, so the layer shows frames as far apart as they were drawn
      if (overlayOn) host.overlayFrame(overlayRect(), performance.timeOrigin + now);
    }
  } catch (err) {
    // a throwing step must not take the loop with it: the next frame is only asked for after this returns, and
    // without it the pet freezes for good (a broken figure throws again on every frame it draws)
    const msg = err?.message ?? String(err);
    if (msg !== frameErr) { frameErr = msg; console.error(err); }
  }
  for (const done of afterFrame.splice(0)) done();
  // a switch of figure or look, or a size on its way, is motion too: at the resting rate it would show as stutter
  const full = drawn && (prefs.lockFrameRate || !!at()?.moving || (!!host && (drawnScale.moving || riseShown !== floor.rise)) || performance.now() < smoothUntil);
  // a moving rate of 0 draws on every display refresh
  return { fps: full ? prefs.frameRate : drawn ? RESTING_FPS : HIDDEN_FPS, refresh: full };
}
addEventListener('pagehide', reportPosition);
// drawn frames stop while the window is hidden or occluded, which `rendering()` reads
runFrames(frame, { refreshed: () => { if (windowShown) lastFrameAt = performance.now(); } });
