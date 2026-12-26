import type { en } from './strings.ts';

export const cooText: Partial<typeof en> = {
  description: (names: readonly string[]) => `一個模組連接 ${names.join('、')}；依 API 位址判斷是哪一家、走哪種協定。思考可調整四段。`,
  tiers: { off: '不思考', low: '思考 · 快', high: '思考 · 標準', max: '思考 · 最深' },
  protocol: '協定',
  protocolHint: '預設依位址選擇：列出的服務使用它自己的協定，其他位址使用 responses。responses：POST <位址>/responses；chat：POST <位址>/chat/completions；anthropic：Messages API，位址填寫 /v1 之前的部分；gemini：Gemini API，位址填寫 /models 之前的部分。',
  badProtocol: (protocols: string) => `協定只能是 ${protocols}`,
  httpRemote: "遠端位址只能用 https：http 不加密，API Key 和對話會以明文傳輸。本機和區域網路的位址可以用 http。",
  layout: { connection: '連線', model: '模型', pricing: '成本與計價', advanced: '進階設定', generation: '生成參數', requests: '請求', key: '金鑰' },
  chatgpt: {
    panel: 'ChatGPT 帳號',
    signedOut: '未登入 ChatGPT',
    returnToApp: '登入結果會在應用程式裡顯示，可以關閉這個頁面。',
    go: '使用 ChatGPT 繼續',
    quota: '請求計入該帳號的 ChatGPT 方案用量，請自行留意額度。',
    waiting: '請在瀏覽器中完成登入…',
    saveFirst: '儲存後才能登入',
    signOut: '登出',
    failed: (why: string) => `登入失敗：${why}`,
    reasons: { account_mismatch: '這是另一個 ChatGPT 帳號；要使用它，請新增一個供應商再登入', registration_incomplete: 'ChatGPT 沒有完成應用程式登記，請重試', network_error: '連不上 ChatGPT 的登入服務，請檢查網路', discovery_failed: '讀不到 ChatGPT 的登入設定，請稍後再試', invalid_id_token: '無法核實 ChatGPT 傳回的身分，請重試', access_denied: '沒有同意授權', plan_not_granted: '這個帳號沒有授權使用 ChatGPT 方案', invalid_token_response: '服務已回應，但回應格式不相容', unsupported_country_region_territory: '所在地區不受該服務支援；支援的地區見 https://developers.openai.com/api/docs/supported-countries', timeout: '瀏覽器裡的登入逾時了' },
  },
};
