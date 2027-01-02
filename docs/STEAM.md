<!-- Owner: .github/workflows/release.yml (steam-build, steam-upload); scripts/pack.ts; core/steam/; app/steam.cjs; installer/mac-entitlements.plist -->
# Steam 版

Steam 版和 GitHub 版用同一份代码，构建时用 `COOPANION_CHANNEL=steam` 区分：

- 由 Steam 安装和更新：不带自动更新（`app/updater.cjs`），设置窗口标题栏不查 GitHub 新版本。
- 数据在 `%APPDATA%\Coopanion`（Windows）、`~/.config/Coopanion`（Linux）、`~/Library/Application Support/Coopanion`（macOS）。Steam 卸载时会删除整个安装目录，所以数据不放在安装目录里。
- 支持 Windows x64、Linux x64 和 macOS。macOS 版是一个通用应用，Apple 芯片和 Intel 都能运行。
- 不内置大肥鱼和哈基米，大肥鱼作为形象包发在创意工坊。
- 连接 Steam，读取已订阅的创意工坊物品，每个物品当作一个形象包；设置窗口的「装扮」页有「创意工坊」（`core/steam/`）。

## Steamworks 后台（一次性）

Coopanion 的 App ID 是 **5892220**。

1. **Depot**：每个系统一个，语言都选「所有语言」。CI 按 Depot ID 上传，ID 要和下表一致；三个 Depot 都建好后再设 `STEAM_APP_ID`，缺一个整次上传都会失败。

   | Depot ID | 操作系统 | 内容 |
   |---|---|---|
   | 5892221（App ID + 1，建应用时自带） | Windows | `Coopanion.exe` 所在的目录 |
   | 5892222（App ID + 2） | Linux + SteamOS | `coopanion` 所在的目录 |
   | 5892223（App ID + 3） | macOS | `Coopanion.app` |

2. **程序包**：在 Associated Packages & DLC 页，把三个 Depot 都加进商店程序包和 Developer Comp 程序包。没加进去的系统在 Steam 客户端里装不上任何文件。
3. **启动选项**：在 General Installation Settings 页，每个系统加一条。

   | 操作系统 | 可执行文件 |
   |---|---|
   | Windows | `Coopanion.exe` |
   | Linux + SteamOS | `coopanion` |
   | macOS | `Coopanion.app` |

   macOS 填应用包，不填包里的可执行文件：用应用包启动时，macOS 会按机器的芯片选择架构。
4. **分支**：新建 `staging` 分支并设密码，CI 上传的构建会自动设到这个分支上。
5. **创意工坊**：在「工作坊」设置里启用 ISteamUGC 文件传输，物品可见性按需要设。在 Steam 云设置里填每个用户的空间和文件数，预览图存在那里，不填时发布会失败。按 `packages/cortico-world-coopanion/src/workshop/tags.ts` 建标签，名字用那里的英文名；有物品用过的标签删不掉。
6. **构建账号**：新建一个只用于上传的 Steam 账号，在「用户与权限」里只给它上传构建所需的权限，并开启 Steam 令牌。
7. **支持的操作系统**：macOS 版在 `staging` 上装好并确认能运行后，在「支持的操作系统」里勾选 macOS，以及它下面 Intel 二进制和 Apple 芯片二进制两项。已公证那一项在仓库配好 Apple 的 Secret、上传过公证的构建之后再勾选。
8. **用户协议**：在商店页设置里填写 EULA。设置窗口顶栏菜单的「用户协议」打开 `https://store.steampowered.com/eula/5892220_eula_0`，发布后点开确认是这一份。
9. 改完在「发布」页发布这些设置，否则不生效。

## GitHub 仓库设置（一次性）

在仓库的 Settings → Secrets and variables → Actions 里：

| 类型 | 名字 | 值 |
|---|---|---|
| Variable | `STEAM_APP_ID` | `5892220` |
| Secret | `STEAM_USERNAME` | 构建账号的用户名 |
| Secret | `STEAM_CONFIG_VDF` | 构建账号登录后的 `config.vdf`，base64 编码 |

`config.vdf` 的生成方法：下载 [SteamCMD](https://developer.valvesoftware.com/wiki/SteamCMD)，运行 `steamcmd +login <构建账号> +quit`，输入密码和 Steam 令牌验证码。登录成功后，SteamCMD 目录下会生成 `config/config.vdf`。在 Git Bash 里运行 `base64 -w0 config/config.vdf`，把输出填进 Secret。令牌登录过期后 CI 会登录失败，重新生成一次即可。

`STEAM_APP_ID` 为空时不跑 Steam 那两个任务，GitHub 发布不受影响。

### macOS 签名与公证

Steam 要求 macOS 应用经过 Apple 公证，公证需要 Apple Developer Program 会员的 Developer ID Application 证书。下面五个 Secret 都填写后，macOS 的 Steam 版和 GitHub 版（dmg、zip）都用这张证书签名，开启强化运行时，并提交 Apple 公证；`MAC_CSC_LINK` 为空时照旧使用临时签名，不公证。

| Secret | 值 |
|---|---|
| `MAC_CSC_LINK` | Developer ID Application 证书连同私钥导出的 `.p12`，base64 编码 |
| `MAC_CSC_KEY_PASSWORD` | 导出 `.p12` 时设的密码，不能为空 |
| `APPLE_ID` | 开发者账号的 Apple 账户邮箱 |
| `APPLE_APP_SPECIFIC_PASSWORD` | 在 [account.apple.com](https://account.apple.com) 的「App 专用密码」里为公证生成的密码 |
| `APPLE_TEAM_ID` | 开发者账号的团队 ID（10 位），在 developer.apple.com 的 Membership details 里 |

`.p12` 的 base64 在 Git Bash 里用 `base64 -w0 证书.p12` 生成。

填了 `MAC_CSC_LINK` 而其余四个不全时，macOS 的构建会报错并指出缺少的名字。公证失败时 macOS 的构建失败，这次发版不发布；常见原因是 Apple 账户改过密码（App 专用密码随之作废，需要重新生成），或开发者账号有新协议待同意。

强化运行时下应用的权限在 `installer/mac-entitlements.plist`。Steam 版另加 `com.apple.security.cs.allow-dyld-environment-variables`，Steam 的叠加层靠它注入；两个版本都不带 `com.apple.security.app-sandbox`。

## 发版

打 tag `v<版本>` 后，`release.yml` 除了 GitHub 发布，还会：

1. `steam-build`：在 Windows、Linux 和 macOS 上各用 Steam 渠道构建一次，产物是 `dist/win-unpacked`、`dist/linux-unpacked` 和 `dist/mac-universal/Coopanion.app`；
2. `steam-upload`：用 [game-ci/steam-deploy](https://github.com/game-ci/steam-deploy) 把三份产物作为一个构建上传到各自的 depot，并设到 `staging` 分支。任何一个系统构建失败，都不上传。

在 Steam 客户端里，Coopanion 属性 →「测试版」输入 `staging` 的密码，就能装上这个构建检查。确认没问题后，在 Steamworks 的 SteamPipe →「版本」里把这个构建设到 `default` 分支，所有用户就会收到更新。

本地构建，产物是当前系统的那一份：

```bash
COOPANION_CHANNEL=steam STEAM_APP_ID=5892220 pnpm run build:installer
```

## 创意工坊里的形象包

物品根目录就是一个形象包的目录，`figure.json` 必须在根目录下。Steam 把每个已订阅物品放在应用所在 Steam 库的 `steamapps/workshop/content/5892220/<物品 ID>/`，主进程把这个目录和 App ID 交给桌宠进程。物品目录名是物品 ID，这里的包在应用里的 id 是 `ws-<物品 ID>`，不看 `figure.json` 的 `id`。只是看过详情、没有订阅的物品，文件也在这个目录里，但不进形象库。

### 与 Steam 的连接

连接在桌宠进程（`core/pet.ts`）里，只有一个，Core 重启时不断开，分三层：

- `core/steam/api.ts`：用 koffi 直接调用 Valve 的 Steam 库，只包装创意工坊用到的函数和结构；
- `core/steam/connection.ts`：连接、断开后重连、收取 Steam 的回答。Steam 没开时每 15 秒看一次，所以开机自启早于 Steam 也能连上；
- `core/steam/workshop.ts`：实现 `packages/cortico-world-coopanion/src/workshop/source.ts` 的 `FigureWorkshop`。

连上、断开和连不上的原因写在 `pet.log` 里，以 `[steam]` 开头。Steam 的库连接时会打印账号的 Steam ID，写进日志之前会去掉（`app/log-scrub.cjs`）。没有连上时，已经下载的物品照常加载；上次连上时订阅了哪些记在数据目录的 `steam.json`，没订阅的不加载。

应用里不登录 Steam 账号，用的是这台电脑上 Steam 客户端登录的那个。没有连上时，「创意工坊」只显示缺什么和对应的按钮：没装 Steam、Steam 没有运行、Steam 不让连接（没登录，或者库里没有 Coopanion，Steam 不区分这两种）、还没有连接。连上后页签栏右边显示头像和名字，放不下时挪到页面标题的最右边。Steam 版总是自动连接，不能断开；其他版本要用户点一次「连接 Steam」，选择也记在 `steam.json`，断开后直到再点连接都不找 Steam。

**其他版本现在还没有创意工坊**：`app/main.cjs` 只给 Steam 版设 `COOPANION_WORKSHOP_MODULE`。要接入，还要在安装包里带上 Steam 库、找到创意工坊的下载目录（现在按应用装在 Steam 库里推算），并先确认 Valve 允许这样分发。

Steam 库取自 npm 包 steamworks.js 0.4.0 附带的文件（SDK 1.60），打包时只留当前系统的那一个，不用这个包的代码。换新版 SDK 的库时，按它附带的 `steam_api.json` 核对 `api.ts` 的 `ACCESSORS`、`FUNCTIONS` 和 `STRUCTS`：接口版本号会变，函数的参数也可能变（1.65 的 `GetNumSubscribedItems` 多了一个参数）。

`tests/steam-workshop.test.ts` 用假的 Steam 库测这三层。在 Windows 上用 Spacewar（App ID 480）连真实的 Steam 核对过连接和只读的查询：各种排序、翻页、搜索、标签、按 ID 读取，以及作者名、截图和大小；同时发 12 个查询没有被限制。用 Coopanion 自己的 App ID 在 Windows 上核对过：头像和名字、列表、搜索、标签筛选，订阅、下载、换上和取消订阅，发布、更新、换封面和失败重试，订阅的作品自动更新，以及断开后 Steam 不再显示在玩。还要核对：

1. Linux 和 macOS 上能否连接；
2. 看没订阅的物品时能否下载；
3. 发布大的形象包，以及还没接受协议的账号在发布表单里看到的提示；发布截图、更新时调整截图的顺序，以及不下载就读到技术信息；
4. 先开 Coopanion 再开 Steam、中途退出 Steam 再打开；
5. 没登录和库里没有 Coopanion 时的提示，`steam://` 按钮打开的页面；
6. 点赞、点踩、收藏、读取自己的投票、作者的其他作品、删除作品，以及已接受协议的账号读到的协议状态。

「全部」页的标签：同一组选了几个，有其中任意一个就算符合（`AddRequiredTagGroup`）；各组之间、「功能」的每一项都要满足；「角色」一次选一个。Steam 一页固定 50 个，「每页显示」由 `src/workshop/service.ts` 从这些页里切。

发布表单里点“存草稿”，或者上传没有成功，填写的内容会存成草稿：数据目录里的 `desktop-pet-workshop-drafts.json`，新作品每个形象包一份，更新每个作品一份，只在这台电脑上，发布成功后删除。

### 截图和技术信息

封面是作品的主图，只有一张，用在卡片和作品页顶部。其余的图是截图，在发布表单里添加、更换、删除和拖动排序，点发布时才一起传，每张小于 1 MB，超过的 PNG 和 JPG 在表单里先压缩。Steam 只能按位置替换、删除和在末尾添加，没有调整顺序的接口。更新作品时，`core/steam/workshop.ts` 的 `pictureChanges` 先读作品现有的截图，再算出传得最少的做法；位置变了的图从 Steam 取回来，传到新位置。作品里的视频不动。

作品页的技术信息不用下载形象包：发布时把中文和英文的技术信息压缩后存进物品的 metadata（`src/workshop/summary.ts`），Steam 最多存 5000 字节。看的人用中文时显示中文，其他语言显示英文。这是作者那边的应用写的，和包里的文件不一定一致；订阅并下载后改为读包里的文件。太长放不下、用 SteamCMD 发布、或者加入这个功能之前发布的作品没有这份摘要，仍然要下载才能看。更新时换了形象包，摘要跟着换，沿用已发布的文件时不变。

### 作品页上的互动

点赞、点踩和收藏直接用 Steam 的接口，按下就显示，Steam 没接受时退回原样。Steam 没有撤回投票的接口，投过以后只能改成另一个。Steam 自己的数字更新得慢，所以 `src/workshop/service.ts` 把刚才的操作算进已经读到的数字里（`attitude.ts`）。是否收藏过没有单独的接口，要在用户的收藏列表里逐页找。浏览人数、收藏数和留言数来自作品的统计。“作者的其他形象”只列公开的作品；看的不是成人作品时，不列成人作品。

留言的内容、送奖励、加入合集、分享到动态和举报，Steam 没有给应用的接口，这几项打开作品在 Steam 上的网页。

自己的作品可以在“更多”里删除（`DeleteItem`）：订阅的人也会失去它，不能恢复。删除后，这个形象包再发布时是新作品，更新它的草稿也一起删除。

### 创意工坊协议

Valve 要求发布者在 Steam 上接受一次创意工坊协议，没接受前别人看不到发布的作品。连接后用 `GetWorkshopEULAStatus` 问一次；还没接受时，发布表单的“发布”不能点，并给出去 Steam 接受的链接，接受后自动恢复。问不到时不拦，上传后 Steam 仍说要接受的话，作品卡片上显示“需接受协议”。“发布即表示你同意……”这句和链接按 Valve 的要求一直显示。

### 用 SteamCMD 发布

发布或更新一个物品，先写一个 vdf 文件（路径都要写绝对路径）：

```
"workshopitem"
{
  "appid"           "5892220"
  "publishedfileid" "0"
  "contentfolder"   "<形象包目录的绝对路径>"
  "previewfile"     "<预览图的绝对路径，1 MB 以内>"
  "visibility"      "0"
  "title"           "<标题>"
  "description"     "<介绍>"
  "changenote"      "<这次改了什么>"
}
```

然后运行 `steamcmd +login <账号> +workshop_build_item <vdf 的绝对路径> +quit`。第一次发布时 `publishedfileid` 填 `0`，成功后 SteamCMD 会输出物品 ID，把它填回 vdf，以后更新这个物品就用它。这样发布的物品没有标签，而「发现」和「全部」默认只列带 `Everyone` 标签的物品，所以还要在应用的「我发布的」里更新一次，选好标签。`visibility` 的取值：`0` 公开，`1` 仅好友，`2` 隐藏，`3` 不公开列出。

大肥鱼的形象包目录是 `packages/cortico-world-coopanion/web/whale`，预览图可以用其中的 `thumbs/deepseek.png`。它已经发布，[物品 ID 是 3868549773](https://steamcommunity.com/sharedfiles/filedetails/?id=3868549773)，写在 `packages/cortico-world-coopanion/src/packs.ts` 的 `OWN_ITEMS` 里，所以它在应用里的 id 是 `whale`，和 GitHub 版内置的那份一致，装扮设置（`skin.figure`）在两个版本之间通用。应用里已经有内置的大肥鱼时，用内置的那份，订阅的这份不加载；Steam 版不带内置的。以后发布自己的其他形象包，要在物品公开前把 ID 加进 `OWN_ITEMS`。
