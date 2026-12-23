/**
 * The page's side of a figure pack's body (Coo's too): the pack's code runs inside a sandboxed frame
 * (`/figure-frame`, figure-frame.js) that fills `layer`, laid over the page's stage under its bubbles
 * and buttons. The page drives it once a frame (`tick`), forwards the pointer, asks it to do things,
 * and reads back where it is (`layout`), what happened to it (`onEvent`) and what it wants heard
 * (`onSound`).
 *
 * The pack's code is not trusted, so the page holds the line here:
 * - the body's box is kept inside the stage and to the most the kit itself ever stretches a body
 *   (BOX_MAX), and only its hit circles inside that box take the pointer: a pack cannot spread
 *   its clickable area over the screen and swallow clicks meant for the windows underneath;
 * - a touch (poke, pat, pick-up, throw) counts only right after the page passed it pointer input
 *   (TOUCH_MS), and a crash only after a throw: a pack cannot make up touches that wake the bot;
 * - a touch carries on only the fields a touch has (readTouch): the page sends it to the World as a message of
 *   its own, and a pack cannot put another message's type or text into it;
 * - the bubble's spot and the hover buttons' point stay on the stage;
 * - the windows on the desktop, and where the displays lie, go only to a pack whose manifest `needs` them, and only
 *   a pack that `needs` `displays` may ask for the pet to be moved to one.
 *
 * `onError(err)` is called when the pack's code fails after it was ready; before that the returned
 * promise rejects. Either way the frame is gone.
 */
import { language, t } from './i18n.js';

/**
 * How long a body may take to load. A pack whose factory has not returned by then is taken as broken: its scripts or textures
 * did not load. One that has returned its body and is still loading images is shown as it is, since api 2 lets a pack go on
 * loading after it returned.
 */
const READY_MS = 20_000;
/** What the body advances by in a frame drawn before it is shown, in seconds. */
const FIRST_STEP = 1 / 60;
/**
 * The longest side of a body's box, in 256-unit squares at the body's scale: the kit squashes a body up to 1.33
 * wide and stretches it to 1.5 tall (squash, drag stretch and breath together), and a box turned any way grows by √2.
 * A pack that draws larger than the kit's square says how much larger in its manifest (`intrinsicScale`).
 */
const BOX_MAX = 1.5 * Math.SQRT2;
/**
 * How long after the page passed pointer input a body may report a touch. The body answers in the frame after the
 * input, a few tens of milliseconds at the resting frame rate; a second covers a frame held up by a stalled page.
 */
const TOUCH_MS = 1000;
const TOUCHES = new Set(['poke', 'pet', 'grab', 'drop', 'throw', 'crash']);
/**
 * How far around the body's box the halo reaches, as a share of the box's width and height each side (the SVG filter
 * region the halo had before bodies moved into their frame), and at least HALO_REACH pixels, the drop shadows' spread.
 * Drawn with a CSS filter over the whole stage, the halo blurs the full window on every frame the body redraws: on a
 * Mac, where it is always on, that kept the GPU busy at 60 to 90 percent behind the whale.
 */
const HALO_PAD = .4, HALO_REACH = 24;

const num = (v, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const clampTo = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * A body's layout report as the page takes it (`size`: the stage, { W, H, S }; `scale`: the pack's `intrinsicScale`):
 * numbers where numbers belong, and the limits above. A box past the longest side keeps its middle.
 * `y`, where a body that stands off the floor has its feet, is kept only when the body gives one.
 */
export function readLayout(l, size, scale) {
  if (!l || typeof l !== 'object') return null;
  const { W, H, S } = size, side = 256 * S * BOX_MAX * scale;
  const b = l.box ?? {};
  const bw = Math.max(0, num(b.w)), bh = Math.max(0, num(b.h));
  const w = Math.min(bw, side), h = Math.min(bh, side);
  const x0 = clampTo(num(b.x) + (bw - w) / 2, -w, W), y0 = clampTo(num(b.y) + (bh - h) / 2, -h, H);
  const box = { x: Math.max(0, x0), y: Math.max(0, y0), w: Math.min(W, x0 + w) - Math.max(0, x0), h: Math.min(H, y0 + h) - Math.max(0, y0) };
  const pt = (p) => ({ x: clampTo(num(p?.x), 0, W), y: clampTo(num(p?.y), 0, H) });
  return {
    x: clampTo(num(l.x, W / 2), 0, W), ...(typeof l.y === 'number' && Number.isFinite(l.y) ? { y: clampTo(l.y, 0, H) } : {}), facing: l.facing === -1 ? -1 : 1, mode: typeof l.mode === 'string' ? l.mode.slice(0, 32) : 'idle',
    busy: !!l.busy, moving: !!l.moving, pressing: !!l.pressing,
    cursor: l.cursor === 'grab' || l.cursor === 'grabbing' ? l.cursor : '',
    box,
    hit: (Array.isArray(l.hit) ? l.hit : []).map((c) => ({ x: num(c?.x), y: num(c?.y), r: Math.max(0, num(c?.r)) })),
    bubble: pt(l.bubble), ...(l.head && Number.isFinite(l.head.x) && Number.isFinite(l.head.y) && { head: pt(l.head) }), side: sideOf(l.side, pt, side / 2),
  };
}

/** The point the hover buttons sit beside and how far the body reaches from where it stands, each side at most `most`; a side not given reaches as far as `reach`. */
function sideOf(s, pt, most) {
  const reach = clampTo(num(s?.reach), 0, most);
  return { ...pt(s), reach, reachLeft: clampTo(num(s?.reachLeft, reach), 0, most), reachRight: clampTo(num(s?.reachRight, reach), 0, most) };
}

/** Whether stage point `p` is on a body with `layout` (readLayout's): in its box and in one of its hit circles. */
export function onBody(layout, p) {
  const b = layout?.box;
  if (!b || p.x < b.x || p.y < b.y || p.x > b.x + b.w || p.y > b.y + b.h) return false;
  return layout.hit.some((c) => Math.hypot(p.x - c.x, p.y - c.y) < c.r);
}

/**
 * One axis of the halo's window: `pad` either side of a box `len` long from `from`, in whole pixels on a stage `end`
 * long. `held` ({ lo, hi }, that axis of the window shown) is kept while each of its ends is at least half the pad
 * past the box, or on the stage's edge where that is nearer, and at most half the pad past where the window would end now.
 */
function haloSpan(from, len, pad, end, held) {
  const lo = Math.max(0, Math.floor(from - pad)), hi = Math.min(end, Math.ceil(from + len + pad));
  const kept = held && held.lo <= Math.max(0, from - pad / 2) && held.lo >= lo - pad / 2
    && held.hi >= Math.min(end, from + len + pad / 2) && held.hi <= hi + pad / 2;
  return kept ? held : { lo, hi };
}

/**
 * The window the halo is drawn in for a body with `layout` (readLayout's) on a `size` stage: its box with HALO_PAD
 * around it, and at least HALO_REACH, three times the halo's `reach`, or the pack's `effects` reach (`fx`, in 256-unit
 * squares), in whole pixels inside the stage; null when there is no box to draw around.
 *
 * With `held`, the window shown last frame, each axis keeps its ends while the box has moved or changed by less than
 * half that room (haloSpan). Moving the window shifts the body inside it by a device pixel on a scaled display, so a
 * body whose outline changes every frame (breath, a swinging tail) would shake. Half the room is at least 1.5 times
 * the halo's reach, three standard deviations of its outer blur (a CSS shadow's blur has a standard deviation of half
 * its radius), so the glow is not cut; a pack's effects are seen to half their reach or more.
 */
export function haloRect(layout, size, reach = 7, fx = 0, held = null) {
  const b = layout?.box;
  if (!b || !(b.w > 0) || !(b.h > 0)) return null;
  // the drop shadows spread about three times their blur: a wider halo needs a wider window
  const room = Math.max(HALO_REACH, reach * 3, clampTo(num(fx), 0, BOX_MAX) * 256 * size.S);
  const across = haloSpan(b.x, b.w, Math.max(room, b.w * HALO_PAD), Math.ceil(size.W), held && { lo: held.x, hi: held.x + held.w });
  const down = haloSpan(b.y, b.h, Math.max(room, b.h * HALO_PAD), Math.ceil(size.H), held && { lo: held.y, hi: held.y + held.h });
  const w = across.hi - across.lo, h = down.hi - down.lo;
  return w > 0 && h > 0 ? { x: across.lo, y: down.lo, w, h } : null;
}

/**
 * A touch a body reports, as the page passes it on: its kind and what the contract gives one (figure-frame.js: where
 * a drop or throw ended, and how far down for a drop of a body that stands off the floor, whether it woke the body or
 * found it asleep, the part a poke landed on), and nothing else the body put in it.
 */
export function readTouch(d) {
  return {
    kind: String(d.kind),
    ...(typeof d.x === 'number' && Number.isFinite(d.x) && { x: d.x }),
    ...(typeof d.y === 'number' && Number.isFinite(d.y) && { y: d.y }),
    ...(d.woke === true && { woke: true }), ...(d.asleep === true && { asleep: true }),
    ...(typeof d.part === 'string' && { part: d.part }),
  };
}

/**
 * Which touches a body reports are taken: `input(now)` when the page passes it pointer input, `take(kind, now)`
 * for each touch it reports (ms clock).
 */
export function touchGate() {
  let inputAt = -Infinity, thrown = false;
  return {
    input(now) { inputAt = now; },
    take(kind, now) {
      if (!TOUCHES.has(kind)) return false;
      if (kind === 'crash' ? !thrown : now - inputAt > TOUCH_MS) return false;
      thrown = kind === 'throw';
      return true;
    },
  };
}

/**
 * `scheme` as `pack` knows it: one of its presets, else each axis's option in it, the axis's first where it names
 * one the pack does not have (an update of the pack took it away). The pack's own code only ever gets these.
 */
export function knownScheme(pack, scheme) {
  if (pack.presets.some((p) => p.id === scheme)) return scheme;
  const parts = String(scheme ?? '').split('-');
  return pack.axes.map((a, i) => (a.options.some((o) => o.id === parts[i]) ? parts[i] : a.options[0].id)).join('-');
}

/**
 * `pack`: the entry of `/api/figures`; `start`: { x, facing, enter, skin }; `bounds`: { W, H, floorY, S };
 * `theme`: 'dark' | 'light'. Resolves to the body once it has drawn a frame with none of its `loadImage` calls under way, or
 * after READY_MS; until then it is not visible. `signal` cancels the load, which then resolves to null.
 * `onDisplay(id)`: the body asks to be moved to that display; resolves to `{ dx, dy }` once the stage has the new
 * bounds, or to null when it stays. `settled` below says when the body has drawn there.
 */
export function loadBody({ layer, pack, start, theme, bounds, onEvent, onSound, onError, onDisplay, signal }) {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.className = 'figure-frame';
    // the server lets the frame fetch the files of the pack it names (an installed one)
    frame.src = `/figure-frame?pack=${encodeURIComponent(pack.id)}`;
    // the frame's window onto the stage: all of it, or with the halo on, the halo's rect around the body (haloRect)
    const clip = document.createElement('div');
    clip.className = 'figure-clip';
    clip.style.opacity = '0';
    clip.appendChild(frame);
    let haloAt = '', haloShown = null;
    let ready = false, shown = false, gone = false, seq = 0, size = bounds;
    let layout = null, z = null, words = null;
    const touches = touchGate();
    const waits = new Map();
    /** Ticks sent and answered (one `frame` each, in order), and what `settled` waits for: the answer to tick `at`, the first one drawn after the call. */
    let ticks = 0, frames = 0, drawn = null;
    const post = (m) => { if (!gone) frame.contentWindow?.postMessage(m, '*'); };
    const timer = setTimeout(() => { if (ready) show(); else fail(new Error(t('figure.notReady', { seconds: READY_MS / 1000 }))); }, READY_MS);
    signal.addEventListener('abort', () => { close(); resolve(null); });
    const draw = () => post({ t: 'draw', dt: FIRST_STEP });

    function show() {
      shown = true;
      clearTimeout(timer);
      clip.style.opacity = '';
      resolve(body);
    }

    function close() {
      if (gone) return;
      gone = true;
      clearTimeout(timer);
      removeEventListener('message', onMessage);
      clip.remove();
      for (const done of waits.values()) done();
      waits.clear();
      drawn?.done();
      drawn = null;
    }
    function fail(err) {
      if (gone) return;
      close();
      if (shown) onError?.(err); else reject(err);
    }

    const body = {
      pack: pack.id,
      get layout() { return layout; },
      /** The frame's window on the stage, for animating the body as a whole (swap-motion.js); its inline style is the halo's. */
      get el() { return clip; },
      get z() { return z; },
      /** The words of the pack's vocabulary its body said it knows, or null when it did not say. */
      get words() { return words; },
      /** Whether stage point `p` is on the body. */
      hit: (p) => onBody(layout, p),
      /** Advances the body `dt` seconds; with `draw` false (the pet window is hidden) it need not draw. */
      tick(dt, draw = true) {
        if (!ready) return;
        ticks++;
        if (drawn && draw) drawn.at ??= ticks;
        post({ t: 'tick', dt, draw });
      },
      do: (word) => post({ t: 'do', word }),
      walk: (x, run, id) => post({ t: 'walk', x, run, id }),
      /** One of the pack's own targets, `{ to, run, params }` as the World checked it. */
      move: (args, id) => post({ t: 'move', args, id }),
      /** Whether the pack asked for the windows (`setWindows`). */
      needsWindows: Array.isArray(pack.needs) && pack.needs.includes('windows'),
      /** The windows (`{ ledges, windows }` in stage pixels, or null), passed on only when the pack asked for them. */
      setWindows(desk) { if (body.needsWindows) post({ t: 'windows', ledges: desk?.ledges ?? null, windows: desk?.windows ?? null }); },
      /** Whether the pack asked for the displays (`setDisplays`, `onDisplay`). */
      needsDisplays: Array.isArray(pack.needs) && pack.needs.includes('displays'),
      /** The displays (host/displays.cjs), passed on only when the pack asked for them. */
      setDisplays(displays) { if (body.needsDisplays) post({ t: 'displays', displays }); },
      /** Resolves once the body has drawn with all it was told before this call, or is gone. */
      settled() {
        return gone ? Promise.resolve() : new Promise((done) => { drawn = { at: null, done }; });
      },
      stopWalk: (id) => post({ t: 'stop-walk', id }),
      /** `type`: down, move, up, cancel, leave; `p` in stage pixels with `t` (ms). */
      pointer(type, p) { if (type !== 'leave') touches.input(performance.now()); post({ t: 'pointer', type, p }); },
      drop(p) { touches.input(performance.now()); post({ t: 'drop', p }); },
      shift: (dx, dy) => post({ t: 'shift', dx, dy }),
      place: (x, facing, y) => post({ t: 'place', x, facing, ...(typeof y === 'number' ? { y } : {}) }),
      /** The page's states (see the kit's `set`), and `bounds` when the stage changed size. */
      set(state) { if (state.bounds) size = state.bounds; post({ t: 'set', state }); },
      cue: (kind) => post({ t: 'cue', kind }),
      talk: () => post({ t: 'talk' }),
      setScheme(id, o = {}) {
        if (gone) return Promise.resolve();
        const s = ++seq;
        post({ t: 'scheme', id: knownScheme(pack, id), fade: o.fade ?? 0, seq: s });
        return new Promise((done) => waits.set(s, done));
      },
      /**
       * The light halo behind the body (pet-app's backdrop), as a CSS filter on the frame's window cut down to
       * the body's surroundings (haloRect), so it blurs only those; a `k` or `reach` of 0 removes it. Called once a frame: it follows the body.
       */
      setHalo(k, reach) {
        const r = haloShown = k && reach > 0 ? haloRect(layout, size, reach, pack.effects?.reach, haloShown) : null;
        const c = r ? `rgba(184,184,184,${k.toFixed(2)})` : '';
        // two blurs, the inner one 3/7 of the outer (the halo's look at the default reach of 7)
        const inner = Math.max(1, Math.round(reach * 3 / 7));
        const at = r ? `${r.x},${r.y},${r.w},${r.h},${c},${reach}` : '';
        if (at === haloAt) return;
        haloAt = at;
        if (!r) { clip.removeAttribute('style'); frame.removeAttribute('style'); return; }
        Object.assign(clip.style, { inset: 'auto', left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px`, overflow: 'hidden', filter: `drop-shadow(0 0 ${inner}px ${c}) drop-shadow(0 0 ${reach}px ${c})` });
        // the frame keeps the stage's size and place, so the body inside it neither moves nor resizes
        Object.assign(frame.style, { inset: 'auto', left: `${-r.x}px`, top: `${-r.y}px`, width: `${size.W}px`, height: `${size.H}px` });
      },
      dispose: close,
    };

    async function onMessage(e) {
      if (e.source !== frame.contentWindow) return;
      const m = e.data || {};
      if (m.t === 'loaded' && !ready) {
        try {
          const model = pack.model ? await (await fetch(new URL(pack.base + pack.model, location.href))).json() : null;
          post({
            t: 'init', entry: new URL(pack.base + pack.entry, location.href).href, export: pack.export,
            base: new URL(pack.base, location.href).href, model, scheme: knownScheme(pack, start.scheme), start: { x: start.x, facing: start.facing, enter: start.enter, skin: start.skin }, theme, bounds: size,
            language: language(),
          });
        } catch (err) { fail(err); }
      } else if (m.t === 'ready' && !ready) {
        ready = true;
        z = typeof m.z === 'string' ? m.z : null;
        // only the manifest's words matter, and the list goes on to the World
        if (Array.isArray(m.words)) words = pack.vocab.map((w) => w.id).filter((id) => m.words.includes(id));
        draw();
      } else if (m.t === 'settled' && !shown) {
        draw();
      } else if (m.t === 'drawn' && !shown) {
        layout = readLayout(m.layout, size, pack.intrinsicScale);
        z = typeof m.z === 'string' ? m.z : null;
        if (!m.loading) show();
      } else if (m.t === 'frame' && shown) {
        layout = readLayout(m.layout, size, pack.intrinsicScale);
        z = typeof m.z === 'string' ? m.z : null;
        if (++frames === drawn?.at) { drawn.done(); drawn = null; }
        for (const s of Array.isArray(m.sounds) ? m.sounds : []) {
          if (typeof s?.name === 'string') onSound?.(s.name.slice(0, 64), typeof s.kind === 'string' ? s.kind : '', ...(Array.isArray(s.args) ? s.args.filter((a) => typeof a === 'number' || typeof a === 'boolean') : []));
        }
        for (const ev of Array.isArray(m.events) ? m.events : []) {
          if (!ev || typeof ev.kind !== 'string') continue;
          const d = ev.detail && typeof ev.detail === 'object' ? ev.detail : {};
          // a touch only right after real pointer input, a crash only after a throw
          if (ev.kind === 'touch' && !touches.take(d.kind, performance.now())) continue;
          onEvent?.(ev.kind, ev.kind === 'touch' ? readTouch(d) : d);
        }
      } else if (m.t === 'display') {
        const to = shown && body.needsDisplays ? await onDisplay?.(String(m.id)) : null;
        post({ t: 'display-moved', seq: m.seq, to: to ? { dx: to.dx, dy: to.dy } : null });
      } else if (m.t === 'scheme') {
        z = typeof m.z === 'string' ? m.z : null;
        waits.get(m.seq)?.();
        waits.delete(m.seq);
      } else if (m.t === 'error') {
        fail(new Error(m.message));
      }
    }
    addEventListener('message', onMessage);
    layer.appendChild(clip);
  });
}
