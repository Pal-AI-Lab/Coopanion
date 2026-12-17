/**
 * 分类页每个类别的色块插画：一个色调的底，上面一幅线条插画。只用四个色调(storefront.css 的 data-tone),
 * 同色调的类别靠插画区分。图形按 200×120 画，线宽、圆角统一；颜色全在样式表里：
 * `p` 纸色填充加描边，`m` 中间色填充加描边，`i` 实心深色，`l` 只描边，`lm` 中间色描边，`bg` 角上的淡色圆。
 */
import type { CatalogCategory } from '../catalog.ts';

export type CategoryTone = 'green' | 'blue' | 'amber' | 'plum';
type Shape = [tag: 'rect' | 'circle' | 'ellipse' | 'path' | 'line', cls: string, attrs: Record<string, string | number>];

const r = (cls: string, x: number, y: number, width: number, height: number, rx: number, extra: Record<string, string | number> = {}): Shape => ['rect', cls, { x, y, width, height, rx, ...extra }];
const c = (cls: string, cx: number, cy: number, radius: number): Shape => ['circle', cls, { cx, cy, r: radius }];
const p = (cls: string, d: string): Shape => ['path', cls, { d }];
const l = (cls: string, x1: number, y1: number, x2: number, y2: number): Shape => ['line', cls, { x1, y1, x2, y2 }];
/** 四角星的闪光 */
const spark = (cls: string, x: number, y: number, s: number): Shape => p(cls, `M${x} ${y - s}Q${x + s * .18} ${y - s * .18} ${x + s} ${y}Q${x + s * .18} ${y + s * .18} ${x} ${y + s}Q${x - s * .18} ${y + s * .18} ${x - s} ${y}Q${x - s * .18} ${y - s * .18} ${x} ${y - s}Z`);

export const CATEGORY_TONES: Record<Exclude<CatalogCategory, 'all'>, CategoryTone> = {
  chat: 'blue', web: 'blue', computer: 'blue',
  companion: 'green', diagnostics: 'green', other: 'green',
  game: 'amber', creative: 'amber',
  streaming: 'plum', media: 'plum',
};

const ART: Record<Exclude<CatalogCategory, 'all'>, Shape[]> = {
  // 两个对话气泡，一个在打字
  chat: [
    p('p', 'M62 70L55 91L82 74'), r('p', 46, 28, 78, 48, 15), c('i', 72, 52, 3.6), c('i', 85, 52, 3.6), c('i', 98, 52, 3.6),
    p('m', 'M146 80L156 98L133 86'), r('m', 104, 52, 58, 36, 12), l('l', 116, 65, 148, 65), l('l', 116, 75, 136, 75),
  ],
  // 手柄
  game: [
    r('p', 48, 40, 104, 50, 25), r('i', 64, 61, 22, 7, 2), r('i', 71.5, 53.5, 7, 22, 2),
    c('m', 124, 58, 5.5), c('i', 137, 71, 5.5), l('l', 94, 50, 106, 50), spark('m', 164, 30, 9), spark('p', 38, 30, 6),
  ],
  // 直播画面：播放键、直播标记和信号
  streaming: [
    r('p', 46, 28, 108, 66, 11), p('m', 'M91 47L115 61L91 75Z'), r('i', 56, 37, 28, 12, 6), c('p', 63, 43, 2.4),
    p('l', 'M160 26a12 12 0 0 1 12 12'), p('l', 'M160 16a22 22 0 0 1 22 22'),
  ],
  // 一颗心和闪光
  companion: [
    p('m', 'M100 94C70 76 56 62 56 47C56 36 64 28 75 28C87 28 95 36 100 44C105 36 113 28 125 28C136 28 144 36 144 47C144 62 130 76 100 94Z'),
    c('p', 74, 45, 5), spark('p', 158, 30, 10), spark('p', 42, 78, 7),
  ],
  // 话筒和声波
  media: [
    r('p', 86, 22, 28, 48, 14), l('lm', 93, 38, 107, 38), l('lm', 93, 47, 107, 47), p('l', 'M74 54a26 26 0 0 0 52 0'), l('l', 100, 80, 100, 95), l('l', 87, 95, 113, 95),
    l('lm', 52, 54, 52, 68), l('lm', 61, 46, 61, 76), l('lm', 139, 46, 139, 76), l('lm', 148, 54, 148, 68),
  ],
  // 调色盘和画笔
  creative: [
    p('p', 'M96 28C130 28 150 45 150 63C150 75 140 79 130 77C120 75 113 81 117 89C120 96 112 98 100 98C72 98 50 82 50 63C50 43 69 28 96 28Z'),
    c('m', 76, 50, 6.5), c('i', 99, 43, 6.5), c('m', 121, 50, 6.5), c('i', 70, 71, 6.5),
    l('l', 136, 98, 166, 40), c('m', 135, 99, 5),
  ],
  // 地球和指针
  web: [
    c('p', 92, 60, 33), ['ellipse', 'l', { cx: 92, cy: 60, rx: 14, ry: 33 }], l('l', 59, 60, 125, 60), l('lm', 64, 44, 120, 44), l('lm', 64, 76, 120, 76),
    p('i', 'M120 72L120 104L128 96L134 108L141 105L135 93L146 93Z'),
  ],
  // 电脑屏幕上叠着两个窗口
  computer: [
    r('p', 56, 24, 88, 58, 8), r('m', 44, 84, 112, 9, 4.5), r('m', 66, 34, 42, 28, 5), l('l', 72, 42, 84, 42), r('p', 94, 46, 40, 26, 5), l('l', 100, 54, 116, 54), l('lm', 100, 62, 124, 62),
  ],
  // 检查单：心跳线和对勾
  diagnostics: [
    r('p', 68, 24, 64, 78, 9), r('m', 87, 17, 26, 13, 5), p('l', 'M78 64h12l6-14l8 27l6-13h18'),
    c('m', 136, 92, 14), p('l', 'M129.5 92l4.5 4.5l8.5-9'),
  ],
  // 四个盒子，一个歪着
  other: [
    r('p', 64, 26, 32, 32, 8), r('m', 104, 26, 32, 32, 8), r('m', 64, 66, 32, 32, 8), r('p', 104, 66, 32, 32, 8, { transform: 'rotate(12 120 82)' }), spark('m', 156, 30, 8),
  ],
};

export function categoryArt(doc: Document, id: Exclude<CatalogCategory, 'all'>) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 200 120'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
  const halo = doc.createElementNS(ns, 'circle');
  halo.setAttribute('class', 'bg'); halo.setAttribute('cx', '182'); halo.setAttribute('cy', '6'); halo.setAttribute('r', '46');
  svg.append(halo);
  for (const [tag, cls, attrs] of ART[id]) {
    const el = doc.createElementNS(ns, tag);
    el.setAttribute('class', cls);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
    svg.append(el);
  }
  return svg;
}
