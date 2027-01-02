import { SHAPES as DRAWN } from 'cortico-world-coopanion/web/icons.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

export type ConsoleIconName =
  | 'terminal'
  | 'message'
  | 'activity'
  | 'chart'
  | 'boxes'
  | 'bot'
  | 'settings'
  | 'play'
  | 'pause'
  | 'power'
  | 'image'
  | 'shirt'
  | 'folder-open'
  | 'download'
  | 'cpu'
  | 'text'
  | 'eye'
  | 'eye-off'
  | 'pencil'
  | 'refresh'
  | 'trash'
  | 'vote-up'
  | 'vote-down'
  | 'close'
  | 'calendar'
  | 'package'
  | 'code'
  | 'home'
  | 'alert'
  | 'info'
  | 'monitor'
  | 'monitor-check'
  | 'console'
  | 'wrench'
  | 'zap'
  | 'arrow-left'
  | 'clock'
  | 'search'
  | 'file-plus'
  | 'swap'
  | 'cortico'
  | 'square-code'
  | 'copy'
  | 'reply'
  | 'shield-check'
  | 'sparkles'
  | 'github'
  | 'windows'
  | 'apple'
  | 'linux'
  | 'sliders'
  | 'globe'
  | 'check'
  | 'sidebar'
  | 'update'
  | 'warning'
  | 'undo'
  | 'undo-all'
  | 'reset'
  | 'save'
  | 'expand-all'
  | 'collapse-all'
  | 'arrow-up'
  | 'arrow-down'
  | 'replace'
  | 'replace-all'
  | 'case-sensitive'
  | 'whole-word'
  | 'regex'
  | 'chevron-left'
  | 'chevron-right'
  | 'radio-on'
  | 'radio-off'
  | 'help'
  | 'plus'
  | 'more'
  | 'compass'
  | 'grid'
  | 'trophy'
  | 'list'
  | 'gamepad'
  | 'heart'
  | 'mic'
  | 'palette'
  | 'cart'
  | 'external'
  | 'tap'
  | 'footprints'
  | 'moon'
  | 'sun'
  | 'hourglass';

type Shape = readonly [tag: 'path' | 'circle' | 'rect' | 'line', attrs: Readonly<Record<string, string>>];

const SHAPES: Readonly<Record<ConsoleIconName, readonly Shape[]>> = DRAWN;

/**
 * Cortico 字标。笔画与 README 横幅(assets/cortico-banner.svg)是同一份。
 * 横幅上那四个圈(两只眼睛与两个字母 o)是品牌绿,这里改成跟当前主题的强调色走,
 * 其余笔画取 currentColor。颜色写在样式表里:presentation 属性吃不下 var()。
 */
const WORDMARK_MARK: readonly Shape[] = [
  ['path', { d: 'M182 63.66A84 84 0 1 0 182 192.34', 'stroke-width': '30' }],
  ['circle', { cx: '113', cy: '117', r: '16', 'stroke-width': '11', class: 'accent' }],
  ['circle', { cx: '163', cy: '117', r: '16', 'stroke-width': '11', class: 'accent' }],
];

const CHRISTMAS_HAT: readonly Shape[] = [
  ['path', { fill: '#d94743', d: 'M159.118 22.491C139.719 -4.853 114.068 -41.731 79.592 -41.044C39.744 -40.714 17.63 -1.985 11.944 38.766L35.316 42.739C41.214 15.587 50.512 -1.103 66.014 -1.934C62.398 16.064 54.646 37.509 50.674 60.881Z' }],
  ['path', { fill: '#fff9f0', d: 'M160.45 13.646Q99.655 23.937 42.495 55.126Q33.603 60.119 38.262 71.222Q42.921 82.326 52.123 78.285Q108.64 48.355 167.534 38.683Q178.304 36.235 174.596 24.822Q171.839 13.1 160.45 13.646Z' }],
  ['circle', { cx: '18.554', cy: '42.928', r: '16', fill: '#fff9f0' }],
];

const WORDMARK_TEXT: readonly Shape[] = [
  ['path', { d: 'M230.97 93.03A24 24 0 1 0 230.97 126.97' }],
  ['circle', { cx: '286', cy: '110', r: '24', class: 'accent' }],
  ['path', { d: 'M341 86V134' }],
  ['path', { d: 'M341 112A24 24 0 0 1 365 88' }],
  ['path', { d: 'M412 70V134' }],
  ['path', { d: 'M396 78H428' }],
  ['path', { d: 'M459 86V134' }],
  ['path', { d: 'M530.97 93.03A24 24 0 1 0 530.97 126.97' }],
  ['circle', { cx: '586', cy: '110', r: '24', class: 'accent' }],
];

function shapesInto(doc: Document, parent: SVGElement, shapes: readonly Shape[]): void {
  for (const [tag, attrs] of shapes) {
    const child = doc.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) child.setAttribute(key, value);
    parent.appendChild(child);
  }
}

export function wordmark(doc: Document, cls = 'wordmark'): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '28 32 614 156');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add(cls);
  // 字母前那个符号自带一套尺度,照横幅原样缩放,不重算坐标。
  const mark = doc.createElementNS(SVG_NS, 'g');
  mark.setAttribute('transform', 'translate(10 14) scale(.75)');
  shapesInto(doc, mark, WORDMARK_MARK);
  const text = doc.createElementNS(SVG_NS, 'g');
  text.setAttribute('stroke-width', '16');
  text.setAttribute('transform', 'translate(20 0)');
  shapesInto(doc, text, WORDMARK_TEXT);
  const dot = doc.createElementNS(SVG_NS, 'circle');
  for (const [key, value] of Object.entries({ cx: '459', cy: '58', r: '9', fill: 'currentColor', stroke: 'none' })) {
    dot.setAttribute(key, value);
  }
  svg.appendChild(mark);
  svg.appendChild(text);
  text.appendChild(dot);
  return svg;
}

/** 字标前那个符号单独用。视框按它自己的坐标取，描边算在内。 */
export function brandMark(doc: Document, cls = 'brandmark'): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '29 29 198 198');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', cls);
  shapesInto(doc, svg, WORDMARK_MARK);
  return svg;
}

/** Santa hat in brandMark's C coordinates. */
export function christmasHat(doc: Document): SVGGElement {
  const hat = doc.createElementNS(SVG_NS, 'g');
  hat.setAttribute('stroke', 'none');
  shapesInto(doc, hat, CHRISTMAS_HAT);
  return hat;
}

/**
 * 内置形象 Coo 站着的样子：两条腿、C 形身子和一张脸。坐标与线宽照桌宠的画法
 * (packages/cortico-world-coopanion/web/coo/coo.js、web/kit/body.js):腿从髋 (104,212)、(150,212) 落到地面，线宽 30;
 * 身子半径 84、线宽 36,开口随脸变;眼睛在 (113,117)、(163,117),线宽 12。
 */
const COO_LEGS: readonly Shape[] = [
  ['path', { d: 'M104 212V241', 'stroke-width': '30' }],
  ['path', { d: 'M150 212V241', 'stroke-width': '30' }],
];
/** 桌宠表情里的三张脸：「> <」(被拎起)、「0 0」加一个问号、「- -」。身子的开口按各自表情取。 */
const COO_FACES: Readonly<Record<'squint' | 'puzzled' | 'flat', readonly Shape[]>> = {
  squint: [
    ['path', { d: 'M176.2 59.2A84 84 0 1 0 176.2 196.8', 'stroke-width': '36' }],
    ['path', { d: 'M103 104 124 117 103 130', 'stroke-width': '12' }],
    ['path', { d: 'M173 104 152 117 173 130', 'stroke-width': '12' }],
  ],
  puzzled: [
    ['path', { d: 'M182 63.7A84 84 0 1 0 182 192.3', 'stroke-width': '36' }],
    ['circle', { cx: '113', cy: '117', r: '16', 'stroke-width': '12' }],
    ['circle', { cx: '163', cy: '117', r: '16', 'stroke-width': '12' }],
    ['path', { d: 'M213 24a12 12 0 1 1 17 11c-5 3-6 6-6 11', 'stroke-width': '10' }],
    ['path', { d: 'M224 58v.01', 'stroke-width': '12' }],
  ],
  flat: [
    ['path', { d: 'M188.4 69.6A84 84 0 1 0 188.4 186.4', 'stroke-width': '36' }],
    ['path', { d: 'M97 117H129', 'stroke-width': '12' }],
    ['path', { d: 'M147 117H179', 'stroke-width': '12' }],
  ],
};
export type CooFace = keyof typeof COO_FACES;
export const COO_FACE_NAMES = Object.keys(COO_FACES) as CooFace[];

function lineArt(doc: Document, viewBox: string, shapes: Parameters<typeof shapesInto>[2], cls: string): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', cls);
  shapesInto(doc, svg, shapes);
  return svg;
}

export function cooFigure(doc: Document, face: CooFace, cls = 'coo-figure'): SVGSVGElement {
  return lineArt(doc, '24 4 224 252', [...COO_LEGS, ...COO_FACES[face]], cls);
}

export function icon(doc: Document, name: ConsoleIconName, cls = 'icon'): SVGSVGElement {
  return lineArt(doc, '0 0 24 24', SHAPES[name], cls);
}
