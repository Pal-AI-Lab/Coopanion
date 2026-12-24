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
/** A program's own message, a code or an untranslated line: what a person can read comes first, the original after it. */
const RAW = /^(HTTP \d|E[A-Z]{3,}\b|\w*(Error|Exception)\b|fetch failed|spawn |connect |request to |getaddrinfo )/;
const LATIN = new Set(['en', 'fr', 'de', 'es-419', 'pt-BR', 'it']);
export function readable(text: string, language: string): string {
  const own = language === 'zh-CN' ? 'zh' : language;
  const raw = RAW.test(text) || (own in failed && !LATIN.has(own) && !/[^\x00-\x7f]/.test(text) && /\w/.test(text));
  return raw ? (failed[own] ?? failed.en!)(text) : text;
}
export const retryLabel = (language: string): string => retry[language === 'zh-CN' ? 'zh' : language] ?? retry.en;
export const closeLabel = (language: string): string => close[language === 'zh-CN' ? 'zh' : language] ?? close.en;
