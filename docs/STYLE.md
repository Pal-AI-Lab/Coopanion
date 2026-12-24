# 界面样式（packages/cortico-world-desktop-pet/web/tokens.css、console/styles.css、shared/ui/、console/base/ui/）

设置窗口、扩展面板、桌宠页和装扮页的样式与交互规则。数值以 `tokens.css` 和 `console/styles.css` 为准，这里写什么时候用哪个。

## 原则

1. **先找现成的。** 同一件事只有一份实现；改动它时，用到它的地方一起变。
2. **数值从档位里取。** 档位里没有合适的，先换相邻的一档；确实需要例外时，加进 `tests/style-scales.test.ts` 的例外清单，这条测试会查出不在档位上的间距、字号、圆角、层级和过渡时长。
3. **功能相同才合并。** 合并后会丢掉反馈(悬停没有变化、按下没有反应)的，保持分开；只是长得像、行为不同的，也保持分开。
4. **状态变化不推动布局。** 提示出现、按钮进入等待、数字变长时，旁边的控件不移位，页面不多一行。
5. **每种语言都要成立。** 标题和按钮在 11 种语言里都是一行。放不下时先改短文字，再考虑布局。

## 数值

| 类别 | 档位 |
|---|---|
| 间距(内外边距、间隔) | 2 4 6 8 10 12 16 20 24 32 40 48；页内大段之间用 `--section-gap`，页面两侧用 `--page-gutter` |
| 字号 | 11 12 13 14 16 22 28；说明文字用 `--text-detail`(13px)。已有的更小的字保留，新写的不小于 11 |
| 字重 | 正文 400，控件 500，标题 600。已有的其他字重保留 |
| 行高 | 1(单行控件) 1.3(标题) 1.5(说明) 1.65(正文) |
| 控件高 | 24(小按钮) 32(普通) 36(卡片里的圆按钮，图标 18) 40(主按钮和表单) |
| 图标 | 12 14 16 20 24 |
| 圆角 | `--radius-xs` 色块，`--radius-sm` 小件，`--radius-md` 控件和弹层，`--radius-lg` 卡片和对话框，`--radius-xl` 市场图片，`--radius-full` 药丸 |
| 阴影 | `--shadow-1` 贴着页面，`--shadow-2` 浮起，`--shadow-3` 弹层；市场图片用 `--shadow-art`、`--shadow-art-up`。细描边和选中环用 `--ring-*` |
| 混色 | 一种颜色混进另一种时用 4 8 14 28 45 80% |
| 层级 | `--z-*`，不写裸的大数字 |

- 颜色只用变量(`--ink`、`--line`、`--accent`、`--danger` 等)，由配色方案写入(`console/base/theme/registry.ts`)。深浅两种模式和每套配色都要看得清。
- 断点没有统一的档位。改哪一页就用那一页已有的宽度，不新增。
- 桌宠气泡里的尺寸乘气泡倍数或字体倍数，乘之前的数取自上表。

## 版面

- 读取失败的框、页面第一块内容离标题栏或页签的横线 24px。
- 设置一项一行：左边名称 120px，右边控件，上下各 12px(`settingRow`)。
- 一组字段：组标题到第一项 10px，字段之间 10px，说明离它的控件 6px，最后一项到分隔线 12px。组里第一项的上外边距和最后一项的下外边距归零。
- 整页或整块没有内容时用居中的 `.placeholder`，小范围内用靠左的 `.empty-line`。
- 隐藏用 `hidden` 属性；全局规则保证它压过元素自己的 `display`。
- 键盘焦点框用全局那一条；会被邻居或边缘挡住的元素加进内缩的那一组。

## 提示和状态

| 情形 | 做法 |
|---|---|
| 一次操作的结果，成功或失败 | `actionProblem`，弹在按下的那个控件旁；成功的几秒后自己消失，失败的留到关掉。扩展面板用面板上下文的 `notice`，没有时用 `ui.toast` |
| 第一次读取失败 | `readFeedback`/`listProblem`，框放在内容的位置，说原因并带「重试」；读成之前用 `.is-unread` 收起没有值的控件 |
| 已有内容，刷新失败 | 保留内容，用会自己消失的通知 |
| 改一项设置 | 成功不提示；失败立即退回原值，并在控件旁说原因 |
| 测试连接 | `connectionTest`：进行中和耗时写在按钮旁，失败弹在按钮旁 |
| 一直成立的状态(未保存、不兼容、设备没接上) | 写在旁边已有的那一行里(`.inline-status`)：一行，放不下就截断，悬停看全文；出现和消失都不增减行 |
| 按钮等待中 | 置灰，按钮上的字不变，免得宽度变化推动旁边的控件 |
| 删除和不能撤销的操作 | 弹窗确认(`ui.confirm`) |

- 失败原因写服务返回的那句话，不显示原始 JSON。
- 测试和预览用表单里正在填的内容，包括还没保存的密钥。结果写回时只改它自己的那一项，等待期间改过的其他项保留。
- 不写教人操作的提示，例如「按 Ctrl+S 保存」；快捷键写在按钮的悬停提示里。

## 交互

- **悬停**：普通按钮和行用公用灰底 `--hover`；整张能点的大卡片上移并加深阴影；一屏里连着排的横条只变描边。文字链接加下划线。
- **按下**：只有下载、开关这类单个的圆形或药丸按钮缩到 95%，整行和工具条按钮不缩。
- **展开收起的记号**：大的框用加减号，小的按钮用尖角。
- **弹层**：离控件 6px，离窗口边 8px，下面放不下就翻到上面(`placeNear`)；点外面和按 Esc 关闭，焦点回到控件(`dismissable`)。
- **改名**：回车或离开输入框保存，Esc 取消，输入法拼字时的回车不保存，失败退回原名(`renameIn`)。
- **搜索**：按空格分词，每个词都包含才算命中(`search.js`)。
- **横排滚动**：箭头和滚动都停在整格(`strip.js`)。滚轮横滚只用在页面本身不需要上下滚动的地方。
- **停在底部**：离底部 60px 以内算停在底部(`stay-bottom.ts`)。
- **读屏和键盘**：每个输入框都有名字：放在 `ui.field` 的标签里，或写 `aria-label`；只有图标的按钮也写。Tab 走到的控件都有看得见的焦点框。
- **高对比度**：Windows 高对比度会去掉背景色，只靠背景色表示的选中、数值要在 `forced-colors` 里另给描边或保留颜色。
- **数字和时间**：文件大小写「1.2 MB」，数量满 10000 才缩写，日期用 `dateTime`，都在 `format.ts`。

## 共用的零件

- 设置窗口和扩展面板都能用(`shared/ui/`):设置行和开关 `settingRow`/`asSwitch`(`setting-row.ts`)、读取失败和重试 `readFeedback`(`problem.ts`)、对话框(`modal.ts`)、出错文字 `errText`(`errors.ts`)。
- 设置窗口、桌宠页和装扮页都能用(`packages/cortico-world-desktop-pet/web/`):改名输入框 `rename.js`、横排滚动和两端箭头 `strip.js`、选颜色 `colour-picker.js`、颜色换算 `colour.js`、滑杆 `scale-slider.js` 和 `slider.css`、弹层定位 `place.js`、悬停提示 `hints.js`、图片压缩 `fit-image.js`、搜索 `search.js`。
- 只在设置窗口(`console/base/ui/`):页签 `page-tabs.ts`、弹层 `popover.ts`、看大图 `lightbox.ts`、折叠按钮 `fold-button.ts`、停在底部 `stay-bottom.ts`、测试连接 `connection-test.ts`、数字和时间 `format.ts`、各页通用的按钮词 `strings.ts`。
- 内嵌的桌宠画面用 `petFrame`(`packages/cortico-world-desktop-pet/src/webui/pet-frame.ts`),它带上当前配色，画好后才显示。
- 面板模块里 `import` 的 CSS 只进扩展包；设置窗口自己也用到这个模块时，在 `console/styles.css` 里再引入一次。
- 意思固定的按钮词(重试、取消、保存)放公用文字表；句子留在各页自己的文字表。

## 动画与动态效果

设置窗口和桌宠页的界面动画分高、中、低三档，用户在「习惯 → 显示 → 动态效果」里选，存在桌宠 World 的 `window.motion`(默认 `system`,跟随系统的减少动态效果)。档位写在页面根元素的 `data-motion` 上，样式表按它写规则，脚本问 `motionLevel(win)`;不要再直接读 `prefers-reduced-motion`。

| 档 | 留下 | 去掉 |
|---|---|---|
| 高 | 全部 | — |
| 中 | 颜色、透明度、展开收起、面板出现、拖动让位 | 回弹和过冲、装饰性的小动作；列表换位改为淡入淡出 |
| 低 | 颜色和透明度；表示「正在进行」的指示(转圈、进度条、思考点、等待图标、长按圆环) | 其余全部，连同过渡和动画的延迟 |

新加或修改动画时：

- **时长和缓动**用 `packages/cortico-world-desktop-pet/web/tokens.css` 里的变量，设置窗口和桌宠页共用这一份:`--motion-fast`(150ms,颜色、透明度、悬停)、`--motion-base`(200ms,展开、出现)、`--motion-slow`(280ms,滑块、大的布局变化)、`--motion-spring`(400ms,气泡弹出)、`--motion-scene`(500ms,整个场景变化);`--motion-out`(出现、移动)、`--motion-in`(离开)、`--motion-pop`(过冲)、`--motion-pop-soft`(轻微过冲)。会过冲的曲线只用后两个：中档在根元素上把它们换成平稳曲线，不用逐条写覆盖。
- **脚本动画**用 `motionTiming(el, 'slow', 'pop-soft')` 读同一套时长和缓动。脚本要等一段别的动画放完时，把时长写成样式表变量，用 `cssMs(el, '--名字', 后备值)` 读(`motion-frames.js`),不要在两边各写一遍数字。
- **关键帧**先找现成的：`spin`、`rise-in`(`--rise` 定起点位移，桌宠还有 `--rise-scale`)、`bump`(`--bump` 定倍数)、`rail-icon-in`。只差参数的动作用这些参数，不另起一个名字。
- **中档要去掉的**(装饰性的循环、悬停小动作、弹跳)加进 `styles.css`/`pet.css` 末尾的 `:where(:root:not([data-motion="high"]))` 规则里。
- **低档**由全局规则把时长和延迟清零；要在低档继续动的指示，加进同一处的 `:where(:root[data-motion="low"])` 例外，写明 `animation-duration`、`animation-iteration-count`,有依次延迟的连延迟一起写，都带 `!important`。
- **常见动作**用现成的函数，档位由它们处理：
  - 高度会变的地方都要有展开收起:`<details>` 由 `console/styles.css` 统一处理，不用写脚本；其余用 `fold()`/`foldTo()`(`packages/cortico-world-desktop-pet/web/fold.js`,设置窗口经 `console/base/motion.ts`),桌宠气泡用 `growFrom()`;自己变高变矮的盒子要包住内容的外边距(`display: flow-root`),先写好内容再调用，否则收到最后会跳一下;
  - 位置变化：`slideFrom()`(中档可选继续滑、直接到位或淡入)、`measureReflow()`;
  - 出现与离开：`showHide()`(`packages/cortico-world-desktop-pet/web/show-hide.js`);
  - 拖动排序：`dragItems()`(`packages/cortico-world-desktop-pet/web/drag.js`,设置窗口经 `console/base/drag.ts`);
  - 逐帧补间：`tween()`、`progress()`、`approachShare()`、`typeOut()`(`motion-frames.js`),按经过的时间算，不按帧数。

  其余直接写的 `Element.animate`、平滑滚动和逐帧代码，先问 `motionLevel(win)`:低档跳过，中档去掉过冲。
- `shared/ui/` 也给 Core 自带的页面用，那些页面没有 `data-motion`:那里的规则同时写按档位的和按系统的两份(见 `shared/ui/modal.css`)。

不归档位管的：Coo 的身体和形象包(在沙盒 frame 里，由 `roam` 管)、气泡逐字出现的快慢(`window.bubbleSpeed`)、帧率。高级模式里扩展的面板以 ESM 模块加载进设置窗口同一个页面：低档的全局规则也作用于它们，中档要去掉什么由面板自己按根元素的 `data-motion` 决定。

验证动画：用 `pnpm run console:test` 打开真实的设置窗口，在「习惯」页切换三档(或 `POST /api/config` 写 `worlds.desktop-pet.window.motion`),设置窗口和桌宠页、装扮页各看一遍。

## 检查

- 用 `pnpm run console:test` 打开真实的设置窗口看改动，至少看浅色和深色、一种长语言(德语或俄语)和窄窗口。
- 改了布局或界面文字后跑 `pnpm run console:layout`，它列出在哪种语言里溢出、被截断或多折一行。
- 改了共用的零件，把用到它的每一页都看一遍。
