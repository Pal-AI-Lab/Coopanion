import { pick } from './language.ts';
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
  noReply: 'Core 没有回应',
  httpStatus: (status: number, snippet: string) => `HTTP ${status}：${snippet}`,
  notJson: (status: number, snippet: string) => `Core 的回复无法读取（HTTP ${status}）：${snippet}`,
  /** Names a device after a preposition too: "on this computer". */
  thisComputer: '这台电脑',
  unnamedDevice: '未命名的设备',
};
export const en: typeof zh = {
  noReply: 'Core did not respond',
  httpStatus: (status: number, snippet: string) => `HTTP ${status}: ${snippet}`,
  notJson: (status: number, snippet: string) => `Could not read Core’s reply (HTTP ${status}): ${snippet}`,
  thisComputer: 'this computer',
  unnamedDevice: 'Unnamed device',
};
export const S = pick({
  zh, en, 'zh-Hant': zhHant, ja, ko, fr, de, 'es-419': es419, 'pt-BR': ptBR, it, ru,
});
