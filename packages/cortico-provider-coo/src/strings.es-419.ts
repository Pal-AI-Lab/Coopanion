import type { en } from './strings.ts';

export const cooText: Partial<typeof en> = {
  description: (names: readonly string[]) => `Un solo módulo para ${names.join(', ')}; la URL base indica qué servicio es y qué protocolo usa. El razonamiento tiene cuatro niveles.`,
  tiers: { off: 'Sin razonamiento', low: 'Razonamiento · rápido', high: 'Razonamiento · estándar', max: 'Razonamiento · máximo' },
  protocol: 'Protocolo',
  protocolHint: 'De forma predeterminada, según la URL: un servicio de la lista usa su propio protocolo y cualquier otra URL usa responses. responses: POST <URL>/responses; chat: POST <URL>/chat/completions; anthropic: la Messages API, con la URL anterior a /v1; gemini: la Gemini API, con la URL anterior a /models.',
  badProtocol: (protocols: string) => `El protocolo debe ser uno de ${protocols}`,
  httpRemote: "Una dirección remota debe usar https: http no está cifrado, así que la API Key y la conversación viajarían en texto plano. Las direcciones de esta computadora o de la red local pueden usar http.",
  layout: { connection: 'Conexión', model: 'Modelo', pricing: 'Precios', advanced: 'Configuración avanzada', generation: 'Generación', requests: 'Solicitudes', key: 'Clave' },
  chatgpt: {
    panel: 'Cuenta de ChatGPT',
    signedOut: 'Sin sesión en ChatGPT',
    returnToApp: 'La app muestra el resultado del inicio de sesión. Puedes cerrar esta pestaña.',
    go: 'Continuar con ChatGPT',
    quota: 'Las solicitudes cuentan para el plan de ChatGPT de la cuenta; vigila su cuota.',
    waiting: 'Termina de iniciar sesión en el navegador…',
    saveFirst: 'Guarda la conexión para iniciar sesión',
    signOut: 'Cerrar sesión',
    failed: (why: string) => `No se pudo iniciar sesión: ${why}`,
    reasons: { account_mismatch: 'es otra cuenta de ChatGPT; para usarla, agrega un proveedor nuevo e inicia sesión ahí', registration_incomplete: 'ChatGPT no completó el registro de la aplicación; vuelve a intentarlo', network_error: 'no se pudo conectar con el servicio de inicio de sesión de ChatGPT; revisa tu red', discovery_failed: 'no se pudo leer la configuración de inicio de sesión de ChatGPT; inténtalo más tarde', invalid_id_token: 'no se pudo verificar la identidad que devolvió ChatGPT; vuelve a intentarlo', access_denied: 'no se concedió el acceso', plan_not_granted: 'la cuenta no permitió usar su plan de ChatGPT', invalid_token_response: 'el servicio respondió, pero el formato de la respuesta no es compatible', unsupported_country_region_territory: 'tu región no es compatible con este servicio; regiones admitidas: https://developers.openai.com/api/docs/supported-countries', timeout: 'el inicio de sesión en el navegador expiró' },
  },
};
