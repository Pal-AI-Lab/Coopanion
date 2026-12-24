import type { en } from './strings.ts';

export const cooText: Partial<typeof en> = {
  description: (names: readonly string[]) => `Ein Modul für ${names.join(', ')}; die Basis-URL bestimmt, welcher Dienst es ist und welches Protokoll er nutzt. Denken hat vier Stufen.`,
  tiers: { off: 'Kein Denken', low: 'Denken · schnell', high: 'Denken · Standard', max: 'Denken · maximal' },
  protocol: 'Protokoll',
  protocolHint: 'Standardmäßig nach der URL: Ein aufgeführter Dienst nutzt sein eigenes Protokoll, jede andere URL nutzt responses. responses: POST <URL>/responses; chat: POST <URL>/chat/completions; anthropic: die Messages API, mit der URL vor /v1; gemini: die Gemini API, mit der URL vor /models.',
  badProtocol: (protocols: string) => `Das Protokoll muss eines von ${protocols} sein`,
  httpRemote: "Eine entfernte Adresse muss https verwenden: http ist unverschlüsselt, API Key und Unterhaltung gingen im Klartext übers Netz. Adressen auf diesem Computer oder im lokalen Netz dürfen http verwenden.",
  layout: { connection: 'Verbindung', model: 'Modell', pricing: 'Preise', advanced: 'Erweiterte Einstellungen', generation: 'Generierung', requests: 'Anfragen', key: 'Schlüssel' },
  chatgpt: {
    panel: 'ChatGPT-Konto',
    signedOut: 'Nicht bei ChatGPT angemeldet',
    returnToApp: 'Das Ergebnis der Anmeldung steht in der App. Dieser Tab kann geschlossen werden.',
    go: 'Weiter mit ChatGPT',
    quota: 'Anfragen zählen zum ChatGPT-Tarif des Kontos; behalte das Kontingent im Blick.',
    waiting: 'Anmeldung im Browser abschließen…',
    saveFirst: 'Zum Anmelden zuerst speichern',
    signOut: 'Abmelden',
    failed: (why: string) => `Anmeldung fehlgeschlagen: ${why}`,
    reasons: { account_mismatch: 'das ist ein anderes ChatGPT-Konto; füge dafür einen neuen Anbieter hinzu und melde dich dort an', registration_incomplete: 'ChatGPT hat die Registrierung der App nicht abgeschlossen; versuche es erneut', network_error: 'der Anmeldedienst von ChatGPT ist nicht erreichbar; prüfe dein Netzwerk', discovery_failed: 'die Anmeldekonfiguration von ChatGPT konnte nicht gelesen werden; versuche es später erneut', invalid_id_token: 'die von ChatGPT gemeldete Identität konnte nicht geprüft werden; versuche es erneut', access_denied: 'der Zugriff wurde nicht erlaubt', plan_not_granted: 'das Konto hat die Nutzung seines ChatGPT-Tarifs nicht erlaubt', invalid_token_response: 'der Dienst hat geantwortet, aber das Antwortformat ist nicht kompatibel', unsupported_country_region_territory: 'deine Region wird von diesem Dienst nicht unterstützt; unterstützte Regionen: https://developers.openai.com/api/docs/supported-countries', timeout: 'die Anmeldung im Browser ist abgelaufen' },
  },
};
