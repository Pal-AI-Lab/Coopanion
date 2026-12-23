// Русский: text of the main process. Keys as in en.cjs; a key left out reads en.cjs.
const pluralRules = new Intl.PluralRules('ru');
const plural = (n, one, few, many) => {
  const form = pluralRules.select(n);
  return form === 'one' ? one : form === 'many' ? many : few;
};

module.exports = {
  installUpdateFailed: (version) => `Не удалось обновить Coopanion до версии ${version}.`,
  starting: 'Запуск…',

  trayOpenSettings: 'Открыть настройки',
  trayShowPet: "Показать питомца",
  trayHidePet: "Скрыть питомца",
  trayClickThroughOn: "Пропускать клики сквозь Coo",
  trayClickThroughOff: "Не пропускать клики сквозь Coo",
  trayClickThroughTip: 'Coopanion (клики проходят сквозь Coo)',
  trayRestart: 'Перезапустить',
  trayQuit: 'Выйти',

  coreFailed: (times, code, logFile) => `Core завершился ${times} ${plural(times, 'раз', 'раза', 'раз')} за 5 минут (код выхода ${code}) и больше не перезапускается. Если приложение только что обновилось, выберите «Выйти» в меню в трее и снова откройте Coopanion. Журнал: ${logFile}`,
  coreIncomplete: (url, logFile) => `Части файлов Coopanion нет, поэтому Core не может запуститься. Скачайте полный установщик с ${url} и установите его в ту же папку; настройки, API Key, промпты и память сохранятся. Журнал: ${logFile}`,
  coreRestarting: (code) => `Core неожиданно завершился (код выхода ${code}); перезапуск через 3 секунды`,
  petFailed: (times, code, logFile) => `Питомец на рабочем столе завершился ${times} ${plural(times, 'раз', 'раза', 'раз')} за 5 минут (код выхода ${code}) и больше не перезапускается. Чтобы запустить его, снова откройте Coopanion. Журнал: ${logFile}`,
  petRestarting: (code) => `Питомец на рабочем столе неожиданно завершился (код выхода ${code}); перезапуск через 3 секунды`,
  remoteUnpaired: (core) => `Coopanion не сопряжён с Core по адресу ${core}. Создайте код сопряжения на его странице «Другие устройства» и запустите Coopanion так:\n--core=${core} --pair=<код>`,
  remoteRefused: (core, detail) => `Не удалось подключиться к Core по адресу ${core}: ${detail}`,
  coreLocked: (pid, file) => `Другой процесс${pid ? ` (PID ${pid})` : ''} использует данные Coopanion, поэтому Core не запустился. Дождитесь его завершения или завершите его сами, затем выберите «Перезапустить» в меню в трее. Файл блокировки: ${file}`,
  corePortsBusy: (from, to) => `Все порты консоли ${from}–${to} заняты, поэтому Core не запустился. Возможно, уже запущено ${to - from + 1} копий Coopanion или эти порты заняты другими программами. Закройте одну из них, затем выберите «Перезапустить» в меню в трее.`,

  strandedMessage: 'Найдены настройки, сохранённые до обновления',
  strandedDetail: (stranded, parent) => `Одно из прошлых автоматических обновлений установило Coopanion туда, где он сейчас. Настройки, API Key, промпты и память, сохранённые до этого обновления, по-прежнему находятся здесь:\n${stranded}\n\n`
    + `При возврате текущие данные переименовываются в data-replaced-<время> и остаются в ${parent}; ничего не удаляется. После выбора «Оставить текущие» этот вопрос больше не появится.`,
  strandedRestore: 'Вернуть прежние настройки',
  strandedKeep: 'Оставить текущие',

  dataNotWritable: (dir, suggested) => `Coopanion не может записывать в папку данных и не запустился:\n${dir}\n\nЗапустите установщик снова и установите программу в папку, в которую ваша учётная запись может записывать, например:\n${suggested}`,

  dataFoundMessage: 'Найдены прежние данные Coopanion',
  dataFoundDetail: (data, when, program) => `Coopanion теперь установлен в ${program}, и здесь пока нет данных. Данные, которые использовались раньше, находятся здесь:\n${data}\nПоследний запуск: ${when}\n\n`
    + 'Если унаследовать их, сохранятся настройки, API Key, промпты и память. Если начать заново, Coopanion начнёт с нуля здесь; прежние данные останутся на месте и не будут удалены.',
  dataInherit: 'Унаследовать эти данные',
  dataNew: 'Начать заново',
  dataMissingMessage: 'Не удалось найти прежние данные',
  dataMissingDetail: (data, when, beside) => `Прежние данные находились здесь:\n${data}\nПоследний запуск: ${when}\nСейчас там нет данных Coopanion.\n\n`
    + `Если они на съёмном диске или в сетевой папке, подключите его и нажмите «Повторить». Если данные перемещены, нажмите «Выбрать папку», чтобы указать их. «Начать заново» начнёт с нуля здесь:\n${beside}`,
  dataRetry: 'Повторить',
  dataChoose: 'Выбрать папку',
  dataQuit: 'Выйти',
  dataChooseTitle: 'Выберите папку с данными Coopanion',
  dataChooseInvalid: (dir) => `В этой папке нет данных Coopanion:\n${dir}\n\nВыберите папку установки или папку data внутри неё.`,
};
