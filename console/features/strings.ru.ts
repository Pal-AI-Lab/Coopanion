import type { en } from './strings.ts';

export const S: Partial<typeof en> = {
  menuGuide: 'Руководство', menuChanges: 'Что нового', menuCommunity: 'Сообщество', menuFeedback: 'Сообщить о проблеме',
  menuAgreement: 'Лицензионное соглашение', menuPrivacy: 'Конфиденциальность', menuLicense: 'Лицензии открытого ПО', menuAbout: 'О Coopanion', aboutSite: 'Сайт',
  // advanced/features/prompts/index.ts
  button: "Начать разговор заново",
  title: "Очистить текущий разговор и начать заново?",
  body: "Сохраняет правки на этой странице, очищает контекст текущего разговора Coo и начинает заново с обновлённым системным промптом. Очистку нельзя отменить. Память и «Личность и поведение» сохраняются.",
  hint: "Сохраняет правки и очищает текущий разговор; отменить нельзя",
  clearing: "Начинается новый разговор…",
  cleared: "Новый разговор начат",
  // release.ts
  updateShort: (version: string) => `Доступна v${version}`,
  updateDownloadingShort: (version: string) => `Загрузка v${version}`,
  updateReadyShort: (version: string) => `v${version} готова`,
  updateFailedShort: (version: string) => `Скачать v${version}`,
  repoHint: 'Открыть проект Coopanion на GitHub',
  update: (latest: string) => `Вышел Coopanion ${latest}: скачайте обновление`,
  updateDownloading: (version: string) => `Coopanion ${version} загружается в фоне`,
  updateReady: (version: string) => `Coopanion ${version} загружен и установится при выходе`,
  updateFailed: (version: string) => `Coopanion ${version} не загрузился: скачать вручную`,
};
