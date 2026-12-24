import type { en } from './strings.ts';

export const cooText: Partial<typeof en> = {
  description: (names: readonly string[]) => `Um único módulo para ${names.join(', ')}; a URL base indica qual serviço é e qual protocolo ele usa. O raciocínio tem quatro níveis.`,
  tiers: { off: 'Sem raciocínio', low: 'Raciocínio · rápido', high: 'Raciocínio · padrão', max: 'Raciocínio · máximo' },
  protocol: 'Protocolo',
  protocolHint: 'Por padrão, conforme a URL: um serviço da lista usa o próprio protocolo e qualquer outra URL usa responses. responses: POST <URL>/responses; chat: POST <URL>/chat/completions; anthropic: a Messages API, com a URL antes de /v1; gemini: a Gemini API, com a URL antes de /models.',
  badProtocol: (protocols: string) => `O protocolo deve ser um de ${protocols}`,
  httpRemote: "Um endereço remoto precisa usar https: http não é criptografado, então a API Key e a conversa trafegariam em texto puro. Endereços deste computador ou da rede local podem usar http.",
  layout: { connection: 'Conexão', model: 'Modelo', pricing: 'Preços', advanced: 'Configurações avançadas', generation: 'Geração', requests: 'Requisições', key: 'Chave' },
  chatgpt: {
    panel: 'Conta do ChatGPT',
    signedOut: 'Sem login no ChatGPT',
    returnToApp: 'O app mostra o resultado do login. Você pode fechar esta aba.',
    go: 'Continuar com o ChatGPT',
    quota: 'As solicitações contam no plano do ChatGPT da conta; fique de olho na cota.',
    waiting: 'Termine o login no navegador…',
    saveFirst: 'Salve a conexão para entrar',
    signOut: 'Sair',
    failed: (why: string) => `Falha no login: ${why}`,
    reasons: { account_mismatch: 'esta é outra conta do ChatGPT; para usá-la, adicione um novo provedor e entre por ele', registration_incomplete: 'o ChatGPT não concluiu o registro do aplicativo; tente de novo', network_error: 'não foi possível acessar o serviço de login do ChatGPT; verifique sua rede', discovery_failed: 'não foi possível ler a configuração de login do ChatGPT; tente mais tarde', invalid_id_token: 'não foi possível verificar a identidade retornada pelo ChatGPT; tente de novo', access_denied: 'o acesso não foi concedido', plan_not_granted: 'a conta não permitiu usar o plano do ChatGPT', invalid_token_response: 'o serviço respondeu, mas o formato da resposta é incompatível', unsupported_country_region_territory: 'sua região não é atendida por este serviço; regiões atendidas: https://developers.openai.com/api/docs/supported-countries', timeout: 'o login no navegador expirou' },
  },
};
