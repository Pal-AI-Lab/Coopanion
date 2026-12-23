import { pick } from '../../base/language.ts';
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
  title: '其他设备',
  allowLabel: '连接',
  allow: '允许手机和其他电脑连接',
  allowHint: '配对过的设备可以查看对话、修改 Coo 的全部设置，请只添加你自己的设备。',
  networkHint: '连接没有加密，请在家里的网络中使用。在外面时，通过 Tailscale 这类加密工具连接。',
  portClosed: (port: number) => `端口 ${port} 没有打开，其他设备无法连接。请关闭这个开关再打开，重试一次。`,
  add: '添加设备',
  create: '生成配对码',
  renew: '重新生成',
  pairHelp: '在那台设备的 App（例如手机上的 CooLink）里扫码，或填写地址和配对码。',
  pairCode: '配对码',
  pairAddress: '地址',
  pairNoAddress: '这台电脑没有局域网地址。请连接路由器或 Wi-Fi 后重新生成。',
  pairManyAddresses: '这些地址可能只有一个能用。连接不上时，请换一个地址填写。',
  pairExpiresIn: (time: string) => `${time} 后失效`,
  pairTrouble: '连接不上时，请检查两台设备是否连着同一个路由器或 Wi-Fi，以及防火墙是否允许 Coopanion 接受连接。',
  pairQr: '配对二维码',
  pairEnded: '配对码已失效。',
  pairDone: (name: string) => `已添加「${name}」`,
  paired: '已配对',
  none: '还没有添加设备。',
  online: '已连接',
  offline: '未连接',
  pairedOn: (date: string) => `${date} 配对`,
  /** `names`: what the device brings Coo, by name. */
  gives: (names: string) => `为 Coo 提供：${names}`,
  remove: '移除',
  removeTitle: (name: string) => `移除「${name}」？`,
  removeBody: (names: string) => (names ? `它为 Coo 提供的「${names}」会一起移除。` : '') + '这台设备要重新配对才能再连接。',
  loadFailed: (why: string) => `读取设备失败，正在重试：${why}`,
  failed: (why: string) => `操作失败：${why}`,
};

export const en: typeof zh = {
  title: 'Other devices',
  allowLabel: 'Connections',
  allow: 'Let phones and other computers connect',
  allowHint: "A paired device can read the chat and change all of Coo's settings. Add only devices of your own.",
  networkHint: 'The connection is not encrypted, so use it on your home network. Elsewhere, connect through an encrypted tool such as Tailscale.',
  portClosed: (port: number) => `Port ${port} could not be opened, so no device can connect. Turn this switch off and on to try again.`,
  add: 'Add a device',
  create: 'Create pairing code',
  renew: 'New code',
  pairHelp: 'Scan this in the app on that device (CooLink on a phone, for example), or enter the address and the code there.',
  pairCode: 'Pairing code',
  pairAddress: 'Address',
  pairNoAddress: 'This computer has no local network address. Connect it to a router or Wi-Fi, then create a new code.',
  pairManyAddresses: 'Only one of these addresses may work. If the device cannot connect, enter another one.',
  pairExpiresIn: (time: string) => `Expires in ${time}`,
  pairTrouble: 'If the device cannot connect, check that both are on the same router or Wi-Fi and that the firewall lets Coopanion accept connections.',
  pairQr: 'Pairing QR code',
  pairEnded: 'The pairing code is no longer valid.',
  pairDone: (name: string) => `Added "${name}"`,
  paired: 'Paired',
  none: 'No devices added yet.',
  online: 'Connected',
  offline: 'Not connected',
  pairedOn: (date: string) => `Paired ${date}`,
  gives: (names: string) => `Provides for Coo: ${names}`,
  remove: 'Remove',
  removeTitle: (name: string) => `Remove "${name}"?`,
  removeBody: (names: string) => (names ? `What it provides for Coo (${names}) is removed too. ` : '') + 'The device has to be paired again before it can connect.',
  loadFailed: (why: string) => `Could not read the devices, trying again: ${why}`,
  failed: (why: string) => `That did not work: ${why}`,
};

export const S = pick({
  zh, en, 'zh-Hant': zhHant, ja, ko, fr, de, 'es-419': es419, 'pt-BR': ptBR, it, ru,
});
