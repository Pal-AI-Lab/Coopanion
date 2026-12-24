const close: Record<string, string> = {
  zh: '关闭', en: 'Close', 'zh-Hant': '關閉', ja: '閉じる', ko: '닫기',
  fr: 'Fermer', de: 'Schließen', 'es-419': 'Cerrar', 'pt-BR': 'Fechar', it: 'Chiudi', ru: 'Закрыть',
};
const retry: Record<string, string> = {
  zh: '重试', en: 'Retry', 'zh-Hant': '重試', ja: '再試行', ko: '다시 시도',
  fr: 'Réessayer', de: 'Erneut versuchen', 'es-419': 'Reintentar', 'pt-BR': 'Tentar novamente', it: 'Riprova', ru: 'Повторить',
};
export const retryLabel = (language: string): string => retry[language === 'zh-CN' ? 'zh' : language] ?? retry.en;
export const closeLabel = (language: string): string => close[language === 'zh-CN' ? 'zh' : language] ?? close.en;
