/**
 * The 形象库 of the dressing page: every installed figure, wherever it came from, to try on with a click, and a page
 * for each with what it is, everything it tells the bot (src/pack-info.ts), and how to take it away.
 */
import { easeHeight } from './fold.js';
import { motionTiming } from './motion-frames.js';
import { motionLevel } from './motion-level.js';
import { matchesText } from './search.js';
import { button, node, quietButton, textButton } from './dress-parts.js';
import { cooPicture } from './dress-slots.js';
import { removeWords } from './dress-import.js';
import { language, nameIn, t } from './i18n.js';
import { ICONS } from './ui.js';

/** From how many figures on the library has a search field. */
const SEARCH_FROM = 12;
/** The sources the list can be narrowed to; the built-in figures are under 「全部」 only. */
const SOURCES = ['imported', 'workshop'];
const fromWorkshop = (p) => p.source === 'workshop';

/**
 * `page`: { packs(), status(), skin() (the draft's), worn() (the id of the figure the pet wears), tryOn(pack), import(),
 * remove(pack), host (what the settings window around the page can show, appearance.js `hostWorkshop`; null without one), redraw(),
 * reshape(change, time) (runs a change of what the panel shows and eases it to its new height), opened() (the page of one figure took
 * the list's place) }.
 */
export function createLibrary(page) {
  /** `source`: the one of SOURCES the list shows alone, or null. */
  let source = null, words = '', details = null, info = null, reads = 0;
  /** Which of the kinds of `info.told` is shown. */
  let told = 0;

  const picture = (pack, cls = 'tile-pic') => {
    const pic = node('span', cls);
    if (pack.id === 'coo') pic.innerHTML = cooPicture(page.skin());
    else if (pack.thumb) pic.append(Object.assign(node('img'), { src: pack.base + pack.thumb, alt: '', loading: 'lazy' }));
    else pic.innerHTML = ICONS.boxes;
    return pic;
  };

  function show(pack) {
    details = pack.id;
    info = null;
    told = 0;
    page.redraw();
    page.opened();
    void read();
  }
  /** Reads what the figure shown tells the bot. */
  async function read() {
    const id = details, mine = ++reads;
    const got = await fetch(`/api/figures/info?${new URLSearchParams({ id })}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (mine !== reads || details !== id) return;
    info = got ?? { failed: true };
    page.redraw();
  }

  /** The mark on a figure from the Workshop, which opens the item's page where the settings window can show it. */
  function workshopMark(item) {
    const mark = page.host ? quietButton('tile-act at-foot', t('library.openItem'), () => page.host.item(item)) : node('span', 'tile-act at-foot');
    mark.innerHTML = ICONS.steam;
    return mark;
  }

  function card(pack) {
    const box = node('div', 'figure-card');
    const b = textButton('tile figure', '', () => page.tryOn(pack));
    b.dataset.key = `figure:${pack.id}`;
    const name = nameIn(pack.name), worn = page.worn() === pack.id, pic = picture(pack);
    // it can still be tried on: that is how one that failed once comes back
    const failed = page.status().problems.find((p) => p.pack === pack.id)?.reason;
    if (failed) b.title = failed;
    b.setAttribute('aria-label', [name, worn && t('library.using'), failed].filter(Boolean).join(' · '));
    b.classList.toggle('is-unloaded', !!failed);
    if (worn) pic.append(Object.assign(node('span', 'using'), { innerHTML: ICONS.check }));
    b.setAttribute('aria-pressed', String(page.skin().figure === pack.id));
    b.append(pic, node('span', 'tile-name', name));
    const more = quietButton('tile-act at-top', t('library.details', { name }), () => show(pack));
    more.innerHTML = ICONS.info;
    box.append(b, more);
    if (fromWorkshop(pack)) box.append(workshopMark(pack.item));
    return box;
  }

  /** A figure that did not load: what it looks like, and why it cannot be picked in its hint. */
  function unloadedCard(p) {
    const name = p.name ? nameIn(p.name) : p.dir;
    const b = textButton('tile figure is-unloaded', '', () => {});
    b.dataset.key = `unloaded:${p.dir}`;
    b.title = p.reason;
    b.setAttribute('aria-disabled', 'true');
    b.setAttribute('aria-label', name + t('import.reason', { reason: p.reason }));
    b.append(picture({ base: '', thumb: p.thumb }), node('span', 'tile-name', name));
    const box = node('div', 'figure-card');
    box.append(b);
    if (fromWorkshop(p)) box.append(workshopMark(p.dir));
    return box;
  }

  /** The figures the filter and the search leave, those that did not load last. */
  function tiles() {
    const box = node('div', 'tiles figures');
    const left = (list) => list.filter((p) => (!source || p.source === source)
      && matchesText(words, ...Object.values(p.name ?? {}), p.author, p.id ?? p.dir));
    box.append(...left(page.packs()).map(card), ...left(unloaded()).map(unloadedCard));
    // nothing is said before the figures were read
    return box.childElementCount || !page.packs().length ? box : node('p', 'empty', t('library.none'));
  }

  const unloaded = () => page.status().problems.filter((p) => !p.pack);

  function list() {
    const packs = [...page.packs(), ...unloaded()], out = [], bar = node('div', 'library-bar');
    const has = SOURCES.filter((s) => packs.some((p) => p.source === s));
    if (!has.includes(source)) source = null;
    if (has.length) {
      const chips = bar.appendChild(node('div', 'chips'));
      chips.setAttribute('role', 'group');
      for (const s of [null, ...has]) {
        const b = textButton('chip', t(`library.${s ?? 'all'}`), () => { source = s; page.redraw(); });
        b.dataset.key = `source:${s}`;
        b.setAttribute('aria-pressed', String(source === s));
        chips.append(b);
      }
    }
    let shown = tiles();
    if (packs.length >= SEARCH_FROM) {
      const input = Object.assign(node('input', 'search'), { type: 'search', value: words, placeholder: t('library.search') });
      input.setAttribute('aria-label', input.placeholder);
      input.dataset.key = 'search';
      input.addEventListener('input', () => { words = input.value; const next = tiles(); page.reshape(() => shown.replaceWith(next)); shown = next; });
      bar.append(input);
    } else words = '';
    if (page.status().importable) bar.append(textButton('btn', t('import.title'), page.import));
    if (bar.childElementCount) out.push(bar);
    out.push(shown);
    return out;
  }

  /** Everything the figure tells the bot, as written, one kind of it at a time. */
  function technical() {
    const box = node('section', 'tech'), head = box.appendChild(node('div', 'tech-head'));
    const title = head.appendChild(node('div', 'tech-title'));
    title.append(node('h2', 'part-title', t('library.tech')));
    if (!info) { box.append(node('p', 'empty', t('import.reading'))); return box; }
    if (info.failed) { box.append(node('p', 'empty', t('import.offline')), textButton('btn', t('library.again'), () => { info = null; page.redraw(); void read(); })); return box; }
    const about = title.appendChild(node('span', 'tech-about'));
    about.innerHTML = ICONS.info;
    about.title = t('library.techLead', { n: info.chars.toLocaleString(language()) });
    about.setAttribute('role', 'img');
    about.setAttribute('aria-label', about.title);
    const chips = head.appendChild(node('div', 'chips'));
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', t('library.tech'));
    info.told.forEach(({ title }, i) => {
      const b = textButton('chip', title, () => pick(i));
      b.dataset.key = `told:${i}`;
      chips.append(b);
    });
    const ul = node('ul', 'told');
    const fill = () => {
      [...chips.children].forEach((b, i) => b.setAttribute('aria-pressed', String(told === i)));
      ul.replaceChildren(...(info.told[told]?.lines ?? []).map((line) => node('li', '', line)));
      ul.scrollTop = 0;
    };
    // as the settings window's detail pages switch: the frame and the panel around it go to their new heights together, and the lines fade in
    const pick = (i) => {
      const was = ul.offsetHeight;
      told = i;
      page.reshape(fill, 'slow');
      easeHeight(ul, was, 'slow');
      if (motionLevel(window) !== 'low') for (const line of ul.children) line.animate([{ opacity: 0 }, { opacity: 1 }], motionTiming(ul, 'slow'));
      chips.children[i].scrollIntoView({ block: 'nearest', inline: 'center' });
    };
    fill();
    box.append(ul);
    return box;
  }

  function detail(pack) {
    const head = node('div', 'figure-detail'), text = node('div', 'figure-detail-text');
    const title = text.appendChild(node('div', 'figure-detail-title')), acts = node('div', 'figure-detail-acts');
    title.append(node('h2', '', nameIn(pack.name)), acts);
    const act = (icon, label, go, cls = '') => { const b = button(`tile-act ${cls}`, label, go); b.innerHTML = icon; acts.append(b); };
    if (pack.item && page.host) act(ICONS.steam, t('library.openItem'), () => page.host.item(pack.item));
    if (pack.source === 'imported' && page.host) act(ICONS.upload, t('library.publish'), () => page.host.publish(pack.id));
    if (pack.removable) act(ICONS.trash, t(`${removeWords(pack)}.go`), () => page.remove(pack), 'danger');
    text.append(node('p', 'tile-note', [pack.author, pack.version].filter(Boolean).join(' · ')));
    if (pack.summary) text.append(node('p', 'figure-detail-summary', nameIn(pack.summary)));
    const facts = node('dl', 'facts');
    for (const { id, label, value } of info?.facts ?? []) {
      if (id === 'author' || id === 'version') continue;
      const fact = facts.appendChild(node('div'));
      fact.append(node('dt', '', label), node('dd', '', value));
    }
    text.append(facts);
    head.append(picture(pack), text);
    return [head, technical()];
  }

  return {
    /** The bubble of the figure being dressed (dress.js `bubble`). */
    bubble(pack) {
      return { key: 'library', label: t('dress.changeFigure'), hint: nameIn(pack.name), pic: picture(pack, 'bubble-pic is-whole') };
    },
    view() {
      const pack = details && page.packs().find((p) => p.id === details);
      if (!pack) details = null;
      return pack ? detail(pack) : list();
    },
    /** Whether `view` drew the page of one figure. */
    inDetail: () => details !== null,
    /** Leaves the page of one figure for the list; returns its id. */
    leave() { const id = details; details = null; return id; },
  };
}
