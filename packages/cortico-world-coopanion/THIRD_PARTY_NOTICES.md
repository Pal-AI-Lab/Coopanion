# 第三方声明

这个包依赖 sherpa-onnx 的 Node 插件,不带模型和 Electron。下面是随包安装的原生组件、运行时会去取的东西,以及各自的许可。

## 识别运行库

[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) 的 Node 插件 `sherpa-onnx-node` 1.13.8 与各平台的
预编译包(`sherpa-onnx-win-x64`、`sherpa-onnx-darwin-arm64`、`sherpa-onnx-darwin-x64`、`sherpa-onnx-linux-x64` 等),随 npm 依赖安装。
Apache-2.0;其中的 onnxruntime 为 MIT。

## 模型

FunASR 的 SenseVoiceSmall(FunAudioLLM,通义实验室)与 OpenAI 的 Whisper small,都经 k2-fsa 转成 sherpa-onnx 用的 int8 ONNX,
分别放在 `<模型根>/desktop-pet/sensevoice-small-int8-2024-07-17/` 与 `<模型根>/desktop-pet/whisper-small-int8-2024-07-13/`,按固定的 SHA-256 校验。

| 文件 | 来源(按顺序尝试) | 许可 |
|---|---|---|
| `model.int8.onnx`、`tokens.txt` | [ModelScope pengzhendong/sherpa-onnx-sense-voice-zh-en-ja-ko-yue](https://modelscope.cn/models/pengzhendong/sherpa-onnx-sense-voice-zh-en-ja-ko-yue),再 [Hugging Face csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17](https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17) | [FunASR 模型开源协议](https://github.com/modelscope/FunASR/blob/main/MODEL_LICENSE) |
| `small-encoder.int8.onnx`、`small-decoder.int8.onnx`、`small-tokens.txt` | [ModelScope pengzhendong/sherpa-onnx-whisper-small](https://modelscope.cn/models/pengzhendong/sherpa-onnx-whisper-small),再 [Hugging Face csukuangfj/sherpa-onnx-whisper-small](https://huggingface.co/csukuangfj/sherpa-onnx-whisper-small) | [MIT](https://github.com/openai/whisper/blob/main/LICENSE) |

## 桌宠窗口

Electron 44.4.4,从 [electron/electron releases](https://github.com/electron/electron/releases/tag/v44.4.4)
取到 `<运行时根>/electron/44.4.4/`,或使用内嵌应用自带的那份。MIT;其中 Chromium 与依赖各随其许可。

## 大肥鱼形象

`web/whale/` 的贴图由 ChatGPT(OpenAI 的图像模型)按参考图生成后拆件:角色原设为「溟月」(上善无形),
DeepSeek 女仆装二创参考 ZipZipPipe。围裙上的标志是 DeepSeek、OpenAI、Anthropic(Claude)、Google(Gemini)、
阿里云(通义千问)、月之暗面(Kimi)、MiniMax 的商标图形,归各自的公司所有,只用来标明配色对应哪一家,
与这些公司没有关联,也不代表其认可。

这些贴图不在本包的 AGPL 授权范围内。它们随 Coopanion 分发,想在别处使用请自行确认原设与各家标志的权利。

## Steam 标志

装扮页里标明来自创意工坊的图标(`web/icons.js` 的 `steam`)是照 Steam 标志的样子自己画的线条图标。
Steam 和它的标志是 Valve Corporation 的商标，只用来标明形象来自 Steam 创意工坊，与 Valve 没有关联，也不代表其认可。

## 说话声

`web/speech/zh.ogg` 与 `zh.json` 的音节由 Microsoft Edge 的朗读服务以 `zh-CN-XiaoyiNeural` 声音逐个念出,
再由 `scripts/speech-bank/build.py` 切短、定调、均衡后拼成。

`src/speech/data/en.tsv.gz` 取自 [CMU Pronouncing Dictionary](https://github.com/cmusphinx/cmudict)(经 Python 包 cmudict 1.1.3),
Copyright (C) 1993-2015 Carnegie Mellon University,BSD 式许可，全文见 [`src/speech/data/CMUDICT-LICENSE`](src/speech/data/CMUDICT-LICENSE)。

`src/speech/data/ja-ipadic.tsv.gz` 由 `scripts/speech-bank/dicts.py` 从 [mecab-ipadic](https://taku910.github.io/mecab/) 2.7.0-20070801 导出(含汉字的词条及其发音)。
Copyright 2000, 2001, 2002, 2003 Nara Institute of Science and Technology,许可允许使用、复制、修改和分发，条件是附上版权声明与许可条款(含 ICOT 的条款与免责声明),
全文见 [`src/speech/data/IPADIC-COPYING`](src/speech/data/IPADIC-COPYING)。

`src/speech/data/ja-unihan.tsv.gz` 由同一脚本从 Unicode 18.0.0 Unihan 数据库的 `kJapanese` 字段导出。Copyright © 1991-2026 Unicode, Inc.,
UNICODE LICENSE V3,全文见 [`src/speech/data/UNICODE-LICENSE`](src/speech/data/UNICODE-LICENSE)。

`src/speech/jukujikun.ts` 是常用漢字表(平成 22 年内阁告示第 2 号)付表里的熟字训与读音;告示不受日本著作权法保护(第 13 条)。

`src/speech/data/zh.json` 由 `scripts/speech-bank/build.py` 用 [pypinyin](https://github.com/mozillazg/python-pinyin) 0.55.0 生成
(MIT),读音数据来自 [pinyin-data](https://github.com/mozillazg/pinyin-data)(MIT),源自 Unicode 的 Unihan 数据库([Unicode 许可](https://www.unicode.org/license.txt))。

## 设置窗口的页面

`dist/console/index.js` 里打包了下面这些，都是 MIT 许可：

- React、React DOM、Scheduler:Copyright (c) Meta Platforms, Inc. and affiliates.
- CodeMirror(`@codemirror/*`)、Lezer(`@lezer/*`)、`style-mod`、`w3c-keyname`、`crelt`、`@marijn/find-cluster-break`:Copyright (C) Marijn Haverbeke and others
- `react-textarea-autosize`:Copyright (c) 2013 Andrey Popp
- `use-latest`、`use-composed-ref`:Copyright (c) Andarist
- `use-isomorphic-layout-effect`:Copyright (c) Mateusz Burzyński
- `@babel/runtime`:Copyright (c) 2014-present Sebastian McKenzie and other contributors

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## 其他运行时依赖

- `ws`:MIT
- `opencc-js`(繁简转换):MIT AND Apache-2.0
- [koffi](https://koffi.dev/)(电脑操作调 Win32 API 与 macOS CoreGraphics 的 FFI):MIT
- [jpeg-js](https://github.com/jpeg-js/jpeg-js)(电脑操作截图的 JPEG 编码与解码):BSD-3-Clause

## 哈基米形象

`web/kitten/` 下的贴图由 ChatGPT 依据参考图生成,各套配色由 ChatGPT 在同一套贴图上换色。角色原设:ZipZipPipe(胖次狐)。
配色里出现的各家配色与图形归各自公司所有,只用来标明配色对应哪家服务;本项目与这些公司没有隶属关系,也未获其背书。
这些贴图不在 AGPL 授权范围内。

## 本包的许可

AGPL-3.0-or-later,见 [`LICENSE`](LICENSE);`web/whale/` 和 `web/kitten/` 的贴图除外,见上。
并入 Coopanion 之前的版本(独立仓库 `Pal-AI-Lab/cortico-world-coopanion` 里的历史)是 MIT。
