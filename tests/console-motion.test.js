// @vitest-environment jsdom
/** The settings window's reflow motion (`console/base/motion.ts`). jsdom lays nothing out and animates nothing, so both are stubbed. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fold, measureReflow, steadiest } from '../console/base/motion.ts';

const tops = new Map();
const rect = (top) => ({ top, bottom: top + 40, left: 0, right: 100, width: 100, height: 40 });
let played = [];
function item(key, top) {
  const el = document.createElement('div'); el.className = 'item'; el.dataset.key = key; tops.set(el, top);
  return el;
}
function stubLayout() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () { return tops.has(this) ? rect(tops.get(this)) : rect(0); });
  HTMLElement.prototype.animate = function (frames, options) { const animation = { id: options?.id ?? '', frames, options, finished: new Promise(() => {}), cancel() {} }; played.push([this, animation]); return animation; };
  HTMLElement.prototype.getAnimations = () => [];
}
afterEach(() => { vi.restoreAllMocks(); delete HTMLElement.prototype.animate; delete HTMLElement.prototype.getAnimations; tops.clear(); played = []; document.body.replaceChildren(); });

describe('measureReflow', () => {
  it('lets what went leave sideways first, then slides the rest into the gap and new items in', () => {
    stubLayout();
    const list = document.createElement('div'); document.body.append(list);
    const a = item('a', 0), b = item('b', 50), c = item('c', 100);
    list.append(a, b, c);
    const reflow = measureReflow(list, '.item', el => el.dataset.key);
    b.remove(); tops.set(c, 50);
    const d = item('d', 100); list.append(d);
    reflow.play();
    const of = (el) => played.find(([target]) => target === el)?.[1];
    expect(of(a)).toBeUndefined();
    const ghost = list.querySelector('.motion-ghost');
    expect(ghost.dataset.key).toBeUndefined();
    expect(ghost.inert).toBe(true);
    expect(ghost.style.top).toBe('50px');
    expect(of(ghost).frames[1]).toMatchObject({ opacity: 0, transform: 'translateX(24px)' });
    // The rest wait in place until what went has left; new items take their final places, so they
    // wait until the rest have (nearly) arrived.
    expect(of(c).frames[0]).toEqual({ transform: 'translate(0px, 50px)' });
    expect(of(c).options).toMatchObject({ delay: 150, fill: 'backwards' });
    expect(of(d).frames[0]).toMatchObject({ opacity: 0, transform: 'translateX(-24px)' });
    expect(of(d).options.delay).toBeGreaterThan(150 + 140);
  });
  it('lets items that change places leave and arrive instead of sliding through the others', () => {
    stubLayout();
    const list = document.createElement('div'); document.body.append(list);
    const a = item('a', 0), b = item('b', 50), c = item('c', 100);
    list.append(a, b, c);
    const reflow = measureReflow(list, '.item', el => el.dataset.key);
    list.prepend(c); tops.set(c, 0); tops.set(a, 50); tops.set(b, 100);
    reflow.play();
    const of = (el) => played.find(([target]) => target === el)?.[1];
    expect(of(a).frames[0]).toEqual({ transform: 'translate(0px, -50px)' });
    expect(of(b).frames[0]).toEqual({ transform: 'translate(0px, -50px)' });
    expect(of(c).frames[0]).toMatchObject({ opacity: 0 });
    expect(list.querySelector('.motion-ghost').style.top).toBe('100px');
  });
  it('finds the longest increasing run', () => {
    expect(steadiest([2, 0, 1])).toEqual([0, 1]);
    expect(steadiest([0, 1, 2])).toEqual([0, 1, 2]);
    expect(steadiest([3, 1, 2, 0, 4])).toEqual([1, 2, 4]);
    expect(steadiest([])).toEqual([]);
  });
  it('does nothing for a first render or at low motion', () => {
    stubLayout();
    const list = document.createElement('div'); document.body.append(list);
    measureReflow(list, '.item', el => el.dataset.key).play();
    list.append(item('a', 0));
    measureReflow(list, '.item', el => el.dataset.key).play();
    expect(played).toEqual([]);
    window.matchMedia = () => ({ matches: true });
    const reflow = measureReflow(list, '.item', el => el.dataset.key);
    list.firstElementChild.remove(); reflow.play();
    expect(list.querySelector('.motion-ghost')).toBeNull();
    delete window.matchMedia;
  });
});

describe('fold', () => {
  /** A list under its head in a grid with an 8 px row gap; heights and margins as the stylesheet would give them. */
  function grid() {
    stubLayout();
    const box = document.createElement('div'), head = item('head', 0), list = item('list', 48);
    box.append(head, list); document.body.append(box);
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get() { return this.hidden ? 0 : 40; } });
    const values = new Map([[box, { display: 'grid', rowGap: '8px' }], [head, { marginBottom: '2px' }], [list, { opacity: '1', transform: 'none', height: '40px' }]]);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => {
      const own = values.get(el) ?? {};
      return { display: 'block', rowGap: '0px', ...own, getPropertyValue: (name) => own[name] ?? (/^--/.test(name) ? '' : '0px') };
    });
    return { head, list, values };
  }
  afterEach(() => { delete HTMLElement.prototype.offsetHeight; });
  it('closes a grid row gap along with the list under it', () => {
    const { head, list } = grid();
    fold(list, false);
    const above = played.find(([el]) => el === head)[1];
    expect(above.frames).toEqual([{ marginBottom: '2px' }, { marginBottom: '-6px' }]);
  });
  it('measures the size it moves with, its content\'s margins held inside', () => {
    const { list, values } = grid();
    list.style.overflow = 'visible';
    const held = { opacity: '1', transform: 'none' };
    Object.defineProperty(held, 'height', { get: () => list.style.overflow === 'hidden' ? '46px' : '40px' });
    values.set(list, held);
    vi.mocked(window.getComputedStyle).mockImplementation((el) => new Proxy(values.get(el) ?? {}, {
      get: (own, name) => name === 'getPropertyValue' ? (key) => own[key] ?? (/^--/.test(key) ? '' : '0px') : own[name] ?? (name === 'display' ? 'block' : '0px'),
    }));
    fold(list, true);
    const opened = played.filter(([el]) => el === list).at(-1)[1];
    expect(opened.frames[1]).toMatchObject({ height: '46px' });
  });
  it('carries on from the size it had reached when it is turned round halfway', () => {
    const { list, values } = grid();
    fold(list, false);
    values.set(list, { opacity: '0.5', transform: 'none', height: '17px' });
    fold(list, true);
    const again = played.filter(([el]) => el === list).at(-1)[1];
    expect(again.frames[0]).toMatchObject({ height: '17px', opacity: '0.5' });
  });
});
