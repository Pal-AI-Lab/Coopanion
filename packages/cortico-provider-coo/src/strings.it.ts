import type { en } from './strings.ts';

export const cooText: Partial<typeof en> = {
  description: (names: readonly string[]) => `Un solo modulo per ${names.join(', ')}; l'URL di base indica quale servizio è e quale protocollo usa. Il ragionamento ha quattro livelli.`,
  tiers: { off: 'Senza ragionamento', low: 'Ragionamento · veloce', high: 'Ragionamento · standard', max: 'Ragionamento · massimo' },
  protocol: 'Protocollo',
  protocolHint: "Per impostazione predefinita, in base all'URL: un servizio elencato usa il proprio protocollo, ogni altro URL usa responses. responses: POST <URL>/responses; chat: POST <URL>/chat/completions; anthropic: la Messages API, con l'URL prima di /v1; gemini: la Gemini API, con l'URL prima di /models.",
  badProtocol: (protocols: string) => `Il protocollo deve essere uno tra ${protocols}`,
  httpRemote: "Un indirizzo remoto deve usare https: http non è cifrato, quindi l'API Key e la conversazione viaggerebbero in chiaro. Gli indirizzi di questo computer o della rete locale possono usare http.",
  layout: { connection: 'Connessione', model: 'Modello', pricing: 'Prezzi', advanced: 'Impostazioni avanzate', generation: 'Generazione', requests: 'Richieste', key: 'Chiave' },
  chatgpt: {
    panel: 'Account ChatGPT',
    signedOut: 'Accesso a ChatGPT non effettuato',
    returnToApp: "L'app mostra l'esito dell'accesso. Puoi chiudere questa scheda.",
    go: 'Continua con ChatGPT',
    quota: "Le richieste rientrano nel piano ChatGPT dell'account; tieni d'occhio la quota.",
    waiting: "Completa l'accesso nel browser…",
    saveFirst: 'Salva la connessione per accedere',
    signOut: 'Esci',
    failed: (why: string) => `Accesso non riuscito: ${why}`,
    reasons: { account_mismatch: 'è un altro account ChatGPT; per usarlo, aggiungi un nuovo provider e accedi da lì', registration_incomplete: 'ChatGPT non ha completato la registrazione dell’app; riprova', network_error: 'il servizio di accesso di ChatGPT non è raggiungibile; controlla la rete', discovery_failed: 'non è stato possibile leggere la configurazione di accesso di ChatGPT; riprova più tardi', invalid_id_token: 'non è stato possibile verificare l’identità restituita da ChatGPT; riprova', access_denied: "l'accesso non è stato concesso", plan_not_granted: "l'account non ha consentito l'uso del piano ChatGPT", invalid_token_response: 'il servizio ha risposto, ma il formato della risposta non è compatibile', unsupported_country_region_territory: 'la tua regione non è supportata da questo servizio; regioni supportate: https://developers.openai.com/api/docs/supported-countries', timeout: "l'accesso nel browser è scaduto" },
  },
};
