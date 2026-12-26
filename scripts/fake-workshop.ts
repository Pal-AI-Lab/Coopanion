/**
 * A stand-in for the Steam Workshop, for `pnpm run console:test -- --workshop` and for screenshots: made-up items drawn
 * from the built-in figures, kept in memory. Subscribing "downloads" for a few seconds and writes a pack that can be
 * worn into the Workshop's content folder. The person has published a few already (OWN); publishing adds a private item. Never part of a build.
 *
 * Two items do not work on purpose: one needs a newer app, one stops while downloading. While a file named `offline`
 * is in the folder above the content folder, every request fails. A file named `steam` there holds the state of the
 * connection (`missing`, `closed`, `refused`, `off`); connecting deletes it after a moment, disconnecting writes `off`.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGREEMENT_URL, type FigureWorkshop, type WorkshopAccount, type WorkshopItem, type WorkshopQuery, type WorkshopSubscription } from '../packages/cortico-world-desktop-pet/src/workshop/source.ts';

type Skin = Record<string, unknown>;
const { COO_CSS, PALETTES, mini, normalizeSkin, skinVars, wear } = await import(new URL('../packages/cortico-world-desktop-pet/web/coo/coo.js', import.meta.url).href) as {
  COO_CSS: string; PALETTES: Array<{ id: string; l: string[] }>;
  mini(face: string, skin: Skin): string; normalizeSkin(raw: unknown): Skin; skinVars(skin: Skin, dark: boolean): string; wear(skin: Skin, slot: string, id: string): Skin;
};
const WEB = fileURLToPath(new URL('../packages/cortico-world-desktop-pet/web/', import.meta.url));
const DAY = 86400000;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Name, one line, author, tags (between commas), and what it looks like: `head side glasses neck`, or a built-in figure's thumbnail. */
const ROWS: Array<[title: string, line: string, author: string, tags: string, look: string]> = [
  ['雨天小猫', '下雨会打伞，晴天会打盹。', '纸灯笼', 'Animal,Cartoon,Original,Cute,Everyday', 'cat none none bell'],
  ['Professor Pip', 'A tiny scholar who polishes his monocle while you work.', 'Marlow', 'Object,Minimal,Original,Elegant,Funny', 'tophat none monocle bowtie'],
  ['深海女仆', '拖着蓝色大尾巴的女仆，会鞠躬。', '鲸落工坊', 'Girl,Creature,Anime,Original,Cute,Elegant', '@whale/thumbs/maid.png'],
  ['ねこみみ見習い', 'おっちょこちょいな猫耳の見習い。', 'こはる', 'Girl,Animal Ears,Anime,Original,Cute', '@kitten/thumbs/original.png'],
  ['Night Radio', 'Headphones on, world off.', 'low tide', 'Object,Minimal,Original,Cool,Dark', 'none headphones square none'],
  ['蜂蜜熊', '说话慢吞吞，喜欢晒太阳。', '一勺糖', 'Animal,Chibi,Original,Cute,Everyday', 'bear none none scarf'],
  ['Signal-9', 'A stray antenna robot looking for its base station.', 'Ferrite', 'Robot,Minimal,Original,Sci-Fi,Cool', 'antenna none square none'],
  ['月光兔', '节日限定，会跳得很高。', '纸灯笼', 'Animal,Cartoon,Original,Festive,Fantasy', 'bunny none none bell'],
  ['水手小队长', '每天早上向你敬礼。', '港口猫', 'Creature,Cartoon,Original,Funny', 'sailor none none scarf'],
  ['Little Saint', 'Behaves. Mostly.', 'Marlow', 'Creature,Minimal,Original,Funny,Elegant', 'halo feather none none'],
  ['宴会礼帽', '适合跨年夜。', '一勺糖', 'Object,Cartoon,Original,Festive', 'party none none bowtie'],
  ['像素骑士', '八位机风格的小骑士。', '方块研究所', 'Boy,Pixel,Game,Cool,Fantasy', 'antenna clip none none'],
  ['Cape Maid', 'The deep-sea maid in a travelling cape.', '鲸落工坊', 'Girl,Creature,Anime,Original,Cool', '@whale/thumbs/cape.png'],
  ['图书馆的幽灵', '只在深夜出现，会提醒你休息。', '墨水瓶', 'Creature,Hand-drawn,Original,Dark,Fantasy', 'none none round none'],
  ['Bun & Butter', 'A bunny with opinions about breakfast.', 'toastie', 'Animal,Chibi,Original,Funny,Cute', 'bunny bow none none'],
  ['機械仕掛けの執事', '紅茶と定刻を愛する執事。', '歯車堂', 'Robot,Anime,Original,Elegant', 'tophat earring monocle bowtie'],
  ['仙鹤童子', '一身白，走路没有声音。', '山外山', 'Boy,Creature,Hand-drawn,Original,Traditional,Fantasy', 'halo none none scarf'],
  ['Stage Crew', 'Black shirt, headset, always on time.', '鲸落工坊', 'Girl,Creature,Anime,Original,Cool,Everyday', '@whale/thumbs/crew.png'],
  ['摸鱼打工猫', '看到你开表格就叹气。', '港口猫', 'Animal,Cartoon,Meme,Funny,Everyday', 'cat clip square bowtie'],
  ['Violet', 'Quiet, violet, a little dramatic.', 'low tide', 'Girl,Animal Ears,Anime,Original,Dark', '@kitten/thumbs/claude.png'],
  ['果冻宇航员', '在屏幕边缘漂浮。', '方块研究所', 'Creature,Minimal,Original,Sci-Fi,Cute', 'antenna headphones round none'],
  ['Pocket Dragon', 'Not a cat. Please stop asking.', 'Ferrite', 'Creature,Cartoon,Original,Fantasy,Funny', 'cat feather none scarf'],
  ['冬日围巾', '下雪天的配色，围巾会飘。', '一勺糖', 'Object,Minimal,Original,Everyday,Festive', 'none none none scarf'],
  ['Blue Hour', 'For late screens and slow music.', 'low tide', 'Girl,Animal Ears,Anime,Original,Cool', '@kitten/thumbs/deepseek.png'],
  ['铃铛信使', '走到哪里响到哪里。', '纸灯笼', 'Animal,Hand-drawn,Original,Traditional,Cute', 'cat feather none bell'],
  ['Square Eyes', 'Has watched every film twice.', 'toastie', 'Object,Minimal,Film and TV,Funny', 'none none square bowtie'],
  ['祭りの狐', '夏祭り限定の浴衣カラー。', 'こはる', 'Animal,Anime,Original,Traditional,Festive', 'cat none none scarf'],
  ['实验室值班员', '戴上眼镜就开始记笔记。', '墨水瓶', 'Robot,Cartoon,Original,Sci-Fi,Everyday', 'antenna none round none'],
  ['Old Admiral', 'Retired. Still inspects the desktop at noon.', 'Marlow', 'Boy,Cartoon,Original,Elegant,Funny', 'sailor none monocle bowtie'],
  ['云朵熊猫', '一半时间在睡觉。', '山外山', 'Animal,Chibi,Original,Cute', 'bear headphones none none'],
  ['Mint Condition', 'The plain one, in case you miss it.', 'toastie', 'Object,Minimal,Original,Everyday', 'none none none none'],
  ['夜樱', '粉色配色，只在晚上开。', 'こはる', 'Girl,Animal Ears,Anime,Original,Elegant,Traditional', '@kitten/thumbs/gemini.png'],
  ['巡逻机兵', '沿着任务栏来回走。', '方块研究所', 'Robot,Pixel,Game,Sci-Fi,Cool', 'antenna clip square scarf'],
  ['Feather Hat Bard', 'Sings only in the past tense.', 'Marlow', 'Boy,Hand-drawn,Original,Fantasy,Elegant', 'tophat feather none scarf'],
  ['下一代形象', '用了新版本才有的功能。', '墨水瓶', 'Robot,3D,Original,Sci-Fi', 'antenna earring round bell'],
  ['断线气球', '总是飘到一半。', '港口猫', 'Object,Cartoon,Original,Funny', 'party none round none'],
];
// enough of them for every shelf to have its own
const [KINDS, MOODS] = [
  [['猫', 'Animal,Cartoon', 'cat'], ['熊', 'Animal,Chibi', 'bear'], ['兔', 'Animal,Hand-drawn', 'bunny'], ['机兵', 'Robot,Pixel', 'antenna'], ['绅士', 'Boy,Cartoon', 'tophat'], ['水手', 'Boy,Minimal', 'sailor'], ['精灵', 'Creature,Hand-drawn', 'halo']],
  [['薄荷', 'Cute,Everyday', 'none none bell'], ['午夜', 'Dark,Cool', 'headphones square none'], ['琥珀', 'Elegant', 'earring monocle bowtie'], ['晴空', 'Fantasy', 'feather none scarf'], ['庙会', 'Traditional,Festive', 'none none scarf'], ['胡闹', 'Funny', 'clip round none'], ['星港', 'Sci-Fi', 'headphones round none'], ['黄昏', 'Elegant,Dark', 'bow none none'], ['周一', 'Everyday,Funny', 'none square bowtie'], ['糖纸', 'Cute', 'bow round bell']],
] as const;
for (const [mood, theme, rest] of MOODS) for (const [kind, tags, head] of KINDS) ROWS.push([`${mood}${kind}`, `${mood}配色的${kind}。`, ['纸灯笼', '一勺糖', 'Ferrite', '山外山', 'toastie'][ROWS.length % 5]!, `${tags},Original,${theme}`, `${head} ${rest}`]);
/** The person's own, the last of ROWS: who sees each. */
const OWN: Array<WorkshopItem['visibility']> = ['public', 'unlisted', 'friends', 'private'];
ROWS.push(
  ['值夜班的熊', '晚上十点以后才精神。', '我', 'Animal,Chibi,Original,Cute,Dark', 'bear headphones none scarf'],
  ['Paper Crown', 'King of the second monitor.', '我', 'Creature,Minimal,Original,Funny', 'party none round bowtie'],
  ['社团定制兔', '给社团朋友做的配色。', '我', 'Animal,Cartoon,Original,Everyday', 'bunny bow none none'],
  ['还没画完的机器人', '草稿，先传上来占个位置。', '我', 'Robot,Minimal,Original,Sci-Fi', 'antenna none square none'],
);
/** The one with more parts than a page shows at once; only its palette changes anything. */
const MANY_PARTS = '摸鱼打工猫', PARTS = ['发型', '耳朵', '耳饰', '眼镜', '面饰', '领结', '披风', '上衣', '手套', '手持物', '腰带', '尾巴', '鞋子'];
const NEEDS_NEWER = '下一代形象', NEVER_ARRIVES = '断线气球', LARGE = '仙鹤童子', UPLOAD_FAILS = '失败';
const DAY_COLOURS = ['#f6d9c8', '#cfe6dc', '#d8d6f2', '#f5e7b8', '#cfe0f4', '#f2cfdb', '#dbe8c9', '#e6dccf'];

const skinOf = (look: string, i: number): Skin => {
  const [head, side, glasses, neck] = look.split(' ');
  let skin = normalizeSkin({ palette: PALETTES[i % PALETTES.length]!.id });
  for (const [slot, id] of [['head', head], ['side', side], ['glasses', glasses], ['neck', neck]] as const) if (id !== 'none') skin = wear(skin, slot, id!);
  return skin;
};
/** A picture of its own, without a page's styles: `backdrop` for a card, bare for a pack's thumbnail. */
function picture(i: number, size: [number, number], backdrop: boolean, pose = 'neutral'): string {
  const [w, h] = size, look = ROWS[i]![4], a = DAY_COLOURS[i % DAY_COLOURS.length]!, b = DAY_COLOURS[(i * 3 + 2) % DAY_COLOURS.length]!;
  const back = backdrop ? `<defs><linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#b)"/><ellipse cx="${w / 2}" cy="${h * .88}" rx="${h * .3}" ry="${h * .035}" fill="#000" opacity=".1"/>` : '';
  const at = backdrop ? h * .76 : h;
  const figure = look.startsWith('@')
    ? `<image href="data:image/png;base64,${readFileSync(join(WEB, look.slice(1))).toString('base64')}" x="${(w - at) / 2}" y="${(h - at) * .55}" width="${at}" height="${at}"/>`
    : `<svg x="${(w - at) / 2}" y="${(h - at) * .55}" width="${at}" height="${at}" viewBox="0 -44 256 304">${mini(pose, skinOf(look, i))}</svg>`;
  const css = COO_CSS.replace(/^:root.*$|^@media.*$/gm, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" style="--blush:#FF8FA8;--tear:#5AAEF0;--anger:#E5484D;${skinVars(skinOf(look.startsWith('@') ? 'none none none none' : look, i), false)}"><style>${css}</style>${back}${figure}</svg>`;
}
const dataUrl = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;

/** Writes item `i` as a pack to `dir`: Coo in its look with two more palettes, or a copy of the built-in figure its picture is of. */
function writePack(i: number, dir: string): void {
  const [title, line, author, , look] = ROWS[i]!;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const says = { zh: `这是「${title}」，${line}`, en: `This is "${title}". ${line}` };
  if (look.startsWith('@')) {
    const from = look.slice(1).split('/')[0]!;
    cpSync(join(WEB, from), dir, { recursive: true });
    const m = JSON.parse(readFileSync(join(dir, 'figure.json'), 'utf8'));
    writeFileSync(join(dir, 'figure.json'), JSON.stringify({ ...m, id: `demo-${i}`, name: { zh: title, en: title }, author, summary: { zh: line, en: line } }));
    return;
  }
  const coo = JSON.parse(readFileSync(join(WEB, 'coo', 'figure.json'), 'utf8'));
  const base = skinOf(look, i), palettes = [0, 3, 5].map((n) => PALETTES[(i + n) % PALETTES.length]!);
  const looks = Object.fromEntries(palettes.map((p, n) => [`c${n + 1}`, { ...base, palette: p.id }]));
  const names = coo.axes[0].options as Array<{ id: string; name: Record<string, string> }>;
  writeFileSync(join(dir, 'thumb.svg'), picture(i, [256, 256], false));
  writeFileSync(join(dir, 'figure.js'), `import { COO_CSS, cooFigure, normalizeSkin, skinCss } from '/web/coo/coo.js';
const LOOKS = ${JSON.stringify(looks)};
const lookOf = (id) => normalizeSkin(LOOKS[String(id).split('-')[0]] ?? LOOKS.c1);
export function createBody(base, { kit, host }) {
  const body = kit.createBody({ ...host, start: { ...host.start, skin: lookOf(host.start?.scheme) } }, { figure: cooFigure(), css: COO_CSS, skinCss: (s) => skinCss(s) });
  const set = body.set;
  body.set = ({ skin, ...rest }) => set(rest);
  body.setScheme = (id) => set({ skin: lookOf(id) });
  return body;
}
`);
  writeFileSync(join(dir, 'figure.json'), JSON.stringify({
    ...coo, id: `demo-${i}`, api: title === NEEDS_NEWER ? 9 : coo.api, version: '1.2.0', name: { zh: title, en: title }, about: says, summary: { zh: line, en: line }, author,
    entry: 'figure.js', export: 'createBody', thumb: 'thumb.svg', presets: [],
    axes: [{ id: 'palette', kind: 'color', name: coo.axes[0].name, options: palettes.map((p, n) => ({ id: `c${n + 1}`, name: names.find((o) => o.id === p.id)?.name ?? { zh: p.id }, accent: p.l[1] })) },
      ...(title === MANY_PARTS ? PARTS.map((part, n) => ({ id: `p${n}`, name: { zh: part, en: `Part ${n + 1}` }, options: [{ id: 'none', name: { zh: '无', en: 'None' } }, ...palettes.map((p, k) => ({ id: `o${k + 1}`, name: { zh: `${part} ${k + 1}`, en: `Option ${k + 1}` }, accent: p.l[1] }))] })) : [])],
  }));
}

export function createWorkshop(): FigureWorkshop {
  const root = process.env.COOPANION_WORKSHOP_CONTENT!;
  const now = Date.now(), temp = join(dirname(root), 'details');
  mkdirSync(root, { recursive: true });
  const items: WorkshopItem[] = ROWS.map(([title, line, author, tags], i) => {
    const age = 2 + (i * 37) % 210, visibility = OWN[i - ROWS.length + OWN.length] ?? 'public', seen = visibility === 'public' ? 1 : visibility === 'private' ? 0 : .002;
    const up = Math.round((4 + (i * 53) % 190) * seen);
    return {
      id: String(3100000001 + i * 7919), title, description: `${line}\n\n三种配色，会挥手、打盹、跟着音乐点头。欢迎在评论里说说想看的动作。`,
      author: { id: `7656119${1000 + author.length * 31 + author.charCodeAt(0)}`, name: author },
      preview: dataUrl(picture(i, [640, 360], true)), screenshots: ['happy', 'sleep', 'surprised'].map((pose) => dataUrl(picture(i, [960, 540], true, pose))),
      tags: [...tags.split(','), 'Colours', ...(i % 3 === 0 ? ['Sounds'] : []), i === 28 ? 'Mature' : 'Everyone'],
      created: now - age * DAY, updated: now - Math.max(1, age - (i % 4) * 9) * DAY, subscribers: Math.round((40 + (i * 7919) % 18000) * seen), votesUp: up, votesDown: Math.round(up * ((i * 7) % 10) / 40),
      bytes: (title === LARGE ? 180 : 2 + (i * 13) % 24) * 1048576, url: `https://steamcommunity.com/sharedfiles/filedetails/?id=${3100000001 + i * 7919}`, visibility,
    };
  });
  const mine = new Set(items.slice(-OWN.length).map((i) => i.id));
  const subs = new Map<string, WorkshopSubscription>(readdirSync(root).map((id) => [id, { id, state: 'ready', done: 1, total: 1 }]));
  const steamFile = join(dirname(root), 'steam');
  const reach = async () => { await wait(250); if (existsSync(steamFile)) throw new Error('还没有连接 Steam'); if (existsSync(join(dirname(root), 'offline'))) throw new Error('连接不上 Steam：客户端没有运行'); };
  const indexOf = (id: string) => items.findIndex((i) => i.id === id);
  const value: Record<string, (i: WorkshopItem) => number> = {
    trend: (i) => i.subscribers / (1 + (now - i.created) / DAY / 20), subscribed: (i) => i.subscribers, rating: (i) => i.votesUp / (i.votesUp + i.votesDown + 5), newest: (i) => i.created, updated: (i) => i.updated,
  };
  return {
    account() {
      if (!existsSync(steamFile)) return { state: 'connected', optional: true, person: { id: '1', name: '纸灯笼', picture: dataUrl(picture(1, [64, 64], true)), url: 'https://steamcommunity.com/' } };
      return { state: readFileSync(steamFile, 'utf8').trim() as WorkshopAccount['state'], optional: true };
    },
    connect() { setTimeout(() => rmSync(steamFile, { force: true }), 1500); },
    disconnect() { writeFileSync(steamFile, 'off'); },
    roots: () => [root],
    isSubscribed: (id) => subs.has(id),
    async query({ sort, tags = [], text, from, page = 1 }: WorkshopQuery) {
      await reach();
      const words = (text ?? '').toLowerCase().split(/\s+/).filter(Boolean), by = value[sort] ?? value.trend!;
      const friends = new Set(from === 'friends' ? ['Marlow'] : ['鲸落工坊']);
      const found = items.filter((i) => i.visibility === 'public' && tags.every((set) => set.some((t) => i.tags.includes(t))) && (!from || friends.has(i.author.name))
        && words.every((w) => `${i.title} ${i.description} ${i.author.name}`.toLowerCase().includes(w))).sort((a, b) => by(b) - by(a));
      return { items: found.slice((page - 1) * 50, page * 50), total: found.length };
    },
    async items(ids) { await reach(); return items.filter((i) => ids.includes(i.id)); },
    async subscriptions() { return [...subs.values()].map((s) => ({ ...s })); },
    async subscribe(id) {
      await reach();
      const item = items.find((i) => i.id === id)!, sub: WorkshopSubscription = { id, state: 'downloading', done: 0, total: item.bytes ?? 0 };
      subs.set(id, sub);
      item.subscribers++;
      void (async () => {
        for (let k = 1; k <= 20; k++) {
          await wait(200);
          if (subs.get(id) !== sub) return;
          if (item.title === NEVER_ARRIVES && k > 9) { Object.assign(sub, { state: 'failed', problem: '下载中断：磁盘空间不足' }); return; }
          sub.done = Math.round(sub.total * k / 20);
        }
        writePack(indexOf(id), join(root, id));
        sub.state = 'ready';
      })();
    },
    async unsubscribe(id) { await reach(); subs.delete(id); },
    async contents(id) {
      await reach();
      if (existsSync(join(root, id))) return join(root, id);
      const i = indexOf(id);
      if (!ROWS[i]) throw new Error('这个物品还没有内容');
      await wait(items[i]!.bytes! / 1048576 * 15);
      writePack(i, join(temp, id));
      return join(temp, id);
    },
    async mine() { await reach(); return items.filter((i) => mine.has(i.id)); },
    async publish(s, progress) {
      for (let k = 1; k <= 20; k++) { await wait(150); progress(k / 20); if (k > 9 && s.title.includes(UPLOAD_FAILS)) throw new Error('上传中断：Steam 云空间不足'); }
      const old = items.find((i) => i.id === s.item), id = old?.id ?? String(3200000001 + mine.size);
      const type = s.previewFile?.endsWith('.png') ? 'png' : s.previewFile?.endsWith('.gif') ? 'gif' : 'jpeg';
      const preview = s.previewFile ? `data:image/${type};base64,${readFileSync(s.previewFile).toString('base64')}` : old?.preview ?? null;
      const next: WorkshopItem = {
        id, title: s.title, description: s.description, author: { id: '1', name: '我' }, preview, screenshots: [], tags: s.tags,
        created: old?.created ?? Date.now(), updated: Date.now(), subscribers: old?.subscribers ?? 0, votesUp: 0, votesDown: 0, bytes: null, url: `https://steamcommunity.com/sharedfiles/filedetails/?id=${id}`, visibility: s.visibility,
      };
      if (old) Object.assign(old, next); else { items.push(next); mine.add(id); }
      return { id, agreementUrl: AGREEMENT_URL };
    },
  };
}
