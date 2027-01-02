import type { Translation } from 'cortico/core/language.ts';
import type { CuaText } from './index.ts';

const it: Translation<CuaText> = {
  ask: {
    eachTurn: (who: string) => `${who} vuole usare il tuo computer: guardare lo schermo e usare mouse e tastiera. Va bene per questa volta?`,
    once: (who: string, minutes: number) => `${who} vuole usare il tuo mouse e la tua tastiera. Va bene per i prossimi ${minutes} minuti?`,
    acting: (who: string) => `${who} vuole usare il tuo mouse e la tua tastiera. Va bene per questa volta?`,
    caption: 'Controllo del computer',
    yes: 'Sì',
    no: 'Non stavolta',
    terminal: {
      type: (who: string, window: string, text: string, minutes: number) => `${who} vuole scrivere nella finestra del terminale «${window}»:\n${text}\nCiò che viene scritto può essere eseguito come comando. Dopo un sì, per ${minutes} min non chiede più per scrivere o premere tasti in un terminale né per win+r. Va bene?`,
      key: (who: string, window: string, keys: string, minutes: number) => `${who} vuole premere ${keys} nella finestra del terminale «${window}». Dopo un sì, per ${minutes} min non chiede più per scrivere o premere tasti in un terminale né per win+r. Va bene?`,
      runBox: (who: string, keys: string, minutes: number) => `${who} vuole premere ${keys} per aprire la finestra Esegui, che può avviare programmi o eseguire comandi. Dopo un sì, per ${minutes} min non chiede più per scrivere o premere tasti in un terminale né per win+r. Va bene?`,
    },
  },

  preflight: {
    noDisplay: 'Il controllo del computer richiede X11 su Linux (o XWayland sotto Wayland): DISPLAY non è impostato.',
    unsupported: 'Il controllo del computer funziona solo su Windows, macOS e Linux.',
  },

  console: {
    engine: 'Motore di input',
    screen: (w: number, h: number) => `Schermo ${w}×${h}`,
    onDemand: 'Si avvia quando serve',
    exited: (code: number | null) => `Il processo del motore è terminato (codice di uscita ${code})`,
    allowed: 'Consentito',
    viewOnly: 'Solo guardare',
    asking: 'Chiede',
    levels: { 'ask-each-turn': 'Ogni turno', 'ask-before-acting': 'Prima di agire', 'ask-once': (minutes: number) => `Una volta ogni ${minutes} min`, 'never-ask': 'Mai' },
  },

  config: {
    group: 'Controllo del computer',
    screenshots: 'Screenshot',
    levels: { 'ask-each-turn': 'Ogni turno', 'ask-before-acting': 'Prima di agire', 'ask-once': 'Una volta', 'never-ask': 'Mai' },
    enabled: { title: 'Lascia che Coo usi questo computer' },
    risksConfirmed: { title: 'Rischi confermati', description: "Se attivo, il pulsante al passaggio attiva direttamente il controllo del computer, senza mostrare di nuovo i rischi." },
    control: { title: 'Consenti mouse e tastiera' },
    permission: { title: 'Quando chiederti', description: 'Prima di scrivere in un terminale o premere Win+R chiede una volta a parte, poi non più finché il sì è valido.' },
    grantMinutes: { title: 'Un sì vale', suffix: 'min' },
    skipTerminalAsk: { title: 'Disattiva la domanda prima del terminale e di Esegui', description: 'Se attivo, anche scrivere in un terminale e premere Win+R seguono «Quando chiederti». Con «Mai», Coo può eseguire comandi direttamente.' },
    userIdleMs: { title: 'Lasciarti il passo per' },
    maxYieldWaitMs: { title: 'Attesa massima per te', description: '0 = nessuna attesa.' },
    maxWidth: { title: 'Larghezza massima screenshot' },
    maxHeight: { title: 'Altezza massima screenshot' },
    quality: { title: 'Qualità screenshot' },
    afterAction: { title: 'Screenshot dopo ogni azione' },
    settleMs: { title: 'Attesa prima dello screenshot' },
  },
};

export default it;
