# 开发文档（scripts/stage.ts、app/main.cjs、app/child-host.cjs、app/updater.cjs、core/boot.ts、core/pet.ts、installer/setup.nsi）

Coopanion 是用 [Cortico](https://github.com/Pal-AI-Lab/Cortico) 组装的 Electron 桌面应用:Cortico Core + Cormini Persona +
[桌宠 World](../packages/cortico-world-coopanion)(含电脑操作),
模型经 Coo Pet Provider(`packages/cortico-provider-coo`)接 DeepSeek、通义千问、Kimi 等几家服务,默认 DeepSeek。每家一个端点,名字就是它在 `src/vendors.ts` 里的 id。

## 从源码构建

需要 Git、Node.js 22 和 pnpm(`corepack enable`),在 Windows 或 macOS 上都能开发。

```bash
git clone --recursive https://github.com/Pal-AI-Lab/Coopanion.git
cd Coopanion
pnpm install
pnpm run dev                # 准备 build/cortico 并启动应用,数据写在 build/data
```

已经 clone 过但没带 `--recursive` 的话,先补上 Cortico 子模块:

```bash
git submodule update --init --recursive
```

| 命令 | 作用 |
|---|---|
| `pnpm run dev` | 生成 `build/cortico` 与 `build/console` 并启动应用 |
| `pnpm run start` | 直接启动应用(不重新生成) |
| `pnpm run build:cortico` | 只生成 `build/cortico` 与设置窗口 `build/console`(改了 `console/` 后重跑，再重新打开设置窗口) |
| `pnpm run pack:extensions` | 把桌宠包(连同设置窗口的页面)和它依赖的 `cortico-provider-coo` 打成可以发到 npm 的包文件,在 `build/extensions`;不发布 |
| `pnpm run test` | 主仓库单元测试 |
| `pnpm run test:worlds` | 桌宠 World(含电脑操作)的单元测试（使用本仓库锁定的 Cortico） |
| `pnpm run typecheck:worlds` | 桌宠 World(含电脑操作)的类型检查 |
| `pnpm run typecheck` | 检查 Core 与 Electron 部分的类型 |
| `pnpm run typecheck:web` | 检查设置窗口(`console/`)的类型 |
| `pnpm run build:installer` | Windows 上打出 `dist/Coopanion-Setup-<版本>.exe`,设 `COOPANION_CHANNEL=portable` 时打出便携版 `dist/Coopanion-<版本>-win-<架构>-portable.zip`(`PACK_ARCH=arm64` 在 x64 机器上打 Arm 版,安装包名为 `Coopanion-Setup-<版本>-arm64.exe`);Mac 上打出 `dist/Coopanion-<版本>-mac-<架构>.dmg` 和 `.zip`(`PACK_ARCH=x64` 在 Apple 芯片上打 Intel 版) |
| `pnpm run build:icons` | 用桌宠的造型重画应用图标和默认头像 |

想用一份干净的数据测试(比如看首次启动、引导、没填 Key 时的提醒),把 `CORTICO_COMPANION_DATA` 指向一个空目录再启动:

```powershell
$env:CORTICO_COMPANION_DATA = "$env:TEMP\coo-test"; pnpm run start
```

引导跑过(走完或点了 ×)之后,部署目录里会写一个 `guide.json`(`<数据目录>/home/companion/guide.json`),删掉它、并且没有 Key 时,下次启动引导会重新出现。已经有 Key 的旧安装升级上来直接算看过。引导本身在桌宠包的 `src/companion/guide.ts`,一步一步画在 Coo 的气泡里。

## 进程

```
Electron 主进程 ─┬─ Core            core/boot.ts        → Cortico 的 src/launcher.ts
                └─ 桌宠            core/boot.ts --pet  → core/pet.ts ── 桌宠窗口(Electron,--pet-host)
```

主进程(`app/child-host.cjs`)看管 Core 和桌宠两个 Node 进程，各自意外退出后 3 秒重启,5 分钟内超过 5 次就停下并提示;托盘的「重新启动」重启两个。桌宠经 Cortico Link(`ws://127.0.0.1:<端口>/link/v1`)连到 Core:Core 重启时桌宠和它的窗口留在原处，端口由主进程告诉它，连上之后把断开时收到的话补送过去。退出时先停桌宠、再停 Core,桌宠的位置才存得进配置。日志分别是数据目录 `logs\` 下的 `core.log` 和 `pet.log`;桌宠连着时，它的日志行在 `core.log` 里。

## 目录结构

| 目录 | 内容 |
|---|---|
| `vendor/cortico` | Cortico 本体(子模块) |
| `packages/cortico-world-coopanion` | 桌宠 World,电脑操作在其中的 `src/cua/`,引导、更新与失败提示、给 Coo 的通知、匿名使用统计(字段见 [TELEMETRY.md](TELEMETRY.md))在 `src/companion/`;源码由本仓库直接管理 |
| `packages/cortico-provider-coo` | Coo Pet Provider:DeepSeek、千问、Kimi 等几家模型服务的 provider,DeepSeek 排第一 |
| `packages/cortico-bot-coo` | Coo 的 bot 包:Persona(Cormini 的子类)、默认配置与轮数上限的设置、随包带的六份自述和头像，自述跟随应用语言,说明见它的 README |
| `core/` | 两个 Node 进程共用的入口 `boot.ts`。不带参数时是 Core:先跑 `prepare.ts`(首次运行的文件与旧版本数据的迁移 `seed.ts`、内置扩展包、ChatGPT 账号的位置),没填 Key 时先暂停事件投递，再交给 Cortico 自己的启动器;没装好的内置扩展包用应用自带的那一份(`--extension=`)。带 `--pet` 时是桌宠(`pet.ts`):给桌宠 World 借出应用做得到的事(`PetApp`:打开设置窗口、退出、更新、版本与更新说明目录),把它连到 Core。带 `--hub` 时是 Cortico 的 Hub,用在连别的机器上的 Core 时。带 `--prepare` 时做完准备就退出，内置扩展包没装好时退出码为 1 |
| `console/` | 设置窗口：Coopanion 自己的前端，只经 Core 的 WebUI HTTP API 读写状态。`base/` 是请求、语言、流、路由、主题、UI 原语与面板宿主;`rail/` 是左栏;「开始」「习惯」(其他设备、电脑操作是其中两节)「装扮」「语音输入」「用量与成本」「对话」各页在 `features/`,「系统提示词」(完整的系统提示词与「清空对话并重开」)两种模式共用 `advanced/` 里的那一页;普通/高级两种模式见 `features/mode.ts`;高级模式的页面(模型供应商、扩展、控制台、Core、World 总览)与按 manifest 挂 World、Persona、Memory 页的页面宿主是从 Cortico WebUI 复制来的，在 `advanced/`,归 Coopanion 维护;标题栏的版本与更新提示在 `features/release.ts`(版本号与渠道由 `scripts/console-page.ts` 构建时写入) |
| `app/` | Electron 主进程:托盘(Mac 上是菜单栏图标)、设置窗口(启动时不打开;窗口本身在桌宠包的 `host/settings-window.cjs`:用自己的 session,在 Core WebUI 的源下以 `/coopanion/` 应答 `build/console` 的文件;只把来自 Core 自己的源的请求转给 Core,桌宠服务器只接来自 Core 或它自己的源的请求和无 referrer 的帧文件读取(`/figure-frame`、`/web/`、`/packs/`,以 Origin `null` 转发),其余一律 403;发往本机和 Core 以外的请求只放行新版本查询与扩展市场的图片(官方索引里的包图标与截图、GitHub 头像),子 frame 只能留在本机;离开 Core WebUI 的链接交给系统浏览器;信任模型见它的文件头)、Core 与桌宠两个子进程的看管(`child-host.cjs`、`core-host.cjs`、`pet-host.cjs`)、带 `--core=` 启动时代替 Core 的 Hub 进程(`hub-host.cjs`)、桌宠窗口模式、自动更新(`updater.cjs`)、Steam 版读创意工坊(`steam.cjs`);`app/shims/` 是扩展安装用的 corepack 与 node 替身 |
| `scripts/stage.ts` | 从 `vendor/cortico` 生成应用使用的 `build/cortico`(去掉内建的平台 World 与 llamacpp,`src/web/client` 原样),构建 Cortico WebUI、桌宠面板与设置窗口 `build/console`,打出内置扩展包的包文件 `build/builtin-packages` |
| `scripts/console-page.ts` | 把 `console/` 构建成设置窗口的页面,`stage.ts` 和 `pack-extensions.ts` 共用;版本号和渠道在这时写入:应用的 `github`、`steam`,桌宠包的 `market`(版本是桌宠包的，不查 GitHub 上的新版本) |
| `scripts/pack.ts` | 组装扁平的 `build/app` 并以它为项目目录调用 electron-builder,应用带的 node_modules 是 `build/app` 里 npm 装的那份;打完检查应用里有目标平台和架构的 esbuild、koffi、sherpa-onnx 原生包，缺了就失败;把 Core 和桌宠要加载的模块编译好合成 `build/core-modules.json`(`scripts/core-modules.ts`),启动时由 `core/modules.mjs` 按原来的文件地址提供，所以改安装目录里的这些 `.ts` 不会生效，从源码运行没有这个文件，照旧由 tsx 逐个转译;Mac 包是临时签名(ad hoc)的 dmg 与 zip |
| `scripts/make-icons.cjs` | 用 Electron 把 Coo 的造型(`web/coo/coo.js`)画成 `app/icons` 与 `packages/cortico-bot-coo/seed/avatar.png` |
| `installer/setup.nsi` | Windows 完整安装与静默更新共用 `installer/update.nsh`。程序文件暂存在安装盘，按打包时生成的 SHA-256 清单校验。再次运行安装包时恢复未提交的文件替换，或补完已提交的安装登记。卸载按程序文件清单清理并保留 `data`。 |
| `installer/install.ps1` | 一行命令安装用的脚本:下载最新 Release 的安装包并运行 |
| `telemetry-server/` | 匿名使用统计的服务端(Node 内置的 SQLite,`server.mjs` 与 `stats.mjs` 两个文件),部署在 `survey.palailab.org`,说明见 [telemetry-server/README.md](../telemetry-server/README.md) |
| `promo/` | 宣传片与仓库 banner,网页渲染,说明见 [promo/README.md](../promo/README.md) |

## 应用界面与 World 的边界

Cortico 是内核,Coopanion 是用它做的一个产品。使用者看到的界面按下面分工:

- **Coopanion 只渲染自己绑定的 World**:桌宠 World(含电脑操作、应用通知和闹钟)和控制台 World。应用壳和这些 World 之间的接口(比如桌宠 World 的 `PetBotControls`)归 Coopanion 所有，随产品需要修改，不属于 Cortico 的契约。
- **应用壳不为其他 World 提供界面入口。** 桌宠菜单和设置窗口的普通模式里，不放扩展提供的按钮、页面或菜单项。高级模式的扩展页、World 总览等页面复制自 Cortico WebUI,是给开发者用的，扩展 World 用 `webUi()` 声明的面板和链接显示在那里。
- **扩展 World 想让使用者看到内容，走下面两条路之一:**
  - **经过 Bot。** World 给 Bot 提供读写内容的工具，把使用者需要知道的事投递成事件,Coo 再用桌宠的气泡、选项和对话页告诉使用者。怎么呈现由桌宠 World 决定;呈现能力不够时扩充桌宠 World,不对扩展开放。适合偶尔看一眼的内容。
  - **托管自己的环境。** 使用者要直接、频繁操作的界面，做成扩展自己的小应用：由 World 启动时拉起、停止时关闭,World 在应用和 Bot 之间转递事件和工具。这类扩展需要和使用者在同一台电脑上，发布时用 `os` 字段和 `local` 等标签写明。不要借用 Coopanion 的运行时(`CORTICO_NODE_EXE` 指向的 Electron)开窗口：它只供扩展安装使用，随时可能改。
    要在后台渲染(给形象包画封面、量包围盒)也一样：扩展自带渲染环境，Coopanion 不提供渲染接口;环境不在时把这一步当可选，跳过并提示。

## 内置扩展包（`core/builtin-list.ts`、`core/builtin-packages.ts`、`scripts/builtin-payload.ts`）

`core/builtin-list.ts` 列出随应用预装的扩展包，Core 和设置窗口都读它：Coo Pet Provider(`cortico-provider-coo`)和 Coo 的 bot 包(`cortico-bot-coo`)。部署的 `deployment.json` 写的就是这个 bot 包，所以应用用 Cortico 自己的启动器(`src/launcher.ts`)启动它。

- **构建**:`scripts/stage.ts` 把名单上的包(`pnpm pack`)和它们依赖的每个包打成 npm 包文件，连同 `index.json` 写进 `build/builtin-packages`,`scripts/pack.ts` 把这个目录带进应用。这些包的版本还没发到 npm 时(试用的 beta),设 `COOPANION_BUILTIN_PACKAGES=embedded` 构建:不带这个目录，应用直接用自带的那一份;否则使用者装别的扩展时,pnpm 会去 npm 找不存在的版本而失败。
- **启动**:`core/prepare.ts` 在装配 Core 之前检查扩展目录。`extensions/package.json` 里这个包写的是应用所带的版本号，并且装着的文件和应用带的一致，就不做别的;检查只读这个包自己的文件。不一致(首次启动、应用升级后带了别的版本、包被删掉或换掉)就用应用自带的 pnpm 安装:
  - 扩展目录里没有装别的扩展时,Core 在 127.0.0.1 上临时起一个只含这些包文件的 npm 源，让 pnpm 从它安装，不访问别的主机。
  - 装了别的扩展时,pnpm 从扩展目录配置的 npm 源安装同一个版本。pnpm 每次 `add` 都重新解析已列出的每个依赖，元数据按源缓存，临时源答不出别的扩展。
- **加载**:装好的包由 Cortico 的扩展加载器加载。安装失败，或者装到的文件和应用带的不一致时,`core/boot.ts` 用 `--extension=` 让启动器改用应用 `node_modules` 里的那一份。安装失败的下次启动再试;装到的文件不一致的，到应用带的包或装着的文件变了才再试(记在扩展目录的 `builtin-packages.json`)。
- **设置窗口**:名单上的包显示为已安装的内置扩展，没有删除、更新和安装其他版本的入口，检查更新的结果里也不列它。

pnpm 11 在使用者之后每次安装扩展时，都会向 npm 源重新解析 `extensions/package.json` 里的每个依赖，内置扩展包也在内。所以应用带的版本必须已经发布到 npm,并且内容相同:没发布时，使用者安装任何扩展都会失败(`ERR_PNPM_NO_MATCHING_VERSION`);内容不同时,pnpm 会换成 npm 上的那一份，下次启动 Core 发现文件不一致，改用应用里的那一份。

## 动画与动态效果（`packages/cortico-world-coopanion/web/motion-level.js`、`console/base/motion.ts`）

设置窗口和桌宠页的界面动画分高、中、低三档，用户在「习惯 → 显示 → 动态效果」里选，存在桌宠 World 的 `window.motion`(默认 `system`,跟随系统的减少动态效果)。档位写在页面根元素的 `data-motion` 上，样式表按它写规则，脚本问 `motionLevel(win)`;不要再直接读 `prefers-reduced-motion`。

| 档 | 留下 | 去掉 |
|---|---|---|
| 高 | 全部 | — |
| 中 | 颜色、透明度、展开收起、面板出现、拖动让位 | 回弹和过冲、装饰性的小动作；列表换位改为淡入淡出 |
| 低 | 颜色和透明度；表示「正在进行」的指示(转圈、进度条、思考点、等待图标、长按圆环) | 其余全部，连同过渡和动画的延迟 |

新加或修改动画时：

- **时长**用 `--motion-fast`(150ms,颜色、透明度、悬停)、`--motion-base`(200ms,展开、出现)、`--motion-slow`(280ms,滑块、大的布局变化);两套变量分别定义在 `console/styles.css` 和 `pet.css` 的根元素上。脚本要等一段动画放完时，把这段时长写成样式表变量，脚本用 `cssMs(el, '--名字', 后备值)` 读(`motion-frames.js`),不要在两边各写一遍数字。
- **缓动**用变量：设置窗口 `--motion-out`(平稳减速)、`--motion-slide`(滑块、下划线)、`--motion-enter`、`--motion-pop`(回弹);桌宠 `--motion-pop`、`--motion-pop-soft`、`--motion-return`。会过冲的曲线一律用 `--motion-pop`/`--motion-pop-soft`:中档在根元素上把它们换成平稳曲线，不用逐条写覆盖。脚本动画要和 CSS 一样缓动时用 `cssEasing(win, '--motion-pop', 后备值)` 读。
- **关键帧**先找现成的：`spin`、`rise-in`(`--rise` 定起点位移，桌宠还有 `--rise-scale`)、`bump`(`--bump` 定倍数)、`rail-icon-in`。只差参数的动作用这些参数，不另起一个名字。
- **中档要去掉的**(装饰性的循环、悬停小动作、弹跳)加进 `styles.css`/`pet.css` 末尾的 `:where(:root:not([data-motion="high"]))` 规则里。
- **低档**由全局规则把时长和延迟清零；要在低档继续动的指示，加进同一处的 `:where(:root[data-motion="low"])` 例外，写明 `animation-duration`、`animation-iteration-count`,有依次延迟的连延迟一起写，都带 `!important`。
- **脚本动画**用现成的函数，档位由它们处理：
  - 展开收起：`fold()`(设置窗口)、`growFrom()`(桌宠);
  - 位置变化：`slideFrom()`(中档可选继续滑、直接到位或淡入)、`measureReflow()`;
  - 出现与离开：`showHide()`(`packages/cortico-world-coopanion/web/show-hide.js`);
  - 拖动排序：`dragItems()`(`packages/cortico-world-coopanion/web/drag.js`,设置窗口经 `console/base/drag.ts`);
  - 逐帧补间：`tween()`、`progress()`、`approachShare()`、`typeOut()`(`motion-frames.js`),按经过的时间算，不按帧数。

  其余直接写的 `Element.animate`、平滑滚动和逐帧代码，先问 `motionLevel(win)`:低档跳过，中档去掉过冲。
- `shared/ui/` 也给 Core 自带的页面用，那些页面没有 `data-motion`:那里的规则同时写按档位的和按系统的两份(见 `shared/ui/modal.css`)。

不归档位管的：Coo 的身体和形象包(在沙盒 frame 里，由 `roam` 管)、气泡逐字出现的快慢(`window.bubbleSpeed`)、帧率。高级模式里扩展的面板以 ESM 模块加载进设置窗口同一个页面：低档的全局规则也作用于它们，中档要去掉什么由面板自己按根元素的 `data-motion` 决定。

验证：用 `pnpm run console:test` 打开真实的设置窗口，在「习惯」页切换三档(或 `POST /api/config` 写 `worlds.desktop-pet.window.motion`),设置窗口和桌宠页、装扮页各看一遍。

## 发布

1. 改 `package.json` 里的 `version`;
2. 写 `docs/releases/v<版本>.md`。它既是 GitHub Release 的正文，也随安装包分发：用户更新后 Coo 会读到上次运行的版本之后每个版本的说明(「## 下载」及以下不给 Coo),再用自己的话讲给用户;
   可以另写英文版 `docs/releases/v<版本>.en.md`,只随安装包分发,模型文本是英文时 Coo 读它(没有就读中文版),它的下载列表以 `## Download` 开头;
   要给用户写更长的话，写成开发者的信 `docs/releases/v<版本>.letter.md`(英文版 `.letter.en.md`):不进 GitHub Release,随安装包分发，跟更新说明一起整封交给 Coo,附 GitHub 上该版本标签下的原文链接，由 Coo 决定转不转达、怎么转达;跨了几个版本更新时只给其中最新的一封;
3. 内置扩展包(见上文「内置扩展包」)自上次发布到 npm 后改过的，升它的版本号，在要打标签的提交上跑 `pnpm run build:cortico`,再发布构建出的那个包文件：`npm publish build/builtin-packages/<包名>-<版本>.tgz`。在包目录里直接 `npm publish` 打出的包，`package.json` 和 `LICENSE` 与应用带的不同。发布后跑 `pnpm run check:builtin-packages` 核对;发布工作流在每个构建里也核对一遍，npm 上没有这个版本或文件不同时构建失败;
4. 提交后打 `v<版本>` 标签并推送。

GitHub Actions 会构建 Windows 的 x64 和 Arm 安装包(都在 x64 的 runner 上打)和两个 Mac 包(Apple 芯片、Intel,都在 Apple 芯片的 runner 上打),附到对应的 Release 上,连同自动更新读的 `latest.yml`(Windows x64)、`latest-arm64.yml`(Windows Arm)和 `latest-linux.yml`(AppImage)。Windows 安装版和 AppImage 由 `app/updater.cjs`(electron-updater)检查、下载新版本，并在退出时安装。`worlds.desktop-pet.autoUpdate` 默认开启，可在「习惯 → 通用」关闭；桌宠进程通过 `companion:auto-update` 将初始值和修改后的值交给主进程，主进程收到初始值后才开始检查。关闭时取消下载、清除更新提示并阻止退出安装。Mac(临时签名装不了自动更新)、deb 和 Windows 便携版仍靠标题栏版本号右侧的提示手动下载。仓库配好 Steam 的变量和密钥后，同一个标签还会构建 Windows、Linux、macOS 三个系统的 Steam 版并上传到 Steam;配好 Apple 的密钥后，Mac 包(GitHub 版和 Steam 版)改用 Developer ID 证书签名并公证。两者都见 [STEAM.md](STEAM.md)。

带预发布号的版本(如 `0.3.0-beta.1`,标签 `v0.3.0-beta.1`)发成 GitHub 的 pre-release,步骤相同，内置扩展包发到 npm 时加 `--tag next`。正式版的更新器和标题栏的提示只看 `releases/latest`,GitHub 不把 pre-release 算进去，所以正式版用户收不到。预发布版的更新器会收到后面的预发布版(alpha 除外)和正式版：Windows 两种架构都读 `beta.yml`(发布工作流把 `latest.yml` 和 `latest-arm64.yml` 的文件合在里面，更新器按文件名里的架构挑),AppImage 读 `latest-linux.yml`。便携版不自动更新，正式版发布后标题栏会提示。Coo 不讲预发布版的更新说明，更新到正式版时从上一个正式版的下一版讲起。

AppImage 的文件名带版本号，安装更新会删掉旧文件、留下新文件名的文件。开机启动项(`~/.config/autostart/coopanion.desktop`)的 `Exec` 在安装时改指新文件;AppImage 启动时见它指的文件已不存在，也改指正在运行的这一个(`app/updater.cjs` 的 `relinkAutostart`)。

## 提交改动

- 提 PR 前先跑 `pnpm run test`、`pnpm run test:worlds`、`pnpm run typecheck`、`pnpm run typecheck:web` 和 `pnpm run typecheck:worlds`，CI 也会跑这些检查。
- 改到用户能看到的行为时,同步更新 [README](../README.md)。
- 写法、测试与提交格式的规则见 [AGENTS.md](../AGENTS.md)。
- 第一次提 PR 要签贡献者许可协议,见 [CONTRIBUTING.md](../CONTRIBUTING.md)。

## World 源码来源

两个 World 从子模块转为本仓库的 workspace 包时，保留了原目录和包名;许可随本仓库改为 AGPL-3.0-or-later,原仓库里的历史版本仍是 MIT。源码快照分别取自桌宠
[`7ce70c271add681cbcb19cfebb07c40ac03215e3`](https://github.com/Pal-AI-Lab/cortico-world-coopanion/commit/7ce70c271add681cbcb19cfebb07c40ac03215e3)
和 CUA [`ce44ed7fed92ec06b60df2609808110a73824fe5`](https://github.com/Pal-AI-Lab/cortico-world-cua/commit/ce44ed7fed92ec06b60df2609808110a73824fe5)。
各包原有 Git 历史仍可从对应仓库查看；此后修改直接提交到 Coopanion。电脑操作后来并进桌宠 World,在 `packages/cortico-world-coopanion/src/cua/`。包内独立 lockfile 和 workspace 配置已移除，
依赖统一由仓库根目录管理。`vendor/cortico` 仍是子模块。

## 代理、主题与字标

启动环境里有 HTTP_PROXY/HTTPS_PROXY 等变量时，Core 和桌宠用内置 Electron 的 Node 环境代理支持按这些变量走，不再查系统。没有时，主进程给两个进程设 `COOPANION_SYSTEM_PROXY=1`,它们(`core/system-proxy.ts`)按请求的目标主机经 IPC 问主进程，主进程用 `session.resolveProxy` 回答(PAC 照样生效),每个主机的答案缓存 10 秒;fetch 走按主机选代理的全局 dispatcher,node:http/https 的全局 agent 和子进程继承的代理变量跟随 npm registry 的答案，每 10 秒刷新。HTTP/HTTPS 代理照用,DIRECT、SOCKS 或查询失败时直连;某个主机的答案变了，那个进程的日志记一行。NO_PROXY 与 no_proxy 合并后补齐 localhost、127.0.0.1 和 IPv6 回环地址，避免本机控制台和桌宠通信被代理。变量必须存在于应用启动环境中；Finder 启动不自动读取 shell 配置。

装扮页通过 URL 初始值和父窗口消息跟随控制台主题，消息校验精确来源与父窗口；桌宠配色独立保存。控制台打开装扮页时带 `fit=1`，装扮页把自身高度以 `companion:height` 发回控制台，控制台只收这个 iframe 自己的窗口和来源发来的消息，把框设成同高。

执行 `node promo/banner.mjs companion assets` 同步生成 README 明暗 banner 与 `console/branding.ts`。复用现有字母几何，Coopanion 仅开头两个 o 着品牌绿色。生成后重新构建控制台。
