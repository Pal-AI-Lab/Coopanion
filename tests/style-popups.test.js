// @vitest-environment jsdom
/** What pops up in the settings window stays between the sides of the page's content (docs/STYLE.md 「版面」). */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { afterEach, expect, it } from 'vitest';
import { placeNear } from '../console/base/ui/popover.ts';
import { contentEdges } from '../shared/ui/content-edges.ts';

afterEach(() => document.body.replaceChildren());

/** An element at a fixed place on screen, inside `parent`. */
function at(left, width, cls = '', parent = document.body) {
  const el = document.createElement('div');
  el.className = cls;
  el.getBoundingClientRect = () => ({ left, width, right: left + width, top: 50, bottom: 70, height: 20 });
  parent.append(el);
  return el;
}
/** A page 600px wide with its content between 230 and 770. */
function page() {
  const area = at(200, 600, 'featureslot');
  area.style.setProperty('--page-gutter', '20px');
  area.style.setProperty('--content-width', '1120px');
  return area;
}
const sides = (box) => [parseFloat(box.style.left), parseFloat(box.style.left) + box.getBoundingClientRect().width];

it('keeps a box between the sides of the content, whichever way it lines up', () => {
  const area = page();
  for (const align of ['start', 'center', 'end']) {
    for (const left of [230, 740]) {
      const box = at(0, 200);
      placeNear(box, at(left, 30, '', area), { align });
      expect(sides(box)[0]).toBeGreaterThanOrEqual(230);
      expect(sides(box)[1]).toBeLessThanOrEqual(770);
    }
  }
});

it('centres the content of a page wider than it', () => {
  const area = page();
  area.style.setProperty('--content-width', '400px');
  expect(contentEdges(at(300, 30, '', area))).toEqual({ left: 300, right: 700 });
});

it('puts a box meant for the right below a control with no room for it there', () => {
  const area = page(), box = at(0, 200);
  expect(placeNear(box, at(300, 30, '', area), { side: 'right' })).toBe('right');
  expect(placeNear(box, at(700, 30, '', area), { side: 'right' })).toBe('below');
  expect(sides(box)[1]).toBeLessThanOrEqual(770);
});

it('lets a box wider than the content, and one of a control outside it, use the window', () => {
  const wide = at(0, 700);
  placeNear(wide, at(230, 30, '', page()));
  expect(sides(wide)[0]).toBe(230);
  const rail = at(0, 100);
  placeNear(rail, at(10, 40), { side: 'right' });
  expect(sides(rail)[0]).toBeLessThan(200);
});

/** Places what floats by itself, each for its own reason. */
const OWN = {
  'console/base/ui/popover.ts': 'the shared one',
  'console/base/ui/hover-hint.ts': 'hands the edges to the shared hints',
  'console/base/ui/overflow-popover.ts': 'stays within the row it lists the rest of',
  'console/advanced/features/prompts/editor.ts': 'the editor\'s own popups, inside its frame',
  'console/features/cost/tooltip.ts': 'follows the pointer, between contentEdges',
};
it('nothing in the settings window places a popup past the shared way', () => {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '--', 'console/*.ts', 'console/*.tsx'], { encoding: 'utf8' }).split('\n').filter((file) => file && !file.endsWith('.d.ts'));
  expect(files.length).toBeGreaterThan(50);
  const past = files.filter((file) => /web\/place\.js|web\/hints\.js|innerWidth/.test(readFileSync(file, 'utf8')) && !(file in OWN));
  expect(past).toEqual([]);
});
