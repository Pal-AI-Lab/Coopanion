import type { Translation } from 'cortico/core/language.ts';
import type { CuaText } from './index.ts';

const de: Translation<CuaText> = {
  ask: {
    eachTurn: (who: string) => `${who} möchte deinen Computer benutzen: auf den Bildschirm schauen und Maus und Tastatur verwenden. Ist das diesmal okay?`,
    once: (who: string, minutes: number) => `${who} möchte deine Maus und Tastatur benutzen. Okay für die nächsten ${minutes} Minuten?`,
    acting: (who: string) => `${who} möchte deine Maus und Tastatur benutzen. Ist das diesmal okay?`,
    caption: 'Computersteuerung',
    yes: 'Ja',
    no: 'Diesmal nicht',
    terminal: {
      type: (who: string, window: string, text: string, minutes: number) => `${who} möchte im Terminalfenster „${window}“ eingeben:\n${text}\nDie Eingabe kann als Befehl ausgeführt werden. Nach einem Ja wird bei Eingaben und Tasten in Terminalfenstern und bei win+r ${minutes} Min. lang nicht mehr gefragt. Ist das okay?`,
      key: (who: string, window: string, keys: string, minutes: number) => `${who} möchte im Terminalfenster „${window}“ ${keys} drücken. Nach einem Ja wird bei Eingaben und Tasten in Terminalfenstern und bei win+r ${minutes} Min. lang nicht mehr gefragt. Ist das okay?`,
      runBox: (who: string, keys: string, minutes: number) => `${who} möchte ${keys} drücken, um das Ausführen-Fenster zu öffnen; es kann Programme starten oder Befehle ausführen. Nach einem Ja wird bei Eingaben und Tasten in Terminalfenstern und bei win+r ${minutes} Min. lang nicht mehr gefragt. Ist das okay?`,
    },
  },

  preflight: {
    noDisplay: 'Die Computersteuerung braucht unter Linux X11 (oder XWayland unter Wayland): DISPLAY ist nicht gesetzt.',
    unsupported: 'Die Computersteuerung läuft nur unter Windows, macOS und Linux.',
  },

  console: {
    engine: 'Eingabe-Engine',
    screen: (w: number, h: number) => `Bildschirm ${w}×${h}`,
    onDemand: 'Startet bei Bedarf',
    exited: (code: number | null) => `Der Engine-Prozess wurde beendet (Exit-Code ${code})`,
    allowed: 'Erlaubt',
    viewOnly: 'Nur schauen',
    asking: 'Fragt',
    levels: { 'ask-each-turn': 'Jede Runde', 'ask-before-acting': 'Vor dem Handeln', 'ask-once': (minutes: number) => `Einmal pro ${minutes} Min.`, 'never-ask': 'Nie' },
  },

  config: {
    group: 'Computersteuerung',
    screenshots: 'Screenshots',
    levels: { 'ask-each-turn': 'Jede Runde', 'ask-before-acting': 'Vor dem Handeln', 'ask-once': 'Einmal', 'never-ask': 'Nie' },
    enabled: { title: 'Coo diesen Computer benutzen lassen' },
    risksConfirmed: { title: 'Risiken bestätigt', description: 'Eingeschaltet aktiviert die Hover-Schaltfläche die Computersteuerung direkt, ohne die Risiken erneut zu zeigen.' },
    control: { title: 'Maus und Tastatur erlauben' },
    permission: { title: 'Wann du gefragt wirst', description: 'Vor Eingaben in einem Terminalfenster oder Win+R wird einmal gesondert gefragt, dann nicht mehr, solange das Ja gilt.' },
    grantMinutes: { title: 'Ein Ja gilt', suffix: 'Min.' },
    skipTerminalAsk: { title: 'Rückfrage vor Terminal und Ausführen abschalten', description: 'Eingeschaltet gilt auch für Eingaben in einem Terminalfenster und Win+R „Wann du gefragt wirst“. Mit „Nie“ kann Coo Befehle direkt ausführen.' },
    userIdleMs: { title: 'Dir den Vortritt lassen für' },
    maxYieldWaitMs: { title: 'Längste Wartezeit auf dich', description: '0 = kein Warten.' },
    maxWidth: { title: 'Maximale Screenshot-Breite' },
    maxHeight: { title: 'Maximale Screenshot-Höhe' },
    quality: { title: 'Screenshot-Qualität' },
    afterAction: { title: 'Screenshot nach jeder Aktion' },
    settleMs: { title: 'Wartezeit vor dem Screenshot' },
  },
};

export default de;
