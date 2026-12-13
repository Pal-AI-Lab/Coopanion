import { pick } from './base/language.ts';
import { L as zhHant } from './strings.zh-Hant.ts';
import { L as ja } from './strings.ja.ts';
import { L as ko } from './strings.ko.ts';
import { L as fr } from './strings.fr.ts';
import { L as de } from './strings.de.ts';
import { L as es419 } from './strings.es-419.ts';
import { L as ptBR } from './strings.pt-BR.ts';
import { L as it } from './strings.it.ts';
import { L as ru } from './strings.ru.ts';

const zh = {
  collapseSidebar: '折叠侧栏', expandSidebar: '展开侧栏',
  goBack: '后退', goForward: '前进',
  trace: '控制台', integrations: '接入', personaMemory: '人格与记忆', diagnostics: '诊断',
  toAdvanced: '高级模式', toAdvancedHint: "显示模型供应商、Persona、Memory 与诊断",
  toNormal: '回到普通模式', toNormalHint: "显示桌宠与 World 扩展页面",
  /** feature 挂载抛错时那张错误卡的标题 */
  featureLoadFailed: (label: string) => `「${label}」加载失败`,
  /** 左下角暂停/继续键右边的运行状态 */
  running: '运行中', paused: '已暂停',
  /** 设置窗口顶部那条提示：浏览器通道开着，但还没有扩展连上 */
  browserGuideHint: '浏览器伙伴扩展还没连上：在 Edge 里装上它，Coo 就能读网页、帮你点按钮。',
  browserGuideOpenFolder: '打开扩展文件夹',
  browserGuideCopyEdge: '复制 Edge 扩展页地址',
  browserGuideDismiss: '不再提示',
  /** 引导窗第四个按钮：本地浏览器通道自己起的安装页，用系统浏览器打开 */
  browserGuideOpenInstall: '在浏览器里打开安装页',
};

export const en: typeof zh = {
  collapseSidebar: 'Collapse sidebar', expandSidebar: 'Expand sidebar',
  goBack: 'Back', goForward: 'Forward',
  trace: 'Console', integrations: 'Integrations', personaMemory: 'Persona & Memory', diagnostics: 'Troubleshooting',
  toAdvanced: 'Advanced mode', toAdvancedHint: "Show model providers, Persona, Memory and diagnostics",
  toNormal: 'Back to normal mode', toNormalHint: "Show pet and World extension pages",
  featureLoadFailed: (label: string) => `"${label}" failed to load`,
  running: 'Running', paused: 'Paused',
  browserGuideHint: 'The browser companion extension is not connected yet: load it in Edge, and Coo can read pages and click for you.',
  browserGuideOpenFolder: 'Open extension folder',
  browserGuideCopyEdge: 'Copy Edge extensions address',
  browserGuideDismiss: "Don't show this again",
  browserGuideOpenInstall: 'Open the install page in your browser',
};

export const L = pick({
  zh, en, 'zh-Hant': zhHant, ja, ko, fr, de, 'es-419': es419, 'pt-BR': ptBR, it, ru,
});
