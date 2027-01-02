const close: Record<string, string> = {
  zh: '关闭', en: 'Close', 'zh-Hant': '關閉', ja: '閉じる', ko: '닫기',
  fr: 'Fermer', de: 'Schließen', 'es-419': 'Cerrar', 'pt-BR': 'Fechar', it: 'Chiudi', ru: 'Закрыть',
};
const retry: Record<string, string> = {
  zh: '重试', en: 'Retry', 'zh-Hant': '重試', ja: '再試行', ko: '다시 시도',
  fr: 'Réessayer', de: 'Erneut versuchen', 'es-419': 'Reintentar', 'pt-BR': 'Tentar novamente', it: 'Riprova', ru: 'Повторить',
};
const failed: Record<string, (raw: string) => string> = {
  zh: (raw) => `操作没有成功：${raw}`, en: (raw) => `That did not work: ${raw}`, 'zh-Hant': (raw) => `操作沒有成功：${raw}`,
  ja: (raw) => `操作に失敗しました：${raw}`, ko: (raw) => `작업에 실패했습니다: ${raw}`, fr: (raw) => `L’opération a échoué : ${raw}`,
  de: (raw) => `Das hat nicht geklappt: ${raw}`, 'es-419': (raw) => `La operación falló: ${raw}`, 'pt-BR': (raw) => `A operação falhou: ${raw}`,
  it: (raw) => `L’operazione non è riuscita: ${raw}`, ru: (raw) => `Действие не выполнено: ${raw}`,
};
const unread: Record<string, (raw: string) => string> = {
  zh: (raw) => `没有读取到：${raw}`, en: (raw) => `This could not be read: ${raw}`, 'zh-Hant': (raw) => `沒有讀取到：${raw}`,
  ja: (raw) => `読み込めませんでした：${raw}`, ko: (raw) => `읽어오지 못했습니다: ${raw}`, fr: (raw) => `Lecture impossible : ${raw}`,
  de: (raw) => `Das ließ sich nicht laden: ${raw}`, 'es-419': (raw) => `No se pudo leer: ${raw}`, 'pt-BR': (raw) => `Não foi possível ler: ${raw}`,
  it: (raw) => `Lettura non riuscita: ${raw}`, ru: (raw) => `Не удалось загрузить: ${raw}`,
};
/** A program's own message, a code or an untranslated line: what a person can read comes first, the original after it. */
const RAW = /^(HTTP \d|E[A-Z]{3,}\b|\w*(Error|Exception)(:|$)|fetch failed|(spawn|connect|listen|read|write) E[A-Z]|(spawn|request to|getaddrinfo) |npm (ERR|error)|Revision conflict|(GET|POST) \S+ |Unexpected (token|end|identifier|non-whitespace|string|number)|Cannot (read|set) propert|signal (timed out|is aborted)|The (operation was|user) aborted|This operation was aborted|socket hang up|[\w.]+ is not (defined|a function|iterable)$)/;
const LATIN = new Set(['en', 'fr', 'de', 'es-419', 'pt-BR', 'it']);
/** `reading`: the text says why something could not be read, not why what the person did failed. */
export function readable(text: string, language: string, reading = false): string {
  const own = language === 'zh-CN' ? 'zh' : language;
  const raw = RAW.test(text) || (own in failed && !LATIN.has(own) && !/[^\x00-\x7f]/.test(text) && /\w/.test(text));
  const words = reading ? unread : failed;
  return raw ? (words[own] ?? words.en!)(text) : text;
}
export const retryLabel = (language: string): string => retry[language === 'zh-CN' ? 'zh' : language] ?? retry.en;
export const closeLabel = (language: string): string => close[language === 'zh-CN' ? 'zh' : language] ?? close.en;
