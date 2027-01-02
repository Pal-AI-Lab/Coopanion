/**
 * 分类页每个类别色块上的构成：圆、方、三角、弧线这些基本形，大块、互相叠印(正片叠底)、被色块边缘裁掉，
 * 再配一两条细的辅助线或点阵。不画具体的物件，只用形和位置暗示这一类(对话是两个叠着的气泡形，游戏是十字和四个圆……)。
 * 只用四个色调(storefront.css 的 data-tone),每个色调浅、中、深三色和白色。图按 240×144 画(色块是 5:3)。
 * `{u}` 换成这一幅的 id 前缀，渐变的 id 不和别的图撞。
 *
 * 类：`t1` `t2` `t3` 浅、中、深填充，`w` 白，`x` 叠印，`soft` 半透明，`ln` 深色细线，`st` 深色描边，`ws` 白色描边，`rings` 中间色的环，`dot` 点阵。
 * 渐变：`g12` 浅到中，`g23` 中到深。
 */
import type { CatalogCategory } from '../catalog.ts';

type CategoryTone = 'green' | 'lilac' | 'peach' | 'yellow';

const TONES: Partial<Record<CatalogCategory, CategoryTone>> = {
  chat: 'green', game: 'lilac', streaming: 'peach', companion: 'yellow', media: 'green',
  creative: 'lilac', web: 'yellow', computer: 'peach', diagnostics: 'green', other: 'lilac',
};
const CYCLE: readonly CategoryTone[] = ['green', 'lilac', 'peach', 'yellow'];
/**
 * 类别色块的色调。类别由市场索引定义，这里只给已知的类别配好色;索引里新加的类别按它在列表里的位置 `at` 轮着取，
 * 图用「其他」的。
 */
export const categoryTone = (id: CatalogCategory, at: number): CategoryTone => TONES[id] ?? CYCLE[((at % CYCLE.length) + CYCLE.length) % CYCLE.length]!;

const fill = (id: string) => `fill="url(#{u}${id})"`;
/** 点阵：从 (x, y) 起 cols×rows 个小点，间距 gap */
function dots(x: number, y: number, cols: number, rows: number, gap = 9) {
  let out = '';
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out += `<circle cx="${x + c * gap}" cy="${y + r * gap}" r="1.4"/>`;
  return `<g class="dot">${out}</g>`;
}

/** 圆角矩形，四个角各自的半径(左上、右上、右下、左下),0 是直角 */
function rr(cls: string, x: number, y: number, w: number, h: number, [tl, tr, br, bl]: [number, number, number, number], extra = '') {
  return `<path class="${cls}" ${extra} d="M${x + tl} ${y}H${x + w - tr}${tr ? `A${tr} ${tr} 0 0 1 ${x + w} ${y + tr}` : ''}V${y + h - br}${br ? `A${br} ${br} 0 0 1 ${x + w - br} ${y + h}` : ''}H${x + bl}${bl ? `A${bl} ${bl} 0 0 1 ${x} ${y + h - bl}` : ''}V${y + tl}${tl ? `A${tl} ${tl} 0 0 1 ${x + tl} ${y}` : ''}Z"/>`;
}
/** 圆心 (cx, cy)、半径 r 的四分之一扇形，`q` 是第几象限(0 右上，1 右下，2 左下，3 左上),往外让开 gap */
function quarter(cls: string, cx: number, cy: number, r: number, q: number, gap: number) {
  const sx = q === 0 || q === 1 ? 1 : -1, sy = q === 1 || q === 2 ? 1 : -1;
  const x = cx + sx * gap, y = cy + sy * gap;
  return `<path class="${cls}" d="M${x} ${y}V${y + sy * r}A${r} ${r} 0 0 ${sx * sy > 0 ? 0 : 1} ${x + sx * r} ${y}Z"/>`;
}

const ART: Partial<Record<CatalogCategory, string>> = {
  // 两个对话框：三个圆角、一个直角，直角指着各自说话的一方；叠在一起的地方颜色更深
  chat:
    `<path class="ln" d="M0 100H240"/>`
    + rr('', 46, 18, 96, 78, [39, 39, 39, 0], `fill="url(#{u}g12)"`)
    + rr('t3 x', 106, 54, 96, 78, [39, 39, 0, 39])
    + `<circle class="w" cx="134" cy="93" r="4.5"/><circle class="w" cx="151" cy="93" r="4.5"/><circle class="w" cx="168" cy="93" r="4.5"/>`
    + dots(206, 18, 3, 3),
  // 手柄的轮廓只是一圈细线；左边一个十字(方向键),右边一个圆切成四瓣(四个按键)
  game:
    `<rect class="ln" x="22" y="28" width="196" height="88" rx="44"/>`
    + `<rect x="54" y="62" width="58" height="20" ${fill('g12')}/><rect class="t2 x" x="73" y="43" width="20" height="58"/>`
    + quarter('t3', 166, 72, 25, 0, 2.5) + quarter('t2 x', 166, 72, 25, 1, 2.5) + quarter('w', 166, 72, 25, 2, 2.5) + quarter('t1', 166, 72, 25, 3, 2.5)
    + dots(18, 118, 3, 2),
  // 从左下角一圈圈往外传的环，右边一个大三角(播放)叠在环上，角上一个小圆点
  streaming:
    `<g class="rings"><circle cx="56" cy="124" r="30" opacity=".95"/><circle cx="56" cy="124" r="56" opacity=".7"/><circle cx="56" cy="124" r="82" opacity=".45"/><circle cx="56" cy="124" r="108" opacity=".25"/></g>`
    + `<path class="x" d="M140 30L214 72L140 114Z" ${fill('g23')}/>`
    + `<circle class="t3" cx="212" cy="24" r="6"/>`
    + `<path class="ln" d="M140 0V144"/>`,
  // 两个叠着的圆，交叠处颜色更深；一条轨道上一颗小圆
  companion:
    `<circle class="ln" cx="126" cy="72" r="68"/>`
    + `<circle cx="104" cy="72" r="44" ${fill('g12')}/>`
    + `<circle class="t2 x" cx="150" cy="72" r="44"/>`
    + `<circle class="t3" cx="188" cy="18" r="8"/>`
    + dots(24, 104, 4, 3),
  // 一个大圆，前面一排高低不一的竖条(声波),一条水平的基线
  media:
    `<circle class="t1" cx="164" cy="64" r="50"/>`
    + `<path class="ln" d="M0 72H240"/>`
    + [30, 58, 92, 122, 78, 106, 54, 82, 34].map((h, i) => `<rect class="x" x="${48 + i * 18}" y="${72 - h / 2}" width="10" height="${h}" rx="5" ${fill('g23')} opacity="${i % 3 === 1 ? .6 : .95}"/>`).join('')
    + dots(200, 110, 3, 3),
  // 包豪斯的三个基本形：圆、方、三角，叠在一起
  creative:
    `<circle cx="88" cy="58" r="44" ${fill('g12')}/>`
    + `<rect class="t3 x" x="104" y="62" width="58" height="58" transform="rotate(-12 133 91)"/>`
    + `<path class="t2 x" d="M168 20L222 120H130Z"/>`
    + `<circle class="w" cx="168" cy="64" r="7"/>`
    + `<path class="ln" d="M20 128A120 120 0 0 1 236 40"/>`,
  // 一个大圆从右下角升起，横着切成一条条(纬线),一道竖的经线；一条细轨道上挂着一颗深色的小圆
  web:
    `<defs><clipPath id="{u}c"><circle cx="160" cy="104" r="74"/></clipPath></defs>`
    + `<circle cx="160" cy="104" r="74" ${fill('g12')}/>`
    + `<g class="ws" clip-path="url(#{u}c)">${[48, 66, 84, 102, 120, 138].map(y => `<path d="M80 ${y}H240"/>`).join('')}<ellipse cx="160" cy="104" rx="30" ry="74"/></g>`
    + `<ellipse class="ln" cx="132" cy="80" rx="112" ry="34" transform="rotate(-14 132 80)"/>`
    + `<circle class="t3 x" cx="52" cy="60" r="14"/>`
    + dots(24, 104, 4, 3),
  // 三块错开叠着的窗口，左上角三个点
  computer:
    `<rect x="46" y="24" width="108" height="72" rx="6" ${fill('g12')}/>`
    + `<rect class="t2 x" x="82" y="48" width="108" height="72" rx="6"/>`
    + `<rect class="t3 soft" x="118" y="72" width="108" height="72" rx="6"/>`
    + `<circle class="t3" cx="58" cy="36" r="3"/><circle class="t3" cx="68" cy="36" r="3" opacity=".6"/><circle class="t3" cx="78" cy="36" r="3" opacity=".35"/>`
    + dots(18, 108, 3, 3),
  // 方格纸上的一条心跳线，拐点是空心圆；右上角一个圆里有个勾
  diagnostics:
    `<g class="ln grid">${[24, 48, 72, 96, 120, 144, 168, 192, 216].map(x => `<path d="M${x} 0V144"/>`).join('')}${[24, 48, 72, 96, 120].map(y => `<path d="M0 ${y}H240"/>`).join('')}</g>`
    + `<circle cx="204" cy="28" r="40" ${fill('g12')}/>`
    + `<path class="ws" d="M190 30L200 40L218 22"/>`
    + `<path class="st st-bold" d="M0 84H72L92 44L114 116L132 64L146 84H240"/>`
    + `<circle class="w st" cx="92" cy="44" r="5"/><circle class="w st" cx="114" cy="116" r="5"/><circle class="w st" cx="132" cy="64" r="5"/>`,
  // 2×2 的格子，四格放四个不同的基本形
  other:
    `<path class="ln" d="M120 10V134M40 72H200"/>`
    + `<rect x="62" y="22" width="42" height="42" ${fill('g12')}/>`
    + `<circle class="t3 x" cx="158" cy="43" r="22"/>`
    + `<path class="t2 x" d="M83 82L106 122H60Z"/>`
    + `<path class="t3 x" d="M136 122V80A42 42 0 0 1 178 122Z"/>`
    + `<circle class="w" cx="158" cy="43" r="6"/>`
    + dots(206, 18, 3, 3),
};

let seq = 0;

export function categoryArt(doc: Document, id: CatalogCategory) {
  const uid = `sf-cat-${++seq}-`;
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 240 144'); svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
  svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
  const defs = '<defs>'
    + '<linearGradient id="{u}g12" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="k1"/><stop offset="1" class="k2"/></linearGradient>'
    + '<linearGradient id="{u}g23" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="k2"/><stop offset="1" class="k3"/></linearGradient>'
    + '</defs>';
  // 内容是这个文件里写死的图，不含外来的东西
  svg.innerHTML = (defs + (Object.hasOwn(ART, id) ? ART[id]! : ART.other!)).replaceAll('{u}', uid);
  return svg;
}
