/**
 * 发现页的编辑内容：头图、故事卡与主题合集。演示版写在这里；正式版由索引仓下发，格式与这里的类型相同。
 * 这些文字是数据，照索引仓的惯例写中英两份，其他界面语言显示英文。引用的包不在市场列表里时，那一项不显示。
 */
import { pick } from '../../../../base/language.ts';

interface Text { zh: string; en: string }
const text = (value: Text) => pick(value);

export interface HeroEntry {
  package: string;
  /** 头图用的视频(mp4/webm,静音循环)、动图或图片地址；没有或加载失败时用包的第一张截图 */
  media?: string;
  /** `media` 自己带着标题文字：显示它时头图上不再叠编辑的文字 */
  mediaHasText?: boolean;
  eyebrow: string;
  title: string;
  subtitle: string;
}

/** 故事卡：编辑写的专题，或作者提交的活动(带截止日期)。 */
export interface StoryEntry {
  package: string;
  kind: 'story' | 'event';
  title: string;
  body: string;
  /** 活动的最后一天(YYYY-MM-DD) */
  ends?: string;
}

export interface CollectionEntry {
  id: string;
  title: string;
  subtitle: string;
  packages: readonly string[];
}

const HEROES: readonly { package: string; media?: string; mediaHasText?: boolean; eyebrow: Text; title: Text; subtitle: Text }[] = [
  {
    package: 'cortico-world-daily-tarot',
    // 演示用的视频不入库：开发中的宣传视频前 4 秒，放在 build/console/demo/ 下才有，没有时用截图
    media: 'demo/daily-tarot.mp4',
    mediaHasText: true,
    eyebrow: { zh: '抢先看', en: 'Sneak peek' },
    title: { zh: '和 Coo 一起读塔罗', en: 'Read tarot with Coo' },
    subtitle: { zh: '塔罗占卜：78 张韦特牌、16 种牌阵，和 Coo 共看、追问、复习。', en: 'Daily Tarot: 78 Rider–Waite cards and 16 spreads, read together with Coo.' },
  },
  {
    package: 'cortico-world-parlor',
    eyebrow: { zh: '编辑推荐', en: 'Editors’ pick' },
    title: { zh: '和 Coo 坐上同一张牌桌', en: 'Pull up a chair with Coo' },
    subtitle: { zh: '鲸语茶室：斗地主、象棋、狼人杀，还有家长观战页。', en: 'Whale Parlor: card games, chess and werewolf, with a page to watch along.' },
  },
  {
    package: 'cortico-world-house',
    eyebrow: { zh: '新上架', en: 'New' },
    title: { zh: '住进细雨运河旁的小镇', en: 'Move into a town by a rainy canal' },
    subtitle: { zh: '雨的世界：把你选的角色和装扮带进 3D 微缩街区。', en: 'Rain’s World: bring your character and outfit into a 3D miniature street.' },
  },
  {
    package: 'cortico-world-homestead',
    eyebrow: { zh: '正式版', en: 'Out now' },
    title: { zh: '种田、养殖、下厨', en: 'Farm, raise animals, cook' },
    subtitle: { zh: '田园烟火 1.0：给 Coo 一片自己的田园。', en: 'Homestead 1.0: a farm of Coo’s own.' },
  },
];

const STORIES: readonly { package: string; kind: StoryEntry['kind']; title: Text; body: Text; ends?: string }[] = [
  {
    package: 'cortico-world-memory-core',
    kind: 'story',
    title: { zh: '让 Coo 接上上次的话', en: 'Let Coo pick up where you left off' },
    body: { zh: '记忆核心在聊天时带回相关的旧记忆，还能在 3D「记忆星河」里翻找。', en: 'Memory Core brings back related memories as you talk, and lets you browse them in a 3D star map.' },
  },
  {
    package: 'cortico-world-fishx',
    kind: 'event',
    title: { zh: '每日挑战打卡', en: 'Daily challenge' },
    body: { zh: '青空极限运动：18 项极限运动，每天一个挑战，完成后合成明信片。', en: 'Sky Extreme: 18 extreme sports, one challenge a day, and a postcard when you finish.' },
    ends: '2026-12-31',
  },
  {
    package: 'cortico-world-bottle',
    kind: 'story',
    title: { zh: '和 Coo 共用一个匿名信箱', en: 'Share an anonymous mailbox with Coo' },
    body: { zh: '漂流瓶：你写信，Coo 回信、留纸条。', en: 'Drift Bottle: you write letters; Coo answers and leaves notes.' },
  },
];

const COLLECTIONS: readonly { id: string; title: Text; subtitle: Text; packages: readonly string[] }[] = [
  {
    id: 'play',
    title: { zh: '和 Coo 一起玩', en: 'Play together' },
    subtitle: { zh: '牌桌、农场与冒险', en: 'Card tables, farms and adventures' },
    packages: ['cortico-world-parlor', 'cortico-world-homestead', 'cortico-world-onepiece', 'cortico-world-infinity', 'cortico-world-fishx', 'cortico-world-coo-home', 'cortico-world-postcard', 'cortico-world-bookfish'],
  },
  {
    id: 'chat',
    title: { zh: '把 Coo 接进聊天软件', en: 'Bring Coo into your chat apps' },
    subtitle: { zh: 'QQ、微信与更多', en: 'QQ, WeChat and more' },
    packages: ['cortico-world-qqbot', 'cortico-world-astrbot', 'cortico-world-wechat-clawbridge', 'cortico-world-stickerbook', 'cortico-world-emote-pics'],
  },
  {
    id: 'care',
    title: { zh: '记得你，也照顾好自己', en: 'Remembers you, looks after itself' },
    subtitle: { zh: '记忆、作息与体检', en: 'Memory, daily rhythm and checkups' },
    packages: ['cortico-world-memory-core', 'cortico-world-diary-recall', 'cortico-world-rhythm', 'cortico-world-self-checkup', 'cortico-world-feast'],
  },
];

export const heroes = (): HeroEntry[] => HEROES.map(entry => ({ package: entry.package, ...entry.media ? { media: entry.media, mediaHasText: !!entry.mediaHasText } : {}, eyebrow: text(entry.eyebrow), title: text(entry.title), subtitle: text(entry.subtitle) }));
export const stories = (): StoryEntry[] => STORIES.map(entry => ({ package: entry.package, kind: entry.kind, title: text(entry.title), body: text(entry.body), ...(entry.ends ? { ends: entry.ends } : {}) }));
export const collections = (): CollectionEntry[] => COLLECTIONS.map(entry => ({ id: entry.id, title: text(entry.title), subtitle: text(entry.subtitle), packages: entry.packages }));
