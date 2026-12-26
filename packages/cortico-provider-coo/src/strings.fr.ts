import type { en } from './strings.ts';

export const cooText: Partial<typeof en> = {
  description: (names: readonly string[]) => `Un seul module pour ${names.join(', ')} ; l'URL de base indique de quel service il s'agit et quel protocole il utilise. Le raisonnement a quatre niveaux.`,
  tiers: { off: 'Sans raisonnement', low: 'Raisonnement · rapide', high: 'Raisonnement · standard', max: 'Raisonnement · maximal' },
  protocol: 'Protocole',
  protocolHint: "Par défaut, selon l'URL : un service listé utilise son propre protocole, toute autre URL utilise responses. responses : POST <URL>/responses ; chat : POST <URL>/chat/completions ; anthropic : la Messages API, avec l'URL avant /v1 ; gemini : la Gemini API, avec l'URL avant /models.",
  badProtocol: (protocols: string) => `Le protocole doit être l'un de ${protocols}`,
  httpRemote: "Une adresse distante doit utiliser https : http n'est pas chiffré, l'API Key et la conversation circuleraient en clair. Les adresses de cet ordinateur ou du réseau local peuvent utiliser http.",
  layout: { connection: 'Connexion', model: 'Modèle', pricing: 'Tarification', advanced: 'Paramètres avancés', generation: 'Génération', requests: 'Requêtes', key: 'Clé' },
  chatgpt: {
    panel: 'Compte ChatGPT',
    signedOut: 'Non connecté à ChatGPT',
    returnToApp: "L'application affiche le résultat de la connexion. Vous pouvez fermer cet onglet.",
    go: 'Continuer avec ChatGPT',
    quota: "Les requêtes sont décomptées de l'offre ChatGPT du compte ; surveillez son quota.",
    waiting: 'Terminez la connexion dans le navigateur…',
    saveFirst: 'Enregistrez la connexion pour vous connecter',
    signOut: 'Se déconnecter',
    failed: (why: string) => `Échec de la connexion : ${why}`,
    reasons: { account_mismatch: 'c’est un autre compte ChatGPT ; pour l’utiliser, ajoutez un fournisseur et connectez-vous-y', registration_incomplete: 'ChatGPT n’a pas terminé l’enregistrement de l’application ; réessayez', network_error: 'le service de connexion de ChatGPT est injoignable ; vérifiez votre réseau', discovery_failed: 'la configuration de connexion de ChatGPT n’a pas pu être lue ; réessayez plus tard', invalid_id_token: 'l’identité renvoyée par ChatGPT n’a pas pu être vérifiée ; réessayez', access_denied: "l'accès n'a pas été accordé", plan_not_granted: "le compte n'a pas autorisé l'usage de son offre ChatGPT", invalid_token_response: 'le service a répondu, mais le format de la réponse est incompatible', unsupported_country_region_territory: "votre région n'est pas prise en charge par ce service ; régions prises en charge : https://developers.openai.com/api/docs/supported-countries", timeout: 'la connexion dans le navigateur a expiré' },
  },
};
