import { pick } from '../../../../base/language.ts';
import type { SimpleBlock } from './editorial.ts';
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
  storyKind: { story: '专题', event: '活动' },
  /** 编辑挂的眉题类型(索引仓 editorial.mjs 的 EYEBROWS);头图、卡片与文章里都显示它,认不出的类型显示 `storyKind`。 */
  eyebrows: { new: '新上架', update: '大更新', guide: '指南', interview: '专访', behind: '幕后', picks: '编辑精选', collab: '联动' },
  eventEnds: (date: string) => `截至 ${date}`,
  hot: '热门榜',
  certified: 'Coo 认证',
  otherHint: '暂未归类的扩展',
  charts: { hot: '热门', rising: '上升最快', new: '新品', rated: '好评' },
  chartEmpty: '这个榜单暂时没有扩展。',
  readingTime: (n: number) => `约 ${n} 分钟读完`,
  footnote: (n: number) => `脚注 ${n}`,
  inThisStory: '文中的扩展',
  moreStories: '更多正在发生',
  back: '返回',
  backToCategories: '返回分类',
  categoryEmpty: '这个类别暂时没有扩展。',
  categoryAll: '查看这个类别的全部扩展',
  /** 没有开发者头图在上时(包括断网)发现页顶上的那张，随客户端内置；配图的 `src` 由 fallback.ts 换成内置图片 */
  fallbackHero: {
    title: '让 Coo 学会新本事',
    subtitle: '社区写的扩展都在这里。你的扩展也可以上头图和文章。',
    article: [
      { kind: 'lede', text: 'Cortico 扩展市场收录发布在 npm 上的 Cortico 扩展：World 把 Coo 带进聊天软件、游戏和直播间，供应商让 Coo 换用不同的模型。市场每半小时同步一次，点安装就能用。' },
      { kind: 'h', text: '发现页上的内容从哪来' },
      { kind: 'list', items: ['文章：扩展作者投的介绍和活动。每篇在“正在发生”里有一张卡，点开是全文，默认挂 30 天。', '头图：投稿时在 PR 里写明想上头图，编辑审过后放进发现页顶部的轮播。头图上默认显示封面，希望它会动的，交一段 8 秒以内的静音循环视频，头图上就改播视频。上了头图的不再出现在“正在发生”里。', '合集：编辑挑的一组扩展。', '榜单与“上升最快”这类货架：按下载、评分和上架时间自动排。'] },
      { kind: 'image', src: 'coo-submit', caption: '投稿就是在索引仓库里加一个目录，发一个 PR' },
      { kind: 'h', text: '怎么投稿' },
      { kind: 'steps', items: [
        '准备：一张 1920×1080 的封面（WebP，250 KB 以内）和中英文各一份 Markdown 正文，可以再加几张配图。',
        '提交：在 cortico-extensions 仓库的 editorial/posts/ 下新建一个目录，照着 _template 改好后发 PR。',
        '审核：格式和尺寸由检查自动核对，编辑看内容和外部链接。合并后下一次同步时上线，通常半小时左右。',
        '续期：上线和下架时间可以自己写，不写就从合并起挂 30 天，最长也是 30 天。挂不满 30 天的，到期前 7 天会有 issue 提醒你，回复想延到什么时候即可。',
      ] },
      { kind: 'h', text: '供稿规则' },
      { kind: 'list', items: [
        '一个 PR 只放一篇稿子，只改自己的目录。介绍的扩展要已经在市场里；不挂扩展的稿子也要围绕 Cortico 和 Coopanion，并附一张作者头像。',
        '同一个扩展同一时间最多一篇头图、一篇文章。一篇下架后满 14 天，同一种的下一篇才能上，任意 60 天里加起来最多挂 30 天。',
        '截图和视频要是实际运行的画面，素材是自己做的或有授权。',
        '不写价格、促销、广告和站外引流（群号、社交账号、二维码），不拉踩别的扩展和作者，不冒用“官方”“认证”的名义。',
        '外部链接只收 https，可以链到扩展的仓库、文档、更新日志、反馈页和活动规则页。下载站、网盘、短链接和要登录才能看的页面不收。',
        '违反的稿子不合并，已经上线的随时下架。',
      ] },
      { kind: 'h', text: '写得好看的几条建议' },
      { kind: 'list', items: [
        '封面左下角会压标题，主体放在中间或右侧。',
        '第一段一句话讲清楚这个扩展能让 Coo 做什么。',
        '配图用真实的使用画面，少放整屏文字。',
        '活动用表格写清时间、参与方式和奖励。',
      ] },
      { kind: 'p', text: '格式、尺寸和审稿标准见投稿指南。', runs: [{ text: '格式、尺寸和审稿标准见' }, { text: '投稿指南', href: 'https://github.com/Pal-AI-Lab/cortico-extensions/blob/main/editorial/README.md' }, { text: '。' }] },
    ] as SimpleBlock[],
  },
};

export const en: typeof zh = {
  sections: { discover: 'Discover', categories: 'Categories', charts: 'Charts', all: 'All' },
  sectionsLabel: 'Extension market sections',
  prev: 'Previous',
  next: 'Next',
  seeAll: 'See all',
  stories: 'Happening now',
  storyKind: { story: 'Story', event: 'Event' },
  eyebrows: { new: 'New', update: 'Big update', guide: 'Guide', interview: 'Interview', behind: 'Making of', picks: "Editors' pick", collab: 'Collab' },
  eventEnds: (date: string) => `Until ${date}`,
  hot: 'Top charts',
  certified: 'Coo Certified',
  otherHint: 'Extensions not yet sorted',
  charts: { hot: 'Popular', rising: 'Rising', new: 'New', rated: 'Top rated' },
  chartEmpty: 'No extensions on this chart yet.',
  readingTime: (n: number) => `${n} min read`,
  footnote: (n: number) => `Footnote ${n}`,
  inThisStory: 'In this story',
  moreStories: 'More happening now',
  back: 'Back',
  backToCategories: 'Back to categories',
  categoryEmpty: 'No extensions in this category yet.',
  categoryAll: 'See all extensions in this category',
  fallbackHero: {
    title: 'Teach Coo something new',
    subtitle: 'Community extensions live here, and yours can be featured too.',
    article: [
      { kind: 'lede', text: 'The Cortico extension market lists the Cortico extensions published on npm: Worlds bring Coo into chat apps, games and live streams, and providers let Coo use different models. The market syncs every half hour; install and go.' },
      { kind: 'h', text: 'Where the Discover page comes from' },
      { kind: 'list', items: ['Stories: introductions and events from extension authors. Each gets a card in Happening now that opens the full story, and stays up for 30 days by default.', "The hero: say in your pull request that you'd like the hero, and once editors approve, the post joins the carousel at the top of Discover. The hero shows your cover by default; if you want it to move, add a silent looping video of up to 8 seconds and the hero plays that instead. Posts in the hero no longer appear in Happening now.", 'Collections: sets of extensions picked by editors.', 'Charts and shelves like Rising: ranked automatically from downloads, ratings and release dates.'] },
      { kind: 'image', src: 'coo-submit', caption: 'Submitting a post means adding a folder to the index repository and opening a pull request' },
      { kind: 'h', text: 'How to submit' },
      { kind: 'steps', items: [
        'Prepare: a 1920×1080 cover (WebP, up to 250 KB) and the text in Chinese and English as Markdown; add a few images if you like.',
        'Submit: add a folder under editorial/posts/ in the cortico-extensions repository, start from _template, and open a pull request.',
        'Review: a check verifies the format and sizes, and editors read the content and any external links; after merging it goes live at the next sync, usually within about half an hour.',
        'Renew: set your own start and end times, or it stays up for 30 days from the merge, which is also the longest. For a post shorter than 30 days, an issue reminds you 7 days before it ends, and you reply with the new end time.',
      ] },
      { kind: 'h', text: 'Submission rules' },
      { kind: 'list', items: [
        'One post per pull request, touching only your own folder. The extension it introduces must already be in the market; a post without an extension must still be about Cortico and Coopanion, and comes with an author avatar.',
        'Each extension can have at most one hero and one story up at a time. After one comes down, the next of the same kind waits 14 days, and in any 60 days they add up to 30 days at most.',
        'Screenshots and videos show the extension actually running, and the material is your own or licensed.',
        'No prices, promotions, ads or off-site pulls (group numbers, social accounts, QR codes), no knocking other extensions or authors, and no passing a post off as official or certified.',
        "External links must be https and may point to the extension's repository, docs, changelog or feedback page, or to an event's rules. Download sites, file-sharing drives, short links and pages behind a login are not accepted.",
        'Posts that break these rules are not merged, and ones already live can be taken down at any time.',
      ] },
      { kind: 'h', text: 'Tips for a good post' },
      { kind: 'list', items: [
        'The title sits on the lower left of the cover, so keep the subject in the middle or on the right.',
        'Say in the first sentence what the extension lets Coo do.',
        'Show the extension in real use rather than screens full of text.',
        'For an event, put the dates, how to take part and the rewards in a table.',
      ] },
      { kind: 'p', text: 'The format, sizes and review rules are in the submission guide.', runs: [{ text: 'The format, sizes and review rules are in the ' }, { text: 'submission guide', href: 'https://github.com/Pal-AI-Lab/cortico-extensions/blob/main/editorial/README.en.md' }, { text: '.' }] },
    ] as SimpleBlock[],
  },
};

export const S = pick({
  zh, en, 'zh-Hant': zhHant, ja, ko, fr, de, 'es-419': es419, 'pt-BR': ptBR, it, ru,
});
