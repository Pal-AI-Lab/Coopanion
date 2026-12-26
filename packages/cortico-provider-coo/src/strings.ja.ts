import type { en } from './strings.ts';

export const cooText: Partial<typeof en> = {
  description: (names: readonly string[]) => `1 つのモジュールで ${names.join('、')} に対応します。ベース URL からどのサービスか、どのプロトコルを使うかを判断します。思考は 4 段階で調整できます。`,
  tiers: { off: '思考なし', low: '思考 · 速い', high: '思考 · 標準', max: '思考 · 最も深い' },
  protocol: 'プロトコル',
  protocolHint: '既定では URL で決まります。一覧にあるサービスはそれぞれのプロトコルを、それ以外の URL は responses を使います。responses：POST <URL>/responses、chat：POST <URL>/chat/completions、anthropic：Messages API（URL は /v1 より前の部分）、gemini：Gemini API（URL は /models より前の部分）。',
  badProtocol: (protocols: string) => `プロトコルは ${protocols} のいずれかにしてください`,
  httpRemote: "リモートのアドレスは https のみ使えます。http は暗号化されず、API Key と会話が平文で送られます。このコンピューターやローカルネットワークのアドレスは http でもかまいません。",
  layout: { connection: '接続', model: 'モデル', pricing: '料金', advanced: '詳細設定', generation: '生成', requests: 'リクエスト', key: 'キー' },
  chatgpt: {
    panel: 'ChatGPT アカウント',
    signedOut: 'ChatGPT にサインインしていません',
    returnToApp: 'サインインの結果はアプリに表示されます。このタブは閉じてかまいません。',
    go: 'ChatGPT で続ける',
    quota: 'リクエストはそのアカウントの ChatGPT プランの利用量に含まれます。残りの枠はご自身で確認してください。',
    waiting: 'ブラウザでサインインを完了してください…',
    saveFirst: '保存するとサインインできます',
    signOut: 'サインアウト',
    failed: (why: string) => `サインインできませんでした：${why}`,
    reasons: { account_mismatch: '別の ChatGPT アカウントです。使うには、新しいプロバイダーを追加してサインインしてください', registration_incomplete: 'ChatGPT でのアプリ登録が完了しませんでした。もう一度お試しください', network_error: 'ChatGPT のサインインサービスに接続できません。ネットワークを確認してください', discovery_failed: 'ChatGPT のサインイン設定を読み込めません。しばらくしてからお試しください', invalid_id_token: 'ChatGPT から返された本人情報を確認できませんでした。もう一度お試しください', access_denied: 'アクセスが許可されませんでした', plan_not_granted: 'このアカウントで ChatGPT プランの利用が許可されませんでした', invalid_token_response: 'サービスは応答しましたが、応答の形式に互換性がありません', unsupported_country_region_territory: 'お住まいの地域はこのサービスに対応していません。対応地域：https://developers.openai.com/api/docs/supported-countries', timeout: 'ブラウザでのサインインがタイムアウトしました' },
  },
};
