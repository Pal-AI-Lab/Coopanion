import { pick } from '../../../../base/language.ts';
import { S as zhHant } from './strings.zh-Hant.ts';
import { S as ja } from './strings.ja.ts';
import { S as ko } from './strings.ko.ts';
import { S as fr } from './strings.fr.ts';
import { S as de } from './strings.de.ts';
import { S as es419 } from './strings.es-419.ts';
import { S as ptBR } from './strings.pt-BR.ts';
import { S as it } from './strings.it.ts';
import { S as ru } from './strings.ru.ts';

const zh = {
  sections: { discover: '发现', categories: '分类', charts: '榜单', all: '全部' },
  sectionsLabel: '扩展市场栏目',
  loading: '正在加载',
  prev: '上一页',
  next: '下一页',
  seeAll: '查看全部',
  stories: '正在发生',
  storyKind: { story: '专题', event: '活动', update: '更新' },
  eventEnds: (date: string) => `截至 ${date}`,
  updated: (version: string) => `更新到 v${version}`,
  hot: '热门榜',
  newPicks: '本周新品精选',
  certified: 'Coo 认证',
  categoriesTitle: '按类别浏览',
  categoryCount: (n: number) => `${n} 个扩展`,
  categoryHints: {
    chat: '在 QQ、微信等聊天软件里和 Coo 说话',
    game: '和 Coo 一起玩游戏',
    streaming: '让 Coo 进直播间',
    companion: '陪伴、记忆与日常',
    media: '让 Coo 能听、能说、能看',
    creative: '绘画、写作与创作',
    web: '让 Coo 上网查资料、逛网页',
    computer: '让 Coo 操作电脑与应用',
    diagnostics: '检查和维护 Coo 的状态',
    other: '暂未归类的扩展',
  } as Record<string, string>,
  charts: { hot: '热门', rising: '上升最快', new: '新品', rated: '好评' },
  chartWindow: (from: string, to: string) => `统计时间 ${from} – ${to}（UTC）`,
  ratedWindow: '按全部投票统计，票数少于 3 的不上榜',
  downloads: (n: string) => `${n} 次下载`,
  rising: (times: string, before: string) => `${times} 倍 · 前两周 ${before} 次`,
  votes: (up: number, down: number) => `${up} 赞 · ${down} 踩`,
  chartEmpty: '这个榜单暂时没有扩展。',
  statsFailed: (error: string) => `取不到下载统计：${error}`,
  readingTime: (n: number) => `约 ${n} 分钟读完`,
  inThisStory: '文中的扩展',
  viewDetails: '查看详情',
  moreStories: '更多正在发生',
  updateNotes: '这一版具体改了什么，写在详情页的「更新说明」里。',
  retry: '重试',
};

export const en: typeof zh = {
  sections: { discover: 'Discover', categories: 'Categories', charts: 'Charts', all: 'All' },
  sectionsLabel: 'Extension market sections',
  loading: 'Loading',
  prev: 'Previous',
  next: 'Next',
  seeAll: 'See all',
  stories: 'Happening now',
  storyKind: { story: 'Story', event: 'Event', update: 'Update' },
  eventEnds: (date: string) => `Until ${date}`,
  updated: (version: string) => `Updated to v${version}`,
  hot: 'Top charts',
  newPicks: 'New this week',
  certified: 'Coo Certified',
  categoriesTitle: 'Browse by category',
  categoryCount: (n: number) => `${n} extensions`,
  categoryHints: {
    chat: 'Talk to Coo in QQ, WeChat and other chat apps',
    game: 'Play games with Coo',
    streaming: 'Bring Coo into live streams',
    companion: 'Company, memory and daily life',
    media: 'Let Coo listen, speak and see',
    creative: 'Drawing, writing and making things',
    web: 'Let Coo search and browse the web',
    computer: 'Let Coo use your computer and apps',
    diagnostics: 'Check and look after Coo',
    other: 'Extensions not yet sorted',
  },
  charts: { hot: 'Popular', rising: 'Rising', new: 'New', rated: 'Top rated' },
  chartWindow: (from: string, to: string) => `Counted ${from} – ${to} (UTC)`,
  ratedWindow: 'Counted from all votes; fewer than 3 votes are left out',
  downloads: (n: string) => `${n} downloads`,
  rising: (times: string, before: string) => `${times}× · ${before} in the two weeks before`,
  votes: (up: number, down: number) => `${up} up · ${down} down`,
  chartEmpty: 'No extensions on this chart yet.',
  statsFailed: (error: string) => `Download statistics unavailable: ${error}`,
  readingTime: (n: number) => `${n} min read`,
  inThisStory: 'In this story',
  viewDetails: 'View details',
  moreStories: 'More happening now',
  updateNotes: 'What changed in this version is in the release notes on the details page.',
  retry: 'Retry',
};

export const S = pick({
  zh, en, 'zh-Hant': zhHant, ja, ko, fr, de, 'es-419': es419, 'pt-BR': ptBR, it, ru,
});
