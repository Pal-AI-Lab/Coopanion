import type { Touch } from './index.ts';
import type { en, stepEn } from './strings.ts';
import { lower } from './lower.ts';

const pluralRules = new Intl.PluralRules('ru');
const plural = (n: number, one: string, few: string, many: string) => {
  const form = pluralRules.select(n);
  return form === 'one' ? one : form === 'many' ? many : few;
};

export const S: Partial<typeof en> = {
  nav: 'Чат',
  title: 'Чат',
  trace: 'Расширенный режим',
  traceHint: 'Страница «Консоль» в расширенном режиме: контекст, вызовы инструментов и исходные события',
  placeholder: (bot: string) => `Сообщение для ${bot}…`,
  connecting: 'Подключение…',
  sendDisconnected: 'Сообщение не отправлено. Отправьте его ещё раз, когда соединение восстановится.',
  empty: (bot: string) => `Разговоров с ${bot} пока нет.`,
  older: 'Более ранние сообщения',
  jumpDate: 'К моменту времени',
  jumpTime: 'Время',
  micDenied: 'Микрофон заблокирован: разрешите его Coopanion в настройках системы',
  micFailed: 'Не удалось открыть микрофон',
  heardNothing: 'Не удалось разобрать; повторите',
  dictateLost: 'Соединение прервалось, запись не преобразована в текст',
  newLine: 'Новые сообщения',
  newCount: (n: number) => `${n} ${plural(n, 'новое сообщение', 'новых сообщения', 'новых сообщений')}`,
  voice: 'Голос',
  idle: 'Ожидание',
  thinking: (bot: string) => `${bot} думает…`,
  doing: (what: string) => `Сейчас: ${lower(what)}`,
  retry: (at: string) => `Модель не ответила; повтор в ${at}`,
  handoff: 'Прошлый разговор приводится в порядок',
  contextUsed: (used: string, limit: string) => `Около ${used} / ${limit} token`,
  contextTokens: (used: string) => `Около ${used} token`,
  contextLimit: (limit: string) => `При ${limit} прошлый разговор приводится в порядок`,
  contextLast: (when: string) => `В последний раз приведён в порядок: ${when}`,
  paused: 'На паузе, сообщения дойдут после продолжения',
  queuedPaused: 'На паузе; будет доставлено после продолжения',
  sendNow: 'Отправить сейчас',
  sendNowHint: (bot: string) => `Прервать то, что делает ${bot}, и доставить сейчас`,
  withdrawHint: 'Вернуть в поле ввода',
  discarded: 'Не доставлено: очередь очищена',
  ownAnswer: 'Свой ответ…',
  send: 'Отправить',
  computer: 'Работа с компьютером',
  steps: (n: number) => `${n} ${plural(n, 'шаг', 'шага', 'шагов')}`,
  things: (n: number) => `${plural(n, 'Выполнен', 'Выполнено', 'Выполнено')} ${n} ${plural(n, 'шаг', 'шага', 'шагов')}`,
  runs: (n: number) => `${n} ${plural(n, 'действие', 'действия', 'действий')} подряд`,
  runsMine: (n: number) => `Вы сделали ${n} ${plural(n, 'действие', 'действия', 'действий')} подряд`,
  seconds: (s: number) => `${s} с`,
  imagesUnseen: (bot: string) => `Текущая модель не видит изображения; ${bot} узнает только, сколько вы их отправили.`,
  touch: (t: Touch, b: string): string => {
    const out = t.crashed ? `, и ${b} ненадолго в отключке` : '';
    switch (t.kind) {
      case 'poke': return t.woke ? `Вы разбудили ${b} тычком` : t.count > 1 ? `Вы ткнули ${b} ${t.count} ${plural(t.count, 'раз', 'раза', 'раз')}` : `Вы ткнули ${b}`;
      case 'pet': return t.count > 1 ? `Вы погладили ${b} несколько раз` : `Вы погладили ${b}`;
      case 'throw': return `Вы подняли ${b} и бросили${out}`;
      case 'drop': return `Вы перенесли ${b} в другое место${out}`;
      default: return `Сильный удар о землю, ${b} ненадолго в отключке`;
    }
  },
  figure: (kind: string, name: string, b: string): string => (kind === 'figure' ? `Вы заменили ${b} на ${name}` : kind === 'dress' ? `Вы сменили наряд ${b}` : `Не удалось показать ${name}`),
};

export const STEP: Partial<typeof stepEn> = {
  pet_cua_screenshot: 'Скриншот', pet_cua_click: 'Щелчок', pet_cua_move: 'Движение мыши', pet_cua_drag: 'Перетаскивание', pet_cua_mouse_down: 'Нажатие кнопки мыши', pet_cua_mouse_up: 'Отпускание кнопки мыши', pet_cua_scroll: 'Прокрутка', pet_cua_type: 'Ввод текста',
  pet_cua_key: 'Нажатие клавиш', pet_cua_windows: 'Список окон', pet_cua_focus: 'Переключение окна', pet_cua_wait: 'Ожидание',
  pet_move_to: 'Прогулка', pet_act: 'Движение', pet_set: 'Настройка', pet_quiet: 'Тишина', pet_see_self: 'Внешний вид',
};
