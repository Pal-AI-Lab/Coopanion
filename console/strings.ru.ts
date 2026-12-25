import type { en } from './strings.ts';

export const L: Partial<typeof en> = {
  collapseSidebar: 'Свернуть боковую панель', expandSidebar: 'Развернуть боковую панель',
  goBack: 'Назад', goForward: 'Вперёд',
  trace: 'Консоль', integrations: 'Интеграции', personaMemory: 'Персона и память', diagnostics: 'Устранение неполадок',
  toAdvanced: 'Расширенный режим', toAdvancedHint: 'Показать провайдеров моделей, персону, память и диагностику',
  toNormal: 'Вернуться в обычный режим', toNormalHint: "Показать страницы питомца и расширений World",
  featureLoadFailed: (label: string) => `Не удалось загрузить «${label}»`,
  running: 'Работает', paused: 'На паузе',
};
