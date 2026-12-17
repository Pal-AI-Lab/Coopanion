/**
 * 分类页每个类别的色块图形：一个色调的底，右下角一组单色调的渐变图形，会被卡片边缘裁掉一部分。
 * 只用四个色调(storefront.css 的 data-tone),每个色调两种颜色，图形从左上的浅色渐到右下的深色。
 * 图形按 200×200 画、贴卡片右下角，可以画出这个框；`s` 粗描边，`t` 细描边，`f` 实心，`h` 淡的光晕，
 * `b` 底色填充加描边(压住后面的图形),`w` 底色描边(画在实心上的勾)。
 */
import type { CatalogCategory } from '../catalog.ts';

export type CategoryTone = 'green' | 'lilac' | 'peach' | 'yellow';
type Shape = [tag: 'rect' | 'circle' | 'ellipse' | 'path', cls: string, attrs: Record<string, string | number>];

const r = (cls: string, x: number, y: number, width: number, height: number, rx: number): Shape => ['rect', cls, { x, y, width, height, rx }];
const c = (cls: string, cx: number, cy: number, radius: number): Shape => ['circle', cls, { cx, cy, r: radius }];
const e = (cls: string, cx: number, cy: number, rx: number, ry: number): Shape => ['ellipse', cls, { cx, cy, rx, ry }];
const p = (cls: string, d: string): Shape => ['path', cls, { d }];
/** 四角星的闪光 */
const spark = (cls: string, x: number, y: number, s: number): Shape => p(cls, `M${x} ${y - s}Q${x + s * .18} ${y - s * .18} ${x + s} ${y}Q${x + s * .18} ${y + s * .18} ${x} ${y + s}Q${x - s * .18} ${y + s * .18} ${x - s} ${y}Q${x - s * .18} ${y - s * .18} ${x} ${y - s}Z`);
/** 等轴的立方体：六边形外框加中间的 Y */
function cube(x: number, y: number, s: number): Shape {
  const w = s * .866, h = s / 2;
  return p('s', `M${x} ${y - s}L${x + w} ${y - h}L${x + w} ${y + h}L${x} ${y + s}L${x - w} ${y + h}L${x - w} ${y - h}ZM${x - w} ${y - h}L${x} ${y}L${x + w} ${y - h}M${x} ${y}L${x} ${y + s}`);
}

export const CATEGORY_TONES: Record<Exclude<CatalogCategory, 'all'>, CategoryTone> = {
  chat: 'green', game: 'lilac', streaming: 'peach', companion: 'yellow', media: 'green',
  creative: 'lilac', web: 'yellow', computer: 'peach', diagnostics: 'green', other: 'lilac',
};

const ART: Record<Exclude<CatalogCategory, 'all'>, Shape[]> = {
  // 两个对话气泡
  chat: [
    r('f', 112, 116, 124, 92, 34),
    p('b', 'M66 40H134A36 36 0 0 1 170 76V94A36 36 0 0 1 134 130H86L58 154L62 127A36 36 0 0 1 30 94V76A36 36 0 0 1 66 40Z'),
    c('f', 72, 85, 8), c('f', 100, 85, 8), c('f', 128, 85, 8),
  ],
  // 手柄
  game: [
    r('s', 22, 74, 210, 112, 56), r('f', 50, 122, 46, 15, 5), r('f', 65.5, 106.5, 15, 46, 5),
    c('f', 150, 116, 11), c('f', 178, 142, 11), spark('h', 150, 36, 18), spark('f', 192, 52, 9),
  ],
  // 一圈圈往外传的信号，最里面是播放键
  streaming: [
    e('s', 84, 112, 60, 80), e('s', 150, 112, 42, 58), e('s', 198, 112, 28, 40),
    p('f', 'M66 92Q66 84 73 88L95 104Q102 110 95 116L73 132Q66 136 66 128Z'),
  ],
  // 心和它的光
  companion: [
    c('h', 130, 118, 98),
    p('f', 'M130 176C74 140 56 112 56 86C56 62 73 46 94 46C109 46 122 55 130 68C138 55 151 46 166 46C187 46 204 62 204 86C204 112 186 140 130 176Z'),
    spark('f', 40, 150, 13), spark('h', 56, 34, 9),
  ],
  // 声波
  media: [
    r('f', 28, 100, 14, 40, 7), r('f', 54, 80, 14, 80, 7), r('f', 80, 55, 14, 130, 7), r('f', 106, 70, 14, 100, 7),
    r('f', 132, 45, 14, 150, 7), r('f', 158, 75, 14, 90, 7), r('f', 184, 92, 14, 56, 7),
  ],
  // 起伏的颜料和一笔
  creative: [
    p('h', 'M-20 214C30 160 90 108 152 100C204 94 236 136 236 214Z'),
    p('s', 'M34 78C70 36 110 112 150 70S206 56 214 80'),
    c('f', 98, 160, 13), c('f', 140, 144, 9), c('f', 174, 168, 16),
  ],
  // 地球和指针
  web: [
    c('s', 150, 134, 78), e('t', 150, 134, 34, 78), p('t', 'M72 134H228'), p('t', 'M84 94Q150 112 216 94'), p('t', 'M84 174Q150 156 216 174'),
    p('f', 'M18 26L18 88L33 74L44 100L57 94L46 69L67 69Z'),
  ],
  // 叠着的两个窗口
  computer: [
    r('s', 34, 38, 150, 112, 20), c('f', 58, 62, 6), c('f', 78, 62, 6),
    r('b', 100, 104, 150, 112, 20), r('h', 120, 128, 70, 12, 6), r('h', 120, 152, 100, 12, 6),
  ],
  // 心电图和一个勾
  diagnostics: [
    p('s', 'M-10 124H56L78 74L104 176L128 98L144 124H230'),
    c('f', 166, 54, 30), p('w', 'M152 55L162 65L181 45'),
  ],
  // 连起来的积木
  other: [
    p('t', 'M98 52H174M98 172H174M70 80V144M202 80V144'),
    cube(70, 52, 32), cube(202, 52, 32), cube(70, 172, 32), cube(202, 172, 32),
  ],
};

let seq = 0;

export function categoryArt(doc: Document, id: Exclude<CatalogCategory, 'all'>) {
  const ns = 'http://www.w3.org/2000/svg', uid = `sf-cat-${++seq}`;
  const el = (tag: string, attrs: Record<string, string | number>) => {
    const node = doc.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    return node;
  };
  const svg = el('svg', { viewBox: '0 0 200 200', preserveAspectRatio: 'xMaxYMax meet', 'aria-hidden': 'true', focusable: 'false' });
  // 整幅图共用一个从左上到右下的渐变；光晕是中间浓、往外淡的圆
  const defs = el('defs', {});
  const line = el('linearGradient', { id: `${uid}-g`, gradientUnits: 'userSpaceOnUse', x1: 0, y1: 0, x2: 200, y2: 200 });
  line.append(el('stop', { offset: 0, class: 'k1' }), el('stop', { offset: 1, class: 'k2' }));
  const glow = el('radialGradient', { id: `${uid}-h` });
  glow.append(el('stop', { offset: 0, class: 'k1' }), el('stop', { offset: 1, class: 'k0' }));
  defs.append(line, glow); svg.append(defs);
  const paint = `url(#${uid}-g)`;
  for (const [tag, cls, attrs] of ART[id]) {
    const node = el(tag, { ...attrs, class: cls });
    if (cls === 's' || cls === 't' || cls === 'b') node.setAttribute('stroke', paint);
    if (cls === 'f') node.setAttribute('fill', paint);
    if (cls === 'h') node.setAttribute('fill', tag === 'circle' ? `url(#${uid}-h)` : paint);
    svg.append(node);
  }
  return svg;
}
