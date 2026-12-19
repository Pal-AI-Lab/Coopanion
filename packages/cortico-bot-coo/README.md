# cortico-bot-coo (`src/index.ts`)

Coo:[Cortico](https://github.com/Pal-AI-Lab/Cortico) 的一个 bot 包,Coopanion 用它。默认导出一个 `BotDefinition`(id `coo`):
Cormini 的定义,Persona 换成 Coo 的,默认配置和声明的 World 按 Coo 的来。

| 文件 | 内容 |
|---|---|
| `src/index.ts` | `BotDefinition`:`declares`(`console`、`desktop-pet`、`coopanion`)、默认配置、`build()`、`describe` |
| `src/persona.ts` | Coo 的 Persona,Cormini 的子类 |
| `src/personas.ts` | 随包带的六份自述(`PERSONAS`),以及工作区里那份是不是其中之一(`personaOf`)、换一份(`applyPersona`)、跟随应用语言(`followLanguage`) |
| `src/seed-history.ts` | 以前各版本带过的自述的 SHA-256,工作区里还是原样的旧自述按未改过处理 |
| `src/cormini.ts` | 从运行本包的 Cortico 里取 Cormini |
| `seed/persona/<id>.<语言>.md` | 六份自述,每份十一种语言 |
| `seed/avatar.png` | 新部署的头像,也是包的图标;`pnpm run build:icons` 重画 |

## 和 Cormini 的差别

- 工作区的 `PARTNER.md` 整份进系统前缀,前面有一行要 Coo 把它写短、细节放进 `partner/`;`delete_file` 删不掉它。
- 前缀里有一段说明怎么整理工作区(`MEMORY_NOTE`):一事一文件、重复的合并、承诺和没做完的事记在 `todo.md`、旧内容移进 `archive/`。
- Coo 每次写工作区都提交到工作区的 Git 仓库,一次工具调用一个提交;`blobs/` 不进仓库。没有 Git 时照常写文件。
- `build()` 在 Coo 能写之前给工作区打标签 `start-<版本>`(每个版本第一次运行时),版本取环境变量 `COOPANION_VERSION`,没有时是 `dev`。
- 每批投递的事件前有一行,写这批有几条、发生在哪天几点到几点。
- Persona 自己放进上下文的句子和工作区清单都是英文。

默认配置在 Cormini 之上改了:`displayName` 是 Coo,WebUI 端口 17788,轮数上限 20/40,`context.maxTokens` 128000,`context.keepRatio` 0.25。

## 依赖

Cormini 在 Cortico 的 `bots/cormini/` 下,不在 `cortico/` 模块路径里。本包运行时按文件路径从 Cortico 检出根(`repoRoot()`)加载它,
类型取自本仓库的 `vendor/cortico`。所以这个包现在只能在带 `bots/cormini` 的 Cortico 里运行,不能单独发布。

提示词模板(`PREFIX.md`、`ENV_SECTION.md`、`ORIENTATION.md`)是 Cormini 的,本包不带;`ORIENTATION` 的部署侧覆盖在 `<部署>/prompts/ORIENTATION.md`。

## 检查

在 Cortico 检出里(版本同 `vendor/cortico`,装好依赖):

```bash
pnpm describe:extension <本包目录>   # 改了 describe、declares 或 Cormini 的模板之后重新生成 describe.json
pnpm check:extension <本包目录>
```
