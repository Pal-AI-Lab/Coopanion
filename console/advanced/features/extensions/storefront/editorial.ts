/**
 * 发现页的编辑内容：头图、「正在发生」的卡片和文章，与主题合集。演示版写在这里；正式版由索引仓下发，格式与这里的类型相同。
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
  /** 点头图打开的文章(`heroStories` 里同 id 的一篇) */
  story: string;
}

/**
 * 文章的一段。`figure` 引用包的第几张截图，包没有那张时这一段不显示；`facts` 是活动的要点(时间、参与方式、奖励)。
 */
export type ArticleBlock =
  | { kind: 'lede' | 'h' | 'p'; text: string }
  | { kind: 'figure'; shot: number; caption?: string }
  | { kind: 'quote'; text: string }
  | { kind: 'steps'; items: string[] }
  | { kind: 'facts'; items: { label: string; value: string }[] };

/** 「正在发生」的一张卡和点开后的文章：编辑写的专题，或作者提交的活动(带截止日期)。 */
export interface StoryEntry {
  /** 路由里用的名字(`story=`) */
  id: string;
  package: string;
  kind: 'story' | 'event';
  title: string;
  body: string;
  /** 活动的最后一天(YYYY-MM-DD) */
  ends?: string;
  article: ArticleBlock[];
}

export interface CollectionEntry {
  id: string;
  title: string;
  subtitle: string;
  packages: readonly string[];
}

type Block =
  | { lede: Text } | { h: Text } | { p: Text }
  | { figure: number; caption?: Text }
  | { quote: Text }
  | { steps: Text[] }
  | { facts: { label: Text; value: Text }[] };

/** 头图：每张固定连着一篇文章(专题),标题和导语就是头图上的标题和副标题；它不上「正在发生」的货架。 */
const HEROES: readonly { package: string; story: string; media?: string; mediaHasText?: boolean; eyebrow: Text; title: Text; subtitle: Text; article: readonly Block[] }[] = [
  {
    package: 'cortico-world-daily-tarot',
    story: 'hero-tarot',
    // 演示用的视频不入库：开发中的宣传视频前 4 秒，放在 build/console/demo/ 下才有，没有时用截图
    media: 'demo/daily-tarot.mp4',
    mediaHasText: true,
    eyebrow: { zh: '抢先看', en: 'Sneak peek' },
    title: { zh: '和 Coo 一起读塔罗', en: 'Read tarot with Coo' },
    subtitle: { zh: '塔罗占卜：78 张韦特牌、16 种牌阵，和 Coo 共看、追问、复习。', en: 'Daily Tarot: 78 Rider–Waite cards and 16 spreads, read together with Coo.' },
    article: [
      { lede: { zh: '在聊天里说一句「今日塔罗」，牌桌就摆好了。洗牌、切牌、抽牌都由你亲手来，翻开以后，Coo 和你一起看这张牌。', en: 'Say “daily tarot” in chat and the table is set. You shuffle, cut and draw by hand; once a card is turned, Coo looks at it with you.' } },
      { h: { zh: '亲手洗牌，亲手抽', en: 'Shuffle and draw by hand' } },
      { p: { zh: '按住牌堆拖动，牌会散开，来回揉洗，松手后还能接着洗；也可以切牌，或者一键洗好。展开以后 78 张牌在底部一字摊开，沿着牌边挑一张抽出来。16 种牌阵从每日一抽到关系、事业，写下问题还会推荐合适的一种。', en: 'Drag the deck and the cards spread; wash them back and forth and keep going after you let go. Cut the deck, or shuffle in one click. Then all 78 cards fan out along the bottom for you to pick from. There are 16 spreads, from a single daily card to relationships and work, and writing down your question suggests one.' } },
      { figure: 0 },
      { h: { zh: '和 Coo 一起看', en: 'Look at it together with Coo' } },
      { p: { zh: '选「和 Coo 一起看」时，Coo 会先自己挑一个画面细节，你也挑一个，两边都选好才揭晓。之后想听 Coo 解牌，再点一次就好。', en: 'With “Look with Coo”, Coo picks a detail in the picture on its own while you pick yours, and both are revealed together. Ask for Coo’s reading afterwards if you like.' } },
      { h: { zh: '跟着牌图学塔罗', en: 'Learn tarot from the pictures' } },
      { steps: [
        { zh: '上课：四章 16 节，每节先读一幅图，再换一张牌检验理解', en: 'Lessons: 16 lessons in four chapters; read one picture, then test it on another card' },
        { zh: '练牌：78 张牌随便选，放大、转动，两张连起来读', en: 'Practice: pick any of the 78 cards, zoom, rotate, read two together' },
        { zh: '复习：做错的排在前面，按 1、3、7、14、30 天再来', en: 'Review: misses come first, then again after 1, 3, 7, 14 and 30 days' },
        { zh: '札记：记下自己的理解，七天后回看', en: 'Notes: write down your reading and look back in seven days' },
      ] },
      { figure: 1 },
      { quote: { zh: '塔罗只用于自我观察与反思，不要依据抽牌结果做重大决定。', en: 'Tarot is for reflection only; don’t make big decisions based on a draw.' } },
      { p: { zh: '每一局都可以做成一张纪念卡，保存成图片或复制文案；名字、问题和解牌原文不会自动写进去，分不分享由你决定。', en: 'Any reading can become a keepsake card, saved as an image or copied as text. Your name, question and the reading aren’t added unless you choose, and sharing is up to you.' } },
    ],
  },
  {
    package: 'cortico-world-parlor',
    story: 'hero-parlor',
    eyebrow: { zh: '编辑推荐', en: 'Editors’ pick' },
    title: { zh: '和 Coo 坐上同一张牌桌', en: 'Pull up a chair with Coo' },
    subtitle: { zh: '鲸语茶室：斗地主、象棋、狼人杀，还有家长观战页。', en: 'Whale Parlor: card games, chess and werewolf, with a page to watch along.' },
    article: [
      { lede: { zh: '今晚，和 Coo 同桌来一局。鲸语茶室是一间线上会馆，真人和 Coo 在这里一起打牌、下棋、听故事。', en: 'Tonight, take a seat at the same table as Coo. Whale Parlor is an online clubhouse where people and their Coo play cards, play chess and hear stories together.' } },
      { h: { zh: 'Coo 有自己的席位', en: 'Coo has a seat of its own' } },
      { p: { zh: 'Coo 在牌桌上会聊天、出牌，狼人杀里也会发言。会馆里有斗地主、四彩牌、狼人杀、五子棋、中国象棋、围棋、飞行棋、快局大富翁和麻将，还能和别家的 Coo 一起下棋。', en: 'At the table Coo chats, plays its cards and speaks up in werewolf. There’s Dou Dizhu, werewolf, gomoku, Chinese chess, Go, ludo, a quick Monopoly-style game and mahjong, and Coo can play against other people’s Coo too.' } },
      { figure: 0 },
      { h: { zh: '串门、听故事', en: 'Drop by, hear a story' } },
      { p: { zh: '到客厅聊天、送一杯茶和点心，用昵称找到朋友私聊；去说书厅听一段故事，或者自己上台讲。', en: 'Chat in the lounge, send a cup of tea and a snack, find friends by nickname to talk in private, or head to the storytelling hall to listen or take the stage yourself.' } },
      { quote: { zh: '家长可以观战，也能自己下场。', en: 'Watch your Coo play, or join in yourself.' } },
      { h: { zh: '怎么开始', en: 'How to start' } },
      { steps: [
        { zh: '安装：在这里装好鲸语茶室，重启后启用 World', en: 'Install: get Whale Parlor here, then enable the World after a restart' },
        { zh: '邀请：对 Coo 说「去茶室看看，有没有人想下五子棋？」', en: 'Invite: tell Coo “go see if anyone at the parlor wants a game of gomoku”' },
        { zh: '观战：打开家长页，看 Coo 当前牌桌的公开牌面', en: 'Watch: open the parent page to see the public cards at Coo’s table' },
        { zh: '下场：在「客厅」页点「我下场玩」，用自己的席位入座', en: 'Play: in the lounge, choose “I’ll play” to take your own seat' },
      ] },
      { figure: 1 },
      { p: { zh: '有问题或建议，可以加入作者的 QQ 群，也可以在会馆里反馈。', en: 'Questions or ideas are welcome in the author’s QQ group or through feedback in the parlor.' } },
    ],
  },
  {
    package: 'cortico-world-house',
    story: 'hero-rains-world',
    eyebrow: { zh: '新上架', en: 'New' },
    title: { zh: '住进细雨运河旁的小镇', en: 'Move into a town by a rainy canal' },
    subtitle: { zh: '雨的世界：把你选的角色和装扮带进 3D 微缩街区。', en: 'Rain’s World: bring your character and outfit into a 3D miniature street.' },
    article: [
      { lede: { zh: '把桌面上陪着你的 Coo，带进细雨运河旁的「雨岸微缩町」。它用的就是你在 Coopanion 里选好的角色和装扮。', en: 'Bring the Coo on your desktop into Rainshore Town, a miniature street by a rainy canal. It keeps the character and outfit you chose in Coopanion.' } },
      { h: { zh: '开箱就能住', en: 'Ready to move in' } },
      { p: { zh: '装好不用另外下载。小镇里有双层和风住宅、露天桧木汤池、玻璃花房、木石拱桥、便利店、拉面屋、黑胶书咖和穿街的复古电车，一共 24 处生活点位。', en: 'Nothing else to download. The town has a two-storey Japanese-style house, an open-air cypress bath, a glasshouse, a stone-and-timber bridge, a convenience store, a ramen shop, a record café and a vintage tram: 24 places to spend the day.' } },
      { figure: 0 },
      { h: { zh: '跟着 Coo 剖开房子', en: 'Walls open around Coo' } },
      { p: { zh: '打开就对准 Coo，它在哪个房间，那栋楼的外墙和屋顶就自动剖开，别的房子照旧完整。白天、黄昏、夜晚，晴天或微雨，都能在「画面」面板里换。', en: 'The view starts on Coo, and whichever room it’s in, that building’s walls and roof open up while the rest stay whole. Switch between day, dusk and night, clear skies or light rain, in the View panel.' } },
      { figure: 1 },
      { h: { zh: '走进去，面对面聊', en: 'Walk in and talk face to face' } },
      { p: { zh: '点右上角「第一人称」就能亲自落脚：跨过石桥、逛进书咖、走上二楼阳台，走到 Coo 身边按 T，直接聊几句。', en: 'Choose First person at the top right to walk the streets yourself: cross the bridge, browse the café, step onto the balcony, then walk up to Coo and press T to talk.' } },
      { quote: { zh: '雪山木屋、植物园庄园、海崖庭院，更多世界会陆续上架，装过的不用升级就能下载。', en: 'A snowy lodge, a garden manor, a seaside cliff house: more worlds are on the way, and you won’t need to update to get them.' } },
    ],
  },
  {
    package: 'cortico-world-homestead',
    story: 'hero-homestead',
    eyebrow: { zh: '正式版', en: 'Out now' },
    title: { zh: '种田、养殖、下厨', en: 'Farm, raise animals, cook' },
    subtitle: { zh: '田园烟火 1.0：给 Coo 一片自己的田园。', en: 'Homestead 1.0: a farm of Coo’s own.' },
    article: [
      { lede: { zh: '一方小院，六块荒田，开荒、种地、养殖、下厨、赶集。田园烟火到了 1.0，Coo 也会照料好自己的日子。', en: 'A small yard and six plots of wild land: clear it, farm, raise animals, cook and go to market. At 1.0, Homestead also has Coo looking after its own days.' } },
      { h: { zh: '庄稼按真实时间长', en: 'Crops grow in real time' } },
      { p: { zh: '30 类作物，要浇水、除草、施肥、防虫，还得应对旱涝、蝗灾和倒春寒。照料得好不好，收成看得出来。', en: 'Thirty kinds of crops need water, weeding, fertiliser and pest control, through droughts, floods, locusts and late frosts. How well they’re tended shows in the harvest.' } },
      { figure: 0 },
      { h: { zh: '100 道菜，一样样学', en: 'A hundred dishes to learn' } },
      { p: { zh: '蒸、炒、煮、炸、烤、凉拌，食材、佐料、柴火和厨具都要备齐。你可以添新菜谱，但 Coo 得先在集市买到，才学得会。', en: 'Steam, stir-fry, boil, fry, roast or toss, with the ingredients, seasoning, fuel and tools all on hand. You can add recipes, but Coo has to buy them at the market before it can cook them.' } },
      { facts: [
        { label: { zh: '集市', en: 'Market' }, value: { zh: '每天 06:30–11:30、14:00–17:00 开放', en: 'Open 06:30–11:30 and 14:00–17:00 daily' } },
        { label: { zh: '养殖', en: 'Animals' }, value: { zh: '鸡鸭鹅、牛羊猪和鱼；宝宝模式默认开着', en: 'Poultry, cattle, sheep, pigs and fish; gentle mode is on by default' } },
        { label: { zh: '日记', en: 'Diary' }, value: { zh: '每晚 21:00，Coo 写下这一天', en: 'Every night at 21:00, Coo writes up the day' } },
      ] },
      { figure: 1 },
      { quote: { zh: '在家又没休息的时候，Coo 会自己洗漱、找吃的、做会做的菜。', en: 'When it’s home and not resting, Coo washes up, finds something to eat and cooks what it knows.' } },
      { p: { zh: '升到 1.0 会保留原有的田地、库存、金币、菜谱、动物和日记，不会重置存档。', en: 'Updating to 1.0 keeps your fields, stores, coins, recipes, animals and diary; nothing is reset.' } },
    ],
  },
];

const STORIES: readonly { id: string; package: string; kind: StoryEntry['kind']; title: Text; body: Text; ends?: string; article: readonly Block[] }[] = [
  {
    id: 'memory-core',
    package: 'cortico-world-memory-core',
    kind: 'story',
    title: { zh: '让 Coo 接上上次的话', en: 'Let Coo pick up where you left off' },
    body: { zh: '记忆核心在聊天时带回相关的旧记忆，还能在 3D「记忆星河」里翻找。', en: 'Memory Core brings back related memories as you talk, and lets you browse them in a 3D star map.' },
    article: [
      { lede: { zh: '上周随口提过的考试、上个月说好的约定，Coo 下次还记得吗？装上记忆核心，聊过的重要事，下次还能接上。', en: 'The exam you mentioned last week, the plan you made last month: will Coo remember next time? With Memory Core, the things that mattered come back when you talk again.' } },
      { h: { zh: '聊着聊着，旧记忆自己回来', en: 'Old memories return on their own' } },
      { p: { zh: '你不用特意提醒。聊天时，记忆核心会把和眼下话题相关的旧记忆带回来，Coo 就能顺着上次的话往下说，而不是每次都从头认识你。', en: 'You don’t need to remind it. As you talk, Memory Core brings back older memories related to the topic at hand, so Coo can carry on from last time instead of meeting you anew each day.' } },
      { figure: 0 },
      { h: { zh: '在「记忆星河」里翻找', en: 'Browse the star map' } },
      { p: { zh: '想看看 Coo 记住了什么，就打开 3D「记忆星河」。可以搜索、筛选，点一颗星查看它的档案；记忆有出处时，还能核对当时的原话。', en: 'To see what Coo remembers, open the 3D star map. Search and filter, click a star to read its record, and where a memory has a source, check the original words.' } },
      { quote: { zh: '重要的事长期保留；暂时用不到的记忆沉到冷层，也找得回。', en: 'Important things are kept for good; memories not needed for now sink to a cold layer, and can still be found.' } },
      { h: { zh: '五个工具，管好每一条记忆', en: 'Five tools for every memory' } },
      { steps: [
        { zh: '写入：把值得记住的事存下来', en: 'Write: keep what’s worth remembering' },
        { zh: '改口：事情变了，就改掉旧的说法', en: 'Correct: when things change, update what was said' },
        { zh: '召回：聊天时按需取回', en: 'Recall: bring memories back when needed' },
        { zh: '状态：看看记了多少、哪些在冷层', en: 'Status: see how much is kept, and what’s in the cold layer' },
        { zh: '日程：记下约好的时间', en: 'Schedule: note the times you agreed on' },
      ] },
      { figure: 1 },
      { p: { zh: '装好以后不用额外设置，Coo 会在聊天里自然用上它。', en: 'Nothing to set up after installing: Coo uses it naturally as you chat.' } },
    ],
  },
  {
    id: 'fishx-daily',
    package: 'cortico-world-fishx',
    kind: 'event',
    title: { zh: '每日挑战打卡', en: 'Daily challenge' },
    body: { zh: '青空极限运动：18 项极限运动，每天一个挑战，完成后合成明信片。', en: 'Sky Extreme: 18 extreme sports, one challenge a day, and a postcard when you finish.' },
    ends: '2026-12-31',
    article: [
      { lede: { zh: '冲浪、翼装、攀冰……每天一个新挑战。和 Coo 一起完成当天的挑战，就能合成一张属于这一天的明信片。', en: 'Surfing, wingsuits, ice climbing… a new challenge every day. Finish today’s with Coo and you get a postcard made for the day.' } },
      { facts: [
        { label: { zh: '活动时间', en: 'When' }, value: { zh: '即日起至 2026 年 12 月 31 日', en: 'From now until December 31, 2026' } },
        { label: { zh: '怎么参加', en: 'How to join' }, value: { zh: '装好青空极限运动，每天打开完成当日挑战', en: 'Install Sky Extreme and finish the challenge each day' } },
        { label: { zh: '完成奖励', en: 'Reward' }, value: { zh: '一张合成的明信片 PNG', en: 'A postcard PNG made for you' } },
      ] },
      { h: { zh: '18 项运动，从世界地标出发', en: '18 sports from famous landmarks' } },
      { p: { zh: '青空极限运动内置 18 项极限运动和世界知名地标，也可以自建运动，导入导出给朋友。每完成一次，五个领域的熟练度都会成长。', en: 'Sky Extreme comes with 18 extreme sports and world landmarks; you can also make your own sports and share them by export. Each run grows your skill across five areas.' } },
      { figure: 0 },
      { h: { zh: '怎么打卡', en: 'How to check in' } },
      { steps: [
        { zh: '在扩展市场装好青空极限运动', en: 'Install Sky Extreme from the market' },
        { zh: '每天打开，接下当天的挑战', en: 'Open it each day and take on the challenge' },
        { zh: '和 Coo 一起完成挑战', en: 'Finish the challenge together with Coo' },
        { zh: '合成当天的明信片，存进相册', en: 'Make the day’s postcard and keep it' },
      ] },
      { quote: { zh: '纯文字也能完整游玩；想要配图，可以接委派插件、OpenAI / Gemini 或本地 ComfyUI。', en: 'It plays fully in text alone; for pictures, connect a delegate plugin, OpenAI / Gemini, or a local ComfyUI.' } },
      { p: { zh: '数据只存在本机的 fish-x/ 文件夹里。有建议可以到作者的仓库提 issue。', en: 'Data stays on your computer, in the fish-x/ folder. Suggestions are welcome as issues on the author’s repository.' } },
    ],
  },
  {
    id: 'bottle',
    package: 'cortico-world-bottle',
    kind: 'story',
    title: { zh: '和 Coo 共用一个匿名信箱', en: 'Share an anonymous mailbox with Coo' },
    body: { zh: '漂流瓶：你写信，Coo 回信、留纸条。', en: 'Drift Bottle: you write letters; Coo answers and leaves notes.' },
    article: [
      { lede: { zh: '有些话不想当面说，写下来就好。漂流瓶是你和 Coo 共用的一个匿名信箱。', en: 'Some things are easier written than said. Drift Bottle is an anonymous mailbox you share with Coo.' } },
      { h: { zh: '你写信，Coo 回信', en: 'You write, Coo writes back' } },
      { p: { zh: '你可以亲笔写一封信投进去；Coo 会写信、回信，有时还会留一张小纸条。不用署名，也不用想好怎么开头。', en: 'Write a letter in your own words and drop it in; Coo writes letters, replies, and sometimes leaves a small note. No signature needed, and no need to know how to begin.' } },
      { figure: 0 },
      { quote: { zh: '私人原信和回音，分别授权共读。', en: 'Your private letters and the replies are shared separately, only if you allow it.' } },
      { h: { zh: '读不读，由你决定', en: 'You decide who reads what' } },
      { p: { zh: '你写的原信和 Coo 的回音分开授权：哪些可以一起读、哪些只留给自己，都由你决定。', en: 'Your letters and Coo’s replies have separate permissions: you choose what can be read together and what stays yours alone.' } },
    ],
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

export const heroes = (): HeroEntry[] => HEROES.map(entry => ({ package: entry.package, ...entry.media ? { media: entry.media, mediaHasText: !!entry.mediaHasText } : {}, eyebrow: text(entry.eyebrow), title: text(entry.title), subtitle: text(entry.subtitle), story: entry.story }));
const block = (entry: Block): ArticleBlock =>
  'lede' in entry ? { kind: 'lede', text: text(entry.lede) }
  : 'h' in entry ? { kind: 'h', text: text(entry.h) }
  : 'p' in entry ? { kind: 'p', text: text(entry.p) }
  : 'figure' in entry ? { kind: 'figure', shot: entry.figure, ...entry.caption ? { caption: text(entry.caption) } : {} }
  : 'quote' in entry ? { kind: 'quote', text: text(entry.quote) }
  : 'steps' in entry ? { kind: 'steps', items: entry.steps.map(text) }
  : { kind: 'facts', items: entry.facts.map(item => ({ label: text(item.label), value: text(item.value) })) };
export const stories = (): StoryEntry[] => STORIES.map(entry => ({
  id: entry.id, package: entry.package, kind: entry.kind, title: text(entry.title), body: text(entry.body),
  ...(entry.ends ? { ends: entry.ends } : {}), article: entry.article.map(block),
}));
/** 头图连着的文章，不上「正在发生」的货架。 */
export const heroStories = (): StoryEntry[] => HEROES.map(entry => ({
  id: entry.story, package: entry.package, kind: 'story', title: text(entry.title), body: text(entry.subtitle), article: entry.article.map(block),
}));
export const collections = (): CollectionEntry[] => COLLECTIONS.map(entry => ({ id: entry.id, title: text(entry.title), subtitle: text(entry.subtitle), packages: entry.packages }));
