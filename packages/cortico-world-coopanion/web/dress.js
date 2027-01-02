/**
 * Dressing page: the look being put together stands on a podium, run as on the desktop (body-host.js), and does not move while
 * things are put on it. Everything to put on is on the page at once: beside the figure a bubble for each of its parts and for
 * the figure itself, next to them the pieces (dress-slots.js) or the installed figures (dress-library.js), and on the shelf
 * at the bottom the favourites (dress-looks.js). Taken off the podium the figure has the whole wall to walk about, and the
 * podium, the bubbles and the pieces go until it is back.
 *
 * What is picked changes the draft only (dress-draft.js); 「换上装扮」 puts it on the pet, size included
 * (`POST /api/skin`), and a favourite clicked goes on at once. A draft not saved yet is kept for the window
 * (sessionStorage), so leaving the page and coming back finds it. What changes elsewhere arrives over
 * `/socket?role=dress`.
 *
 * A figure picked here loads in the preview only. One put on the pet loads in the pet window first and here after it
 * (`holdFor`), so the two do not slow each other down.
 *
 * Text follows the app language (i18n.js); the names of figures, parts and picks come from the packs' manifests.
 */
import { named } from './punctuation.js';
import { ICONS, tailAt } from './ui.js';
import { applyText, language, nameIn, t, useLanguage } from './i18n.js';
import { createSfx } from './sound.js';
import { COO_CSS, normalizeSkin, skinCss } from './coo/coo.js';
import { SLOW_MS, loadBody } from './body-host.js';
import { createLoadNote } from './load-note.js';
import { createDraft } from './dress-draft.js';
import { acceptDrops, createImporter } from './dress-import.js';
import { createLibrary } from './dress-library.js';
import { createFavourites } from './dress-looks.js';
import { button, node, quietButton, textButton } from './dress-parts.js';
import { createSlots } from './dress-slots.js';
import { randomSkin, wearPack } from './picks.js';
import { SIZE, valueSlider } from './scale-slider.js';
import { strip, wheelTurns } from './strip.js';
import { RESTYLE_MS, SWAP_MS, restyle, springSize, swapIn, swapOut } from './swap-motion.js';
import { RESTING_FPS, runFrames } from './frame-loop.js';
import { HALO_STRENGTH, announcePainted, glowColor, hiddenOnWall, lightWall, modeButton, setGlow } from './stage.js';
import { bindAppearance, hostDressDialogs, hostWorkshop } from './appearance.js';
import { localDressDialogs, problemPopover } from './dist/dress-dialog.js';
import { mountHints } from './hints.js';
import { approachShare, growFrom, motionTiming } from './motion-frames.js';
import { motionLevel, setMotionChoice, watchMotion } from './motion-level.js';

watchMotion(window);
bindAppearance(document, window, () => drawChoices());
const stop = new AbortController();
window.addEventListener('pagehide', () => stop.abort(), { once: true });
mountHints(document, { cutText: true });

const $ = (s) => document.querySelector(s);
const root = document.documentElement;

// Coo's drawing classes for the tiles; the page's own colours follow Coo's palette
const cooStyle = document.createElement('style'), skinStyle = document.createElement('style');
cooStyle.textContent = COO_CSS;
document.head.append(cooStyle, skinStyle);
const sfx = createSfx({ storageKey: 'cortico-pet.dress-sound.v1', volume: .35 });
['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, () => sfx.unlock(), { capture: true }));

/** How long the note of a failure stays on the stage, in milliseconds. */
const SAID_MS = 8000;
let saidTimer = 0;
/** Made at the first failure, once the page's language is known. */
let problems = null;
/** What failed: beside the control `at` (or what finds it, when it is drawn again meanwhile), else on the stage; '' takes it away. */
const say = (text, at) => {
  clearTimeout(saidTimer);
  problems?.hide();
  if (text && at) { $('#said').textContent = ''; (problems ??= problemPopover(document, stop.signal, language())).show(at, text); return; }
  $('#said').textContent = text;
  if (text) saidTimer = setTimeout(() => { $('#said').textContent = ''; }, SAID_MS);
};
const post = (path, value, at) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) })
  .then((r) => { say(r.ok ? '' : t('dress.notSaved'), at); return r.ok; })
  .catch(() => { say(t('dress.offline'), at); return false; });

/* ---------- the draft ---------- */

const DRAFT_KEY = 'cortico-pet.dress-draft.v1';
const draft = createDraft({ skin: normalizeSkin(null), scale: 1 }, () => draftChanged());
/** Whether the World has said what the pet wears. */
let met = false;
/** The size each figure was last worn at, by its id. */
let figureScales = {};
/** Saves on their way; the look the World reports meanwhile may be an older one, and is taken once they are done. */
let saving = 0, heardMeanwhile = null;

/** Puts the look on the pet. */
async function putOn({ skin, scale }, at) {
  const look = { skin, scale };
  if (skin.figure !== draft.worn.skin.figure) holdFor(skin.figure);
  saving++;
  const ok = await post('/api/skin', look, at);
  saving--;
  if (ok) draft.wore(look); else release();
  if (!saving && heardMeanwhile) { const heard = heardMeanwhile; heardMeanwhile = null; hear(heard); }
  return ok;
}
function hear(look) {
  if (saving) { heardMeanwhile = look; return; }
  if (met && look.skin.figure !== draft.worn.skin.figure) holdFor(look.skin.figure);
  draft.heard(look);
  if (met) return;
  met = true;
  // the draft left in this window, while the pet still wears what it was made from
  try {
    const kept = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null');
    if (kept && JSON.stringify(kept.worn) === JSON.stringify(draft.worn)) draft.edit({ ...kept.now, skin: normalizeSkin(kept.now.skin) });
  } catch { /* nothing usable was kept */ }
}
function keepDraft() {
  if (!met) return;
  try {
    if (draft.dirty) sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ worn: draft.worn, now: draft.now }));
    else sessionStorage.removeItem(DRAFT_KEY);
  } catch { /* without storage the draft lives as long as the page */ }
}
function draftChanged() {
  keepDraft();
  sizer.set(draft.now.scale);
  // a size alone changes nothing in the choices, and a drag of the slider sends many
  if (choicesOf() === chosen) { void showFigure(); drawActs(); drawShelf(); }
  else if (adjusting) {
    chosen = choicesOf();
    wearSkin();
    void showFigure();
    drawActs();
    drawShelf();
    slots.refresh();
    parts.querySelector('[data-key="library"] > .bubble-pic')?.replaceWith(library.bubble(packOf(draft.now.skin)).pic);
  } else dressPage();
}

/** How often the pointer was pressed: each press starts a step to undo of its own. */
let presses = 0;
document.addEventListener('pointerdown', () => { presses++; }, true);
/** Edits the draft; one that is a favourite as it stands becomes an edit of that favourite. */
const edit = (look, drag) => draft.edit({ ...look, from: favourites.saved()?.id ?? draft.now.from }, drag && `${drag} ${presses}`);
/** What in the panel to bring into view once it is drawn: the colours of a piece just put on, a picker just opened. */
let reveal = null;
/** Whether a control in the panel is being moved: its elements then stay, and only what shows the look follows. */
let adjusting = false;
function adjust(skin, drag) {
  say('');
  adjusting = true;
  edit({ skin }, drag);
  adjusting = false;
}
/** A change to the draft, with the sound and the hop that go with it. */
function change(skin, sound = 'sparkle') {
  say('');
  reveal = panel.contains(document.activeElement) ? '.colours' : null;
  edit({ skin });
  reveal = null;
  sfx[sound]();
  body?.cue('cheer');
  body?.cue('bounce');
}
/** Another figure goes on at the size it was last worn at; the one that did not load is tried again. */
const tryOn = (pack) => {
  if (pack.id === draft.now.skin.figure) { if (failed) retry(); return; }
  say('');
  edit({ skin: wearPack(pack, draft.now.skin), scale: figureScales[pack.id] ?? draft.now.scale });
  sfx.sparkle();
};

/* ---------- figures ---------- */

let packs = [], packStatus = { importable: false, large: Infinity, depth: 3, problems: [] };
const packOf = (skin) => packs.find((p) => p.id === skin.figure) ?? null;
async function loadPacks() {
  try {
    [packs, packStatus] = await Promise.all(['/api/figures', '/api/figures/status'].map(async (path) => (await fetch(path)).json()));
  } catch { return; }
  // a draft of a figure that is gone
  if (!packOf(draft.now.skin) && packOf(draft.worn.skin)) draft.edit(draft.worn);
  dressPage();
}

/** Whether the import under way was asked for by the settings window's Workshop page, which this page stands behind. */
let forHost = false;
const host = hostWorkshop(document, window, async () => { if (!packStatus.importable) await loadPacks(); forHost = true; importer.choose(); });
const importer = createImporter({
  dialogs: hostDressDialogs(document, window) ?? localDressDialogs(document, stop.signal),
  stop, status: () => packStatus,
  async installed(chosen) {
    const inUse = chosen.some((p) => p.id === body?.pack);
    say('');
    if (forHost) host.imported(chosen.map((p) => p.id)); else sfx.sparkle();
    if (inUse) { body.dispose(); body = null; }
    failed = false;
    if (!forHost) openLibrary();
    await loadPacks();
  },
  removed: () => { say(''); library.leave(); void loadPacks(); },
});
acceptDrops({ drop: (items) => { forHost = false; return importer.drop(items); } }, () => packStatus, $('#dropHint'));

/* ---------- the preview ---------- */

/** The page's wall and floor, and the layer over all of it that the body has. */
const preview = $('#preview'), spot = $('#spot');
/** The pet's night/day setting, which the page wears. */
let theme = root.dataset.theme, savedTheme = theme;
const modeBtn = modeButton($('#stageTools'), () => theme, (next) => { wearTheme(next); dressPage(); sfx.tick(); }, async (next) => {
  if (await post('/api/prefs', { theme: next }, modeBtn.el)) { savedTheme = next; return; }
  if (theme !== next || theme === savedTheme) return;
  wearTheme(savedTheme); modeBtn.show(theme); dressPage();
});
modeBtn.el.className = 'stage-tool';
function wearTheme(next) { theme = next; root.dataset.theme = next; body?.set({ theme }); wearSkin(); }
/** Whether Coo as dressed is about the colour of the wall. */
let melted = false;
/** The draft's colours on the page itself. */
function wearSkin() {
  const { skin } = draft.now;
  skinStyle.textContent = skinCss(skin);
  melted = hiddenOnWall(skin, theme === 'dark');
}
lightWall(preview);

/** The height of the floor the body stands on, in pixels (dress.css .floor). */
const GROUND = 52;
/** How far down the wall the podium's top is, and the pixels kept free over the tallest body on it. */
const PODIUM_AT = .74, HEADROOM = 12;
/**
 * How large a body is drawn: at 100% Coo fills COO_SHARE of the wall left of the bubbles, and any body at most PLAIN_FILL of
 * its room; the largest size fills MOST of the room, and every size between is drawn larger than the one before it, the first
 * steps the most (CURVE).
 */
const COO_SHARE = .4, PLAIN_FILL = .66, MOST = .94, CURVE = .7;
/** The width left of the bubbles, where the podium stands in the middle; `arrange` sets it. */
let side = 1;
/** Whether the body is on the podium; off it, it walks about the whole wall. */
let onPodium = true;
const wallHeight = () => spot.clientHeight - GROUND;
const podiumTop = () => Math.round(wallHeight() * PODIUM_AT);
/** The body's room in pixels, on the podium and off it; a page not laid out yet has one pixel. */
const room = () => Math.max(1, Math.min(side, podiumTop() - HEADROOM));
/** The pack the body was fitted to, and the size it was fitted for. */
let fitPack = null, fitSize = 1;
/** The scale the body is drawn at, on its way to the one it was fitted to. */
const drawn = springSize(1);
/** How far each figure was seen to reach, in kit squares, by its id: more than its pack says, with a tall hat on. */
const reaches = new Map();
const reachOf = (pack) => Math.max(pack.intrinsicScale, reaches.get(pack.id) ?? 0);
function fitFor(pack) {
  const full = room() / (256 * reachOf(pack)), { scale } = draft.now;
  const plain = Math.min(COO_SHARE * Math.max(1, Math.min(side, wallHeight())) / 256, PLAIN_FILL * full);
  return scale <= 1 ? plain * Math.sqrt(scale) : plain * (MOST * full / plain) ** ((Math.log(scale) / Math.log(SIZE.max)) ** CURVE);
}
/** When the drawn scale last changed (performance.now(), ms), and how long after it the box the body reports is of that scale. */
let scaledAt = 0;
const BOX_LAG_MS = 300;
/** How far past its known reach a body at rest may come before it is fitted anew: its breath stretches it a little. */
const REACH_SLACK = 1.03;
function learnReach(box) {
  if (!fitPack || performance.now() - scaledAt < BOX_LAG_MS) return;
  const reach = Math.max(box.w, box.h) / (256 * drawn.value);
  if (reach <= reachOf(fitPack) * REACH_SLACK) return;
  reaches.set(fitPack.id, reach);
  refit();
}
const bounds = (S = drawn.value) => ({ W: spot.clientWidth, H: spot.clientHeight, floorY: onPodium ? podiumTop() : wallHeight(), S });
/** The body in the preview (body-host.js), and the look last put on it. */
let body = null, shownLook = null;
let motionChoice = 'system';
/** Fits the body to its room and the draft's size: gliding there, or `atOnce`. */
function refit(atOnce = false) {
  if (fitPack) {
    if (atOnce || motionLevel(window) === 'low') drawn.jump(fitFor(fitPack)); else drawn.set(fitFor(fitPack));
    fitSize = draft.now.scale;
    scaledAt = performance.now();
  }
  body?.set({ bounds: bounds() });
}
const local = (e) => { const r = spot.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, t: e.timeStamp }; };
spot.addEventListener('pointerdown', (e) => {
  const p = local(e);
  body?.pointer('down', p);
  if (!body?.hit(p)) return;
  spot.setPointerCapture(e.pointerId);
  carry = { from: p, at: p, moved: false, watch: 0, since: null, armed: false };
});
preview.addEventListener('pointermove', (e) => { const p = local(e); body?.pointer('move', p); carried(p); });
spot.addEventListener('pointerup', (e) => letGo('up', local(e)));
spot.addEventListener('pointercancel', (e) => letGo('cancel', local(e)));
preview.addEventListener('pointerleave', () => body?.pointer('leave', {}));

/* ---------- on and off the podium ---------- */

/** How far beside the podium's middle, over the body standing on it and under its top the pointer still carries the body over it, in pixels, and how long it stays there before letting go puts the body back. */
const NEAR_X = 120, NEAR_OVER = 80, NEAR_UNDER = 40, DWELL_MS = 250;
/** Pixels the pointer moves before a press carries the body (kit/body.js `pointerMove`). */
const CARRY_FROM = 6;
/** The body under the pointer: where it was pressed and where the pointer is, whether it is carried, its watch, since when it is over the podium, and whether letting go puts it back. */
let carry = null;

function showPodium() {
  preview.classList.toggle('is-off', !onPodium);
  preview.classList.toggle('is-carrying', !!carry?.moved);
  preview.classList.toggle('is-armed', !!carry?.armed);
  backBtn.hidden = onPodium;
}
function setOnPodium(on) {
  onPodium = on;
  body?.set({ roam: on ? 'off' : 'free', bounds: bounds() });
  showPodium();
}
/** Whether the pointer holds the body over the podium; the body itself comes after the pointer. */
function overPodium() {
  const { x, y } = carry.at, top = podiumTop();
  return Math.abs(x - side / 2) < NEAR_X && y < top + NEAR_UNDER && y > top - (body?.layout?.box.h ?? 0) - NEAR_OVER;
}
function carried(p) {
  if (!carry) return;
  carry.at = p;
  if (carry.moved) { watchCarried(); return; }
  if (Math.hypot(p.x - carry.from.x, p.y - carry.from.y) <= CARRY_FROM) return;
  carry.moved = true;
  // on display frames, since a pointer at rest sends nothing and a browser may hold a frame's timers back
  const watch = () => { carry.watch = requestAnimationFrame(watch); watchCarried(); };
  watch();
  showPodium();
}
function watchCarried() {
  const over = overPodium(), now = performance.now();
  if (onPodium) { if (!over) setOnPodium(false); return; }
  carry.since = over ? carry.since ?? now : null;
  const armed = over && now - carry.since >= DWELL_MS;
  if (armed === carry.armed) return;
  carry.armed = armed;
  if (armed) sfx.tick();
  showPodium();
}
/** Forgets the body under the pointer; returns what it was. */
function endCarry() {
  const was = carry;
  cancelAnimationFrame(was?.watch);
  carry = null;
  return was;
}
function letGo(type, p) {
  if (carry?.moved) watchCarried();
  const was = endCarry();
  if (was?.moved && (onPodium || was.armed)) {
    if (!onPodium) setOnPodium(true);
    // set down, not thrown: a throw would carry it past the podium's edge
    body?.drop(p);
    settle();
  } else body?.pointer(type, p);
  showPodium();
}
/** Once a body set down on the podium stands, walks it to the middle. */
function settle() {
  const mine = body;
  setTimeout(() => {
    if (body !== mine || !mine || !onPodium || carry) return;
    const l = mine.layout;
    if (l.moving) { settle(); return; }
    if (typeof l.y === 'number' && podiumTop() - l.y > 4) void putBack();
    else if (Math.abs(l.x - side / 2) > 2) mine.walk(side / 2, false, 'podium');
  }, 150);
}
/** Puts the body on the podium without a hand: it fades out where it is and in there. */
async function putBack() {
  const el = body?.el, fade = (from, to) => el?.animate({ opacity: [from, to], translate: [`0 ${(from - 1) * 14}px`, `0 ${(to - 1) * 14}px`] }, { ...motionTiming(el, 'fast'), ...(motionLevel(window) === 'low' && { duration: 0 }), fill: 'forwards' });
  smoothFor(500);
  const out = fade(1, 0);
  await out?.finished.catch(() => {});
  setOnPodium(true);
  body?.place(side / 2, body.layout?.facing, bounds().floorY);
  // the frame draws the new place before it shows
  await new Promise((done) => setTimeout(done, 90));
  const back = fade(0, 1);
  await back?.finished.catch(() => {});
  out?.cancel(); back?.cancel();
}

/** The body being loaded, `{ figure, stop }`; picking another figure cancels it. */
let loading = null;
function cancelLoading() {
  loading?.stop.abort();
  loading = null;
}
/** The figure the draft last had, and whether it did not load or broke here: it is not tried again until it is picked anew. */
let picked = null, failed = false;
const noteEl = $('#note'), note = createLoadNote(noteEl);
const noteFigure = (key, id) => note.show(id, t(key, { name: nameIn(packs.find((p) => p.id === id)?.name) || id }));
/** Whether the pet window is on the desktop, as the World last said. */
let onDesktop = false;
/**
 * The figure being put on the pet, `{ figure, timer }`: the pet window loads it first, and the preview loads it once that
 * is done, did not work out or takes long. Whatever else is picked meanwhile is previewed at once.
 */
let held = null;
function holdFor(figure) {
  if (!onDesktop) return;
  clearTimeout(held?.timer);
  held = { figure, timer: setTimeout(() => { release(); if (picked === figure) noteFigure('figure.slow', figure); }, SLOW_MS) };
  if (loading?.figure === figure) cancelLoading();
}
function release() {
  if (!held) return;
  clearTimeout(held.timer);
  const { figure } = held;
  held = null;
  if (figure === picked) retry();
}
/** Loads the figure picked, also after it did not load here. */
function retry() {
  failed = false;
  if (note.figure === picked) note.clear();
  void showFigure();
}
/** The pet page says how the figure `id` came out there. */
function cameOut({ id, ok }) {
  if (held?.figure === id) release();
  if (!ok && body?.pack !== id) noteFigure('figure.failed', id);
}
/** The pet window's frame rate settings, which the preview draws by; the resting rate until the World's `init` brings them. */
const rates = { frameRate: RESTING_FPS, lockFrameRate: false };
/** Until when (performance.now(), ms) the preview draws at the moving rate though the body stands: a switch is under way. */
let smoothUntil = -Infinity;
const smoothFor = (ms) => { smoothUntil = Math.max(smoothUntil, performance.now() + ms); };

function previewFailed(id, err) {
  console.error(err);
  // it broke while shown: its frame is gone
  if (body?.pack === id) body = null;
  if (picked === id) { failed = true; noteFigure('figure.failed', id); }
  if (!body && id !== 'coo') void showFigure();
}
/** How far the note stays from the preview's edges, and its bottom over the head, in pixels. */
const NOTE_EDGE = 10, NOTE_OVER = 18;
/** Shows the draft in the preview. The body there stays until the figure picked has loaded, and when it does not load; with none there, Coo stands in. */
async function showFigure() {
  const { skin } = draft.now;
  if (picked !== skin.figure) {
    picked = skin.figure;
    failed = false;
    note.clear();
  }
  if (failed && body) return;
  const pack = packs.find((p) => p.id === (failed ? 'coo' : skin.figure));
  if (!pack || loading?.figure === pack.id) return;
  cancelLoading();
  if (body?.pack === pack.id) {
    if (fitSize !== draft.now.scale) refit();
    const look = JSON.stringify(skin);
    if (look === shownLook) return;
    shownLook = look;
    body.set({ skin });
    if (!adjusting) restyle(body, spot);
    smoothFor(RESTYLE_MS);
    if (pack.id !== 'coo') await body.setScheme(skin.scheme, { fade: .4 }).catch((err) => previewFailed(pack.id, err));
    return;
  }
  if (held?.figure === pack.id) return;
  const mine = { figure: pack.id, stop: new AbortController() }, { signal } = mine.stop;
  loading = mine;
  let look = skin;
  try {
    const was = body?.layout, holder = {};
    const next = await loadBody({
      layer: $('#figureLayer'), pack, signal, theme, bounds: bounds(fitFor(pack)),
      start: { x: onPodium ? side / 2 : was?.x ?? spot.clientWidth / 2, facing: was?.facing, skin, scheme: skin.scheme },
      onEvent: () => {},
      onSound: (name, kind, ...args) => { if (body === holder.body) sfx.play(name, kind, ...args); },
      onError: (err) => { if (body === holder.body) previewFailed(pack.id, err); },
      onSlow: () => noteFigure('figure.slow', pack.id),
    });
    if (!next) return;
    holder.body = next;
    // what was picked of this figure while it loaded is on it before it shows
    while (look !== draft.now.skin && draft.now.skin.figure === pack.id) {
      look = draft.now.skin;
      next.set({ skin: look });
      if (pack.id !== 'coo') await next.setScheme(look.scheme);
      if (signal.aborted) return;
    }
    // the theme may have arrived while the body was loading
    next.set({ roam: onPodium ? 'off' : 'free', bounds: bounds(fitFor(pack)), theme, motion: motionChoice });
    const old = body;
    body = next;
    endCarry();
    showPodium();
    if (note.figure === pack.id) note.clear();
    fitPack = pack;
    refit(true);
    shownLook = JSON.stringify(look);
    if (old) {
      haloAfter = performance.now() + SWAP_MS;
      old.setHalo(0, 0);
      next.setHalo(0, 0);
      swapOut(old, spot);
      swapIn(next, spot, old.layout ?? next.layout);
      smoothFor(SWAP_MS);
    }
    sfx.usePack(pack.base, pack.sounds);
  } catch (err) {
    previewFailed(pack.id, err);
  } finally {
    if (loading === mine) loading = null;
  }
}
/** Puts the note over the head of the body, or over the podium while none stands there. */
function placeNote() {
  if (noteEl.hidden) return;
  const at = body?.layout?.bubble ?? { x: side / 2, y: podiumTop() }, w = noteEl.offsetWidth;
  const left = Math.max(NOTE_EDGE, Math.min(spot.clientWidth - w - NOTE_EDGE, at.x - w / 2));
  noteEl.style.left = `${left}px`;
  noteEl.style.top = `${Math.max(NOTE_EDGE, at.y - NOTE_OVER - noteEl.offsetHeight)}px`;
  noteEl.style.setProperty('--tail', `${tailAt(w, at.x - left)}px`);
}

/* ---------- the size, the tools and what to do with the look ---------- */

const sizer = valueSlider(document, { ...SIZE, label: '', onInput: (scale) => edit({ scale }, 'size') });
$('#size').append(sizer.box);

const tool = (key, icon, go) => { const b = button('stage-tool', '', () => { sfx.tick(); say(''); go(); }); b.innerHTML = icon; b.dataset.label = key; return b; };
const undoBtn = tool('dress.undo', ICONS.undo, () => draft.undo());
const redoBtn = tool('dress.redo', ICONS.redo, () => draft.redo());
const randomBtn = tool('dress.random', ICONS.shuffle, () => change(randomSkin(packOf(draft.now.skin), draft.now.skin)));
const backBtn = textButton('stage-back', '', () => { sfx.tick(); void putBack(); });
const favouriteBtn = button('stage-tool favourite', '', async () => {
  const saved = favourites.saved();
  if (saved) { favourites.drop(saved); return; }
  if (await favourites.add(favouriteBtn)) { sfx.sparkle(); body?.cue('cheer'); showLook(favourites.saved()?.id); }
});
favouriteBtn.innerHTML = ICONS.addLook;
/** Saves the changes into the favourite they were made to. */
const updateBtn = button('stage-tool', '', async () => {
  if (await favourites.update(updateBtn)) { sfx.sparkle(); body?.cue('cheer'); }
});
updateBtn.innerHTML = ICONS.saveLook;
$('#stageTools').append(undoBtn, redoBtn, modeBtn.el, randomBtn, backBtn);
$('#lookTools').append(favouriteBtn, updateBtn);
const revertBtn = textButton('btn', '', () => { say(''); draft.edit({ ...draft.worn, from: undefined }); });
const saveBtn = textButton('btn primary', '', async () => {
  if (await putOn(draft.now, saveBtn)) { sfx.sparkle(); body?.cue('cheer'); }
});
$('#acts').append(revertBtn, saveBtn);
document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.target.closest?.('input, select, textarea')) return;
  const key = e.key.toLowerCase(), redo = key === 'y' || (key === 'z' && e.shiftKey);
  if (!redo && key !== 'z') return;
  e.preventDefault();
  (redo ? redoBtn : undoBtn).click();
});

function drawActs() {
  for (const b of [undoBtn, redoBtn, randomBtn]) { b.title = t(b.dataset.label); b.setAttribute('aria-label', b.title); }
  undoBtn.disabled = !draft.canUndo;
  redoBtn.disabled = !draft.canRedo;
  randomBtn.disabled = !packOf(draft.now.skin)?.axes.some((a) => a.options.length > 1);
  revertBtn.textContent = t('dress.revert');
  saveBtn.textContent = t('dress.save');
  revertBtn.disabled = saveBtn.disabled = !draft.dirty;
  const saved = favourites.saved();
  favouriteBtn.classList.toggle('on', !!saved);
  favouriteBtn.title = saved ? t('looks.delete', { name: saved.name }) : t('looks.save');
  favouriteBtn.setAttribute('aria-label', favouriteBtn.title);
  const edited = favourites.edited();
  updateBtn.hidden = !edited;
  updateBtn.title = edited ? t('looks.update', { name: edited.name }) : '';
  updateBtn.setAttribute('aria-label', updateBtn.title);
}

/* ---------- what to put on ---------- */

const panel = $('#panel'), pop = $('#pop'), parts = $('#parts'), partsView = node('div', 'parts-view'), partsRow = node('div', 'parts-row'), shelf = $('#looks'), looksRow = node('div', 'shelf-row');
shelf.append(looksRow);
const favourites = createFavourites({
  box: looksRow, scroller: shelf,
  packs: () => packs, dark: () => (root.dataset.window ?? root.dataset.theme) === 'dark', draft: () => draft, say,
  nameLook(skin) {
    const pack = packOf(skin), name = nameIn(pack?.name) || 'Coo';
    const pick = pack?.id === 'coo' ? pack.axes[0].options.find((o) => o.id === skin.palette) : pack?.presets.find((p) => p.id === skin.scheme);
    return pick ? `${name} ${nameIn(pick.name)}` : name;
  },
  async wear(look) {
    const next = { skin: normalizeSkin(look.skin), scale: look.scale ?? draft.now.scale };
    say('');
    draft.edit({ ...next, from: look.id });
    if (draft.dirty && !await putOn(next, () => looksRow.querySelector(`[data-key="look:${CSS.escape(look.id)}"]`))) return;
    sfx.sparkle(); body?.cue('cheer');
  },
  resume(look) {
    say('');
    draft.edit({ from: undefined, ...look, skin: normalizeSkin(look.skin) });
    sfx.sparkle(); body?.cue('cheer');
  },
  confirm: (view, yes) => importer.confirm(view, yes),
  changed: () => { drawActs(); drawChoices(); },
});
/** Closes the page of one figure; it stays in the panel's corner while the page scrolls. */
const leaveBtn = button('pop-close', '', () => { const shown = library.leave(); drawChoices(); panel.scrollTop = 0; focusKey(`figure:${shown}`); });
leaveBtn.innerHTML = ICONS.close;
pop.append(leaveBtn);
pop.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !leaveBtn.hidden) leaveBtn.click(); });
/** A change within the panel, which then eases to its new height. */
const easePanel = (change, time) => reshape(() => { change(); fitChips(); lightBubble(); }, time);
const slots = createSlots({
  pack: () => packOf(draft.now.skin), skin: () => draft.now.skin, dark: () => theme === 'dark', pick: change, adjust, reshape: easePanel,
  reveal(selector) { sfx.tick(); reveal = selector; drawChoices(); reveal = null; },
});
const library = createLibrary({
  packs: () => packs, status: () => packStatus, skin: () => draft.now.skin, worn: () => draft.worn.skin.figure,
  tryOn, import: () => { forHost = false; importer.choose(); }, remove: (pack) => importer.remove(pack),
  host, redraw: () => drawChoices(), reshape: easePanel,
  opened: () => { panel.scrollTop = 0; panel.focus({ preventScroll: true }); },
});
/** Pixels kept clear above and below the bubbles and the panel; and from the panel's corners to the middle of its tail. */
const EDGE = 24, TAIL_CLEAR = 22;
/** The least height of the list of what a figure tells the bot; with less room the panel scrolls as a whole. */
const TOLD_LEAST = 120;
/** Whether the panel shows the installed figures instead of the parts of the one being dressed. */
let inLibrary = true;
/** The bubble's key of the part the panel shows; null before the first drawing and for a figure without parts. */
let at = null;
const shownKey = () => (inLibrary ? 'library' : at);

function openLibrary() {
  if (inLibrary) library.leave();
  inLibrary = true;
  drawChoices();
  panel.scrollTop = 0;
}
function openPart(key) {
  inLibrary = false;
  at = key;
  drawChoices();
  panel.scrollTop = 0;
}

const bubbles = () => [...parts.querySelectorAll('.bubble-btn')];
/** Lights the bubble of what the panel shows, brings it into view among the parts and puts the panel beside it. */
function lightBubble() {
  const key = shownKey();
  let travel = 0;
  for (const b of bubbles()) {
    const on = b.dataset.key === key, was = b.getAttribute('aria-current') === 'true';
    b.setAttribute('aria-current', String(on));
    if (!on || was || b.parentElement !== partsRow) continue;
    // in the middle, with whole bubbles above and below
    const above = partsRow.children[0].offsetTop, step = (partsRow.children[1]?.offsetTop ?? above + 1) - above;
    const middle = Math.round((b.offsetTop + b.offsetHeight / 2 - partsRow.clientHeight / 2) / step) * step;
    const top = Math.min(Math.max(0, middle), partsRow.scrollHeight - partsRow.clientHeight);
    travel = top - partsRow.scrollTop;
    partsRow.scrollTo({ top, behavior: motionLevel(window) === 'low' ? 'auto' : 'smooth' });
  }
  placePanel(travel);
  bendBubbles();
}
/** What the panel was last placed for: another part or another frame puts it beside its bubble anew. */
let placedFor = null, panelTop = EDGE;
/**
 * Places the panel, as tall as what it shows, with its middle at the lit bubble (which is still to move up by `travel`) and
 * EDGE clear above and below. One that only grew or shrank keeps its top while it fits: the tiles stay under the pointer.
 */
function placePanel(travel = 0) {
  const wall = wallHeight(), told = panel.querySelector('.told');
  // a long list scrolls in its own frame, under the switch and the figure's name, where that leaves it a few lines
  if (told) told.style.maxHeight = `${Math.max(TOLD_LEAST, wall - 2 * EDGE - told.offsetTop - parseFloat(getComputedStyle(panel).paddingBottom) - 2)}px`;
  const tall = panel.scrollHeight + 2, now = `${shownKey()} ${wall}`;
  const pic = parts.querySelector('[aria-current="true"]')?.firstElementChild.getBoundingClientRect();
  if (placedFor !== now) panelTop = pic ? pic.top + pic.height / 2 - travel - preview.getBoundingClientRect().top - tall / 2 : EDGE;
  placedFor = now;
  panelTop = Math.round(Math.max(EDGE, Math.min(panelTop, wall - EDGE - tall)));
  pop.style.setProperty('--top', `${panelTop}px`);
}
/** The panel on its way to the height and the place of what it shows now, and whether it has shown the figures yet. */
let growing = null, filled = false;
/** Runs `change`, which draws the panel anew and places it, and eases the panel there; its tail stays at the lit bubble. */
function reshape(change, time = 'base') {
  const was = { h: pop.offsetHeight, top: pop.offsetTop };
  growing?.cancel();
  pop.classList.remove('is-growing');
  change();
  const mine = growing = filled ? growFrom(pop, was, motionTiming(root, time)) ?? null : null;
  filled = packs.length > 0;
  if (!mine) return;
  pop.classList.add('is-growing');
  const follow = () => { if (growing !== mine) return; bendBubbles(); requestAnimationFrame(follow); };
  follow();
  mine.finished.then(() => { growing = null; pop.classList.remove('is-growing'); bendBubbles(); }, () => {});
}
/** Bends the column of bubbles around the figure: one arc through their middles and the arrows, the same above and below the middle of the bubbles in sight. Fades the parts scrolled past an end before the edge cuts them, shows where more parts are, and puts the panel's tail at the lit bubble. */
function bendBubbles() {
  const row = partsRow.getBoundingClientRect(), over = partsView.classList.contains('is-long') ? ARROW : 0;
  const all = bubbles(), midOf = (el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
  if (!all.length) return;
  const first = midOf(all[0].firstElementChild);
  // while the parts scroll, the middle is that of the parts alone: the arrow above them takes room the end below has not
  const middle = over ? row.top + over + 4 + (row.height - 2 * over - ROW_PAD) / 2 : (first + midOf(all.at(-1).firstElementChild)) / 2;
  // a few bubbles take only the middle of the arc: they bend no more than a full column
  const half = over ? middle - first : Math.max(middle - first, parts.clientHeight / 2);
  /** Where `y` is on the arc, -1 to 1. */
  const along = (y) => Math.max(-1, Math.min(1, (y - middle) / half));
  const bend = (el, y) => el.style.setProperty('--out', (1 - along(y) ** 2).toFixed(3));
  let tail = null;
  for (const arrow of partsView.querySelectorAll('.parts-more')) {
    const y = midOf(arrow);
    bend(arrow, y);
    // turned the way from the circle next to it: the arc's own, and further in by ARROW_IN
    const slope = -2 * along(y) * bent / half - Math.sign(along(y)) * ARROW_IN / ((all[0].offsetHeight + ROW_PAD + ARROW) / 2);
    arrow.style.setProperty('--lean', `${(-Math.atan(slope) * 180 / Math.PI).toFixed(1)}deg`);
  }
  for (const b of all) {
    const y = midOf(b.firstElementChild);
    bend(b, y);
    let shown = 1;
    if (b.parentElement === partsRow) {
      // its place without the shrinking: it shrinks towards the middle of the column, so it is gone before the edge
      const top = b.offsetTop - partsRow.scrollTop, above = over + 4 - top, below = top + b.offsetHeight - (row.height - over - 6);
      if (over) shown = 1 - Math.min(1, Math.max(above, below, 0) / FADE);
      b.style.opacity = shown < 1 ? shown.toFixed(3) : '';
      b.style.scale = shown < 1 ? (.6 + .4 * shown).toFixed(3) : '';
      b.style.transformOrigin = above > below ? 'calc(100% - var(--bubble) / 2) 100%' : 'calc(100% - var(--bubble) / 2) 0';
      b.style.pointerEvents = shown < .3 ? 'none' : '';
    }
    if (b.getAttribute('aria-current') === 'true' && shown > .5) tail = y;
  }
  const own = pop.getBoundingClientRect();
  pop.classList.toggle('no-tail', tail === null || tail < own.top + TAIL_CLEAR || tail > own.bottom - TAIL_CLEAR);
  if (tail !== null) pop.style.setProperty('--tail', `${tail - own.top}px`);
  partsView.classList.toggle('more-above', partsRow.scrollTop > 2);
  partsView.classList.toggle('more-below', partsRow.scrollTop < partsRow.scrollHeight - partsRow.clientHeight - 2);
}
partsRow.addEventListener('scroll', bendBubbles, { passive: true });
/** The arrows at the ends of the parts, for a mouse without a wheel; the keyboard reaches every bubble itself. */
for (const [end, dir] of [['above', -1], ['below', 1]]) {
  const b = button(`parts-more ${end}`, '', () => partsRow.scrollBy({ top: dir * partsRow.clientHeight * .7, behavior: motionLevel(window) === 'low' ? 'auto' : 'smooth' }));
  b.tabIndex = -1;
  b.setAttribute('aria-hidden', 'true');
  b.innerHTML = ICONS.forward;
  partsView.append(b);
}
partsView.prepend(partsRow);

/** One bubble: `key`, `label` and `pic`; `hint` what it stands for, `faint` a picture that is not of what is worn. */
function bubble({ key, label, hint, pic, faint }, go) {
  const b = quietButton('bubble-btn', hint && hint !== label ? named(language(), label, hint) : label, () => { sfx.tick(); go(key); });
  b.dataset.key = key;
  b.classList.toggle('is-faint', !!faint);
  b.append(pic, node('span', 'bubble-name', label));
  return b;
}

/** Pixels: the bubbles' column, the same in a narrow window, and the gap beside the panel; the panel's share of the width. */
const COLUMN = 132, COLUMN_NARROW = 60, GAP = 14, PANEL_SHARE = .52;
/** Under this width the bubbles go without their names. */
const NARROW = 720;
/** A bubble's width in pixels with its name beside it and without: the least and the most while all fit, and where they scroll; and how far the column bends. */
const NAMED = { least: 40, most: 50, scrolled: 46, bend: 36 }, BARE = { least: 34, most: 42, scrolled: 40, bend: 14 };
/** Between two bubbles (dress.css `.parts`). */
const BUBBLE_GAP = 10;
/** The room above the first part and below the last, for the ring of the lit one, while they scroll (dress.css `.is-long`). */
const ROW_PAD = 10;
/** The share of the wall clear above and below the bubbles; and the room of an arrow at an end of the parts, where they fade (dress.css `.is-long`). */
const COLUMN_CLEAR = .1, ARROW = 14;
/** How far inside the arc the arrows stand, in pixels. */
const ARROW_IN = 5;
/** Over how many pixels past an end a part fades out. */
const FADE = 44;
/** `bend` of the bubbles as they are. */
let bent = NAMED.bend;
/** The height the podium was last placed for. */
let arranged = 0;
/** Places the podium and the bubbles; dress.css places the rest from the same widths. */
function arrange() {
  const W = preview.clientWidth, H = preview.clientHeight;
  if (!W || !H) return;
  const narrow = W < NARROW, column = narrow ? COLUMN_NARROW : COLUMN, sizes = narrow ? BARE : NAMED, n = Math.max(bubbles().length, 1);
  const width = Math.round(W * (1 - PANEL_SHARE)) - column - GAP;
  const wall = H - GROUND, edge = Math.max(EDGE, Math.round(wall * COLUMN_CLEAR));
  const fits = (wall - 2 * edge + BUBBLE_GAP) / n - BUBBLE_GAP, scrolls = fits < sizes.least;
  const size = scrolls ? sizes.scrolled : Math.floor(Math.min(sizes.most, fits)), step = size + BUBBLE_GAP;
  const resized = side !== width || spot.clientHeight !== arranged;
  side = width;
  arranged = spot.clientHeight;
  preview.style.setProperty('--spot', `${width}px`);
  preview.style.setProperty('--column', `${column}px`);
  preview.style.setProperty('--edge', `${EDGE}px`);
  preview.style.setProperty('--podium', `${podiumTop()}px`);
  parts.classList.toggle('is-bare', narrow);
  // without its name beside it, a bubble has it as its hint
  for (const b of bubbles()) b.title = narrow ? b.getAttribute('aria-label') : '';
  parts.style.setProperty('--bubble', `${size}px`);
  bent = sizes.bend;
  parts.style.setProperty('--bend', `${bent}px`);
  parts.style.setProperty('--arrow-in', `${ARROW_IN}px`);
  parts.style.setProperty('--clear', `${edge}px`);
  // as many whole parts as there is room for, under the bubble of the figure
  partsView.classList.toggle('is-long', scrolls);
  partsRow.style.height = scrolls ? `${Math.max(1, Math.floor((wall - 2 * edge - step - ROW_PAD - 2 * ARROW) / step)) * step - BUBBLE_GAP + ROW_PAD + 2 * ARROW}px` : '';
  refit(resized);
  if (resized && onPodium) body?.place(width / 2, body.layout?.facing, podiumTop());
  sizer.relayout();
  lightBubble();
}
new ResizeObserver(() => { arrange(); fitChips(); }).observe(preview);
/** Marks the switches longer than their line, and shows the one picked in the middle of them. */
function fitChips() {
  for (const chips of panel.querySelectorAll('.chips')) {
    chips.classList.toggle('is-long', chips.scrollWidth > chips.clientWidth + 1);
    const on = chips.querySelector('[aria-pressed="true"]');
    if (on) chips.scrollLeft = on.offsetLeft - chips.offsetLeft - (chips.clientWidth - on.offsetWidth) / 2;
  }
}

/** Brings a favourite into view on the shelf. */
const showLook = (id) => looksRow.querySelector(`[data-id="${CSS.escape(id ?? '')}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center' });
// the scrollbar shows while the pointer is over its area (dress.css); Chromium repaints it for an attribute, not for :hover
for (const [type, on] of [['pointerenter', true], ['pointerleave', false]]) panel.addEventListener(type, () => panel.toggleAttribute('data-scroll-hover', on));
/** Between two favourites (dress.css `.shelf-row`), and about how wide one is, in pixels. */
const TILE_GAP = 12, TILE = 104;
/** The shelf's ends: an arrow where there are more favourites. It turns by whole ones, and comes to rest on one however it was turned. */
const shelfBox = $('#looksStrip');
const favouriteStrip = strip(shelf, {
  wheel: true, items: () => [...looksRow.querySelectorAll('.tile')], held: () => !!looksRow.querySelector('.is-dragging'),
  ends: (back, forward) => { shelfBox.classList.toggle('more-back', back); shelfBox.classList.toggle('more-forward', forward); },
});
for (const [end, dir] of [['back', -1], ['forward', 1]]) {
  const b = button(`strip-arrow is-${end}`, '', () => favouriteStrip.turn(dir));
  // the keyboard reaches every favourite itself
  b.tabIndex = -1;
  b.setAttribute('aria-hidden', 'true');
  b.innerHTML = ICONS[end];
  shelfBox.append(b);
}
/** As many whole tiles as the row has room for, sharing it out. */
function fitTiles() {
  const room = shelf.clientWidth - 8;
  if (room <= 0) return;
  const shown = Math.max(1, Math.round((room + TILE_GAP) / (TILE + TILE_GAP)));
  shelfBox.style.setProperty('--tile', `${(room + TILE_GAP) / shown - TILE_GAP}px`);
  favouriteStrip.paint();
}
const shelfSize = new ResizeObserver(fitTiles);
shelfSize.observe(shelf);
shelfSize.observe(looksRow);
wheelTurns(panel, (e) => e.target.closest('.chips.is-long'));

/** Whether the choices wait to be drawn until the favourite being renamed or dragged is let go. */
let stale = false;
window.addEventListener('pointerup', () => setTimeout(() => { if (stale) drawChoices(); }));
function drawShelf() {
  stale = !!looksRow.querySelector('.look-name, .is-dragging');
  if (!stale) looksRow.replaceChildren(...favourites.view());
}
/** What the choices are drawn from, besides the figures and the favourites; and what they were last drawn from. */
const choicesOf = () => JSON.stringify([draft.now.skin, draft.worn.skin.figure]);
let chosen = null;
const focusKey = (key) => [...document.querySelectorAll('[data-key]')].find((el) => el.dataset.key === key)?.focus({ preventScroll: true });
/** Draws the bubbles, the panel and the shelf; the focus stays on the same control (`data-key`). */
function drawChoices() {
  drawShelf();
  if (stale) return;
  chosen = choicesOf();
  const scrolledTo = partsRow.scrollTop, lit = parts.querySelector('[aria-current="true"]')?.dataset.key;
  const key = document.activeElement?.dataset.key, pack = packOf(draft.now.skin);
  const slotBubbles = slots.bubbles();
  // the part shown went with its figure
  if (!slotBubbles.some((one) => one.key === at)) at = slotBubbles[0]?.key ?? null;
  partsRow.replaceChildren(...slotBubbles.map((one) => bubble(one, openPart)));
  parts.replaceChildren(...(pack ? [bubble(library.bubble(pack), openLibrary)] : []), partsView);
  // the lit bubble stays where it is on the page
  for (const b of bubbles()) if (b.dataset.key === lit) b.setAttribute('aria-current', 'true');
  partsRow.scrollTop = scrolledTo;
  reshape(() => {
    panel.replaceChildren(...(inLibrary ? library.view() : slots.view(at)));
    arrange();
    fitChips();
    // before the panel starts to grow, while it has its full height
    if (reveal) panel.querySelector(reveal)?.scrollIntoView({ block: 'nearest' });
  });
  leaveBtn.hidden = !(inLibrary && library.inDetail());
  leaveBtn.title = t('bubble.close');
  leaveBtn.setAttribute('aria-label', leaveBtn.title);
  if (key) focusKey(key);
}

/** Draws everything the draft and the figures decide. */
function dressPage() {
  const { skin } = draft.now;
  wearSkin();
  setGlow(preview, glowColor(packOf(skin), skin));
  void showFigure();
  drawActs();
  drawChoices();
}

/* ---------- the World ---------- */

/** The page's own text in the app language; the theme button's title is part of it. */
const showText = () => { applyText(); document.title = t('dress.title'); modeBtn.show(theme); backBtn.textContent = t('dress.backOnPodium'); showPodium(); sizer.el.setAttribute('aria-label', t('dress.size')); };

function onPrefs(m) {
  if (m.theme === 'dark' || m.theme === 'light') savedTheme = m.theme;
  if ((m.theme === 'dark' || m.theme === 'light') && m.theme !== theme) { wearTheme(m.theme); modeBtn.show(theme); drawChoices(); }
  if (typeof m.motion === 'string') { motionChoice = m.motion; setMotionChoice(window, m.motion); body?.set({ motion: m.motion }); }
  if (typeof m.frameRate === 'number' && m.frameRate >= 0) rates.frameRate = m.frameRate;
  if (typeof m.lockFrameRate === 'boolean') rates.lockFrameRate = m.lockFrameRate;
  if (m.sounds && typeof m.sounds === 'object') sfx.configure({ volume: m.sounds.volume });
  if (m.figureScales) figureScales = m.figureScales;
  if (typeof m.onDesktop === 'boolean') onDesktop = m.onDesktop;
  if (!onDesktop) release();
  if (m.skin && typeof m.scale === 'number') hear({ skin: normalizeSkin(m.skin), scale: m.scale });
  if (typeof m.language === 'string' && m.language !== language()) void useLanguage(m.language).then(() => { showText(); dressPage(); });
}
function connect() {
  const ws = new WebSocket(`ws://${location.host}/socket?role=dress`);
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'init' || m.t === 'prefs') onPrefs(m);
    if (m.t === 'figure') cameOut(m);
    if (m.t === 'init' || m.t === 'figures') void loadPacks();
    if (m.t === 'init') { void favourites.load(); announcePainted(); }
  };
  ws.onclose = () => { if (!stop.signal.aborted) setTimeout(connect, 2000); };
}
void useLanguage().then(() => { showText(); draftChanged(); connect(); });

/* ---------- frames ---------- */
/** The halo of a body in about the wall's colour, as on the desktop (pet-app.js): how wide, how far it is on (0–1), and until
 *  when (performance.now(), ms) there is none, a figure being switched. */
const HALO_REACH = 7;
let haloK = 0, haloAfter = -Infinity;
function stepHalo(dt) {
  const want = melted && body?.pack === 'coo' ? 1 : 0;
  haloK = Math.abs(want - haloK) < .02 ? want : haloK + (want - haloK) * approachShare(6, dt);
  body?.setHalo(performance.now() < haloAfter ? 0 : haloK * HALO_STRENGTH, HALO_REACH);
}
/** The last error the frame loop logged, so one that keeps recurring is reported once, not per frame. */
let frameErr = null;
/**
 * The preview's frames come as the pet window's do (pet-app.js `frame`): `frameRate` a second while the body moves (its
 * layout's `moving`) or changes figure or look, and always while `lockFrameRate` is on, RESTING_FPS otherwise.
 */
function frame(steps) {
  try {
    const passed = steps.reduce((sum, dt) => sum + dt, 0);
    steps.forEach((dt, i) => body?.tick(dt, i === steps.length - 1));
    stepHalo(passed);
    placeNote();
    const l = body?.layout;
    spot.style.cursor = l?.cursor ?? '';
    if (body && drawn.step(passed)) { scaledAt = performance.now(); body.set({ bounds: bounds() }); }
    else if (l && !l.moving && !l.pressing) learnReach(l.box);
  } catch (err) {
    // a throwing step must not take the loop with it: the next frame is only asked for after this returns, and
    // without it the preview freezes for good (a broken figure throws again on every frame it draws)
    const msg = err?.message ?? String(err);
    if (msg !== frameErr) { frameErr = msg; console.error(err); }
  }
  const full = rates.lockFrameRate || !!body?.layout?.moving || drawn.moving || performance.now() < smoothUntil;
  return { fps: full ? rates.frameRate : RESTING_FPS, refresh: full };
}
runFrames(frame);
