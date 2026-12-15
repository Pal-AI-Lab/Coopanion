/**
 * The `coopanion` World: what the app itself has to tell Coo, as internal events.
 *
 * - After an update, the release notes of every version since the last one this install ran
 *   (`docs/releases/v<version>.md`, which the installer ships), once the pet page is connected. A
 *   new install starts silent; an install from before this World (no state file) hears the
 *   current version's notes only. Development runs (`dev`) say nothing. With English model text a
 *   version's `v<version>.en.md` is read instead, when it exists. With the notes goes the newest
 *   letter from the developers among those versions (`v<version>.letter.md`, `.letter.en.md` in
 *   English), whole, with its link on GitHub; the GitHub release does not carry letters.
 * - Once, to an install from before the right-click menu showed the hover buttons alone, while its hover buttons
 *   are still the default ones: that the menu changed, where the actions it no longer lists are, and where
 *   hover buttons are picked. A new install is never told.
 * - When the person changes a setting Coo shows or works by (what it calls them, Coo's dress, size,
 *   colours, walking, sounds, which touches wake it, what it may change itself, voice input, computer
 *   use), what changed, from what to what. A switch of
 *   figure or of a figure pack's pick is the desktop-pet World's to tell: it knows the body.
 *   Both write paths (the settings window's forms and a World's own `persist`) change the live
 *   config object, which is read every second; changes in a row reach Coo as one event, after the
 *   bus's debounce. Changes the introduction makes are not told: the introduction's record tells them.
 * - When the introduction ends, walked through or closed, its record: Coo's lines and the
 *   person's answers (`guide.ts`), with what is Coo's to settle with the person after it.
 *
 * - Wake-ups Coo sets for itself (`alarms.ts`): its tools, the event when one is due, and the `alarms`
 *   panel (`webui/client.ts`), which lists them and cancels one; a cancel there is told to Coo.
 *
 * Every event is in the model-text language of the app language (`language.ts`), read when it is rendered.
 *
 * The last version told is kept in `notice.json` in the deployment directory, written when the
 * event is delivered, so an update told while events are held (no key yet) is told on a later start.
 * `menuTold` beside it says the menu's change needs no telling any more, and is written the same way.
 */
import { existsSync, readdirSync } from 'node:fs';
import { asRecord, field, isRecord, readState, writeState } from './state-file.ts';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Logger, ToolDef, ToolOutcome, World, WorldWebUiDecl, WorldHost } from 'cortico/core/types.ts';
import type { Language } from 'cortico/core/language.ts';
import { nowIso, readTextFile } from 'cortico/core/util.ts';
import { describeTools, type WorldDefinition, type WorldDescribe, type WorldSection } from 'cortico/world.ts';
import { DESKTOP_PET_DEFAULTS, MAX_HOVER_BUTTONS, SELF_KEYS, hoverButtonList, petText, selfAdjustMode } from 'cortico-world-desktop-pet';
import { ALARM_TOOL_DECLS, Alarms, type Alarm } from './alarms.ts';
import {
  actStepLog, BrowserActError, MAX_ACT_STEPS, MAX_ACT_WAIT_MS, parseBrowserActFromStep, parseBrowserActSteps, type ActGuard, type BrowserActResult,
  type BrowserActStep, type BrowserActStepResult,
} from './browser-channel.ts';
import type { GuideEnd } from './guide.ts';
import { coreText } from './i18n/index.ts';
import { modelLanguage, type ModelLanguage } from './language.ts';
import { appendWakeRecord } from './browser-chat.ts';
import { BrowserEscalationQueue, clampSensitivity, type EscalationResult } from './browser-escalation.ts';
import { listSkills, readDraft, readSkill, SkillError, type Skill, type SkillIndexEntry, type SkillStep, type SkillDraft } from './skills.ts';
import { distillDraftToSkill, type DistillDeps, type DistillToSkillResult } from './skill-distill.ts';
import { runSkill, type ReplayDeps, type ReplayOutcome } from './skill-replay.ts';
import { proposeParams } from './skill-diff.ts';
import {
  appendRun, computeStale, readRuns, summariseRuns, updateSkillHistory, type SkillRun,
} from './skill-runs.ts';
import { panelText } from './webui/strings.ts';

export const NOTICE_ID = 'coopanion';

/** What the `alarms` panel's `list` and `cancel` return: the alarms set, soonest first, and the time zone their times are in. */
export interface AlarmsState { timezone: string; alarms: Alarm[] }
/** How often the watched settings are compared with the last look. */
const LOOK_EVERY_MS = 1000;
/** Where the release notes stop being about the app: the download list that ends each file, by the file's language. */
const NOTES_END: Record<ModelLanguage, RegExp> = { zh: /^## 下载/m, en: /^## Download/m };
/** Where a letter is read on GitHub: the file at its version's tag. */
const LETTER_URL = (version: string, file: string) => `https://github.com/Pal-AI-Lab/Coopanion/blob/v${version}/docs/releases/${file}`;

export interface NoticeAssembly {
  /** The running version (`COOPANION_VERSION`), `dev` outside a packaged app. */
  version: string;
  /** `docs/releases` of the program directory. */
  notesDir: string;
  /** `notice.json` in the deployment directory. */
  stateFile: string;
  /** `alarms.json` in the deployment directory. */
  alarmsFile: string;
  /** A new install, introduction not run and no key: its first version is not news. */
  newInstall: () => boolean;
  /** A value of the live config by dotted path; `language` gives the model-text language. */
  read: (path: string) => unknown;
  /** The pet page is connected, so Coo can answer in its bubble. */
  petConnected: () => boolean;
  /** The introduction is running and makes its own changes. */
  guiding: () => boolean;
  /** Runs page-action steps in the connected extension; absent outside the app's own assembly. */
  browserAct?: (steps: readonly BrowserActStep[], signal?: AbortSignal, fromStep?: number, guard?: ActGuard) => Promise<BrowserActResult>;
  /** The skills directory; absent outside the app's own assembly, which hides the skill tool. */
  skillsDirectory?: () => string;
  /** One tool-less model turn for distilling a recorded draft; absent outside the app's own assembly. */
  complete?: DistillDeps['complete'];
  /** `<rootDir>` for browser-chat day files (chat log and wake-up audit lines); absent in tests. */
  browserChatRoot?: () => string;
  /** Injected clock (ms since epoch) for tests. */
  now?: () => number;
  /** Where a page action is logged, in the channel's own log when the app assembles it; absent in tests. */
  log?: Logger;
  /** Rebuilds the session's system prefix when a World's tools no longer match it; resolves once they do. */
  refreshTools: () => Promise<void>;
  /** The instance, once created, for the introduction to hand its record to. */
  onCreate?: (world: NoticeWorld) => void;
  /** Its name when Core assembles the Worlds, in the app language of that moment (core/i18n `noticeLabel`). */
  label: () => string;
}

type Version = [number, number, number];

export function parseVersion(v: string): Version | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function compare(a: Version, b: Version): number {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}

/** The `v<version><suffix>` files in `dir` of the versions after `from` up to `to`, oldest first; with `from` null, of `to` only. */
function versionFiles(dir: string, suffix: string, from: string | null, to: string): Array<{ name: string; v: Version }> {
  const upper = parseVersion(to);
  if (!upper) return [];
  const lower = from === null ? null : parseVersion(from);
  const files = existsSync(dir) ? readdirSync(dir) : [];
  return files
    .map((name) => ({ name, v: name.endsWith(suffix) ? parseVersion(name.slice(0, -suffix.length)) : null }))
    .filter((f): f is { name: string; v: Version } => f.v !== null)
    .filter(({ v }) => compare(v, upper) <= 0 && (lower ? compare(v, lower) > 0 : compare(v, upper) === 0))
    .sort((a, b) => compare(a.v, b.v));
}

/**
 * The notes of the versions after `from` up to `to`, oldest first, each cut before its download
 * list; with `from` null, the notes of `to` only. Versions without a file are left out. In English a
 * version's `.en.md` file is taken when there is one, its Chinese file otherwise.
 */
export function releaseNotes(dir: string, from: string | null, to: string, language: ModelLanguage = 'zh'): Array<{ version: string; text: string }> {
  return versionFiles(dir, '.md', from, to)
    .map(({ name, v }) => {
      const english = name.replace(/\.md$/, '.en.md');
      const [file, written]: [string, ModelLanguage] = language === 'en' && existsSync(join(dir, english)) ? [english, 'en'] : [name, 'zh'];
      const text = readTextFile(join(dir, file)).replaceAll('\r\n', '\n');
      const end = text.search(NOTES_END[written]);
      return { version: v.join('.'), text: (end < 0 ? text : text.slice(0, end)).trim() };
    });
}

export interface Letter { version: string; text: string; url: string }

/**
 * The letter of the newest version in `releaseNotes`' range that has one, whole, or null. In English
 * its `.letter.en.md` file is taken when there is one.
 */
export function releaseLetter(dir: string, from: string | null, to: string, language: ModelLanguage = 'zh'): Letter | null {
  const newest = versionFiles(dir, '.letter.md', from, to).at(-1);
  if (!newest) return null;
  const english = newest.name.replace(/\.md$/, '.en.md');
  const file = language === 'en' && existsSync(join(dir, english)) ? english : newest.name;
  const version = newest.v.join('.');
  return { version, text: readTextFile(join(dir, file)).replaceAll('\r\n', '\n').trim(), url: LETTER_URL(version, file) };
}

interface Labels {
  /** id → Chinese name of Coo's palettes and its accessories (all slots). */
  palettes: Record<string, string>;
  accessories: Record<string, string>;
}

/** Names as the dressing page shows them in Chinese, from Coo's manifest in the pet package; ids stand in for any that fail to load. */
async function loadLabels(): Promise<Labels> {
  const labels: Labels = { palettes: {}, accessories: {} };
  const require = createRequire(import.meta.url);
  try {
    const manifest = JSON.parse(readTextFile(require.resolve('cortico-world-desktop-pet/web/coo/figure.json'))) as {
      axes: Array<{ id: string; options: Array<{ id: string; name: Record<string, string> }> }>;
    };
    for (const axis of manifest.axes) {
      const into = axis.id === 'palette' ? labels.palettes : labels.accessories;
      for (const o of axis.options) into[o.id] = o.name.zh ?? o.id;
    }
  } catch { /* ids */ }
  return labels;
}

const PET = 'worlds.desktop-pet';
const CUA = 'worlds.desktop-pet.cua';

/** The settings told when they change, in this order; `key` names the setting in the text tables. */
const WATCHED = [
  { path: `${PET}.user`, key: 'user' },
  { path: `${PET}.skin.palette`, key: 'palette' },
  { path: `${PET}.skin.head`, key: 'head' },
  { path: `${PET}.skin.side`, key: 'side' },
  { path: `${PET}.skin.glasses`, key: 'glasses' },
  { path: `${PET}.skin.neck`, key: 'neck' },
  { path: `${PET}.skin.colors`, key: 'colors' },
  { path: `${PET}.window.scale`, key: 'scale' },
  { path: `${PET}.theme`, key: 'theme' },
  { path: `${PET}.roam`, key: 'roam' },
  { path: `${PET}.sound`, key: 'sound' },
  { path: `${PET}.touch.wakeOn`, key: 'wakeOn' },
  { path: `${PET}.touch.wakeKinds`, key: 'wakeKinds' },
  { path: `${PET}.selfAdjust`, key: 'selfAdjust' },
  { path: `${PET}.selfAdjustCustom`, key: 'selfAdjustCustom' },
  { path: `${PET}.asr.enabled`, key: 'voice' },
  { path: `${CUA}.enabled`, key: 'cua' },
  { path: `${CUA}.control`, key: 'control' },
  { path: `${CUA}.permission`, key: 'permission' },
] as const;

type WatchedKey = typeof WATCHED[number]['key'];

/**
 * How a watched setting is told: its name, and how a value is said (absent: as it is). `changedOnly`
 * settings are told as changed, without the values.
 */
interface SettingText {
  name: string;
  say?: (value: unknown, labels: Labels) => string;
  changedOnly?: true;
}

const named = (table: Record<string, string>) => (v: unknown) => table[String(v)] ?? String(v);
/** A list of ids by their names, or `none` when it is empty. */
const listed = (table: Record<string, string>, none: string, join: string) => (v: unknown) => {
  const ids = Array.isArray(v) ? v.map(String) : [];
  return ids.length ? ids.map((id) => table[id] ?? id).join(join) : none;
};
/** The items `selfAdjustCustom` lets Coo change at once, by the names `pet_set` takes them under, or `none`. */
const directItems = (none: string, join: string) => (v: unknown) => {
  const map = v && typeof v === 'object' ? v as Record<string, unknown> : {};
  const on = SELF_KEYS.filter((k) => map[k] === true);
  return on.length ? on.join(join) : none;
};
const label = (pick: (l: Labels) => Record<string, string>) => (v: unknown, l: Labels) => pick(l)[String(v)] ?? String(v);

const zh = {
  settings: {
    user: { name: '你对对方的称呼' },
    palette: { name: 'Coo 的配色', say: label((l) => l.palettes) },
    head: { name: 'Coo 的头饰', say: label((l) => l.accessories) },
    side: { name: 'Coo 的耳饰', say: label((l) => l.accessories) },
    glasses: { name: 'Coo 的眼镜', say: label((l) => l.accessories) },
    neck: { name: 'Coo 的颈饰', say: label((l) => l.accessories) },
    colors: { name: 'Coo 配件的颜色', changedOnly: true },
    scale: { name: '你在屏幕上的大小', say: (v) => `${v} 倍` },
    theme: { name: '黑白模式', say: named({ dark: '夜间(浅色身体)', light: '白天(深色身体)' }) },
    roam: { name: '你平时走动多少', say: named({ free: '常走动', calm: '多待着', off: '不乱动' }) },
    sound: { name: '音效', say: (v) => (v ? '开' : '关') },
    wakeOn: {
      name: '互动时你什么时候回应(回应模式)',
      say: named({ none: '安静(互动都跟着下一批事件送到)', poke: '默认(只有戳会马上叫你)', all: '积极(每种互动都马上叫你)', custom: '自定义(下一项里的互动马上叫你)' }),
    },
    wakeKinds: { name: '自定义回应模式下马上叫你的互动', say: listed({ poke: '戳', pet: '摸头', throw: '甩出去', drop: '拎起来放下' }, '无', '、') },
    selfAdjust: {
      name: '你能不能自己改设置(自主配置权限)',
      say: (v) => ({ off: '禁止(pet_set、pet_quiet 都用不了)', default: '默认', any: '任意(都直接改)', custom: '自定义(下一项里的直接改,其余先征得同意)' })[selfAdjustMode(v)],
    },
    selfAdjustCustom: {
      name: '自定义权限下你能直接改的设置',
      say: directItems('无', '、'),
    },
    voice: { name: '语音输入', say: (v) => (v ? '开' : '关') },
    cua: { name: '让你操作这台电脑', say: (v) => (v ? '开' : '关') },
    control: { name: '允许你动鼠标键盘', say: (v) => (v ? '开' : '关') },
    permission: {
      name: '你操作电脑前什么时候先问对方',
      say: named({ 'ask-each-turn': '每轮都问', 'ask-before-acting': '看屏幕不问,动鼠标键盘前每轮问', 'ask-once': '动手前问一次,同意后一段时间内不再问', 'never-ask': '都不问' }),
    },
  } as Record<WatchedKey, SettingText>,
  changedLine: (name: string) => `- ${name}:换了`,
  settingLine: (name: string, from: string, to: string) => `- ${name}:${from} → ${to}`,
  changed: '[设置变化] 对方刚改了这些设置,已经生效:',

  updatedFrom: (from: string, to: string) => `[应用更新] Coopanion 刚从 ${from} 更新到 ${to}。`,
  updatedTo: (to: string) => `[应用更新] Coopanion 刚更新到 ${to}。`,
  noNotes: '这个版本没有附带更新说明。',
  notesIntro: (several: boolean) => `下面是${several ? '这之间各版本' : '这个版本'}的更新说明,原文是写给对方看的:`,
  notesOutro: '\n挑对方用得上的新功能和修复,用你自己的话告诉对方,不用照念,也不用一次说完。',
  letterIntro: (version: string, url: string) => `开发者还随 ${version} 写了一封信,全文在下面,原文链接是 ${url}`,
  letterOutro: '\n要不要转达、怎么转达由你决定:可以用自己的话讲,可以念原文,可以给对方原文链接,也可以先问对方想不想听。',

  menuChanged: (hover: string, max: number) => [
    `[右键菜单] 这个版本起,你的右键菜单右侧只放「悬停按钮」里选的动作,和鼠标停在你身上时旁边出现的是同一组;左侧的设置、暂停/继续和退出照旧。之前的版本会把其余动作也列在右键菜单里。对方的悬停按钮是默认的${hover}。`,
    '没选进悬停按钮的动作,入口在这些地方:',
    '- 装扮:设置窗口的「装扮」页',
    '- 夜间模式:「装扮」页预览上的按钮',
    '- 大小:「装扮」页的「大小」,或「习惯」页「显示」里的「大小」',
    '- 走动:「习惯」页「行为与互动」里的「走动」',
    '- 音效:「习惯」页的「音效」',
    '- 隐藏:托盘菜单的「隐藏桌宠」',
    '- 我的 World:设置窗口「World 扩展」页的「我的 World」',
    `悬停按钮在「习惯」页「行为与互动」里的「悬停按钮」选择,最多 ${max} 个,选进去的动作右键菜单里也有。`,
  ].join('\n'),

  someone: '对方',
  guideFinished: (name: string) => `[启动引导] ${name}刚在你的气泡里走完了启动引导:定了你怎么称呼对方(「${name}」)、你平时活泼到什么程度、互动时你什么时候回应、用哪家模型服务,也看过了怎么语音输入、按钮和菜单在哪。`,
  guideClosed: (name: string, step: number) => `[启动引导] ${name}在第 ${step} 步关掉了启动引导,后面的步骤没有走。`,
  guideRecord: '下面是引导里的对话。引导按程序写好的台词走,「Coo:」那几行是程序替你说的:',
  guideAfter: (name: string) => [
    `接下来可以和${name}商量你们之间的设定:你的性格和说话方式、你怎么称呼对方、对方想怎么叫你、希望你平时做什么不做什么。`,
    '- 你的人设是工作区里的 CONSTITUTION.md,每次开新 session 都放进你的系统前缀。商量出结果后你可以自己改它,下一次 session 生效。',
    '- 对方的称呼是设置窗口「习惯」页的「称呼」,由对方自己改;商量好的称呼和其他偏好可以记进你的工作区。',
    '- 工作区里的 PARTNER.md 每次都整份放进你的系统前缀,适合记你对对方的了解,要保持精简;细节写进 partner/ 目录下的文件,需要时再读。要不要写、写什么由你决定。',
    '- 设置窗口的「系统提示词」页能看到并编辑你的整份系统提示词,CONSTITUTION 也在里面。可以引导对方去那里按自己的喜好改;对方想改什么,你也可以替对方改。',
    '不用一次说完,看对方的兴致。',
  ],
};

const en: typeof zh = {
  settings: {
    user: { name: 'what you call the person' },
    // English says the ids, which pet_set takes
    palette: { name: 'Coo\'s colours' },
    head: { name: 'Coo\'s headwear' },
    side: { name: 'Coo\'s ear accessory' },
    glasses: { name: 'Coo\'s glasses' },
    neck: { name: 'Coo\'s neckwear' },
    colors: { name: 'the colours of Coo\'s accessories', changedOnly: true },
    scale: { name: 'your size on screen', say: (v) => `${v}×` },
    theme: { name: 'night or day look', say: named({ dark: 'night (light body)', light: 'day (dark body)' }) },
    roam: { name: 'how much you walk about', say: named({ free: 'free (walks often)', calm: 'calm (mostly stays put)', off: 'off (does not wander)' }) },
    sound: { name: 'sound effects', say: (v) => (v ? 'on' : 'off') },
    wakeOn: {
      name: 'when you respond to touches (response mode)',
      say: named({ none: 'quiet (every touch comes with the next batch of events)', poke: 'default (only a poke wakes you)', all: 'eager (every touch wakes you)', custom: 'custom (the touches in the next item wake you)' }),
    },
    wakeKinds: { name: 'the touches that wake you in the custom response mode', say: listed({ poke: 'poke', pet: 'pat on the head', throw: 'throw', drop: 'pick up and put down' }, 'none', ', ') },
    selfAdjust: {
      name: 'whether you may change settings yourself (self-adjustment)',
      say: (v) => ({ off: 'off (neither pet_set nor pet_quiet works)', default: 'default', any: 'anything (all change at once)', custom: 'custom (the items in the next one change at once, the rest are asked first)' })[selfAdjustMode(v)],
    },
    selfAdjustCustom: {
      name: 'the settings you may change at once under custom self-adjustment',
      say: directItems('none', ', '),
    },
    voice: { name: 'voice input', say: (v) => (v ? 'on' : 'off') },
    cua: { name: 'letting you operate this computer', say: (v) => (v ? 'on' : 'off') },
    control: { name: 'letting you use the mouse and keyboard', say: (v) => (v ? 'on' : 'off') },
    permission: {
      name: 'when you ask the person before using the computer',
      say: named({ 'ask-each-turn': 'every turn', 'ask-before-acting': 'not before looking at the screen; every turn before mouse or keyboard input', 'ask-once': 'once before acting, then not again for a while after a yes', 'never-ask': 'never' }),
    },
  },
  changedLine: (name) => `- ${name}: changed`,
  settingLine: (name, from, to) => `- ${name}: ${from} → ${to}`,
  changed: '[settings changed] The person just changed these settings, now in effect:',

  updatedFrom: (from, to) => `[app update] Coopanion was just updated from ${from} to ${to}.`,
  updatedTo: (to) => `[app update] Coopanion was just updated to ${to}.`,
  noNotes: ' This version came without release notes.',
  notesIntro: (several) => ` Below are the release notes of ${several ? 'each version in between' : 'this version'}, written for the person to read:`,
  notesOutro: '\nPick the new features and fixes the person can use and tell them in your own words; no need to read them out or to say it all at once.',
  letterIntro: (version, url) => `The developers also wrote a letter with ${version}, in full below; its link is ${url}`,
  letterOutro: '\nWhether and how to pass it on is yours to decide: tell it in your own words, read it out, give them the link, or first ask whether they want to hear it.',

  menuChanged: (hover, max) => [
    `[right-click menu] From this version on, the right side of your right-click menu shows only the actions picked as hover buttons, the same ones that appear beside you while the pointer rests on you; settings, pause/resume and quit on its left are as before. Earlier versions listed every other action there too. The person's hover buttons are the default ones: ${hover}.`,
    'Where the actions not picked as hover buttons are:',
    '- Dress up: the Dress up page of the settings window',
    '- Night mode: the button on the preview of the Dress up page',
    '- Size: "Size" on the Dress up page, or "Size" under Display on the Habits page',
    '- Walking: "Walking" under Behavior on the Habits page',
    '- Sounds: "Sounds" on the Habits page',
    '- Hide: "Hide pet" in the tray menu',
    '- My Worlds: "My Worlds" on the World extensions page of the settings window',
    `Hover buttons are picked under "Hover buttons" in Behavior on the Habits page, up to ${max}; the right-click menu shows the ones picked.`,
  ].join('\n'),

  someone: 'the person',
  guideFinished: (name) => `[introduction] ${name} just walked through the introduction in your bubble: settled what you call them ("${name}"), how lively you are day to day, when you respond to touches, and which model service to use, and saw how voice input works and where the buttons and the menu are.`,
  guideClosed: (name, step) => `[introduction] ${name} closed the introduction at step ${step}; the steps after it were not walked through.`,
  guideRecord: 'Below is the conversation from the introduction. It follows lines the app wrote; the "Coo:" lines were said by the app on your behalf:',
  guideAfter: (name) => [
    `Next you can work out with ${name} how things are between you: your personality and way of talking, what you call them, what they want to call you, what they would like you to do or not do day to day.`,
    '- Your persona is CONSTITUTION.md in your workspace, which goes into your system prefix at the start of every new session. Once you have agreed on something you can edit it yourself; it takes effect from the next session.',
    '- What you call them is "Your name" on the Habits page of the settings window, which they change themselves; a name you agreed on and other preferences can go into your workspace.',
    '- PARTNER.md in your workspace goes into your system prefix whole every time, a place for what you know about them, so keep it short; details go in files under partner/, read when needed. Whether to write it and what goes in is yours to decide.',
    '- The System prompt page of the settings window shows your whole system prompt, CONSTITUTION included, and lets them edit it. You can point them there to change it to their liking; you can also make the changes they want for them.',
    'No need to cover it all at once; follow their interest.',
  ],
};

const NOTICE_TEXT: Record<ModelLanguage, typeof zh> = { zh, en };

function updatedText(from: string | null, to: string, notes: Array<{ version: string; text: string }>, letter: Letter | null, language: ModelLanguage = 'zh'): string {
  const t = NOTICE_TEXT[language];
  const head = from ? t.updatedFrom(from, to) : t.updatedTo(to);
  const lines = notes.length
    ? [`${head}${t.notesIntro(notes.length > 1)}`, ...notes.map((n) => `\n<release version="${n.version}">\n${n.text}\n</release>`), t.notesOutro]
    : [`${head}${t.noNotes}`];
  if (letter) lines.push(`\n${t.letterIntro(letter.version, letter.url)}`, `\n<letter version="${letter.version}">\n${letter.text}\n</letter>`, t.letterOutro);
  return lines.join('\n');
}

type Look = Record<string, string>;

function look(read: (path: string) => unknown): Look {
  return Object.fromEntries(WATCHED.map((w) => [w.path, JSON.stringify(read(w.path) ?? null)]));
}

/** One line per watched setting that differs between the two looks, in `WATCHED` order. */
function settingChanges(before: Look, after: Look, labels: Labels, language: ModelLanguage = 'zh'): string[] {
  const t = NOTICE_TEXT[language];
  return WATCHED.filter((w) => before[w.path] !== after[w.path]).map((w) => {
    const s = t.settings[w.key];
    const say = (raw: string | undefined) => {
      const v = raw === undefined ? null : JSON.parse(raw) as unknown;
      return s.say ? s.say(v, labels) : String(v);
    };
    return s.changedOnly ? t.changedLine(s.name) : t.settingLine(s.name, say(before[w.path]), say(after[w.path]));
  });
}

function guideText(end: GuideEnd, language: ModelLanguage = 'zh'): string {
  const t = NOTICE_TEXT[language];
  const name = end.name ?? t.someone;
  return [
    end.finished ? t.guideFinished(name) : t.guideClosed(name, end.step),
    t.guideRecord,
    '<guide>', ...end.transcript, '</guide>',
    ...(end.finished ? t.guideAfter(name) : []),
  ].join('\n');
}

/** `notice.json`: the last version told, and whether the right-click menu's change needs no telling any more. */
interface NoticeState { version: string; menuTold: boolean }

function restoreState(value: unknown): NoticeState {
  const record = asRecord(value);
  return {
    version: field(record, 'version', (v): v is string => typeof v === 'string'),
    menuTold: field(record, 'menuTold', (v): v is boolean => typeof v === 'boolean', false),
  };
}

const HOVER = `${PET}.hoverButtons`;

function changedText(lines: string[], language: ModelLanguage = 'zh'): string {
  return [NOTICE_TEXT[language].changed, ...lines].join('\n');
}

export class NoticeWorld implements World {
  readonly id = NOTICE_ID;
  private timer: ReturnType<typeof setInterval> | null = null;
  private host: WorldHost | null = null;
  private labels: Labels = { palettes: {}, accessories: {} };
  /** The settings as Coo last heard them, and as the last look saw them. */
  private told: Look = {};
  private seen: Look = {};
  private wasGuiding = false;
  /** The version Coo is to hear about, until the pet page connects. */
  private update: { from: string | null; to: string } | null = null;
  /** `notice.json` as read and as last written; `version` is null before the first one is told. */
  private state: { version: string | null; menuTold: boolean } = { version: null, menuTold: false };
  /** Coo is to hear that the right-click menu changed, until the pet page connects. */
  private menuNews = false;

  private readonly alarms: Alarms;
  private readonly escalations: BrowserEscalationQueue;

  constructor(private readonly a: NoticeAssembly, private readonly timezone: string) {
    this.alarms = new Alarms(a.alarmsFile, timezone, () => this.language);
    this.escalations = new BrowserEscalationQueue({
      now: () => this.a.now?.() ?? Date.now(),
      sensitivity: () => this.a.read('browser.escalation.sensitivity'),
      push: (wake) => {
        const first = wake.items[0];
        this.host?.pushDeferred({
          type: 'coopanion.browserEscalation',
          origin: 'internal',
          meta: {
            why: first?.why ?? wake.why,
            excerpt: first?.excerpt ?? '',
            at: first?.at ?? wake.at,
            sessionId: first?.sessionId ?? '',
            reason: first?.reason ?? '',
            sensitivity: clampSensitivity(this.a.read('browser.escalation.sensitivity')),
            items: wake.items.length,
            truncated: wake.truncated,
          },
          render: () => wake.text,
        }, { trigger: 'flush' });
      },
      logWake: (wake) => {
        const root = this.a.browserChatRoot?.();
        if (!root) return;
        const result = appendWakeRecord(root, {
          at: wake.at, why: wake.why, count: wake.items.length, truncated: wake.truncated,
        });
        if (!result.ok) this.a.log?.warn('browser escalation wake log failed', { problem: result.problem });
      },
    });
  }

  /** The model-text language of the app language as it is now. */
  private get language(): ModelLanguage {
    return modelLanguage(this.a.read('language'));
  }

  envPromptVars(): null { return null; }

  /** Its name in the console's rail in the language of each request, so it follows a language change without a restart. */
  webUi(language: Language = 'zh'): WorldWebUiDecl {
    return {
      label: coreText(language).noticeLabel,
      panels: [{ id: 'alarms', title: panelText(language).title, getMethods: ['list'] }],
      invoke: async (panel, method, args) => this.invoke(panel, method, args),
    };
  }

  private invoke(panel: string, method: string, args: unknown[]): AlarmsState {
    if (panel !== 'alarms') throw new Error(`no panel ${panel}`);
    if (method === 'cancel') {
      const alarm = this.alarms.cancel(args[0]);
      if (!alarm) throw new Error(`no alarm ${JSON.stringify(args[0])}`);
      this.host?.pushDeferred({ type: 'coopanion.alarm-cancelled', origin: 'internal', render: () => this.alarms.cancelledText(alarm) }, { trigger: 'debounce' });
    } else if (method !== 'list') throw new Error(`no method ${method}`);
    return { timezone: this.timezone, alarms: this.alarms.list() };
  }
  tools(): ToolDef[] {
    const own = this.alarms.tools();
    if (!this.a.browserAct) return own;
    const tools: ToolDef[] = [...own, { ...BROWSER_ACT_DECL, handler: (args, ctx) => this.runBrowserAct(args, ctx.signal) }];
    if (this.a.skillsDirectory) {
      tools.push({ ...BROWSER_SKILL_DECL, handler: (args, ctx) => this.runBrowserSkill(args, ctx.signal) });
    }
    return tools;
  }

  /** The agent's page-action call: validate first, then hand the steps to the extension. */
  private async runBrowserAct(args: Record<string, unknown>, signal?: AbortSignal): Promise<ToolOutcome> {
    const t = BROWSER_ACT_TEXT[this.language];
    const log = this.a.log;
    let steps: BrowserActStep[];
    let fromStep: number;
    try {
      steps = parseBrowserActSteps(args.steps);
      fromStep = parseBrowserActFromStep(args.fromStep, steps.length);
    } catch (err) {
      log?.warn('browser act refused: the call is invalid', { err });
      return { text: t.badSteps(err instanceof Error ? err.message : String(err)), failed: true };
    }
    // The call, with the plan; the channel logs each step's result as it comes back.
    log?.info('browser act', { count: steps.length, fromStep, plan: steps.map((step, index) => actStepLog(step, index)) });
    try {
      const result = await this.a.browserAct!(steps, signal, fromStep);
      if (!result.ok && result.steps.length === 0 && result.code) {
        log?.info('browser act stopped before a step', { code: result.code, rule: result.rule });
        return { text: t.error(result.code), failed: true };
      }
      const lines = result.steps.map((step) => !step.ok && (step.code === 'expect_failed' || step.code === 'target_not_found')
        ? `- ${t.scene(step)}`
        : `- ${step.index + 1}. ${step.ok ? '✓' : '✗'} ${step.note}`);
      log?.info('browser act finished', {
        ok: result.ok, count: result.steps.length, failed: result.steps.filter((step) => !step.ok).map((step) => step.index),
      });
      return {
        text: [result.ok ? t.done(result.steps.length) : t.failed(result.steps.length), ...lines].join('\n'),
        ...(result.ok ? {} : { failed: true as const }),
      };
    } catch (err) {
      const code = err instanceof BrowserActError ? err.code : 'failed';
      log?.warn('browser act failed', { code });
      return { text: t.error(code), failed: true };
    }
  }

  /** The agent's skill call: list, run one through the act path, or explain what is not built yet. */
  private async runBrowserSkill(args: Record<string, unknown>, signal?: AbortSignal): Promise<ToolOutcome> {
    const action = typeof args.action === 'string' ? args.action : '';
    if (action === 'list') {
      try {
        return { text: this.skillListText(this.skillEntries()) };
      } catch (err) {
        this.a.log?.warn('browser skill list failed', { err });
        return { text: `[browser_skill 没执行] 读不到技能目录：${errorMessage(err)}`, failed: true };
      }
    }
    if (action === 'propose') {
      const draftIdA = typeof args.draftIdA === 'string' ? args.draftIdA.trim() : '';
      const draftIdB = typeof args.draftIdB === 'string' ? args.draftIdB.trim() : '';
      if (!draftIdA || !draftIdB) return { text: '[browser_skill 没执行] propose 需要 draftIdA 和 draftIdB 两份草稿。', failed: true };
      const dir = this.a.skillsDirectory!();
      let draftA: SkillDraft;
      let draftB: SkillDraft;
      try {
        draftA = readDraft(dir, draftIdA);
        draftB = readDraft(dir, draftIdB);
      } catch (err) {
        this.a.log?.warn('browser skill propose draft not read', { draftIdA, draftIdB, err });
        return { text: `[browser_skill 没执行] 读不到草稿：${errorMessage(err)}`, failed: true };
      }
      const diff = proposeParams(draftA.events, draftB.events);
      const lines: string[] = [];
      lines.push(`两份草稿：${draftA.id} 与 ${draftB.id}`);
      if (diff.proposals.length === 0) lines.push('没有提出参数。');
      else {
        lines.push(`提出 ${diff.proposals.length} 条参数：`);
        for (const proposal of diff.proposals) {
          lines.push(`- ${proposal.key}：第 ${proposal.at + 1} 步（${proposal.kind}）—— ${proposal.evidence}`);
        }
      }
      for (const note of diff.notes) lines.push(`说明：${note}`);
      this.a.log?.info('browser skill proposed', { draftIdA, draftIdB, proposals: diff.proposals.length, notes: diff.notes.length });
      return { text: lines.join('\n') };
    }
    if (action === 'distill') {
      const draftId = typeof args.draftId === 'string' ? args.draftId.trim() : '';
      if (!draftId) return { text: '[browser_skill 没执行] distill 需要 draftId。', failed: true };
      if (!this.a.complete) return { text: '[browser_skill 没执行] 没有可用的模型，草稿没有整理。', failed: true };
      const hint = typeof args.hint === 'string' && args.hint.trim() ? args.hint.trim().slice(0, 500) : undefined;
      const dir = this.a.skillsDirectory!();
      let result: DistillToSkillResult;
      try {
        result = await distillDraftToSkill({ complete: this.a.complete }, dir, draftId, hint);
      } catch (err) {
        this.a.log?.warn('browser skill distill failed', { draftId, err });
        return { text: `[browser_skill 没执行] 整理草稿失败：${errorMessage(err)}`, failed: true };
      }
      this.a.log?.info('browser skill distilled', {
        draftId, ok: result.ok, skillId: result.skillId, problems: result.problems.map((problem) => problem.code),
      });
      return this.distillOutcomeText(draftId, result);
    }
    if (action === 'save' || action === 'delete') {
      return {
        text: action === 'save'
          ? '[browser_skill 未执行] save 还没实现：技能要由人看过、改过之后再保存。'
          : '[browser_skill 未执行] delete 还没实现：请在技能列表里删除。',
        failed: true,
      };
    }
    if (action !== 'run') {
      return { text: '[browser_skill 没执行] action 只能是 list、run、distill、propose、save 或 delete。', failed: true };
    }
    const id = typeof args.id === 'string' ? args.id.trim() : '';
    if (!id) return { text: '[browser_skill 没执行] run 需要技能 id。', failed: true };
    const values = skillValues(args.values);
    if (values === null) return { text: '[browser_skill 没执行] values 必须是字符串值组成的对象。', failed: true };
    const dir = this.a.skillsDirectory!();
    let skill: Skill;
    try {
      skill = readSkill(dir, id);
    } catch (err) {
      this.a.log?.warn('browser skill not read', { id, err });
      return { text: `[browser_skill 没执行] 读不到技能 ${id}：${errorMessage(err)}`, failed: true };
    }
    const priorRuns = readRuns(dir, id);
    const staleBefore = skill.stale === true || computeStale(priorRuns);
    const staleCount = summariseRuns(priorRuns).consecutiveFailures;
    const staleLine = staleBefore
      ? (staleCount > 0 ? `这个技能连续 ${staleCount} 次回放失败，建议重录。` : '这个技能连续回放失败，建议重录。')
      : '';
    const deps: ReplayDeps = {
      act: (steps, fromStep, guard, actSignal) => this.a.browserAct!(steps, actSignal, fromStep, guard),
    };
    let outcome: ReplayOutcome;
    try {
      outcome = await runSkill(deps, skill, values, { signal });
    } catch (err) {
      this.a.log?.warn('browser skill did not run', { id, err });
      const why = err instanceof SkillError && err.code === 'missing_input'
        ? `缺少输入：${err.message}`
        : errorMessage(err);
      const code = err instanceof SkillError ? err.code : 'error';
      try {
        appendRun(dir, id, {
          at: nowIso(this.timezone),
          appVersion: this.a.version,
          ok: false,
          stepsRun: 0,
          totalSteps: skill.steps.length,
          failedStep: null,
          code,
          note: why,
          inputs: Object.keys(values),
        });
        updateSkillHistory(dir, id);
      } catch (historyErr) {
        this.a.log?.warn('browser skill run history failed', { id, err: historyErr });
      }
      return { text: `[browser_skill 没执行] 「${skill.name}」：${why}`, failed: true };
    }
    try {
      appendRun(dir, id, this.skillRunRecord(skill, values, outcome));
      updateSkillHistory(dir, id);
    } catch (err) {
      this.a.log?.warn('browser skill run history failed', { id, err });
    }
    this.a.log?.info('browser skill finished', {
      id, ok: outcome.ok, code: outcome.code, failedStep: outcome.failedStep, steps: outcome.steps.length,
    });
    const result = this.skillOutcomeText(skill, outcome);
    if (staleLine) result.text = `${staleLine}\n${result.text}`;
    return result;
  }

  /** One run record for the history file; inputs are keys only, never values. */
  private skillRunRecord(skill: Skill, values: Record<string, string>, outcome: ReplayOutcome): SkillRun {
    const totalSteps = skill.steps.length;
    const failedStep = outcome.ok ? null : (outcome.failedStep !== undefined ? outcome.failedStep + 1 : null);
    const failedSkillStep = failedStep !== null ? skill.steps[failedStep - 1] : undefined;
    const stepsRun = outcome.ok ? totalSteps : failedStep !== null ? Math.min(totalSteps, failedStep) : 0;
    const expected = failedSkillStep && failedSkillStep.type !== 'confirm' ? failedSkillStep.expect : outcome.expected;
    return {
      at: nowIso(this.timezone),
      appVersion: this.a.version,
      ok: outcome.ok,
      stepsRun,
      totalSteps,
      failedStep,
      ...(failedSkillStep ? { failedType: failedSkillStep.type } : {}),
      ...(outcome.code ? { code: outcome.code } : {}),
      ...(outcome.reason ? { reason: outcome.reason } : {}),
      ...(expected !== undefined ? { expected } : {}),
      ...(outcome.observed !== undefined ? { observed: outcome.observed } : {}),
      ...(outcome.note || !outcome.ok ? { note: outcome.note ?? outcome.message } : {}),
      inputs: Object.keys(values),
    };
  }

  /** The skill files, or an empty list before the directory exists; a read never creates it. */
  private skillEntries(): SkillIndexEntry[] {
    const dir = this.a.skillsDirectory!();
    return existsSync(dir) ? listSkills(dir).skills : [];
  }

  private skillListText(entries: readonly SkillIndexEntry[]): string {
    if (!entries.length) return '[browser_skill] 还没有技能。';
    const lines = [`[browser_skill] 有 ${entries.length} 个技能：`];
    for (const entry of entries) {
      lines.push(`- ${entry.id} 「${entry.name}」 ${entry.origin}${entry.stale ? '（该重录）' : ''}`);
    }
    return lines.join('\n');
  }

  /** One Chinese line per step; a failure stops here with the scene and never claims success. */
  private distillOutcomeText(draftId: string, result: DistillToSkillResult): ToolOutcome {
    if (result.ok && result.skillId) {
      const lines = [`[browser_skill] 已把草稿 ${draftId} 存成技能 ${result.skillId}${result.name ? `「${result.name}」` : ''}：`];
      result.steps.forEach((step, index) => lines.push(`- ${index + 1}. ${describeSkillStep(step)}`));
      if (result.warnings.length) lines.push(`提醒：${result.warnings.join('；')}`);
      lines.push('问题：无');
      return { text: lines.join('\n') };
    }
    const lines = [`[browser_skill 没存成] 草稿 ${draftId} 还是草稿，没有写入技能：`];
    if (!result.problems.length) lines.push('- 没有可保存的结果');
    for (const problem of result.problems) {
      const where = problem.step ? `第 ${problem.step} 步 ` : '';
      lines.push(`- ${where}[${problem.code}] ${problem.message}`);
    }
    lines.push('草稿保留在 skills/.drafts/ 里，可以改了再试。');
    return { text: lines.join('\n'), failed: true };
  }

  /** One Chinese line per step; a failure stops here with the scene and never claims success. */
  private skillOutcomeText(skill: Skill, outcome: ReplayOutcome): ToolOutcome {
    const head = `「${skill.name}」`;
    if (outcome.ok && outcome.steps.length) {
      const lines = [`[browser_skill] ${head}已完成 ${outcome.steps.length} 步：`];
      for (const step of outcome.steps) lines.push(`- ${step.index + 1}. ${step.ok ? '✓' : '✗'} ${step.note}`);
      return { text: lines.join('\n') };
    }
    if (outcome.ok) {
      return { text: `[browser_skill 未完成] ${head}没有返回每一步的结果，不能算完成。`, failed: true };
    }
    if (outcome.failedStep === undefined) {
      return { text: `[browser_skill 没执行] ${head}没有开始：${outcome.message}`, failed: true };
    }
    const lines = [`[browser_skill 未完成] ${head}停在第 ${outcome.failedStep + 1} 步：`];
    for (const step of outcome.steps) {
      const mark = step.ok ? '✓' : step.index === outcome.failedStep ? '✗' : '·';
      lines.push(`- ${step.index + 1}. ${mark} ${step.note}`);
    }
    lines.push(`- ${outcome.message}`);
    return { text: lines.join('\n'), failed: true };
  }

  async start(host: WorldHost): Promise<void> {
    this.host = host;
    this.labels = await loadLabels();
    this.told = this.seen = look(this.a.read);
    this.readPending();
    this.timer = setInterval(() => this.tick(), LOOK_EVERY_MS);
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.host = null;
  }

  /** Reads `notice.json` and sets what there is to tell: the update, and the right-click menu's change. */
  private readPending(): void {
    if (!parseVersion(this.a.version)) return;
    const state = readState(this.a.stateFile, restoreState);
    this.state = { version: state?.version ?? null, menuTold: state?.menuTold ?? false };
    // the menu is news to an install from before it whose hover buttons are still the default ones
    if (!this.state.menuTold) {
      if (this.a.newInstall() || !this.defaultHover()) this.menuSettled();
      else this.menuNews = true;
    }
    this.update = this.pendingUpdate();
  }

  private defaultHover(): boolean {
    const hover = this.a.read(HOVER);
    return hover === undefined || hover === DESKTOP_PET_DEFAULTS.hoverButtons;
  }

  /** The menu's change needs no telling from here on; kept once there is a version to keep it beside. */
  private menuSettled(): void {
    this.state.menuTold = true;
    if (this.state.version !== null) this.record(this.state.version);
  }

  /** The update to tell, or null; a version that is not news is recorded at once. */
  private pendingUpdate(): { from: string | null; to: string } | null {
    const to = this.a.version;
    const last = this.state.version;
    if (last === null && this.a.newInstall()) { this.record(to); return null; }
    if (last === null) return { from: null, to };
    const from = parseVersion(last);
    if (from && compare(parseVersion(to)!, from) > 0) return { from: last, to };
    if (last !== to) this.record(to);
    return null;
  }

  /** The settings as they are now are Coo's own doing (`pet_set`): nothing to tell it. */
  acceptCurrent(): void {
    this.told = this.seen = look(this.a.read);
  }

  /** Hands Coo the introduction's record, delivered at once (held, like everything, while there is no key). */
  guideEnded(end: GuideEnd): void {
    this.host?.pushDeferred({ type: 'coopanion.guide', origin: 'internal', render: () => guideText(end, this.language) }, { trigger: 'flush' });
  }

  /**
   * One browser-side escalation: validate why, apply the sensitivity dial and the hard limits,
   * then wake Coo through the same pushDeferred path as every other internal event.
   */
  browserEscalation(raw: unknown): EscalationResult {
    if (!this.host) {
      return { ok: false, code: 'no_host', message: 'notice world is not started', wake: null, held: this.escalations.heldCount };
    }
    return this.escalations.submit(raw);
  }

  private record(version: string): void {
    this.state.version = version;
    writeState(this.a.stateFile, `${JSON.stringify({ version, ...(this.state.menuTold ? { menuTold: true } : {}) }, null, 2)}\n`);
  }

  private tick(): void {
    const host = this.host;
    if (!host) return;
    this.escalations.flush();
    for (const { alarm, missed } of this.alarms.takeDue(Date.now())) {
      host.pushDeferred({ type: 'coopanion.alarm', origin: 'internal', render: () => this.alarms.dueText(alarm, missed) }, { trigger: 'flush' });
    }
    const now = look(this.a.read);
    const guiding = this.a.guiding();
    // what the introduction set, up to the first look after it, is the introduction's to tell
    if (guiding || this.wasGuiding) {
      this.wasGuiding = guiding;
      this.told = this.seen = now;
      return;
    }
    if (this.update && this.a.petConnected()) {
      const { from, to } = this.update;
      this.update = null;
      host.pushDeferred({
        type: 'coopanion.updated', origin: 'internal',
        render: () => {
          this.record(to);
          const language = this.language;
          return updatedText(from, to, releaseNotes(this.a.notesDir, from, to, language), releaseLetter(this.a.notesDir, from, to, language), language);
        },
      }, { trigger: 'flush' });
    }
    if (this.menuNews && this.a.petConnected()) {
      this.menuNews = false;
      host.pushDeferred({
        type: 'coopanion.menu-changed', origin: 'internal',
        render: () => {
          // hover buttons picked meanwhile: the person has been where they are picked
          const news = this.defaultHover();
          this.menuSettled();
          if (!news) return null;
          const language = this.language;
          const names = petText(language).consent.actions;
          const hover = hoverButtonList(DESKTOP_PET_DEFAULTS.hoverButtons).map((id) => names[id] ?? id).join(language === 'zh' ? '、' : ', ');
          return NOTICE_TEXT[language].menuChanged(hover, MAX_HOVER_BUTTONS);
        },
      }, { trigger: 'flush' });
    }
    if (JSON.stringify(now) === JSON.stringify(this.seen)) return;
    this.seen = now;
    // the notice says the change is in effect, so a change to a World's tools (computer use, voice input) reaches the prefix first
    void this.a.refreshTools().then(() => this.tellChanges(), () => this.tellChanges());
  }

  private tellChanges(): void {
    // each change pushes again so the debounce waits for the last; the first render tells them all, the rest render nothing
    this.host?.pushDeferred({
      type: 'coopanion.settings-changed', origin: 'internal',
      render: () => {
        const current = look(this.a.read);
        const lines = settingChanges(this.told, current, this.labels, this.language);
        this.told = current;
        return lines.length ? changedText(lines, this.language) : null;
      },
    }, { trigger: 'debounce' });
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** One saved skill step in a short human line: its say, its type and where it points. */
function describeSkillStep(step: SkillStep): string {
  if (step.type === 'confirm') return `确认：${step.question || '继续？'}`;
  const say = step.say ? `${step.say} ` : '';
  const target = step.type === 'click'
    ? (step.selector || step.text || '')
    : ('selector' in step ? step.selector : '');
  return `${say}（${step.type}${target ? ` ${target}` : ''}）`;
}

/** Skill inputs from the model's JSON; scalar values are stringified, nested ones are refused. */
function skillValues(raw: unknown): Record<string, string> | null {
  if (raw === undefined || raw === null) return {};
  if (!isRecord(raw)) return null;
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string') values[key] = value;
    else if (typeof value === 'number' || typeof value === 'boolean') values[key] = String(value);
    else return null;
  }
  return values;
}

/** The one page-action tool; both switches gate it at run time. */
const BROWSER_ACT_DECL: Omit<ToolDef, 'handler'> = {
  name: 'browser_act',
  tags: ['act'],
  description: 'Act in the connected Coopanion Edge extension on the current page. Steps run in order: click by CSS selector or visible text, type into a field, scroll, wait, go back or forward, or ask the person to confirm. A step may carry an expect: the extension then waits in the page for that condition and, if it does not hold, retries the step once before reporting the page it saw. A confirm step asks the person in a bubble; continue runs the next step, skip skips it, and stop ends the action. fromStep resumes at that step index without replaying earlier steps. The extension shows every step in its side panel. It never fills password, card or payment fields and never acts on file:// pages. This works only when the person enabled page actions in both the desktop settings and the extension; otherwise the call fails. It returns one line per step.',
  parameters: {
    type: 'object',
    properties: {
      steps: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_ACT_STEPS,
        description: 'Steps to run in order; the first failure stops the rest.',
        items: {
          type: 'object',
          properties: {
            type: { type: 'string', enum: ['click', 'type', 'scroll', 'wait', 'back', 'forward', 'confirm'] },
            selector: { type: 'string', description: 'CSS selector of the element to click or type into.' },
            text: { type: 'string', description: 'click without a selector: the visible text to find. type: the text to enter.' },
            submit: { type: 'boolean', description: 'type only: submit the form after entering the text.' },
            dy: { type: 'number', description: 'scroll: pixels, positive down.' },
            ms: { type: 'number', minimum: 0, maximum: MAX_ACT_WAIT_MS, description: 'wait: milliseconds.' },
            question: { type: 'string', maxLength: 200, description: 'confirm: the question to ask the person.' },
            note: { type: 'string', maxLength: 500, description: 'confirm: the detail shown under the question.' },
            expect: {
              type: 'object',
              description: 'After the step, wait in the page for this condition; if it does not hold after one retry, the step fails with the page it saw.',
              properties: {
                selector: { type: 'string', maxLength: 1000, description: 'CSS selector to watch.' },
                state: { type: 'string', enum: ['present', 'absent'], description: 'present by default: wait for it to appear; absent: wait for it to disappear.' },
                count: { type: 'integer', minimum: 0, description: 'Exact number of visible matches.' },
                text: { type: 'string', description: 'The matched element\'s visible text must contain this.' },
                timeoutMs: { type: 'number', minimum: 200, maximum: 10000, description: 'How long to wait; default 2500.' },
              },
              required: ['selector'],
            },
          },
          required: ['type'],
        },
      },
      fromStep: { type: 'integer', minimum: 0, description: '0-based step index to start at; earlier steps are not replayed.' },
    },
    required: ['steps'],
  },
};

/** List, run, save or delete a saved page skill; running uses the same act path as browser_act. */
const BROWSER_SKILL_DECL: Omit<ToolDef, 'handler'> = {
  name: 'browser_skill',
  tags: ['act'],
  description: '列出、蒸馏或回放已保存的网页技能。action=list 列出技能（id、名称、录制站点、是否该重录）；action=distill 把一份录好的草稿（draftId）交给模型整理成技能，校验通过才写入，不通过时一个文件都不写、保留草稿并报出第几步和原因；action=run 按 id 回放一个技能，values 里的字符串按 {{key}} 占位符填进步骤，回放前会检查录制站点和登录页/支付页，换站点先请人确认；save 和 delete 还没实现，会说明。回放每步报告做了什么，遇到第一个失败就停下并给出页面现场，不会整套重试，也不会跳过失败步骤。action=propose 比较两份草稿（draftIdA、draftIdB），给出可提参数的提案和说明。',
  parameters: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['list', 'run', 'distill', 'propose', 'save', 'delete'], description: 'list 列出；distill 把草稿整理成技能；run 回放；propose 比较两份草稿给参数提案；save 和 delete 尚未实现。' },
      id: { type: 'string', description: 'run、save、delete 的技能 id，例如 skill_20261214_001。' },
      draftId: { type: 'string', description: 'distill：草稿 id，例如 draft_m1abc_xyz123。' },
      draftIdA: { type: 'string', description: 'propose：第一份草稿 id。' },
      draftIdB: { type: 'string', description: 'propose：第二份草稿 id。' },
      hint: { type: 'string', maxLength: 500, description: 'distill 可选：一句「这是什么技能」，会随草稿交给模型。' },
      values: {
        type: 'object',
        additionalProperties: { type: 'string' },
        description: 'run：{{key}} 占位符的值，键是技能声明的输入名。',
      },
    },
    required: ['action'],
  },
};

/** A failed step's short line for the model: what was expected, then the scene's numbers and labels. */
function actSceneLine(step: BrowserActStepResult, chinese: boolean): string {
  const candidates = step.observed?.candidates ?? [];
  const visible = candidates.filter((candidate) => candidate.visible).length;
  const labels = candidates.map((candidate) => candidate.label).filter(Boolean).slice(0, 5);
  const retried = step.retried ? (chinese ? '，重试过一次' : ', retried once') : '';
  const scene = candidates.length
    ? chinese
      ? `；页面上有 ${candidates.length} 个候选${visible === 0 ? '，都不可见' : visible < candidates.length ? `，${visible} 个可见` : '，都可见'}${labels.length ? '：' + labels.map((label) => `「${label}」`).join('') : ''}`
      : `; the page has ${candidates.length} candidate${candidates.length === 1 ? '' : 's'}${visible === 0 ? ', none visible' : visible < candidates.length ? `, ${visible} visible` : ', all visible'}${labels.length ? ': ' + labels.map((label) => `"${label}"`).join(', ') : ''}`
    : '';
  if (step.code === 'target_not_found') {
    const note = step.note ? (chinese ? `（${step.note}）` : ` (${step.note})`) : '';
    return chinese
      ? `第 ${step.index + 1} 步没成${retried}：找不到要操作的元素${note}${scene}`
      : `Step ${step.index + 1} failed${retried}: could not find the element to act on${note}${scene}`;
  }
  const expect = step.expected;
  if (!expect) {
    const note = step.note || (chinese ? '期望没有成立' : 'expectation not met');
    return chinese ? `第 ${step.index + 1} 步没成${retried}：${note}${scene}` : `Step ${step.index + 1} failed${retried}: ${note}${scene}`;
  }
  const seconds = (expect.timeoutMs / 1000).toFixed(1) + 's';
  const note = step.note && step.note !== '等待未成立' ? (chinese ? `（${step.note}）` : ` (${step.note})`) : '';
  if (chinese) {
    const what = [
      `等 ${expect.selector} ${expect.state === 'absent' ? '消失' : '出现'}`,
      expect.count !== undefined ? `正好 ${expect.count} 个` : '',
      expect.text ? `包含「${expect.text}」` : '',
      `${seconds} 没等到`,
    ].filter(Boolean).join('，');
    return `第 ${step.index + 1} 步没成${retried}：${what}${note}${scene}`;
  }
  const what = [
    `waiting for ${expect.selector} to ${expect.state === 'absent' ? 'disappear' : 'appear'}`,
    expect.count !== undefined ? `exactly ${expect.count}` : '',
    expect.text ? `including "${expect.text}"` : '',
    `timed out after ${seconds}`,
  ].filter(Boolean).join(', ');
  return `Step ${step.index + 1} failed${retried}: ${what}${note}${scene}`;
}

const BROWSER_ACT_TEXT: Record<ModelLanguage, {
  done: (n: number) => string;
  failed: (n: number) => string;
  badSteps: (why: string) => string;
  unavailable: string;
  error: (code: string) => string;
  scene: (step: BrowserActStepResult) => string;
}> = {
  zh: {
    done: (n) => `[browser_act] 已完成 ${n} 步。`,
    failed: (n) => `[browser_act 未完成] ${n} 步里有失败:`,
    badSteps: (why) => `[browser_act 没执行] ${why}。`,
    unavailable: '[browser_act 没执行] 没有可用的浏览器扩展。',
    scene: (step) => actSceneLine(step, true),
    error: (code) => ({
      page_actions_disabled: '[browser_act 没执行] 桌面端没有开启「允许 Coo 操作网页」。',
      no_extension: '[browser_act 没执行] 没有已连接的 Coopanion Edge 扩展。',
      act_disabled: '[browser_act 没执行] 扩展里没有开启「允许 Coo 操作网页」。',
      timeout: '[browser_act 没完成] 扩展在限定时间内没有答复。',
      busy: '[browser_act 没执行] 另一个网页操作还在进行。',
      cancelled: '[browser_act 没完成] 操作被取消。',
      stopped: '[browser_act 没完成] 操作已停止。',
      origin_refused: '[browser_act 没执行] 录制站点和当前站点不同，已拒绝。',
      unsafe_page: '[browser_act 没执行] 当前页面是登录页或支付页。',
      guard_unavailable: '[browser_act 没执行] 没能确认当前页面是否安全。',
      unsupported_step: '[browser_act 没执行] 当前扩展不支持这个操作里的步骤字段。',
      bad_result: '[browser_act 没完成] 扩展的回复无法识别。',
      failed: '[browser_act 没完成] 操作失败。',
    }[code] ?? `[browser_act 没完成] ${code}`),
  },
  en: {
    done: (n) => `[browser_act] Finished ${n} step${n === 1 ? '' : 's'}.`,
    failed: (n) => `[browser_act not finished] One of the ${n} steps failed:`,
    badSteps: (why) => `[browser_act not run] ${why}.`,
    unavailable: '[browser_act not run] No browser extension is available.',
    scene: (step) => actSceneLine(step, false),
    error: (code) => ({
      page_actions_disabled: '[browser_act not run] Page actions are off in the desktop settings.',
      no_extension: '[browser_act not run] No Coopanion Edge extension is connected.',
      act_disabled: '[browser_act not run] Page actions are off in the extension.',
      timeout: '[browser_act not finished] The extension did not answer in time.',
      busy: '[browser_act not run] Another page action is still running.',
      cancelled: '[browser_act not finished] The action was cancelled.',
      stopped: '[browser_act not finished] The action was stopped.',
      origin_refused: '[browser_act not run] The recorded site and the current site differ, so it was refused.',
      unsafe_page: '[browser_act not run] This is a login or payment page.',
      guard_unavailable: '[browser_act not run] The page could not be checked for safety.',
      unsupported_step: '[browser_act not run] The connected extension does not support a field in these steps.',
      bad_result: '[browser_act not finished] The extension answered in a shape it does not understand.',
      failed: '[browser_act not finished] The action failed.',
    }[code] ?? `[browser_act not finished] ${code}`),
  },
};

const DESCRIBE: WorldDescribe = {
  tools: describeTools([...ALARM_TOOL_DECLS, BROWSER_ACT_DECL, BROWSER_SKILL_DECL], {
    alarm_set: { zh: '给自己定一个唤醒,到时带着备注叫醒自己;可每天重复。', en: 'Sets a wake-up for itself, due with its note; it can repeat daily.' },
    alarm_list: { zh: '列出已定的唤醒。', en: 'Lists the wake-ups it has set.' },
    alarm_cancel: { zh: '取消一个唤醒。', en: 'Cancels a wake-up.' },
    browser_act: { zh: '在已连接的 Coopanion Edge 扩展里操作当前网页:点击、输入、滚动、等待、前进或后退,在动手前请对方确认,并在步骤后等待页面达到期望;可以从第 N 步继续而不重放前面的步骤。', en: 'Acts on the current page in the connected Coopanion Edge extension: click, type, scroll, wait, go back or forward, ask the person to confirm first, and wait for a step\'s expectation; resume at step N without replaying earlier steps.' },
    browser_skill: { zh: '列出、蒸馏或回放已保存的网页技能。蒸馏把草稿变成技能并校验;回放走和 browser_act 相同的通道:先查录制站点和登录/支付页,逐步报告,第一个失败就停。propose 传两份草稿的 id，比较后给出参数提案；', en: 'Lists, distils or replays saved page skills. Distilling validates a draft before saving it; replay uses the same act channel, checks the recorded origin and login/payment pages, reports each step, and stops at the first failure. propose takes two draft ids and compares them into proposed parameters.' },
  }),
  events: [
    { type: 'coopanion.guide', description: { zh: '使用向导结束,附向导里发生的事。', en: 'The introduction ended, with what happened in it.' }, trigger: 'flush' },
    { type: 'coopanion.alarm', description: { zh: '自己定的唤醒到时间了。', en: 'A wake-up it set is due.' }, trigger: 'flush' },
    { type: 'coopanion.alarm-cancelled', description: { zh: '使用者在设置窗口取消了它定的一个唤醒。', en: 'The person cancelled one of its wake-ups in the settings window.' }, trigger: 'debounce' },
    { type: 'coopanion.updated', description: { zh: '应用升级了,附新版本的更新说明;有开发者的信时附最新一封。', en: 'The app was updated, with the release notes of the new version and the newest letter from the developers, if any.' }, trigger: 'flush' },
    { type: 'coopanion.menu-changed', description: { zh: '右键菜单改成只放悬停按钮,对悬停按钮还是默认的旧安装说一次。', en: 'The right-click menu now shows the hover buttons alone; told once to an earlier install whose hover buttons are the default ones.' }, trigger: 'flush' },
    { type: 'coopanion.settings-changed', description: { zh: '使用者改了桌宠的外观或习惯。', en: "The person changed the pet's looks or habits." }, trigger: 'debounce' },
    { type: 'coopanion.browserEscalation', description: { zh: '浏览器侧边栏有一段想叫醒 Coo 的话，带原文和为什么。', en: 'The browser side panel has an excerpt it wants to wake Coo for, with why it matters.' }, trigger: 'flush' },
  ],
};

export function noticeDefinition(assembly: NoticeAssembly): WorldDefinition<WorldSection> {
  return {
    id: NOTICE_ID,
    get label() { return assembly.label(); },
    defaults: () => ({ enabled: false }),
    create: (ctx) => {
      const world = new NoticeWorld(assembly, ctx.timezone);
      assembly.onCreate?.(world);
      return world;
    },
    describe: DESCRIBE,
  };
}
