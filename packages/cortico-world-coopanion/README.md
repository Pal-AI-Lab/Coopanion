<!-- Owner: src/definition.ts, src/companion/index.ts, src/companion/notice.ts, src/alarms.ts, src/window-host.ts, src/settings-host.ts, host/settings-main.cjs, src/webui/client.ts, src/cua/cua.ts, src/cua/engine/user-activity.ts, src/cua/engine/wait-idle.ts, src/cua/engine/foreground.ts, src/world.ts, src/asr/hotkey.ts, src/asr/system-recognizer.ts, src/asr/transcription-api.ts, web/mic.js, host/app-store.cjs -->

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/banner-dark.svg">
    <img src="assets/banner.svg" alt="cortico-world-coopanion" width="806">
  </picture>
</p>

[Cortico](https://github.com/Pal-AI-Lab/Cortico) 的桌宠 World,一个独立的扩展包。

桌宠和语音面板的读取失败显示在内容区域；操作失败显示在发起控件旁。提示组件随面板一起打包，不依赖设置窗口的运行时代码。撤回聊天消息失败的回执携带消息游标，供界面定位对应操作。
[Coopanion](https://github.com/Pal-AI-Lab/Coopanion) 桌面上的 Coo 就是它。自己有 Cortico 的人单独装这个包，见「只装这个包」。

bot 在屏幕底边有一个小身体,由一个形象包提供(见下文):内置的 Coo(C 形的身体,两只 0 形的眼睛,两条短腿)、内置的大肥鱼和哈基米,或者装上的其他包。它用气泡说话、用选项提问、
沿屏幕底边走动、做表情和动作;人可以对它说话(FunASR 或 Whisper 在本机识别,Windows 上也可用系统自带的识别)、打字、点选项、戳它、摸它、
把它拎起来甩出去,这些都作为事件送回 bot。开了电脑操作时,bot 还能看屏幕、动鼠标键盘(见「电脑操作」)。

## 只装这个包

在 Cortico(0.3.0 起)的扩展市场安装本包，不装 Coopanion 应用：

1. 在「World 扩展」页启用「桌宠」。
2. 在「桌宠」页的「窗口运行时」安装 Electron(约 150 MB)。桌宠窗口和设置窗口都用它。
3. 打开桌宠窗口。第一次打开时 Coo 在气泡里走一遍引导。
4. 设置窗口从「桌宠」页的「打开设置窗口」或桌宠的右键菜单打开，有对话、装扮、习惯、语音输入和电脑操作，和应用里是同一份页面。

bot 沿用这份部署原来的。引导按部署的情况跳过几步：

- 「选 Coo 是谁」只在 bot 是 Coo 的 bot 包(`cortico-bot-coo`)时有;
- 当前的模型端点可用时不问模型;
- 没装 `cortico-provider-coo` 时，选服务和填 Key 换成一句说明，带去设置窗口的「开始」页。它在扩展市场的「模型供应商」里，装上之后引导和「开始」页才能直接连那几家服务;
- 匿名使用统计关着时不问从哪里认识的 Coo。

和 Coopanion 应用不同的地方：

- 没有打开设置窗口的托盘图标、开机启动、自动更新和更新说明。新版本在扩展市场更新，设置窗口标题栏显示的是本包的版本。
- 「退出」只关掉桌宠窗口,Cortico 照常运行;在「桌宠」页或设置窗口的「开始」页可以再打开。
- 匿名使用统计默认关，在设置里可以打开。
- 设置窗口的配色不跟着形象换：它和 Cortico WebUI 用同一份配色。

## 工具

| 工具 | 作用 | 回执 |
|---|---|---|
| `pet_say(script, images?)` | 冒气泡说话;`【词】` 先做动作再换新气泡,`<词>` 打字到那里时做。`images` 是附件句柄,图片只显示在对话页;只有图片时不要求桌宠窗口在线 | 立即返回,报约显示多久、前面排了多久 |
| `pet_ask(question, options, allowOwnAnswer)` | 提问气泡,最多 3 个选项,默认再加一格自己写 | 立即返回;回答以 `[answer]` 事件送达 |
| `pet_move_to(to, run, params?)` | 走(跑)到桌宠所在屏幕横向 0–1 处,或 `left` `center` `right` `cursor`;或去当前形象包自己的目标(见「形象包」的 `moves`),`params` 是那个目标的数值 | 走到或被打断才返回,最多 30 秒;`interruptible`,收到 interrupt 时停在原地并写明位置 |
| `pet_act(actions)` | 不说话,依次做一串表情或动作 | 立即返回;词表里标着保持的词(Coo 的 `sit` `sleep`)保持到下个动作 |
| `pet_set(…)` | 改自己的外观和习惯,见「自己调整」 | 自己能改的立即返回;要问的等对方回答 |
| `pet_quiet(minutes, sound, roam)` | 临时安静:默认关音效、站着不动,到点恢复,设置不变 | 立即返回 |
| `pet_see_self()` | 取一张调用那一刻桌宠身体在屏幕上的图:当前形象、打扮、姿态和表情,灰色底,不含气泡和桌面 | 图和一行形象与打扮的名字;桌宠窗口隐藏、没连接,或桌宠页开在浏览器里时失败并写明原因,见「身体图片」 |
| `alarm_set(note, at?, in_minutes?, daily?)` `alarm_list()` `alarm_cancel(id)` | 给自己定唤醒、列出、取消,见「通知与闹钟」 | 立即返回;到点以 `desktop-pet.alarm` 事件送达 |

表情和动作的词表是当前形象包的 `vocab`(解析在 `src/script.ts`),词的 id 与各语言的名字都认;环境提示词 `src/ENV_PROMPT.md`(英文版 `src/ENV_PROMPT.en.md`)把它渲染成表格,前缀重建时更新。
运行中换了形象,`[figure]` 事件或 `pet_set` 的回执写明词表相对 bot 上次得知的变化:用不了的词,以及新增或样子变了的词的表格行。
身体加载好时报出它认得的词(kit 的身体都报),`vocab` 里身体不认得的词不给 bot 用,并在日志里记一条。
形象包自己的移动目标同样渲染进环境提示词(`{{pet.moves}}`,没有时为空),换了形象时同样写明增删了哪些目标。
`pet_move_to` 的参数不随形象变,换装不改工具表。
词表里没有的词,`pet_say` 和 `pet_act` 的回执会写明略过了哪些。

## 事件

| `type` | 正文 | 投递 |
|---|---|---|
| `desktop-pet.speech` | `[voice] 伙伴:…` | 说话键收音 interrupt,一直收音 flush |
| `desktop-pet.message` | `[typed] 伙伴:…`(悬停按钮;`worlds.desktop-pet.doubleClickChat` 打开时也可双击,`typeKey.enabled` 打开时也可按打字键;或对话页,可附图片) | preempt |
| `desktop-pet.answer` | `[answer] 伙伴回答「问题」:选了第 2 项「…」` / 自己写的 / 关掉没答 | flush,关掉没答为 debounce |
| `desktop-pet.touch` | `[touch] 伙伴戳了你 3 下` / 摸了摸 / 拎起来甩了出去 / 摔晕 | `worlds.desktop-pet.touch.wakeOn` 让它唤醒的种类 debounce,其余 piggyback |
| `desktop-pet.talk-key` | `[talk-key] 说话键读不到,伙伴按说话键说的话收不到:原因`(语音输入开着时，每次运行每种原因一条) | flush |
| `desktop-pet.figure` | `[figure] 你现在的样子:…`(对方换了形象或打扮;bot 用 `pet_set` 自己换的不报) / `[figure] …没能显示出来(原因),你现在是 Coo 的样子` / `[figure] 词表变了。…`;词表或形象自己的目标有变化时都附上 | 换装 debounce,显示失败 flush |
| `desktop-pet.holiday` | `[holiday] 今天是圣诞节。` / 2027 年元旦那条另写烟花和动作词 `fireworks_2027` | debounce |
| `desktop-pet.alarm` | `[唤醒器] 你在 … 设的唤醒到了(a3):备注`;应用关着时错过的,下次启动送达并写明原定时间 | flush |
| `desktop-pet.alarm-cancelled` | `[唤醒器] 使用者在设置窗口取消了你设的唤醒 a3(…):备注` | debounce |
| `desktop-pet.updated` | `[应用更新] …`,附上次运行的版本之后各版的更新说明,有开发者的信时附最新一封 | flush |
| `desktop-pet.menu-changed` | `[右键菜单] …`(右键菜单改成只放悬停按钮;只对悬停按钮还是默认的旧安装说一次) | flush |
| `desktop-pet.settings-changed` | `[设置变化] 对方刚改了这些设置,已经生效:…`(连着改的并成一条;bot 用 `pet_set` 自己改的不报) | debounce |
| `desktop-pet.guide` | `[启动引导] …`,附引导里的对话 | flush |
| `desktop-pet.presence` | `[电脑] 电脑锁着屏。` / `[电脑] 键盘鼠标 12 分钟没动过了。`(满 5 分钟才报) / `[电脑] 键盘鼠标又有动静了。`;只在 Core 上还有别的设备带来的 App(比如手机)时才读、才报，那时 `pet_say` 的回执也写着。bot 操作电脑时的输入不算 | piggyback |

表里最后七种由 `src/companion/` 发(`presence` 在 `presence.ts`,其余在 `notice.ts`),是 `origin: 'internal'` 的事件,正文前不带时间;`desktop-pet.updated` 和 `desktop-pet.menu-changed` 只在内嵌应用借出 `app` 时有。

每条事件的正文前是对方那边的本地时间 `[HH:MM]`;一次运行的第一条、换了日期后的第一条带日期和星期 `[MM-DD 周X HH:MM]`。
表里是中文版;模型文本是英文时,标签是 `[voice]` `[typed]` `[answer]` `[touch]` `[figure]`,星期写 `Sun` 这样的英文缩写。

节日事件按对方的本地日期(12 月 25 日、2027 年 1 月 1 日),在当天桌宠第一次出现在桌面上时发,桌宠开着跨过零点的一分钟内也发;事件库里当天已有这条就不再发,重连和重启都一样。收到元旦事件的那一轮,`pet_act` 认 `fireworks_2027`,桌宠页在身后放 6.5 秒烟花(`web/new-year-2027.svg`);放过一次或这一轮结束就不再认。

点按可以带上部位 `part`:只认形象清单 `parts` 里列出的部位,bot 读到的是清单里它的名称(「戳了你一下(碰在右耳上)」)。形象的代码随触碰送来的其他内容都不进 bot 读到的文字。
同一部位的同一种互动 2.5 秒内连着来,并成一条带次数的事件。`wakeOn`(「习惯」页的「回应模式」)默认 `poke`:只有戳唤醒,摸头、放下和甩出跟着下一批送;`all` 都唤醒;`none` 都跟着下一批送;`custom` 只有 `touch.wakeKinds` 里的种类(`poke` `pet` `throw` `drop`,摔晕算在它结束的那次甩出或放下里)唤醒。鼠标划过桌宠也算摸头,拖开挡路的桌宠也算放下。一条互动按 debounce 送出后,到 bot 下一次结束一轮前,其余互动都按 piggyback 送。「伙伴」取自 `worlds.desktop-pet.user`,空着时是应用语言的默认称呼(`src/i18n`)。

## 桌宠窗口

World 在 `127.0.0.1:7797`(被占向上顺延)起一个页面服务:`/pet` 是桌宠本身,`/dress` 是装扮页。
浏览器的写请求和 WebSocket 只接受本服务的 HTTP 源(含端口);不带 Origin 的本机客户端可以连接。
宿主启动地址的 fragment 带随机凭据,桌宠窗口和 OBS 画面来源连接时必须提供;公开地址和状态不含凭据。
桌宠窗口连接被替换后会重新连接。窗口在线时,浏览器预览只接收外观和偏好更新,仍可发送文字、修改偏好和使用运行控制。
桌宠内置三个形象,和导入的形象包(见「形象包」)一起在装扮页最上面一行选,存在配置 `skin.figure` 里:`coo` 是 Coo,`whale` 是大肥鱼
(鲸鱼女仆,`web/whale`,用 `web/rig` 画的 Live2D 式分件模型,八套配色存在 `skin.scheme`,见 [examples/whale](examples/whale/README.md)),`kitten` 是哈基米(猫娘,`web/kitten`,在 `web/kit` 上用分件贴图搭的,五套配色)。
选大肥鱼时装扮页的配色和配件换成大肥鱼的八套配色;桌宠页第一次用到大肥鱼时才加载这套贴图,只加载选中的那套。
桌宠窗口是一个 Electron 进程(`host/electron-main.cjs`):透明、无边框、置顶,盖住一块显示器的工作区
(启动时是主显示器)。Windows 上任务栏在底边时,窗口再往下盖住任务栏,离显示器底边留 3 DIP;地面仍在工作区底边,
形象画在地面以下的部分(比如坐在边沿时垂下的腿)显示在任务栏上;`window.overTaskbar` 关着时窗口到工作区底边为止。
会自动隐藏的边栏不占工作区,窗口替它们留出位置(`host/screen-bars.cjs`):Windows 上自动隐藏的任务栏(以及别的自动隐藏的应用栏)在左、上、右边时,
窗口让开它弹出时的整个宽度;在底边时窗口离显示器底边留 3 DIP,窗口进程每 15 ms 读一次任务栏的位置,地面随它弹出升起、收回落下;Explorer 重启后每 0.5 秒找一次新的任务栏,找到后重新放置窗口。
`window.overTaskbar` 关着时形象不画在弹出的任务栏上,那块也不接收点击;任务栏弹出期间,右键菜单、悬停按钮、滑条和装扮轮盘不低于它的上沿。
macOS 上 Dock 设为自动隐藏时,Dock 在左边或右边,窗口让开它的整个厚度;在底边,窗口离显示器底边留 3 点,看 Dock 的窗口是否在这块显示器上弹出(CoreGraphics 的窗口列表,不需要权限),地面随它升降:光标在 Dock 弹出后占的那条里或 Dock 已弹出时每 15 ms 看一次,其余时候随光标读取每 100 ms 看一次。Dock 的厚度按它偏好设置里的图标大小(CFPreferences 读 `com.apple.dock`)估计(图标小于 48 点时加 20 点,否则加 26 点);图标多到一条边放不下时 Dock 会缩小图标,实际比估计薄。系统设置发出 `com.apple.dock.prefchanged`、工作区变化或 Dock 重启时,重读设置并重新放置窗口。Dock 的层级高于桌宠窗口,放大的图标画在桌宠上面。
`window.hideFromCapture`(Windows,默认关)开着时窗口进程对桌宠窗口调 `setContentProtection(true)`,别的程序截到的屏幕画面里没有桌宠窗口,`pet_cua_screenshot` 的截屏也一样。桌宠被拎着拖到另一块显示器上时,窗口当场挪到那块显示器,拖动中桌宠一直跟着光标,松手就在那块显示器上落下;
走路只在当前这块显示器上。窗口所在的显示器被拔掉时回到主显示器。`pet_move_to` 的 0–1 和事件里的横向位置都按当前这块显示器算。
鼠标只在身体、气泡、右键菜单和悬停按钮上时才接收点击,其余位置点击穿透。Wayland 会话里窗口的 X 输入形状只留这几块(`host/input-shape.cjs`),合成器把落在上面的点击交给窗口。托盘图标可以显示、隐藏、关闭它;托盘的「鼠标穿透」打开时窗口一概不接收点击，也不弹悬停按钮，由窗口进程的鼠标租约(`host/mouse-lease.cjs` 的 `lock`)执行。暂停穿透键按住期间,以及打字框、提问、确认卡片、右键菜单、装扮轮盘或钉住的滑条打开时、身体被按住或滑条、打字框滚动条被拖着时,桌宠页经 `lendClicks` 让窗口进程暂时解开这把锁,托盘穿透和全屏穿透都一样。和 World 的连接断开时页面当作键已松开。悬停按钮 `through` 是托盘穿透的开关：桌宠页发 `prefs` 的 `clickThrough`,和 pet 面板的 `setClickThrough` 改的是同一个值，每次改变都调用 `onClickThroughChange`,Coopanion 经它让托盘菜单跟上。
macOS 上 App Store 是当前应用时,窗口降到普通层级、排在所有窗口后面,换到别的应用后回到置顶(`host/app-store.cjs`):
别的进程的窗口盖在 App Store 的付款弹窗上时,弹窗不接受触控 ID,透明、点击穿透的窗口也算。
鼠标停在桌宠身上时,身旁出现两个按钮:打字说话;语音输入开关(点一下开关 `asr.enabled`,
正在听时长按半秒把听到的这句话立刻送出,不等停顿;按 toggle 方式开着的说话键同时关上)。夜间模式在设置窗口装扮页预览上的按钮切换,选进悬停按钮后也在右键菜单里。窗口打开时桌宠从屏幕顶上掉到底边。
右键菜单分在身体两侧:右侧是设置里选的悬停按钮(`hoverButtons`,0–6 个,可选打字、语音输入、走动、夜间模式、音效、隐藏、大小、透明度、装扮、电脑操作、我的 World),和鼠标停在身上时出现的是同一组,
每列最多三个,竖直居中;鼠标停在按钮上约 0.45 秒后出现说明,写按钮名称和当前状态(读屏标签里 `·` 前的部分,web/hints.js `tipOf`),桌宠窗口里 1 秒后关掉,离开按钮再回来才再出现;没选进去的动作右键菜单里也没有;一个也没选时悬停不出按钮,右键菜单只有左侧的运行控制,连运行控制也没借出时右键不弹菜单。内嵌应用借出运行控制时,左侧是三个圆按钮,
从上到下是打开设置、暂停/继续、退出。点退出时退出按钮自己向外展开成一行圆角框，先问一次。菜单开着时桌宠停在原地,走到一半的路等菜单关上再接着走。
鼠标停在装扮按钮上(右键菜单里的或悬停按钮里的)时,头顶出现一排收藏的形象:正在穿的在中间,越往两边越小越淡;没有收藏时不出现。
滚轮或点击转到别的形象,点击立刻换上,滚轮停下 0.3 秒后换上;打开时正在穿的形象不在收藏里,它连同当时的大小排在最前面(虚线圈),直到又穿上一个不在收藏里的形象为止:换上大小不同的收藏、表盘因此收起再打开,也还能转回来。收藏的图按各自的大小画在圆里(looks.js `pictureFill`)。悬停按钮、右键菜单的两侧、表盘和大小滑条都按同一条规则跟着身体:出现时按身体每一侧伸出的距离定位，之后左右只随身体移动平移，原地的挤压和摆动不带动它们;悬停按钮和菜单的高度跟着身体的侧边点随呼吸起伏，表盘和滑条定位后不随呼吸起伏(ui.js `holdControls`);身体停下、被拎起或落地时重新定位，靠近屏幕边缘换到身体另一侧时，按钮在约 0.26 秒内滑过去;鼠标停在其中一组上(或正拖着滑条)时这一组不动,换形象、改大小移动的是身体,不是指着的控件;鼠标离开后它在约 0.26 秒内滑回身体旁边(pet-app.js `follow`)。鼠标到身体上时悬停按钮出现，之后在身体框外 16 像素以内(部件之间的空隙也算)和按钮上移动都不收起;在身体上按下(点按、拎起)后悬停按钮收起，鼠标离开这片范围和按钮再回来才重新出现，所有形象都一样;触屏点按不收起。头顶有气泡(打字框、回复、提问)时不出现,气泡关上后再出现。
鼠标停在大小按钮上时,头顶出现大小滑条,离开后收起;鼠标还在桌宠的控件之间时(身体和头顶控件的那一列、悬停按钮、右键菜单)滑条一直等着,离开它们才开始倒计时,桌宠再大、换到别的按钮上也不会收起,表盘同样(pet-app.js `amongControls`);点一下大小按钮(悬停按钮里的或右键菜单里的,触屏点一下也一样)把它钉住,按钮填成点缀色(和鼠标指着时只亮一圈的样子分开),直到再点一次、点另一种滑条的按钮、在桌宠窗口里别处按下、点到别的程序(窗口失去焦点)、按 Esc、打开右键菜单、打开打字框或桌宠被隐藏;钉住期间鼠标经过另一种滑条的按钮或装扮按钮都不换掉它。双击里的第二下不算(pet-app.js `repeatClick`),手快多点一下不会刚钉住就取消。滑条见 web/scale-slider.js,设置窗口「习惯」页的大小、外发光、音量等滑条用的也是它(根元素的类名不同，各自配样式):0.5–2 一段,2 以后是分隔线后的一小段;拖动中指针左边的部分不变,指针第一次越过分隔线时尾段只向右伸长,滑块始终在指针下,松手后再收回平常的样子;没有底框;滑条像悬停按钮一样是底色加桌宠描边色的 2px 边框和同样的投影,填充和圆钮用桌宠的点缀色,百分比是圆钮上方的小标签。它在头顶上方，随身体移动。画出来的大小沿弹簧追到设定的大小(web/swap-motion.js `springSize`),不跳变。换形象时旧身体淡出、新身体淡入,两者按同一条大小曲线变化;收藏带着不同的大小时,新形象载入期间大小先不变,切换时这条曲线从旧大小走到新大小,大小和形象一起变;同一形象换装扮时身体朝脚下轻轻一沉。装扮页的预览也这样换。动态效果为低时都直接换。拖动时桌宠立刻按新大小绘制,每 120 毫秒经 socket 的 `prefs` 送一次 `scale`;按钮或滑条上滚动滚轮一格调一步(到 2 为止 5%,之后 10%),和拖动时一样,圆钮显示为按着并滑到新位置,最后一步后 0.3 秒松开。页面送出大小后一秒内 World 推回的不同大小当作更早的值先压着,一秒内没有等到回声才采用,别处同时改的大小不会丢(scale-slider.js `sizeEcho`,装扮页同样)。打字框出现时滑条收起;滑条或收藏形象行正在用时(拖着,或鼠标还在桌宠的控件之间),Coo 要说的话和提问先排着,用完再出来,一句不丢(pet-app.js `headInUse`);鼠标走开后钉住的滑条照旧让位给它们。确认不等:排着确认时,它和排在它前面的话立刻出来,滑条和收藏形象行让位。状态气泡和它们在同一个位置,只要滑条或收藏形象行在头顶就先不出,收起后活动还在就再出来(`headShown`);正拖着滑条时收藏形象行不出现,松手后鼠标还在装扮按钮上才出现。
透明度按钮的滑条和大小滑条占头顶同一个位置,开、收、钉住的规则相同;鼠标移到另一种按钮上时换成那一种的滑条,正拖着或钉住的不换。它是 0–95% 一段,5% 一档,调的是正在生效的那个透明度(`window.fade`,或全屏时变淡生效期间的 `window.fullscreenFade`),拖动中立刻生效,每 120 毫秒送一次。
透明度只作用在身体(连同柔光和特效)上,不作用在任何气泡(Coo 的台词、提问、打字框、状态气泡、人说的话)以及悬停按钮、右键菜单、表盘、滑条和说明上;气泡只有设计里固定的 94% 不透明(pet.css `--bubble-alpha`)。切换时 0.2 秒渐变,动态效果为低时直接换(pet.css `--pet-opacity`)。说话、提问、打字框或确认打开时,以及按住身体时,身体都保持这个透明度;浏览器标签页里不变淡。变淡后仍按原样接收点击。`pet_see_self` 的图按不透明截取。OBS 画面和屏幕上一样变淡。
Windows 上 `window.fadeWhenFullscreen` 开着时,前台窗口全屏铺满桌宠所在的那块屏期间窗口进程告诉桌宠页,改用 `window.fullscreenFade`,退出全屏后回到 `window.fade`;最大化的窗口不算。和全屏时自动隐藏同时开着时隐藏。
电脑操作按钮显示电脑操作开着还是关着,点一下切换(`prefs` 的 `cua`)。页面只有在 `cua.risksConfirmed` 为真时才能开启:设置窗口在打开电脑操作、或把这个按钮加进悬停按钮之前请对方看过风险说明并确认,确认后写入这一项。没确认过时,关着的按钮点一下经 `controls.openCuaSettings` 打开设置窗口的电脑操作开关,先看风险说明。这个系统不支持电脑操作,或既没确认过也没借出 `openCuaSettings` 时不显示。
桌宠窗口在桌面上时(`prefs` 的 `onDesktop`),导入的形象在装扮页的预览里先显示清单 `thumb` 那张图和「动态预览」按钮，点按钮或选装扮后才加载身体，免得同一个包加载两份;选了别的形象再选回来，重新判断。
内置形象、没有 `thumb` 或图加载失败的、有一维没选第一个选项的，以及桌宠窗口隐藏或没连上时，直接加载身体。动态预览加载失败时和别的时候一样，预览里换成 Coo。
装扮页预览右上角的星形按钮收藏当前形象(配置里的 `looks`,`GET`/`POST /api/looks` 整份读写);收藏的形象排成一行列在装扮页最上方,放不下时用两端的箭头翻动;按住一个拖到别的位置可以调整顺序,拖到一行的两端时自动滚动,
点一下换上并选中它;选中的形象改动后,星形按钮旁多出一个保存按钮,把改动存回这一项,星形按钮仍然存为新形象;悬停时可以重命名或删除。
收藏时连同当时的大小一起存(`looks[].scale`),换上时 `POST /api/skin` 带上 `scale`;没有 `scale` 的收藏按它的形象自己记下的大小换上,形象没有记录时大小不变。装扮页形象下面的大小一行经 `POST /api/prefs` 的 `scale` 写 `window.scale`。每个形象分别记住大小(配置里的 `figureScales`):形象换掉时,原来的形象记下它当时的大小;换上的形象取回自己记下的大小,和大小一起换上(带 `scale` 的收藏、同时改大小的 `pet_set`)时用给的大小。
提问气泡的选项出来时,窗口把键盘从前台窗口那里接过来(Windows 不让后台进程直接抢前台,
所以借 `AttachThreadInput` 与前台线程共享一次输入),按 1–9(主键盘或小键盘)选对应的选项;
答完、关掉或被新问题替换时还给原来那个窗口,期间人点了别处就不还。
World 进程退出后窗口在 2 秒内自己关掉。
窗口是否接收鼠标由两处判定:页面的 `pointermove`,和窗口进程每 100 毫秒读一次的光标位置。每次切换、以及
`pointermove` 的 `pointerType` 变化时,页面往运行日志写一行 `[pointer] {…}`(两处各自最后看到的位置、
是否碰到身体或界面、距今多少毫秒),最多每秒一行,中间略过的条数记在下一行。
桌宠身后的屏幕颜色和身体相近时(比如浅色身体停在白色窗口前),身体背后会亮起一圈浅灰色的柔光:
Windows 上每 0.8 秒用 GDI 取一小块身体周围的屏幕像素来比,其他系统读屏代价大,光圈一直亮着。

人说的话留在 Coo 旁边(`web/pet-app.js`):打字框发出的、识别完成的语音、对话页发来的消息各成一个虚线气泡,最新的在最下面,
放在 Coo 背朝的一侧并让开 Coo 的气泡;那侧放不下换到另一侧,两侧都放不下就放到 Coo 的气泡上方。识别完成的语音前面画话筒,对话页来的画双向箭头。
一条话由它之后 Coo 开始的第一句说话或提问回答:回答的气泡还在时,或者还没回答而 Coo 在忙(有状态)、有说话在排队时,这条和更早的都不淡出;
回答写完最后一句 0.5 秒后淡出，不等回答的气泡关掉(回答先被关掉的，关掉 0.5 秒后淡出),没有回答的 8 秒后淡出;`worlds.desktop-pet.saidBubbleHoldSec` 设了 1–60 秒时,改为从发出或识别完成起停这么久再淡出。最多 3 条、合计 6 行,超出时最早的先淡出,即使还在等回答。点一下关掉一条,识别中的那条用「取消」。

气泡尺寸 `worlds.desktop-pet.window.bubbleSize` 缩放所有气泡的宽度、留白、圆角、尾巴、离头顶的距离和连到桌宠的小圆点,边框粗细不变;
字体尺寸 `window.fontSize` 缩放气泡里的字和同一行的小图标,气泡的宽度不变。两项都是 0.8–1.6 倍,默认 1,不随桌宠的大小变。
气泡速度 `window.bubbleSpeed` 是 0.5–2 倍,默认 1:Coo 的气泡每秒打 20 乘以它个字,打完后的停留时间除以它,`pet_say` 报的显示时长也按它算。
`window.sayBubbleHoldSec` 设了 1–60 秒时,台词每段打完后停这么久,不随气泡速度变,`pet_say` 回执里本条和排在前面的秒数也按它算;后面排着提问或对话卡片时,这一段只停自动的时长。
点一下台词气泡(链接除外)结束整句:声音停下,这句后面的段不再显示,队列里的下一条接着出;页面回报 `skipped`,之后 `pet_say` 回执里的排队时间从这时起算;提问和确认气泡只能用 × 或回答关掉。
音量 `worlds.desktop-pet.sounds.volume`(声音组，整数 0–100,默认 100)按百分比调低桌宠页和装扮页的所有声音，说话声也在内，两页之间的响度比例不变。
桌宠页的音效和说话声按 Coo 在所在显示器上的左右位置分配左右声道(`web/sound.js` 的 `setPan`),pan 值钳在 ±0.5 以内，贴着屏幕边时远侧也听得到;
`worlds.desktop-pet.sounds.panByPosition`(声音组，默认开)关闭后居中播放，没有 `StereoPannerNode` 的浏览器里也居中。
说话声 `worlds.desktop-pet.speech.*`(声音组，默认关)开启后，气泡逐字念成音节库 `web/speech/` 里的短音节，代替「说话」类的叽咕声(叽咕声的音色和音高由形象包的 `voice` 和 `talk` 音效定，见「形象包」)，随这一类音效开关;
文字怎么念由 World 定(`src/speech`,经 `POST /api/speech`):各语言按读音规则和词典转成国际音标，再取最接近的音节。
音高 `speech.pitch` 为 low/mid/high(300/400/500 Hz)或 custom(`speech.pitchHz`,200–700),语速 `speech.speed` 为每秒最多 10/13/16 个音节或 custom(`speech.unitsPerSecond`,6–20)。
开启时气泡按标点分别停顿，字母文字打得更快，`pet_say` 报的显示时长也按这些步长算。

用哪个 Electron,依次是:

1. 环境变量 `CORTICO_DESKTOP_PET_HOST`:内嵌应用给的 JSON 数组命令,末尾追加 `--pet-url=<url>`。
   应用在自己的主进程里调 `require('cortico-world-coopanion/host/electron-main.cjs').runPetHost({ url, parentPid })`;
2. 配置 `worlds.desktop-pet.window.electronFile`;
3. 「桌宠」面板安装的托管运行时(Electron 44.4.4,装到 `<运行时根>/electron/44.4.4/`);
4. 本包能解析到的 `electron` 包。

没有内嵌应用时，设置窗口用 2 到 4 找到的 Electron,在单独的进程里(`host/settings-main.cjs`):要打开时才起，窗口关掉就退出。页面在包的 `dist/console`,Chromium 的用户目录是数据目录的 `desktop-pet/settings-window/`。
World 经 IPC 告诉它 Core 的地址、请求要带的头(`host.coreApi()`)、语言和要打开的页。World 的进程结束时窗口留着：Core 重启后页面自己重新载入,新起的 World 再告诉它一次;Core 三分钟没有应答，窗口关闭。

「桌宠」与「语音输入」面板的操作失败显示为宿主的错误通知；读取状态失败显示在面板的提示行，下次读取成功后清除。
窗口、运行时、引擎、下载和麦克风的状态显示在各自的行内。

没有窗口时,在浏览器里打开 `/pet` 也能看到桌宠;窗口连着时浏览器标签页只旁观,不接收指令,
打字和偏好改动照样送到 World。World 页的「桌宠窗口」灯只看窗口：浏览器页面顶替窗口时灯不亮，说明里写一句浏览器页面已连接;
窗口里的页面连 Coo 都画不出来(比如拿不到 WebGL)时灯显示出错和原因。

夜间模式存在 `worlds.desktop-pet.theme`,默认 `dark`(浅色身体、深色气泡)。桌宠窗口、`/pet`、`/dress` 和控制台面板里的
预览都按这一项画,与系统和控制台的深浅色设置无关。

开启状态气泡后,干活时头顶会冒一个小泡(`src/status.ts`、`web/pet-app.js`)。什么时候显示由 Core 的运行阶段(`onRunPhase`)决定:
请求模型、等待重试和上下文交接时是想事情,新一轮请求从想事情开始,一批结束(`idle`)时收起。显示什么来自主 session 的
`outputTap` 流事件里的工具调用,包括其他 World 和 Persona 的工具;参数里的文件名一闭合就显示,不等整份正文流完。
调用按 item id 和到达顺序记录,连续同类工作合并成「第一个文件 等 N 个」。哪个工具显示成什么在 `src/companion/tool-status.ts`;
那里没有的工具显示「在忙」,`pet_*` 不显示。

| 类别 | 气泡里的样子与文案 |
|---|---|
| 想事情 | 三点依次起伏,不写字;无障碍文本是「在想」 |
| 读文件 | 纸上的扫描线往下走,「在看 · 文件名」 |
| 翻找文件 | 文件夹开合,「在翻 · 目录/」(未指定是「记忆」)或「在找 · 匹配模式」 |
| 搜内容 | 放大镜绕小圈,「在搜 · 「关键词」」 |
| 写文件 | 铅笔来回划,「在写 / 在改 / 在补记 · 文件名」 |
| 删文件 | 桶盖抖动,「在删 · 文件名」 |
| 存附件 | 箭头落进托盘,「在存 · 文件名」 |
| 看屏幕 | 眼睛左右扫,「在看屏幕 / 在看开着的窗口」 |
| 鼠标与切窗口 | 指针加波纹,「在点 / 在双击 / 在右键 / 在挪鼠标 / 在拖 / 在切窗口」;「在滚动」用滚轮动画 |
| 键盘 | 键帽起落,「在打字」或「在按 · 按键」 |
| 等待 | 沙漏翻转,「在等待 · N 秒」:等待真正开始时起按剩下的整秒倒数,连着几个等待各按自己的秒数重新倒数,数完只留「在等待」;读屏软件只念「在等待」,不念秒数 |
| 闹钟 | 闹钟摇动,「在定闹钟 · 时间或 N 分钟后 / 在看闹钟 / 在取消闹钟」 |
| 其他扩展工具 | 齿轮转动,只写「在忙」 |

状态与对话共用原来的说话气泡,保留实线边框和尖角;显示状态时整块点击穿透,不会挡住电脑操作的点击。
对话优先:说话、提问、确认、引导对话、打字框和聆听气泡出现时立即让位,对话结束后恢复仍在进行的状态,
不会同时显示两种气泡。状态气泡开着时,自动思考保留身体的眼神,不再另外画一组思考小圆泡。工作状态直接显示,
思考持续 0.6 秒才显示;每条至少停留 1.2 秒,只改文件名或数量时原地更新,换类时轻弹,结束用 0.2 秒淡出。
路径只显示最后一段,细节最多 20 字加省略号;打字内容、闹钟备注、窗口名和坐标不显示,未知工具也不显示名字和参数。

`worlds.desktop-pet.statusBubble` 默认开启,可在「习惯」页关闭「显示 Coo 在忙什么」。关闭时不画状态气泡,
身体的思考表情和思考小圆泡照常。这个开关不在 `pet_set` 的可改项中,也不进入统计。
页面协议新增 `{ t: 'status', status: { kind, text, detail?, count?, endsAt? } | null }`(`endsAt`:正在运行的等待结束的时刻,Date.now() 毫秒,页面按它倒数);`init` 和 `prefs` 同样带
`status`、`statusBubble`,供重连时恢复。`status` 变化只发状态消息,不会触发整份偏好广播;原来的 `thinking` 消息由它替代,
kit 的身体(`web/kit/body.js`)另收 `set({ thoughtShown })`,表示页面正在气泡里显示思考。
每个身体还收 `set({ status })`:状态气泡此刻的类别(上表的 `kind`,如 `read`、`type`),没有状态时为 null;kit 把它放进交给 `figure.draw` 的 `frame.status`,
形象可以自己演出在忙什么。只给类别，不给文件名、打字内容这些细节。

### 动态效果

界面动画分三档(`web/motion-level.js`):配置 `window.motion` 是 `system`(默认)、`low`、`medium` 或 `high`,`system` 在系统要求减少动态效果时为低，否则为高。它经 prefs 的 `motion` 推给桌宠页和装扮页，两页启动时把档位写在根元素的 `data-motion` 上，系统设置变化时跟着改;设置窗口读同一个配置(console/base/motion-choice.ts)。

- 高：全部保留。
- 中：回弹换成平稳减速(`--motion-pop`、`--motion-pop-soft` 在根元素上换掉),对话框卡片跳动、Persona 图标的小动作、工具按钮悬停的小动作、装扮按钮的变色冒泡、发送和保存的弹跳、墙面跟随指针的光不再出现，大小弹簧不过冲。
- 低：除了形象，其余直接到位(pet.css 末尾的全局规则，时长和延迟都清零);思考点、等待图标、对话框的进度条和长按圆环照常运行，气泡只淡入;菜单、悬停按钮、表盘、滑条、提示直接隐藏，拖动收藏形象不滑动。

形象在自己的沙盒 frame 里画，不受档位影响;Coo 的走动由 `roam` 管，气泡逐字出现的快慢由 `window.bubbleSpeed` 管。逐帧计算的动画(墙面的光、堆叠气泡、大小滑条)按经过的时间算，不随屏幕刷新率变快(`web/motion-frames.js`)。

### OBS 画面

`window.exportOverlay` 开着时,页面服务提供 `/overlay`:桌宠窗口的画面,透明底,画布和窗口所在的那块屏幕一样大,所以桌宠和气泡在
OBS 里的位置与屏幕上一致。在 OBS 添加「浏览器」来源,网址填这个地址,宽高设为屏幕分辨率。关着时 `/overlay` 返回 404,
窗口进程不截图。

画面由窗口进程截:它以 `/socket?role=overlay-source&key=…` 连页面服务,开关开着且有 overlay 页在看时被告知开始。
桌宠页每画一帧报一次要截的那块(身体加光晕和头顶的余量,并上显示中的气泡)和画出的时刻(`pet:overlayFrame`),
窗口进程按帧截图(同时最多截 3 帧,再来的帧不发),连同所在屏幕的尺寸、这块在屏幕上的位置和画出的时刻发给页面服务,
原样转给每个 `/socket?role=overlay`;窗口进程断开时页面收到一帧空画面。帧格式见 `host/overlay.cjs`。
overlay 页按画出的时刻显示各帧，帧与帧隔开的时间和桌宠页画它们时一样，所以 OBS 里的帧率跟桌宠设置的帧率走。
右键菜单和悬停按钮落在这块里时也会被截进去。

### 身体图片

`pet_see_self` 的图由窗口进程从窗口自己画出的内容里截取(`host/portrait.cjs`):桌宠页收到 World 的 `portrait` 指令后报出身体加光晕和头顶余量的那一块
(OBS 画面里身体的那部分),窗口进程截下来铺到灰色底上,最长边超过 1024 像素时缩到 1024,编码成 PNG 经桌宠页交回 World。
Coo、精灵图和 Live2D 式分件模型都画在页面的沙箱 frame 里,截取方式相同,形象包不参与。
截的是页面下一帧画出的样子:World 的指令在页面的帧上交给身体,紧排在它前面的 `pet_act` 已经开始做的那个动作会在图里;还在排队的动作不在。
页面画在身体上方的气泡、右键菜单、悬停按钮、形象轮盘、头顶滑条和悬浮说明伸进这一块时,截取的那一帧不画,下一帧恢复。
鼠标穿透不影响截取;窗口隐藏时页面不画身体,工具失败并写明;浏览器标签页里的桌宠页没有窗口进程,同样失败。

## 语音输入

桌宠窗口里的页面用麦克风收音,16 kHz 单声道 PCM 经 WebSocket 送到 World,按能量门限切句
(`src/asr/segmenter.ts`),交给识别引擎,挡掉已知幻觉后作为 `desktop-pet.speech` 投递;应用语言是简体中文且 `asr.simplified` 开着时先把繁体转成简体。
`asr.recording.enabled`(默认开)开着且当前端点收 `audio/wav`(`modelFacts.accepts`)时,一批里几句话的原声拼成一个 16 kHz 单声道 WAV,作为附件随事件投递,由 Core 存进部署数据目录;
`asr.recording.transcript`(默认开)关掉时录音不等识别结果就投递，事件正文不附转写；识别结果随后显示在桌宠气泡和对话页上，不再投递。`asr.serviceEnabled`(默认开)保存识别服务的启停状态，与语音输入总开关独立。录音超过 `asr.recording.maxMinutes`(1–7,默认 5) 或端点不收音频时，识别服务可用则退回文字投递;
上限的推导见 `src/config.ts` 的 `RECORDING_MINUTES_MAX`。
采集启用回声消除和降噪,关闭自动增益控制(AGC):Windows 上 Chromium 的 AGC 会调整系统麦克风音量。
说话时桌宠歪头倾听,虚线气泡里边说边显示听到的字,还没定下来的部分是灰色的;用 Whisper 和转写接口时一句说完才出字。识别完成后这个气泡留在 Coo 旁边(见「桌宠窗口」)。
按键收音(`hold`、`toggle`)时气泡里有「取消」按钮:桌宠页发 `cancel`,World 丢掉这次收音手上的音频、转写队列和已识别的文字,在途的转写落地后也丢掉,发 `listen` 的 `none`,不投递事件;`toggle` 下同时关掉收音。

识别引擎存在 `asr.engine`:

| `asr.engine` | 引擎 |
|---|---|
| 空(默认) | 按应用语言选:SenseVoice 认的语言(中、英、日、韩)用 `funasr`,其余(法、德、西、葡、意、俄)用 `whisper` |
| `funasr` | FunASR 的 SenseVoiceSmall(int8),经 sherpa-onnx 的 Node 插件在 World 进程里识别 |
| `whisper` | OpenAI 的 Whisper small(int8),同样经 sherpa-onnx 在 World 进程里识别 |
| `system` | Windows 自带的语音识别(SAPI 听写,System.Speech),不用下载,准确度低一些;其他系统上按空处理 |
| `api` | OpenAI 兼容的转写接口,`asr.api` 里填地址和模型(`src/asr/transcription-api.ts`) |

旧版本写下的 `auto` 按空处理。

关闭 `asr.enabled` 会停止当前识别引擎：释放已加载的模型，或结束系统识别的 PowerShell 进程；再次开启时重新加载。

`sherpa-onnx-node` 是本包的依赖,随包安装(Windows 约 24 MB,macOS 约 35 MB,Linux x64 约 33 MB),不在运行时下载;
Windows x64、macOS arm64 / x64、Linux x64 / arm64 都有预编译包,Linux 上要 glibc 2.32 与 GCC 11 的 libstdc++ 以上(Ubuntu 22.04、Debian 12 起)。
Windows arm64 的预编译包(`sherpa-onnx-win-arm64`)不在这一版 `sherpa-onnx-node` 的依赖里:Coopanion 的 Windows arm64 安装包自己带上它;本包单独装进 Cortico 时,`funasr` 和 `whisper` 在 Windows arm64 上载入不了。
只有模型要下载:「语音输入」面板(或应用的新手引导)点一下「下载」,下的是当前引擎的模型;当前是 `system` 时下应用语言对应的那个,下完就换过去。
文件依次从 ModelScope 取(国内可直接访问),取不到再从 Hugging Face 取,逐个按固定的 SHA-256 校验:

| 引擎 | 文件 | 放在 `<模型根>/desktop-pet/` 下 |
|---|---|---|
| `funasr` | `model.int8.onnx`(228 MB)、`tokens.txt` | `sensevoice-small-int8-2024-07-17/` |
| `whisper` | `small-encoder.int8.onnx`(107 MB)、`small-decoder.int8.onnx`(250 MB)、`small-tokens.txt` | `whisper-small-int8-2024-07-13/` |

两个模型都一次识别整句。SenseVoice 在说话过程中每 0.5 秒把这句到目前为止的音频重新识别一遍,拿来边说边显示,
一句收尾后再识别一次定稿(3 秒的一句在两个线程上约 0.1 秒)。
Whisper 每输出一个词元约 70 ms,3 秒的一句约 1 秒、8 秒的一句约 3 秒(4 核笔记本 CPU 上两个线程;4 核上开 4 个线程更慢),
所以只在一句收尾后识别一次:边说边重识别会让 CPU 在人说话时一直满着,定稿也要排在正在跑的那次后面。
Whisper 对静音和底噪也会写出字(字幕署名、`[Musik]` 这类声音标注),兜底有两层:最响的 20 ms 不到 -50 dBFS 的一句不送去识别,
识别出来的声音标注(以 `[`、`(`、`*`、`♪` 开头)和字幕署名按幻觉挡掉。
`asr.language` 取 ISO 639-1 代码或 auto,空着时跟随应用语言;SenseVoice 认 zh、en、ja、ko、yue,Whisper 认近百种,不认的代码两者都按 auto(模型自己判断语言)。
`asr.threads` 是一次识别用的线程数,0 表示 2。

`system` 起一个常驻的 PowerShell 进程(`src/asr/system-sapi.ps1`,经 `-EncodedCommand` 传入,不受执行策略影响),
一句话边说边送:切句器判定开口后(连同门限之前那几帧)每帧一行 base64 PCM 送进去,
进程约每 0.4 秒回报一次这句到目前为止的文字(`listen` 的 `partial` 带上 `interim`),一句收尾后几十毫秒内定稿,不必再整句识别一遍。
按 `asr.language`(空着时取应用语言的语种)挑系统里装着的识别器,同一语种有几个时优先应用语言的地区(繁体中文 zh-TW,拉美西语 es-MX 等),再看 Windows 显示语言。中文 Windows 自带 zh-CN 识别器;
没有时面板写明去 Windows 设置 → 时间和语言 → 语言里装「语音识别」。

`api` 一句收尾后整句发出:16 kHz、单声道、16 位的 WAV,经 Core 的全局 `fetch`(系统代理照常生效)
`POST {asr.api.baseUrl}/audio/transcriptions`,multipart 字段 `file`、`model`(`asr.api.model`)、`response_format=json`,
识别语言是两个字母的代码时再带 `language`(`auto` 和 `yue` 不带);回应里的 `text` 就是这一句。
API Key 不进 config:「语音输入」面板经 `storeSecret` 存进部署 `.env` 的 `DESKTOP_PET_ASR_API_KEY`(`DESKTOP_PET_SECRETS.asrApiKey`),
每次请求按 `secret()` 现读,没存时不带 `Authorization`;面板只看得到存没存。
远程地址只收 https,本机和局域网可以用 http,规则与模型服务的相同(provider-coo 的 `plainRemote`)。
地址不能用、没填模型、请求失败(HTTP 状态和回应里的 `error.message`,不是这个格式时取回应正文的开头;`asr.timeoutMs` 内没回应;连不上)时,
引擎停在出错,原因显示在面板的「识别服务」一行和桌宠的麦克风按钮上,失败的那句在识别结果里划掉;
之后不再发请求,直到点「启动」、改了地址或模型,或在面板里存了新的 API Key。

下载都先写 `.partial`,完整后才改名到位。

收音方式存在 `asr.mic`,在「语音输入」面板里改:

| `asr.mic.mode` | 行为 |
|---|---|
| `hold`(默认) | 按住说话键时收音,整段都算话,松开即一句结束;连按的键是最后一下按住时收音。说话键和打字键是同一个键时,最后一下按住超过 300 ms 才开始收音,短按和快速连按不收音 |
| `toggle` | 按一下说话键开始,再按一下停;中间按停顿切句 |
| `always` | 一直收音,按停顿切句 |

说话键开始收音时 World 给桌宠页发 `talk-key`,页面立刻停掉念气泡的声音和叽咕声,正在显示和排队的台词继续出字但不再出声,键松开之前新出现的台词也一样;一直收音时不受影响。说话键读不了时(比如更新后没有了输入监控权限),语音输入开着就投递一条 `desktop-pet.talk-key`。

不按住说话键的两种方式里,比说话门槛 `asr.segment.thresholdDb`(dBFS,默认 -42)响的声音才算说话。「语音输入」面板音量条上的竖线就是它,拖动或用方向键修改,经 voice 面板的 `setThreshold` 写进配置,下一帧起生效。门槛只看响度,和使用者一样响的别人说话照样会收进来。

说话键 `asr.mic.hotkey` 用 `+` 连写组合键(`Ctrl+Space`、`F8`、`Mouse4`),结尾加 `*2` / `*3` 表示连按:前面几下是快速的一按一放(每下不超过 300 ms,两下之间隔不超过 400 ms,按下到松开之间没有别的键或鼠标键按下)。最后一下按下时开始收音(`hold`)或开关收音(`toggle`);`hold` 的说话键和打字键是同一个键(`typeKey.enabled` 打开、两者按的键相同,连按次数不论)时,最后一下按住超过 300 ms 才开始收音。
共用按键且 `asr.mic.openOnPress` 关闭时,World 在内存里保留最近 18 帧音频(360 ms,覆盖从实际按下到确认长按的最长间隔:300 ms 判定,加上发现按下和发现超时各最多晚一次 30 ms 轮询,按 20 ms 帧向上取整),确认长按后先把这些帧交给分句器,再接后续音频;快速双击不进入识别。松开、取消、改绑、关闭语音或麦克风断开时清空缓存,超过这段时限的帧也不补入下一句。
默认 `LeftAlt*2`:快速按一下左 Alt(Mac 上是左 Option),紧接着按住说话。按完快速的那一下,World 给桌宠页发 `listen` 的 `ready`,Coo 先抬头看一眼,按住时立刻进入聆听。
在哪个窗口里按都算;「语音输入」面板的说话键按钮录下组合键,旁边的下拉框选「双击再按住」(`*2`)或「直接按住」(不带 `*`),录键时保留当前的按法。桌宠麦克风按钮的角标显示说话键的简写(`Alt×2`、`F8`、`M4`),一直收音时显示 `AUTO`。
Windows 上经 koffi 轮询 Win32 `GetAsyncKeyState` 读取;macOS 上轮询 CoreGraphics 的 `CGEventSourceKeyState`,要在「系统设置 → 隐私与安全性 → 输入监控」里允许,第一次会弹出询问;Linux 上轮询 X11 的 `XQueryKeymap`(Wayland 下经 XWayland,只在 X11 窗口有键盘焦点时读得到;鼠标侧键读不到)。说话键或打字键按住期间,每次轮询还读一遍其余的键和鼠标键,判断这一下是不是组合键的一部分。读不到时不识别说话,面板上写明原因。
`asr.mic.deviceId` 选麦克风,留空用系统默认;设备列表由桌宠页上报,设备名称需要麦克风权限。
所选设备在列表里时用它收音,系统默认改变不影响;不在时用系统默认输入设备,回到列表后切回。拔掉设备,或者 World 换了端口(Chromium 按页面来源生成 deviceId),所选设备都会不在列表里。
用系统默认收音时默认输入设备改变,或者所选设备拔掉、插回,桌宠页关闭旧音频流,在新的目标设备上重新收音。
音轨结束时重新开麦,打开失败(权限被拒绝除外)时在下一次设备变化后重试。
麦克风在「开启语音输入」总开关开着时一直打开,电平条随时显示音量,说话键只决定哪一段送去识别。
打字键 `typeKey` 默认关(「习惯」页的「打字键」,经 pet 面板的 `setTypeKey` 修改)。打开后在哪个窗口里触发 `typeKey.hotkey` 都打开桌宠的打字框，和双击桌宠打开的是同一个：World 给桌宠页发 `type`,桌宠隐藏时不发。
写法和说话键相同，默认 `LeftCtrl*2`(快速按两下左 Ctrl,Mac 上是左 Control)。单按键按下就打开;连按时每一下都必须在 300 ms 内松开,两下之间隔不超过 400 ms,最后一下松开才打开打字框。按住超过 300 ms 会取消这次连按,所以同一个键可以双击打字、按住说话;按住期间按下别的键或鼠标键(Ctrl+C、Ctrl+V 这类组合键)也会取消,连按从头计数。「习惯」页录键与选按法(按一下、双击)的做法同「语音输入」面板(`src/webui/key-capture.ts`)。
Windows 上桌宠窗口从前台窗口拿走键盘，打字框关掉后还回去。读键的方式和读不到时的原因同说话键，原因写在「习惯」页这一行下面。
暂停穿透键 `throughPauseKey` 默认关(「习惯」页的「暂停穿透键」,经 pet 面板的 `setThroughPauseKey` 修改),默认 `RightCtrl`:按住。最后一下按住超过 300 ms、期间没有别的键或鼠标键按下、这串按键之前 400 ms 内也没有同一个键的快速一按才生效:为快捷键按着的修饰键不算,和说话键用同一个键时(如说话键 `LeftAlt*2`、暂停穿透键 `LeftAlt`),点一下再按住只收音。生效后 World 给桌宠页发 `throughPause`(`on: true`),松开时发 `on: false`,其间按下鼠标不打断。和打字键同一个键时,双击只打开打字框。和说话键的键与连按次数都相同时,面板的 `problem` 写明一按会同时收音。
`hold` 下开启 `asr.mic.openOnPress`(默认关,「语音输入」页的「按住时才打开麦克风」)后,桌宠页在说话键触发收音时打开麦克风:不共用打字键时是最后一下按下时,共用时要等最后一下按住超过 300 ms。松开 500 ms 后关掉,倾听气泡等第一帧音频到了才出现。给一打开麦克风就切到通话模式的耳机用;按下到麦克风打开之间的话没有被采集,预录缓存也无法补回,应等倾听气泡出现再说话。

## 形象包

桌宠的身体都来自形象包,Coo 也是一个。形象包是一个目录,根上有 `figure.json`;内置的 Coo 在 `web/coo/`、大肥鱼在 `web/whale/`、哈基米在 `web/kitten/`,
其余的从数据目录的 `figures/<目录>/` 和应用给的 `packRoots` 里找。`skin.figure` 是包的 id,`skin.scheme` 是它的打扮(Coo 的打扮存在 skin 自己的配色和配件字段里)。

包里的代码只在沙箱里跑:桌宠页把它放进 `/figure-frame?pack=<id>`,这个页面的 CSP 把它设成不透明源,网络连接只许 `fetch` 这个包自己目录下的文件(见下文「读包里的文件」;内置包哪里都连不了),
脚本和图片只能从桌宠服务读,和桌宠页之间只有 postMessage(`web/figure-frame.js`、`web/body-host.js`)。
视频、音频元素和字体在沙箱里加载不了;包要出声就在 `figure.json` 的 `sounds` 里声明,由桌宠页播放。
它连不到桌宠的 socket,也没法替对方说话或改设置。身体整个归包管:走、跳、被拎、表情、动作、画法都是包的代码,
桌宠页只转发指针、下指令,读回它报告的位置和发生的事。多数包用 `web/kit/body.js` 这套现成的身体,只自己画。

桌宠页替对方把着几条线(`web/body-host.js`):身体报告的框不超出舞台,也不超过 kit 自己能把身体拉伸到的大小(乘以清单的 `intrinsicScale`),
只有框里的命中圆接收鼠标;身体背后的柔光亮着时，沙箱只露出框周围一圈(框的 40%,至少 24 像素，或包声明的 `effects.reach`;身体的框移动或变化不到这圈留白的一半时这一圈不动，否则缩放的屏幕上身体会随之抖一个像素),OBS 画面也只截这一圈加上气泡，画得更远的特效看不到;摸、戳、拎这类互动只在页面刚转给它真实指针输入之后才算数,摔晕只在甩出去之后才算;
声音由页面播放,按设置里的类别和总开关静音。

`figure.json`(`manifest: 2`,`api: 2`,读取与校验在 `src/packs.ts`):

| 字段 | 含义 |
|---|---|
| `id` | 小写字母、数字和 `-`,不能和内置包(`coo`、`whale`、`kitten`)重名 |
| `name`、`about` | 按语言的名字;`about` 写这个身体长什么样,原样放进 bot 的环境提示词 |
| `entry`、`export` | 模块路径和它导出的工厂函数 |
| `model` | 交给工厂的 JSON(`opts.model`),可省 |
| `axes` | 打扮的维度,每维一组选项(`id`、`name`、`thumb`);装扮页每维一行 |
| `presets` | 维度组合的命名,可带 `accent`、设置窗口配色 `console` 和气泡配色 `bubble`(同下) |
| `vocab` | 这个身体做的全部表情和动作,也就是它在场时 bot 的整张词表:每个词 `id`、`kind`(`expression` / `motion`)、`names`(按语言的名字列表)、`about`(它做这个词的样子)、`seconds`(连着做时等多久再做下一个),`lasting: true` 表示保持到下一个动作;`kind` 是这一版不认识的值时跳过那个词 |
| `sounds` | 包自带的音频:名字 → `{ file, kind, volume, repeat }`,文件是包里的 `.ogg` `.mp3` `.wav`,`kind` 是 `move` `touch` `face` `snore` `talk` 之一;`talk` 的声音在气泡打字时逐字轮流响，代替页面合成的叽咕声，同一个字总是同一个声音;`repeat` 是同一个声音上一次还没放完时又要放的做法:`restart` 让上一次在 30 ms 内淡出后从头放,`finish` 不放这一次,`overlap`(默认)叠着放,`talk` 的声音不看它;不存在的文件、这一版不认识的 `kind` 或文件类型,在扫描时记一条问题,那个声音不响;不认识的 `repeat` 值也记一条问题,按 `overlap` 放 |
| `voice` | `{ pitch }`:叽咕声的音高倍数,0.5–2,默认 1;有 `talk` 声音时是它们的播放速度。说话声(音节库)开着时按设置里的音高，不看它 |
| `effects` | `{ reach }`:特效画到框外多远，以身体所在的 256 单位方格计,0–2,默认 0;柔光亮着时的可见范围和 OBS 截取范围按它放大 |
| `intrinsicScale` | 身体画成 kit 256 单位方格的几倍大,1–4,默认 1;桌宠页允许身体报告的框按这个倍数放大,「装扮」和「开始」页的预览按它先把身体缩到放得下 |
| `parts` | 触碰可以报告的身体部位:`[{ id, name }]`,`id` 小写字母开头，后接字母、数字、`_` 或 `-`,`name` 按语言;没列出的部位不报给 bot。`parts` 不是数组、缺名称或 id 重复时整个包不加载 |
| `bubble` | bot 气泡的配色:`{ light, dark }`,各是 `{ fill, text, line }`(底色、字色、边框和尾巴，十六进制颜色),按桌宠的夜间模式取一套;预设里的 `bubble` 优先。人说的话的气泡不变。缺一套或颜色写错时整项不用 |
| `can` | `{ walk: false }` 表示不会走,`pet_move_to` 拒绝默认目标 |
| `moves` | 这个包给 `pet_move_to` 加的目标,见下文;可省 |
| `needs` | 包要桌宠页额外交给身体的桌面数据,这一版只有 `windows`,见下文;不认识的值跳过并记一条问题;可省 |
| `thumb` | 这个包的图:装扮页「形象」一行和导入列表都显示它,不随各维的选择变化;桌宠在桌面上时装扮页的预览也先显示它(默认装扮时，最宽 240 像素) |
| `author`、`license`、`credits`、`version` | 署名与展示 |

`skin.scheme` 是一个预设的 id,或者各维的选项 id 按维度顺序用 `-` 连起来(所以选项 id 里不能有 `-`)。词的名字不能带
`【】<>`、逗号、顿号或空白,也不能长过行内标记能装下的长度,不然脚本里写不出来。

工厂按 `factory(base, { model, scheme, kit, loadImage, asset, host })` 调用,返回一个身体;契约写在 `web/figure-frame.js` 开头。
页面等到工厂返回、`loadImage` 发起的图片都有了结果(加载完或失败)、身体又画过一帧，才换掉原来的形象;在这之前新身体不可见。工厂返回之后才用 `loadImage` 加载贴图的包也这样等。
从开始加载算起满 20 秒，工厂已经返回的，不再等图片，直接换上;还没返回的，按没准备好处理。
包自己用 `fetch` 或 `new Image()` 加载的东西页面不知道，不等:第一帧要用的，在工厂里等它加载完再返回;第一帧用不上的，用它们加载可以早些换上。
连续选择几个形象时，被后一个顶掉的加载取消，沙箱移除，不算这个包坏了。
用 kit 的包只要 `kit.createBody(host, { figure, words })`:`figure` 每画一帧调一次,`words` 是 kit 本身没有的词怎么做。
`figure.extent` 是身体在当前装扮和这一类姿势下占的框，决定身体离屏幕边缘多近，页面按它算出的每侧距离(`layout` 的 `side.reachLeft`、`side.reachRight`,`side.reach` 是较大的那个)摆放悬停按钮、菜单和滑条(规则见「桌宠窗口」),所以它只随装扮或姿势类别变，不逐帧变。
逐帧变化的画面范围另给 `figure.outline`,kit 在画完这一帧后把超出舞台的画面移回来，身体的位置不变。
自己报 `layout` 的身体可以报更大的 `side.reachLeft`、`side.reachRight`,让按钮离开画得更远的部分;没报的一侧按 `side.reach`。

api 2 首次发布之后 kit 给形象、`createBody` 的选项和身体加的字段都列在 `kit.FEATURES` 里，同时要在旧版 Coopanion 上跑的包先查它再用(`layout`、`bounds`、`set` 和清单新增的不在里面):

| 名称 | 作用 |
|---|---|
| `drawsPose` | `figure.drawsPose: true`:形象自己画转身、挤压、拉伸、呼吸、抖动和倾斜,kit 只移动和缩放它;`extent`、`outline`、`hits`、`anchors` 都按画出来的朝向给 |
| `outline` | `figure.outline`:这一帧画出的范围，见上 |
| `poke` | `figure.poke(p)`:短按时代替 kit 的反应,`p` 是 logo 坐标;可返回 `{ part }`(清单 `parts` 里的一个 id),随 `touch` 事件报告 |
| `particles` | `figure.particles: false`:不画 kit 的爱心、眼泪、z、音符和尘土 |
| `holdsAltitude` | `figure.holdsAltitude: true`:不靠地面的身体被放到另一块屏幕上(`drop`)时停在原处，不下落 |
| `anchors.head` | `figure.anchors.head`:头顶上方的点，大小和透明度滑条在它上面打开 |
| `travelSpeed` | `createBody` 的 `travelSpeed({ run, elapsed, remaining })`:走路和飞行的目标速度(舞台像素每秒),`elapsed` 秒、`remaining` 舞台像素 |
| `toStage`、`travelTarget` | 身体的 `toStage(x, y)` 把 logo 坐标换成这一帧的舞台坐标;`travelTarget()` 是正在走的这一趟按身体现在的宽度能到的终点 |

页面每次 `set` 还交给身体动态效果档位 `motion`(`system`、`low`、`medium`、`high`)和提问气泡里此刻可选的预设答案数 `optionCount`(没有时为 0);kit 的身体不读它们，包可以在包着 kit 身体的 `set` 里读。
桌宠窗口隐藏时页面照常推进身体(走路照常走到、词照常做完),但不画。
`examples/whale/README.md` 是写形象包的完整说明。20 秒内没准备好、或者跑的时候抛错,桌宠换回 Coo,并告诉 bot 词表的变化。

### 读包里的文件

Live2D 的 `.moc3`、大的 JSON 这类文件直接放在包目录里,在工厂里用 `fetch` 读。地址用工厂拿到的 `asset(路径)`:路径相对包目录,和 `figure.json` 里写的一样。

```js
export async function createMyBody(base, { asset, kit, host }) {
  const moc = await (await fetch(asset('model/model.moc3'))).arrayBuffer();
  const physics = await (await fetch(asset('model/model.physics.json'))).json();
  // …
}
```

只读得到本包目录(`/packs/<id>/`)以下的文件,别的包、桌宠服务的接口和外网都会被拒绝。
Coopanion 0.2.13 及更早的版本不许任何 `fetch`。要让包在这些版本上也能用,把同一个文件再打一份成 JS 模块
(例如 `model.moc3.js`,内容是 `export default '<文件的 base64>';`),`fetch` 失败时改读它:

```js
async function readBytes(asset, file) {
  try {
    const res = await fetch(asset(file));
    if (res.ok) return await res.arrayBuffer();
  } catch { /* 旧版本拒绝 fetch */ }
  const { default: b64 } = await import(asset(`${file}.js`).href);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;
}
```

### 自己的移动目标

`moves` 最多 8 个目标,每个有 `id`(不能是 `left` `center` `right` `cursor` 或数字)、`name`、`about`(去哪、怎么去,原样放进 bot 的环境提示词),
可选 `params`:最多 2 个数值参数,每个 `{ id, about, min, max }`。目标写成相对的(「最近的窗口顶」「地面」),bot 不需要知道窗口是什么。

bot 用 `pet_move_to({ to: 目标 id, params: [数值…] })` 去,`to` 也认目标的各语言名字。World 按当前形象的声明核对参数:多给、超出 min–max 的都拒绝,
少给的不带。核对通过后,桌宠页把 `{ to, run, params }`(`params` 按参数 id 命名)原样交给身体的 `move(args, id)`,怎么去是包自己的事:
到了报 `arrived`,没到报 `interrupted`,`by` 写一个短词说明原因,bot 在回执里读到它(最多 40 字符)。身体没有 `move` 或返回 false 时当场按 `busy` 报没到。
30 秒上限和 interrupt(页面调 `stopWalk(id)`)照旧由 World 兜底,桌宠页对框、命中圆和互动的限制也照旧。

没声明 `moves` 的包只有默认目标。用 kit 的包在 `createBody` 的 `moves` 里给每个目标一个函数 `(params, bounds) => ({ x, y? }) | null`,
kit 走到它给的舞台坐标;返回 null 或没给这个目标时按 `busy` 报没到。

### 不靠地面的身体

`kit.createBody(host, { …, ground: 'free' })` 的身体可以站在舞台上地面以上的任何位置，像从上往下看:走到任意一点、被放下时留在松手的地方、
被甩出时沿屏幕滑一段再落下、自由走动时横竖都走。它的「地面」是自己脚下那条线，跳起来落回这条线。不用 kit 的包照同样的契约自己做。

这样的身体在 `layout()` 里多报一个 `y`(脚下那条线的舞台坐标)。页面和 World 据此:

- 开着「记住位置」时，位置连纵坐标一起存(`petY`,窗口高度的比例),下次启动作为 `start.y` 交回;站在地面上的身体报位置时清掉存下的纵坐标。
- `walk`、`move` 的 `arrived`、`interrupted` 带上 `y`,`pet_move_to` 的回执写明纵向位置(0% 是顶边)。
- 被拎起来放下时,`touch` 的 `drop` 带上 `y`,bot 读到的事件写明纵向位置(「放到了屏幕横向 15%,纵向 40% 处」)。甩出的事件不写位置。
- `place(x, facing, y)` 多一个可选的 `y`。

`pet_move_to` 的默认目标仍然只管横向，不改纵向位置;要让 bot 指定纵向，包在 `moves` 里声明带两个参数的目标(比如 `x`、`y` 各 0–1)。

### 窗口

`needs: ["windows"]` 的包在场时,窗口进程每 0.7 秒读一次桌面上的顶层窗口(`host/windows.cjs`,读法和电脑操作的引擎相同,但在窗口进程里读,
不开电脑操作的进程,也不看 `cua.enabled`),换成舞台坐标(和 `bounds()` 的 `floorY` 同一套像素,原点在舞台左上角,向右、向下为正),有变化才发。
身体从 `host.bounds()` 读到两份:

| 字段 | 内容 |
|---|---|
| `ledges` | 可见顶边 `[{ x0, x1, y }]`:按 z 序裁掉被前面窗口挡住的部分,只留桌宠所在显示器上、地面以上的,从高到低排 |
| `windows` | 完整窗口 `[{ id, x0, y0, x1, y1, active }]`(左、上、右、下),从前到后排:伸进舞台、且不全在地面以下的窗口,伸出舞台和被挡住的部分照给,最多 64 个 |

`id` 是不透明的字符串,窗口开着期间不变,关掉后可能分给别的窗口;`active` 前台窗口为 true、其余为 false,macOS 上没有这个字段。
顺序、`id`、`active` 变了都算变化。竖边、遮挡这些由包按 `windows` 的顺序自己算。
只有几何、编号和前台标记,没有标题和程序名。别的包在场时窗口进程一次都不读,桌宠页也不转。

| 平台 | 怎么读 | 坐标 |
|---|---|---|
| Windows | `GetTopWindow`/`GetWindow` 的 z 序,`DwmGetWindowAttribute` 的可见边框;跳过最小化的、在别的虚拟桌面上的、工具窗口、点击穿透的窗口,以及桌面和任务栏;编号用 HWND,前台窗口取 `GetForegroundWindow` | 物理像素,按每个角所在显示器的缩放换成 DIP |
| macOS(未实测) | `CGWindowListCopyWindowInfo`,从前到后,只取 `kCGWindowLayer` 为 0 的普通窗口,只读 `kCGWindowBounds` 和编号 `kCGWindowNumber`,不读窗口名;读名字才要「录屏」权限,所以预计不需要它,也不会去申请 | 点,即 macOS 上的 DIP,不用换算 |
| Linux X11(未实测) | 窗口管理器的 `_NET_CLIENT_LIST_STACKING`;补回管理器画的边框(`_NET_FRAME_EXTENTS`),去掉自绘边框的阴影(`_GTK_FRAME_EXTENTS`);跳过隐藏的、在别的工作区的、停靠栏和桌面;编号用 X11 窗口号,前台窗口取 `_NET_ACTIVE_WINDOW` | 整个 X 屏幕的物理像素,所有显示器同一个缩放,换成 DIP |

Coopanion 在 Linux 上固定跑在 X11 上;Wayland 会话里经 XWayland 只看得到 X11 程序的窗口,原生 Wayland 程序的窗口不在里面。
读不了的地方(没有 X 服务器、原生调用加载不了)和浏览器标签里没有 `ledges` 和 `windows`,包要能在没有它们时照常运行。

### 导入

装扮的导入选择、包列表、替换确认、卸载确认和处理结果共用设置窗口的弹窗组件；嵌入时弹窗显示在设置窗口内，独立打开时使用相同组件。

装扮页形象那一行的最后一格是「导入」:选一个 zip 或一个文件夹,也可以直接把 zip 或文件夹拖到装扮页上(`src/pack-import.ts`)。
形象包是带 `figure.json` 的那个文件夹,从所选的位置往下最多找 3 层(GitHub 下载的 zip 外面会多套一层),找到一个包就不再往它里面找。
找到的包先列出来:缩略图、名字、版本、作者、署名、打扮和词的数量、这一版用不上的部分;已经装了同 id 的包时,写明会换成哪一版。
勾选的包装到数据目录的 `figures/<id>/`。同 id 的包或目标目录已存在时,服务返回 409 和冲突 id,本批文件均不改动;
装扮页列出冲突包,确认替换后再安装,取消则保留原文件。替换同 id 的旧包时,旧包所在的文件夹叫别的名字也一样;和内置形象同 id 的包导入不了。
不限体积，超过 128 MB 时确认框里提示体积。装了但没加载成功的包列在形象那一行下面,写明原因;清单读得出、在桌宠页上运行失败的包也列在这里,到它显示出来为止,原因同时写进日志。直接构造 `DesktopPetWorld` 时不给 `packDir`,装扮页就不显示导入,也没有包能卸载。

### 卸载

`/api/figures` 给每个包标上 `removable`:只有装在 `packDir`(数据目录的 `figures/`)里的包能卸载,内置形象和 `packRoots` 其余目录里的包不能。
装扮页上能卸载的包,悬停或聚焦卡片时右上角出现删除按钮,确认后 `POST /api/figures/remove`(`{ id }`)删掉这个包所在的整个文件夹;
删的是正在用的形象时,装扮页把装扮换回 Coo。内置的、不在 `packDir` 里的或不存在的 id 返回 400 和原因,不删任何文件。

### 形象包兼容承诺

形象包对外的部分有四块:`figure.json`、沙箱里的契约(`web/figure-frame.js` 开头)、作为 `kit` 交给包的 `web/kit/body.js`,
以及用户存下的打扮(`skin.scheme`)。对它们的承诺:

1. **manifest 只升不拒。** 从 `manifest: 2`、`api: 2` 起,应用一直读得了更早的版本(`MANIFEST_OLDEST`、`FIGURE_API_OLDEST` 不再往上调)。
   哪个版本替换了它们,就在 `readManifest` 里把旧 manifest 升成新格式,并在沙箱里继续按旧契约运行旧包。
   只有包的版本比应用新时才拒绝,并说明要先更新应用。
2. **同一个 api 里只做加法。** 新字段、新的可选方法和消息、kit 新的导出和词,都不升 api,旧写法照常工作。比如 api 2 里后加的身体 `words`。
3. **kit 跟着 api 冻结。** api 2 期间,kit 的导出名、函数签名和交给 `figure.draw` 的 `frame` 字段只增不改;修 bug 照常对所有包生效。
   哪天必须不兼容地改,就升 api,把当时的 kit 原样留一份,旧 api 的包继续拿到它。
4. **旧应用碰到不认识的东西,跳过那一项。** 不认识的字段不读;不认识的词 `kind`、音效的 `kind`、`repeat` 或文件类型、`can` 或 `needs` 的值,跳过那一项并记一条问题,
   包照常加载。只有缺了必需字段、字段的类型不对、路径出了包,才拒绝整个包。
5. **用户存的打扮不失效。** 包更新后 `skin.scheme` 指的选项没了,就退回那一维的第一个选项(`web/body-host.js` 的 `knownScheme`:包的代码只拿到它认得的打扮)。
   给作者的规矩:发布过的选项 id 和词 id 不删、不改名。
6. **CI 守着。** `tests/fixtures/api2-pack/` 是照 api 2 写好后冻结的包:`tests/packs.test.ts` 读它的 manifest,
   主仓库的 `tests/figure-frame-contract.test.js` 在 `figure-frame.js` 里跑它的身体(就绪、报词、出帧、包自己的手势、换打扮、走路)。
   改坏契约,这两个测试就会红;不要为了让测试通过去改这个包。升 api 时再冻结一个新版本的夹具包,旧的留着。

## 自己调整

`pet_set` 让 bot 改自己的外观和习惯,每项要么直接改,要么先在气泡里征得对方同意、同意了才改(`src/self.ts`)。
哪项归哪档由 `worlds.desktop-pet.selfAdjust`(「习惯」页的「自主配置权限」)定:

- `default`(默认):形象和打扮(Coo 的配色和配件也是打扮)、走动多少、呼噜多久直接改;音效、大小、气泡尺寸、字体尺寸、夜间模式、悬停按钮、对对方的称呼先征得同意;
- `any`:都直接改;
- `custom`:按 `selfAdjustCustom` 逐项定,`true` 直接改,`false` 先征得同意;
- `off`:都不能改,`pet_quiet` 也不行。

0.1.20 及之前写下的 `true` 读作 `default`,`false` 读作 `off`。征得同意的气泡有三个按钮:可以、以后都可以、不用了(按应用语言);
选「以后都可以」时照改,并把 `selfAdjust` 设成 `custom`,`selfAdjustCustom` 取当时的直接改项加上这次问的几项,回执里写明。
这次写入和改动一样算 bot 自己改的。环境提示词的 `{{pet.self}}` 列出当前直接改的和先征得同意的项。

其余设置(语音输入、麦克风、记住位置等)不是 bot 能改的。
`pet_quiet` 只在内存里覆盖音效和走动,不写配置;对方在这期间自己改了音效或走动,就按对方的来。

## 电脑操作

`worlds.desktop-pet.cua.enabled` 开着时(默认关),bot 还看得见这台电脑(Windows、macOS 或 Linux)的屏幕,接了几块显示器都能看、能操作,能移动、点击和按住鼠标、滚动、打字、按下和按住组合键、
列出和切换窗口;使用者一动鼠标键盘,操作就让位。代码在 `src/cua/`;关着时没有这些工具,环境提示词的 `{{pet.cua}}` 只说明功能存在、在应用设置里打开;能打开设置窗口时,
bot 还有 `pet_cua_open_settings`,在使用者同意后把设置窗口打开到这个开关。
开关和下面的配置都是热更新,下一轮起生效;内嵌应用要在开关改动后重载 session 前缀,工具表才跟着变。

### 工具

截图一次截一块显示器,缩放到 `cua.screenshot.maxWidth`×`maxHeight`(默认 1280×800)以内,画上鼠标指针,JPEG 编码。
显示器从左到右(再从上到下)编号,从 1 起。坐标一律是最近一张截图的像素,落在它那块显示器上;截图之后显示器变了
(接上、拔掉、挪动或改了缩放),输入工具一律拒绝,回执要求重新截图。

| 工具 | 作用 |
|---|---|
| `pet_cua_screenshot(display)` | 截一块显示器:不带 `display` 时截上次看的那块,第一次截前台窗口所在的那块;回执带截图与显示器尺寸、其他显示器、指针位置、前台窗口标题 |
| `pet_cua_zoom(x, y, width, height)` | 按原始分辨率重截最近一张截图里的一块,读缩小后看不清的小字;只用来看 |
| `pet_cua_click(x, y, button, clicks)` | 左/右/中键,单击、双击、三击 |
| `pet_cua_move(x, y)` | 只移动,用于悬停 |
| `pet_cua_drag(from, to)` | 按住左键拖动,两点在同一块显示器上 |
| `pet_cua_mouse_down(x, y, button)` | 在某处按下左/右/中键不松开,直到 `pet_cua_mouse_up` 或这一轮结束;按着时 `pet_cua_move` 就是拖动 |
| `pet_cua_mouse_up(button)` | 在指针所在处松开鼠标键 |
| `pet_cua_scroll(x, y, down, right)` | 在某处转滚轮,单位是格 |
| `pet_cua_type(text)` | 按 Unicode 字符打字,与键盘布局无关;`\n` 按回车。Windows 上输入法开着、文本带中文标点时文字改经剪贴板粘贴(见「让位给使用者」)。回执报告发出了多少个字符,不核对焦点处实际收到的内容 |
| `pet_cua_key(keys, hold)` | `"ctrl+s"`、`"alt+f4"`、`"ctrl+a delete"`:`+` 同时按,空格分先后;带 `hold` 时只能是一个键或一个组合键,按住这么多秒再松开,最多 30 秒(和 `pet_cua_wait` 的上限相同) |
| `pet_cua_windows` | 可见顶层窗口的标题、在哪块显示器(在最近一张截图那块上的给出截图坐标)、是否最小化、前台 |
| `pet_cua_focus(window)` | 按句柄或标题片段切到前台,最小化的先还原;窗口在另一块显示器上时,附带的截图截那块 |
| `pet_cua_wait(seconds)` | 等一会儿再截图 |

操作类工具默认做完等 `cua.screenshot.settleMs`(500 ms)再附一张截图;参数 `screenshot: false` 可以省掉,这时等完同样的时间再读一次指针和前台窗口,
没有窗口接收键盘输入时回执提醒先截图。
一轮结束时(World 的 `onTurnEnded`),引擎松开它按下后还没松开的键和鼠标键;引擎进程退出前(World 停止、电脑操作关掉)也一样。

### 什么时候先问

`cua.permission` 定四档,从严到松:

| 取值 | 看屏幕(截图、列窗口) | 动鼠标键盘 |
|---|---|---|
| `ask-each-turn` | 每一轮第一次之前问 | 同一个回答 |
| `ask-before-acting` | 不问 | 每一轮第一次之前问 |
| `ask-once`(默认) | 不问 | 问一次,同意后 `cua.grantMinutes`(默认 30)分钟内不再问 |
| `never-ask` | 不问 | 不问 |

问句在桌宠的气泡里出(两个按钮:可以、这次不行,按应用语言);桌宠页不在时,弹一个置顶的系统对话框(Windows 上是 `MessageBoxTimeoutW`,
macOS 上是 AppleScript 的 `display dialog`,Linux 上是 `zenity --question`)。每次气泡里的回答经 `desktopPetDefinition({ onCuaAnswer })` 告诉内嵌应用。
没同意(拒绝、关掉,或没回应:气泡的等待见「给内嵌应用」,系统对话框等 60 秒)时,这一轮剩下要问的调用都不执行,回执写明原因,下一轮再用时重新问。
参数不合法的调用在问之前就被拒掉。`pet_cua_wait` 的等待从不问;`ask-each-turn` 下这一轮还没同意看屏幕时,它只等不截图。

回执和环境提示词的这一节有中文、英文两版(`src/cua/model-text.ts`,`src/cua/ENV_PROMPT.md` 与 `src/cua/ENV_PROMPT.en.md`),跟桌宠的模型文本同一种语言;
问句、系统对话框和控制台的配置项按应用语言,文字在 `src/cua/i18n/<语言>.ts`。工具说明只有英文一版。

### 让位给使用者

发出任何输入前,引擎先确认使用者已经静止 `cua.userIdleMs`(默认 2 秒)。「使用者动过」的依据是两条可以核实的事实:
系统记录的最后一次输入比引擎自己的最后一次注入晚 40ms 以上(Windows 的 `GetLastInputInfo`,macOS 的 `CGEventSourceSecondsSinceLastEventType`,Linux 的 MIT-SCREEN-SAVER 扩展),或者鼠标指针任一轴偏离引擎上次放下或上次发现位移的位置超过 2px。
位移按系统记录的最后输入时间计;没有晚于引擎注入的记录时,按发现时间计。连续采样发现指针还在移动、但系统输入记录早于上一采样时,也按发现时间计。
Linux 缺少 MIT-SCREEN-SAVER 扩展或系统输入查询失败时,最后输入时间为 `null`,位移按发现时间计。
每 100ms 检查一次,已经停手的时间计入静止时长;tick 按 32 位无符号数处理回绕,按各时间距当前采样的时长比较先后,间隔超过半个 tick 周期也保持让位判定。判定在 `src/cua/engine/user-activity.ts`,引擎子进程只采样系统值。
等满 `cua.maxYieldWaitMs`(默认 15 秒)输入信号仍未满静止时长,这次操作不执行。回执写明最后阻挡的是系统输入时间、指针位移或两者,两个信号各自命中检查的次数和最后 tick,以及当时的前台窗口和程序。
次数是等待期间命中信号的采样检查次数,同一次输入可以命中多次;不表示按键或移动次数。没有近期指针位移而系统输入时间阻挡时,具体设备未知,可能是键盘、滚轮或其他输入设备。
`cua.ts` 在放弃操作或打字中途让位时记一条 `input yielded` debug 日志,包含回执里的信号数据,以及最后采样时间、系统最后输入 tick、引擎上次注入 tick、该次采样是否发现位移、前台窗口、程序和光标位置。
使用者在桌宠打字框或对话页给 bot 打字也触发让位;环境提示词要求等消息到了再操作。
打字按 16 个字形一段发送
(emoji 这类多码位的字不会被拆开),每段之间再检查一次,使用者一动就停,回执报告实际打出了几个字符。
Windows 上,文本含 ASCII 以外的标点、焦点控件的输入法开着(`IMC_GETOPENSTATUS`)、控件不属于终端时,按键方式会让输入法把一部分标点扣到整段打完才落下,
这时文字经剪贴板粘贴(`src/cua/engine/win32.ts` 的 `imeHoldsPunctuation`、`pasteText`):文本在 `\n` 和 `\t` 处切段,每段非空的文字写进剪贴板、读回核对、按 Ctrl+V 粘贴(Ctrl 在 V 按下前和松开后各多按住 10 毫秒),
`\n`、`\t` 仍由按键路径发出(`\n` 按一次回车,`\t` 是 Unicode 字符按键),`\r` 略过,和不粘贴时一样。每粘贴一段等 300 毫秒再发下一段,一段文字占用剪贴板 300 毫秒,n 段占 n × 300 毫秒;
第一段之后每发一段或一个键之前检查打断和使用者的输入,停下时回执报告的字符数和按键路径同一口径。全部发完或中途停下后把开始时剪贴板里的文字写回;原来的内容是图片、文件或带格式的文字时,图片、文件和格式不还原。
粘贴的文字带 `ExcludeClipboardContentFromMonitorProcessing` 标记,不进 Windows 的剪贴板历史和云同步。剪贴板同一时刻只能被一个程序打开,内容一变,监视剪贴板的程序就来读,所以打开失败时隔 20 毫秒再试,最多再试 3 次。仍被别的程序占着、某一段写不进去、读不回来或读回不一致时,从那一段起按键打字,引擎日志记下原因和这是粘贴的第几段。
打字中途让位的信号统计还包含触发停止的那次段间检查。
按住按键(`hold`)只在按下之前让位,按住期间不检查使用者的输入:Linux 上 X 服务器会自动重复按住的键,重复的按键也计入最后输入时间。

`cua.control` 关掉后只能截图和列窗口,所有输入工具返回拒绝原因。
登录、密码、验证码、支付交还给使用者,以及发送、删除、提交、购买前先问,这些写在 `src/cua/ENV_PROMPT.md` 里。

### 打断

用说话键(`asr.mic.mode` 为 `hold` 或 `toggle`)说的话在消息投递时以 `interrupt` 停止当前轮:取消正在生成的回复,给执行中的可打断工具发送取消信号,跳过同轮尚未开始的工具。收音或转写尚未完成时不发送这个信号,已经发生的操作不回滚。
一直收音(`always`)时听到的话照旧以 `flush` 投递,不打断当前轮:电视或旁人的声音也会收进来。

十三个工具都声明为 `interruptible`。Core 投递 `interrupt` 事件时,执行中的调用停在下一个不留半截输入的地方,
回执写明停下前做了什么:

| 停下时在做什么 | 结果 |
|---|---|
| 等使用者回答能不能用电脑 | 不执行;问题仍然开着,回答对这一轮之后的调用有效 |
| 等使用者停手 | 不发出任何输入,回执报告已等了多久 |
| `pet_cua_type` 打字途中 | 停在两段之间,回执报告发出了几个字符 |
| `pet_cua_key` 按住按键途中 | 立即松开,回执报告按住了几秒 |
| 点击、移动、拖动、按下或松开鼠标键、滚动、按键序列、切窗口 | 已开始的输入发完(拖动会松开左键),之后不等 `settleMs`、不附截图 |
| `pet_cua_wait` 等待中 | 立即结束,回执报告等了几秒,不截图 |
| `pet_cua_screenshot`、`pet_cua_zoom`、`pet_cua_windows` 已发出请求 | 照常完成 |

主进程在调用的 `signal` 触发时给引擎子进程发 `{ cancel: id }`,引擎只在等使用者停手、打字的段间和按住按键时响应它。

### 实现

操作系统调用都在引擎子进程(`src/cua/engine-child.ts`)里,经 [koffi](https://koffi.dev/) 直接调系统接口。请求和结果里的坐标是某块显示器的物理像素,
各系统自己的全局坐标只在子进程里换算(`src/cua/engine/display.ts`)。
引擎在第一次要用时拉起;子进程崩溃或请求超时让这个引擎的在途请求失败,超时的引擎被强制结束,下次调用重新拉起。World 页多一盏「操作引擎」灯。

回执里的前台窗口和程序按系统当前键盘目标读取:Windows 用 `GetForegroundWindow`,macOS 用 `GetFrontProcess` 和辅助功能的 `AXFocusedWindow`,Linux 用 `_NET_ACTIVE_WINDOW`。
桌宠打字框这类工具窗口、无标题窗口都保留;有前台目标但读不到标题时写「标题不可用」。macOS 未授予辅助功能权限时仍可读取前台程序,窗口标题和位置不可用。
macOS 的辅助功能查询每次最多等待 200ms,超时后仍报告前台程序名;应用和窗口对象分别设置此时限。
`pet_cua_windows`、`pet_cua_focus` 的候选列表仍按各系统原有规则过滤。

- Windows(`src/cua/engine/win32.ts`):`EnumDisplayMonitors` 列显示器,GDI `BitBlt` 按显示器矩形截图(带 `CAPTUREBLT`,透明与分层窗口也截得到)、
  `SetCursorPos` 定位指针(`SendInput` 的绝对坐标要折算到 0–65535,在显示器接缝处会差一个像素)、`SendInput` 发按键和滚轮、`EnumWindows`、
  `GetLastInputInfo`;子进程声明为 per-monitor DPI aware(v2),坐标是虚拟屏幕的物理像素,主显示器左上角为原点。
- macOS(`src/cua/engine/darwin.ts`):`CGGetActiveDisplayList` 列显示器,系统自带的 `screencapture -R` 按显示器矩形截图;鼠标键盘是 CoreGraphics 的 `CGEventPost`
  (坐标按每块显示器各自的缩放比从像素换成点,双击靠事件里的点击计数);窗口表来自 `CGWindowListCopyWindowInfo`;
  切到某个窗口所属的应用、弹确认框用 AppleScript。`pet_cua_key` 里的 `cmd` 是 Command 键。
  macOS 要在「系统设置 → 隐私与安全性」里给应用两项权限:「录屏与系统录音」(截图、读窗口标题)和「辅助功能」(鼠标键盘);
  第一次用时系统会问,没给之前工具回执写明去哪里打开。切换应用时 System Events 还会问一次能不能被控制。
- Linux(`src/cua/engine/linux.ts`,X11 或 Wayland 下的 XWayland):XRandR 的 `XRRGetMonitors` 列显示器(没有 libXrandr 时整块 X 屏当一块),根窗口的 `XGetImage` 按显示器矩形截图(无根的 XWayland 给不出画面时,
  改用 `grim`、`spectacle`、`scrot` 或 ImageMagick 的 `import`);鼠标键盘是 XTest,Wayland 会话里移动指针改用 `XWarpPointer`,随后补一次零距离的 XTest 移动(XTest 的移动在小数缩放下会按缩放比偏出去,
  也移不到原生 Wayland 窗口上;鼠标键、滚轮和键盘仍是 XTest,原生 Wayland 窗口和合成器自己的面板、菜单收不到鼠标键);窗口表和前台窗口来自窗口管理器的 EWMH 属性;
  打字和切窗口用 `xdotool`,确认框用 `zenity`。XWayland 下只看得到 X11 程序的窗口。

只支持 Windows、macOS 和 Linux(X11);多显示器在 macOS 和 Linux 上还没有真机验证过;在别的系统上、或 Linux 上没有 `DISPLAY` 时,开着也没有这些工具,灯显示原因。

### 端到端测试

`corepack pnpm test:cua-e2e` 会在这台电脑上真的移动鼠标、打字(只在 Windows 上跑)。测试打开一个置顶的 WinForms 窗口
(`tests/cua/e2e/target-form.ps1`),它把控件的屏幕坐标和收到的输入打印出来:

- `desktop.test.ts`:截图里洋红色块出现在窗口自报的位置;点进输入框打「hello 桌宠 123」再点按钮提交;组合键;
  滚动列表;列窗口与切前台;外部移动鼠标时先让位;`control` 关闭时拒绝;越界坐标拒绝。
- `paste.test.ts`:`pasteText` 把六行带中文标点的文字送进多行输入框,内容与原文逐字一致,剪贴板里事先放的文字还原;开始时剪贴板被另一个窗口占着(`clipboard-holder.cjs`),放开后照样粘贴完;送进单行输入框时每个 `\n` 触发一次提交(回车是按出来的),框里没有换行。CI 的 Windows 任务只跑这一个文件。
- `core.test.ts`:经过 Cortico Core 的完整一轮(桌宠 World 不开窗口)。一个事件唤醒 bot,脚本扮演的模型先截图,确认工具结果里带着
  `image/jpeg` 附件,再点击、打字、提交;窗口收到的文本与模型发出的一致。除了模型,其余都是真组件。

## 陪伴(`src/companion/`)

桌宠在 bot 之外替使用者做的事都在这个目录。它只经 `host.coreApi()` 给的地址调 Core 公开的 HTTP 接口,读写自述经 bot 自己的面板,所以 World 在 Core 进程里、在自己的进程里、Core 重启前后都一样:Core 没有应答时晚些再问,或这一次不做。

| 文件 | 做什么 | 没有内嵌应用时 |
|---|---|---|
| `notice.ts` | 见下面「通知与闹钟」 | 有,没有更新可说 |
| `failure.ts` | 主对话的模型请求接连失败 5 次后，在气泡里说一次原因 | 有;能打开设置窗口时才带去那里的按钮 |
| `telemetry.ts` | 匿名使用统计 | 默认关 |
| `guide.ts` | 首次启动的引导;没有 Key 时来问 | 有,跳过的几步见「只装这个包」 |
| `updates.ts` | 应用更新的每一步 | 没有 |
| `theme.ts` | 设置窗口的配色跟随桌宠的样子(`/api/theme`) | 没有 |

引导里「选 Coo 是谁」那一页的内容由 bot 提供:它的 Persona 页有 `self-description` 面板、现在的自述是面板列出的一份时才有这一页。形象不在本包里的那几份不列出。

### 通知与闹钟

- 应用更新后,把跳过的各版更新说明和开发者的信交给 bot(`desktop-pet.updated`)。引导结束后,把引导里的对话交给 bot(`desktop-pet.guide`)。
- 使用者改了配置段里的设置,停下 2 秒后告诉 bot 改了什么;设置改了工具表时先让 Core 重建前缀再说。bot 自己用 `pet_set` 改的不说。
- bot 用 `alarm_set` 等工具给自己定唤醒,到点投递 `desktop-pet.alarm`。闹钟在控制台的 `alarms` 面板里列出、可删除。

状态文件(`notice.json`、`alarms.json`、`guide.json`、`telemetry.json`)放在数据目录的 `desktop-pet/` 下,内嵌应用可以另外指定。

## 给内嵌应用

`desktopPetDefinition({ app, packRoots, onCreate, onDesktopChange, onClickThroughChange })` 生成定义;包的默认导出不带这些。

- `app`(`PetApp`,`src/companion/app.ts`):应用的版本、更新说明目录、状态文件放在哪、界面语言,以及打开设置窗口、退出、更新这些由应用做的事。借出后设置窗口用应用的,「退出」退出整个应用;没借出时 World 自己开设置窗口(`src/settings-host.ts`),「退出」关掉桌宠窗口,在桌宠面板里可以再打开。
- `packRoots` 是更多形象包目录。`onCreate` 拿到 World 实例;本体在自己的进程里时会造不止一个,最后造的那个在运行。
- 环境变量 `CORTICO_DESKTOP_PET_HOST` 指定用应用自己的程序开窗口。应用可以在 World 启动之前先调 `startWindowEarly()`,把窗口的进程起好,World 启动后直接用它。
- World 在自己的进程里时(清单的 `cortico.link`),连接断开和恢复由应用调 `world.coreConnection(连着没有)` 告诉它:断开时收掉进行中的状态,恢复后接着做上面那些事。

World 实例的 `confirm(问题, [同意, 不同意])` 弹一个两选项气泡(或 `[同意, 以后都同意, 不同意]` 三选项,中间那项答 `always`),
结果是 `yes` / `no` / `dismissed` / `timeout` / `unavailable`(没有桌宠页),不会作为事件送给 bot。
确认排在还没放完的台词后面,这些台词改成六倍速打字、不出声、每拍停 1 秒;气泡露面时响一声提醒(`sounds.alert`,只响一次),页面回报 `confirm-shown`,从这时起 60 秒没人答就是 `timeout`,
一直没露面时从发出起 3 分钟算 `timeout`;超时时 World 发 `ask-close`,页面把这条确认从队列或气泡上收掉。确认气泡停在露面的位置,Coo 走开时不跟着走,确认期间不弹悬停按钮。

引导这样的一问一答用 `dialog(步骤)`:Coo 在气泡里说一句,下面接一个输入组件,
回答同样只交给调用方。组件有按钮行(可带一个反复演示按法的按键帽)、可试选的卡片(可带图标或一张 `data:image/…` 图,比如服务的标志,名字下可带一行小字 `note`;选中时 Coo 当场演示对应动作:站着、溜达、跑来跑去)、
文本框(可以是密钥框,带一个外链和一个「以后再说」)、进度条(调用方用 `update({ progress })` 推进,`close()` 收起)。
`step` 在气泡顶上画步骤点,`closable` 画一个关闭钮,`back` 在步骤点前画一个以它为文字的按钮，点了结果是 `{ back: true }`;页面不在时结果是 `{ unavailable: true }`,页面回来后调用方重发即可。
控制台的 `pet.guide` 面板方法重放引导,不能打开设置窗口时报错。
`/api/config` 写不了列表和对象,所以「习惯」页的两个自定义弹窗经 `pet` 面板方法保存:`setWakeKinds(种类数组)` 把 `touch.wakeOn` 设成 `custom` 并写 `touch.wakeKinds`,
`setSelfAdjustCustom({ 项: true/false })` 把 `selfAdjust` 设成 `custom` 并写 `selfAdjustCustom`;`pet.state` 的 `wake`、`selfAdjust` 给出当前值(旧的布尔值已按新含义读出)。

### 对话页

控制台页 `world:desktop-pet` 的 `chat` 推送连接(`src/chat.ts`,没有对应的面板)给应用做对话页:

- 页面发 `send` 的文字和图片作为 `desktop-pet.message` 投递;送达前在页面上排队,`now` 让它以 interrupt 立即送达,`withdraw` 撤回(需要宿主提供 `promotePending` / `withdrawPending`);World 的 `onEventsSettled` 告诉页面何时送达。
- `pet_say` 的每一拍、`pet_ask` 的问题、两句话之间调用过的工具名记为 `desktop-pet.self` 事件,只落库不投递;`hello` 时 World 从事件库还原历史,排过队的消息放在送达的位置。`pet_say` 的图片按句柄读出字节后重新附在这条事件上,存成 `log:` 附件。页面经控制台的 `/api/blob` 取消息里的图片。
- 关了 `asr.recording.transcript` 先投递的录音，识别出文字后记一条 `transcript` 记录(录音事件的游标和文字),向页面推 `transcript { cursor, text }`,页面把那条录音换成文字显示。
- 页面发出的消息交给 bot 后,World 给桌宠页发 `said`(`via: 'chat'`、文字、图片数、事件游标),桌宠把它留在 Coo 旁边;撤回时发 `said-withdrawn`,桌宠关掉那条。
- `pet_ask` 在页面上也能回答,回答后桌宠上的气泡关掉。页面还收到 Core 的运行阶段(`phase`)与暂停状态。
- 能打开设置窗口时,打字气泡多一个展开钮,带着草稿打开对话页;环境提示词的 `{{pet.chat}}` 也只在这时说明对话页。
- 能打开设置窗口时,悬停按钮多一个可选的「我的 World」,点一下打开那里的 World 列表;不能时设置里选了它也不显示。

### 模型文本的语言

给人看的文字(桌宠页、装扮页、菜单、语音提示、报错、控制台的配置项、面板与对话页)每种语言一个文件:World 与控制台面板在 `src/i18n/<语言>.ts`,页面在 `web/i18n/<语言>.js`。`zh`、`en` 是全的;其余语言只写译好的键(`src/i18n` 按顶层键,一组键要整组给),缺的键繁体读简体,其余读英文。气泡与页面按部署的语言(`host.language()`),页面从 snapshot 里拿到并随时切换;控制台按请求的语言。称呼与 `pet_ask` 选项按字形计数,中日韩 20 / 40 字,其他语言加倍,上限写在工具说明里。

bot 从这个 World 读到的文字(事件、回执、环境提示词和词表)有中文、英文两版(`src/model-text.ts`),每次用到时按部署的语言选:中文(简体、繁体)读中文版,其余读英文版(`src/language.ts`);用户打的字、说的话和回答原样放进去。工具说明只有英文一版。
`replyLanguage` 返回要 bot 对使用者说的语言的名字(按模型文本的语言写,比如 `Japanese`、`繁体中文`),渲染成环境提示词里的 `{{pet.reply}}` 一句;返回 null 时这句为空。语言变了,环境提示词在下一次前缀重建时换。
形象包 `about` 和 `vocab` 的 `about` 没有 `en` 时,英文版用中文的;英文词表只列 id 和 `names.en`,名字没有 `en` 的维度、选项和预设在英文版里用 id。

形象的身体可以实现 `stopWalk(id)`:interrupt 停下 `pet_move_to` 时页面经 `figure-frame` 调它,走路和包自己的目标都是;没实现时这一趟照常走完。

## 安装

```bash
corepack pnpm install
corepack pnpm build        # 面板产物 dist/,不进版本库
```

在 Cortico WebUI「扩展」页安装(填本目录的绝对路径)。这样装的没有设置窗口的页面:它由仓库根目录的 `pnpm run pack:extensions` 构建进 `dist/console`,并打成 npm 包文件。清单写了 `"link": "1.0"`,World 跑在自己的进程里,装好就能在「World 总览」启用,不用重启 Core。需要 Cortico 0.3.0。

## 开发

```bash
corepack pnpm test
corepack pnpm typecheck
npx tsx scripts/check-voice.ts <模型根> <语音.wav> [应用语言]   # 连真模型手动检查(fr 等走 Whisper),模型不在就先下载
```

`tsconfig.json` 与 `vitest.config.ts` 把 `cortico/*` 指到主仓库的 `vendor/cortico/src/`;
装进 Cortico 运行时由框架的模块钩子解析。网页部分不依赖 World:`web/kit/` 是现成的身体(动作模拟、表情、粒子,
和画大肥鱼用的 rig),`web/coo/` 是 Coo 的造型、配件与形象包入口,`web/sound.js` 是合成音效与包自带音频的播放,
`web/body-host.js` 是桌宠页、装扮页这一侧的身体代理。
