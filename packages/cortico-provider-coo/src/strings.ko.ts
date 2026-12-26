import type { en } from './strings.ts';

export const cooText: Partial<typeof en> = {
  description: (names: readonly string[]) => `모듈 하나로 ${names.join(', ')}에 연결합니다. 기본 URL로 어느 서비스인지, 어떤 프로토콜을 쓰는지 판단합니다. 추론은 네 단계로 조절할 수 있습니다.`,
  tiers: { off: '추론 안 함', low: '추론 · 빠름', high: '추론 · 표준', max: '추론 · 최대' },
  protocol: '프로토콜',
  protocolHint: '기본값은 URL에 따라 정해집니다. 목록에 있는 서비스는 자체 프로토콜을, 그 밖의 URL은 responses를 씁니다. responses: POST <URL>/responses, chat: POST <URL>/chat/completions, anthropic: Messages API이며 URL은 /v1 앞부분까지, gemini: Gemini API이며 URL은 /models 앞부분까지 입력합니다.',
  badProtocol: (protocols: string) => `프로토콜은 ${protocols} 중 하나여야 합니다`,
  httpRemote: "원격 주소는 https만 쓸 수 있습니다. http는 암호화되지 않아 API Key와 대화가 평문으로 전송됩니다. 이 컴퓨터나 로컬 네트워크의 주소는 http를 써도 됩니다.",
  layout: { connection: '연결', model: '모델', pricing: '가격', advanced: '고급 설정', generation: '생성', requests: '요청', key: '키' },
  chatgpt: {
    panel: 'ChatGPT 계정',
    signedOut: 'ChatGPT에 로그인하지 않았습니다',
    returnToApp: '로그인 결과는 앱에 표시됩니다. 이 탭은 닫아도 됩니다.',
    go: 'ChatGPT로 계속하기',
    quota: '요청은 해당 계정의 ChatGPT 요금제 사용량에 포함됩니다. 남은 한도를 직접 확인하세요.',
    waiting: '브라우저에서 로그인을 완료하세요…',
    saveFirst: '저장한 후 로그인할 수 있습니다',
    signOut: '로그아웃',
    failed: (why: string) => `로그인 실패: ${why}`,
    reasons: { account_mismatch: '다른 ChatGPT 계정입니다. 사용하려면 새 공급자를 추가해 로그인하세요', registration_incomplete: 'ChatGPT에서 앱 등록을 마치지 못했습니다. 다시 시도하세요', network_error: 'ChatGPT 로그인 서비스에 연결할 수 없습니다. 네트워크를 확인하세요', discovery_failed: 'ChatGPT 로그인 설정을 읽지 못했습니다. 잠시 후 다시 시도하세요', invalid_id_token: 'ChatGPT가 보낸 신원 정보를 확인하지 못했습니다. 다시 시도하세요', access_denied: '접근이 허용되지 않았습니다', plan_not_granted: '이 계정에서 ChatGPT 요금제 사용이 허용되지 않았습니다', invalid_token_response: '서비스가 응답했지만 응답 형식이 호환되지 않습니다', unsupported_country_region_territory: '현재 지역은 이 서비스를 지원하지 않습니다. 지원 지역: https://developers.openai.com/api/docs/supported-countries', timeout: '브라우저 로그인 시간이 초과되었습니다' },
  },
};
