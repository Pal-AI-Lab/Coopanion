import { pick } from '../../../../base/language.ts';
import type { ArticleBlock } from './editorial.ts';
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
  prev: '上一页',
  next: '下一页',
  seeAll: '查看全部',
  stories: '正在发生',
  storyKind: { story: '专题', event: '活动', update: '更新' },
  eventEnds: (date: string) => `截至 ${date}`,
  updated: (version: string) => `更新到 v${version}`,
  hot: '热门榜',
  certified: 'Coo 认证',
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
  chartEmpty: '这个榜单暂时没有扩展。',
  readingTime: (n: number) => `约 ${n} 分钟读完`,
  inThisStory: '文中的扩展',
  moreStories: '更多正在发生',
  back: '返回',
  backToCategories: '返回分类',
  categoryEmpty: '这个类别暂时没有扩展。',
  categoryAll: (n: number) => `查看这个类别的全部 ${n} 个扩展`,
  updateNotes: '这一版具体改了什么，写在详情页的「更新说明」里。',
  /** 没有开发者头图在上时(包括断网)发现页顶上的那张，随客户端内置；配图的 `src` 由 fallback.ts 换成内置图片 */
  fallbackHero: {
    eyebrow: 'Cortico 扩展市场',
    title: '让 Coo 学会新本事',
    subtitle: '社区写的扩展都在这里。你的扩展也可以上头图和文章。',
    article: [
      { kind: 'lede', text: 'Cortico 扩展市场收录发布在 npm 上的 Cortico 扩展：World 把 Coo 带进聊天软件、游戏和直播间，供应商让 Coo 换用不同的模型。市场每半小时同步一次，点安装就能用。' },
      { kind: 'h', text: '发现页上的内容从哪来' },
      { kind: 'list', items: ['头图与「正在发生」：扩展作者投的介绍和活动，编辑审过后上线，默认挂 30 天。', '合集：编辑挑的一组扩展。', '榜单与「最近在涨」这类货架：按下载、评分和更新自动排。'] },
      { kind: 'image', src: 'coo-submit', caption: '投稿就是在索引仓库里加一个目录，发一个 PR' },
      { kind: 'h', text: '怎么投稿' },
      { kind: 'steps', items: [
        '准备：一张 1920×1080 的封面(WebP,250 KB 以内)和中英文各一份 Markdown 正文；可以再加一段 8 秒以内的静音循环视频和几张配图。',
        '提交：在 cortico-extensions 仓库的 editorial/posts/ 下新建一个目录，照着 _template 改好后发 PR。',
        '审核：格式和尺寸由检查自动核对，编辑看内容和外部链接；合并后下一次同步时上线，通常半小时左右。',
        '续期：上线和下架时间可以自己写，不写就从合并起挂 30 天；到期前 7 天会有 issue 提醒你，回复想延到什么时候即可。',
      ] },
      { kind: 'h', text: '写得好看的几条建议' },
      { kind: 'list', items: [
        '封面左下角会压标题，主体放在中间或右侧。',
        '第一段一句话讲清楚这个扩展能让 Coo 做什么。',
        '配图用真实的使用画面，少放整屏文字。',
        '活动用表格写清时间、参与方式和奖励。',
        '不写价格、广告和站外引流，也不拉踩别的扩展。',
      ] },
      { kind: 'p', text: '格式、尺寸和审稿标准见投稿指南。', runs: [{ text: '格式、尺寸和审稿标准见' }, { text: '投稿指南', href: 'https://github.com/Pal-AI-Lab/cortico-extensions/blob/main/editorial/README.md' }, { text: '。' }] },
    ] as ArticleBlock[],
  },
};

export const en: typeof zh = {
  sections: { discover: 'Discover', categories: 'Categories', charts: 'Charts', all: 'All' },
  sectionsLabel: 'Extension market sections',
  prev: 'Previous',
  next: 'Next',
  seeAll: 'See all',
  stories: 'Happening now',
  storyKind: { story: 'Story', event: 'Event', update: 'Update' },
  eventEnds: (date: string) => `Until ${date}`,
  updated: (version: string) => `Updated to v${version}`,
  hot: 'Top charts',
  certified: 'Coo Certified',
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
  chartEmpty: 'No extensions on this chart yet.',
  readingTime: (n: number) => `${n} min read`,
  inThisStory: 'In this story',
  moreStories: 'More happening now',
  back: 'Back',
  backToCategories: 'Back to categories',
  categoryEmpty: 'No extensions in this category yet.',
  categoryAll: (n: number) => `See all ${n} extensions in this category`,
  updateNotes: 'What changed in this version is in the release notes on the details page.',
  fallbackHero: {
    eyebrow: 'Cortico extension market',
    title: 'Teach Coo something new',
    subtitle: 'Extensions from the community live here, and yours can take the spotlight too.',
    article: [
      { kind: 'lede', text: 'The Cortico extension market lists the Cortico extensions published on npm: Worlds bring Coo into chat apps, games and live streams, and providers let Coo use different models. The market syncs every half hour; install and go.' },
      { kind: 'h', text: 'Where the Discover page comes from' },
      { kind: 'list', items: ['The hero and Happening now: stories and events from extension authors, reviewed by editors and up for 30 days by default.', 'Collections: sets of extensions picked by editors.', 'Charts and shelves like Rising: ranked automatically from downloads, ratings and updates.'] },
      { kind: 'image', src: 'coo-submit', caption: 'Submitting a post means adding a folder to the index repository and opening a pull request' },
      { kind: 'h', text: 'How to submit' },
      { kind: 'steps', items: [
        'Prepare: a 1920×1080 cover (WebP, up to 250 KB) and the text in Chinese and English as Markdown; add a silent looping video of up to 8 seconds and a few images if you like.',
        'Submit: add a folder under editorial/posts/ in the cortico-extensions repository, start from _template, and open a pull request.',
        'Review: a check verifies the format and sizes, and editors read the content and any external links; after merging it goes live at the next sync, usually within about half an hour.',
        'Renew: set your own start and end times, or it stays up for 30 days from the merge; 7 days before it ends an issue reminds you, and you reply with the new end time.',
      ] },
      { kind: 'h', text: 'Tips for a good post' },
      { kind: 'list', items: [
        'The title sits on the lower left of the cover, so keep the subject in the middle or on the right.',
        'Say in the first sentence what the extension lets Coo do.',
        'Show the extension in real use rather than screens full of text.',
        'For an event, put the dates, how to take part and the rewards in a table.',
        'No prices, ads or links that pull readers elsewhere, and no knocking other extensions.',
      ] },
      { kind: 'p', text: 'The format, sizes and review rules are in the submission guide.', runs: [{ text: 'The format, sizes and review rules are in the ' }, { text: 'submission guide', href: 'https://github.com/Pal-AI-Lab/cortico-extensions/blob/main/editorial/README.en.md' }, { text: '.' }] },
    ] as ArticleBlock[],
  },
};

export const S = pick({
  zh, en, 'zh-Hant': zhHant, ja, ko, fr, de, 'es-419': es419, 'pt-BR': ptBR, it, ru,
});
