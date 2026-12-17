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

export type CategoryTone = 'green' | 'lilac' | 'peach' | 'yellow';

export const CATEGORY_TONES: Record<Exclude<CatalogCategory, 'all'>, CategoryTone> = {
  chat: 'green', game: 'lilac', streaming: 'peach', companion: 'yellow', media: 'green',
  creative: 'lilac', web: 'yellow', computer: 'peach', diagnostics: 'green', other: 'lilac',
};

const fill = (id: string) => `fill="url(#{u}${id})"`;
/** 点阵：从 (x, y) 起 cols×rows 个小点，间距 gap */
function dots(x: number, y: number, cols: number, rows: number, gap = 9) {
  let out = '';
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out += `<circle cx="${x + c * gap}" cy="${y + r * gap}" r="1.4"/>`;
  return `<g class="dot">${out}</g>`;
}

const ART: Record<Exclude<CatalogCategory, 'all'>, string> = {
  // 一个大圆的气泡带一个楔形的尾巴，前面叠一条胶囊形的回复，里面三个点
  chat:
    `<circle class="ln" cx="146" cy="62" r="74"/>`
    + `<circle cx="146" cy="62" r="56" ${fill('g12')}/>`
    + `<path class="t3 x" d="M108 92L88 132L134 108Z"/>`
    + `<rect class="x" x="138" y="80" width="112" height="44" rx="22" ${fill('g23')}/>`
    + `<circle class="w" cx="166" cy="102" r="5"/><circle class="w" cx="184" cy="102" r="5"/><circle class="w" cx="202" cy="102" r="5"/>`
    + dots(28, 24, 4, 3),
  // 底下一个半圆，上面一个十字和四个圆排成菱形
  game:
    `<path d="M48 144A76 76 0 0 1 200 144Z" ${fill('g12')}/>`
    + `<path class="ln" d="M0 108H240"/>`
    + `<rect class="t3 x" x="70" y="58" width="56" height="18"/><rect class="t3 x" x="89" y="39" width="18" height="56"/>`
    + `<circle class="t3" cx="176" cy="38" r="10"/><circle class="w" cx="198" cy="60" r="10"/><circle class="t2 x" cx="176" cy="82" r="10"/><circle class="st" cx="154" cy="60" r="9"/>`
    + dots(196, 104, 3, 3),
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
  // 一个地球：实心的圆，白色的经纬线，外面几个点连着线
  web:
    `<path class="ln" d="M36 30L86 50M210 34L172 52M204 120L168 100"/>`
    + `<circle class="t3" cx="36" cy="30" r="5"/><circle class="t3" cx="210" cy="34" r="5"/><circle class="t3" cx="204" cy="120" r="5"/>`
    + `<circle cx="126" cy="74" r="52" ${fill('g12')}/>`
    + `<g class="ws"><ellipse cx="126" cy="74" rx="22" ry="52"/><path d="M74 74H178"/><path d="M82 48Q126 60 170 48"/><path d="M82 100Q126 88 170 100"/></g>`,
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

export function categoryArt(doc: Document, id: Exclude<CatalogCategory, 'all'>) {
  const uid = `sf-cat-${++seq}-`;
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 240 144'); svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
  svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
  const defs = '<defs>'
    + '<linearGradient id="{u}g12" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="k1"/><stop offset="1" class="k2"/></linearGradient>'
    + '<linearGradient id="{u}g23" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="k2"/><stop offset="1" class="k3"/></linearGradient>'
    + '</defs>';
  // 内容是这个文件里写死的图，不含外来的东西
  svg.innerHTML = (defs + ART[id]).replaceAll('{u}', uid);
  return svg;
}
