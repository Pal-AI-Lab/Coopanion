import type { Translation } from 'cortico/core/language.ts';
import type { CoreText } from './index.ts';

const MAC = process.platform === 'darwin';

const it: Translation<CoreText> = {
  settings: {
    autoUpdate: { title: "Aggiornamenti automatici", description: "Scarica gli aggiornamenti automaticamente e li installa alla chiusura. Disattivando questa opzione, ricerca e download si interrompono subito e gli aggiornamenti già scaricati non vengono installati automaticamente." },
    language: { title: 'Lingua', description: "L'interfaccia e Coo usano questa lingua. Ha effetto subito." },
    telemetry: { title: "Statistiche d'uso anonime", description: "Invia conteggi d'uso e impostazioni, mai le conversazioni, per aiutare a migliorare Coopanion. I campi sono elencati in docs/TELEMETRY.md." },
    contextRing: { title: 'Anello del contesto', description: 'Mostra nella casella di testo della pagina Chat un anello con quanto manca al riordino della conversazione precedente.' },
    roundsSoft: { title: 'Promemoria di chiusura', suffix: 'richieste', description: 'Dopo questo numero di richieste al modello in un risveglio, Coo riceve un invito a finire ciò che sta facendo e chiudere il turno.' },
    roundsHard: { title: 'Richieste per risveglio', suffix: 'richieste', description: 'Il massimo di richieste al modello in un risveglio; raggiunto il limite, il turno finisce.' },
  },

  failure: {
    text: (n: number, status: number, reason: string, advice: string) => `Le mie ultime ${n} richieste al modello non sono riuscite. Errore${status ? ` ${status}` : ''}: ${reason}.${advice && ` ${advice}`}`,
    reasoningReplay: (n: number) => `Le mie ultime ${n} richieste al modello sono fallite: questo servizio richiede che il ragionamento venga rinviato prima di ogni chiamata a uno strumento, e Coopanion lo ha disattivato per lui. Segnalalo agli sviluppatori: https://github.com/Pal-AI-Lab/Coopanion/issues`,
    advice: {
      key: "Controlla l'API Key nella pagina Inizio delle impostazioni, dove puoi testare la connessione.",
      model: 'Controlla il nome del modello nella pagina Inizio delle impostazioni, dove puoi testare la connessione.',
      later: "Il servizio del modello ha dei problemi o sta limitando le richieste; riprova tra un po'.",
    },
    open: 'Apri impostazioni',
    ok: 'OK',
  },

  update: {
    downloading: (v: string) => `È uscita la versione ${v} e si sta scaricando in background; ti avviso quando è pronta.`,
    ready: (v: string) => `La versione ${v} è scaricata. Riavviare per aggiornare ora? Altrimenti si installa la prossima volta che chiudi l'app.`,
    failed: (v: string, why: string) => `La versione ${v} non si è scaricata: ${why}. Puoi scaricarla tu da GitHub.`,
    ok: 'OK', github: 'Scarica da GitHub', install: 'Riavvia e aggiorna', later: 'Più tardi', gotIt: 'OK',
    trouble: 'Qualche problema?', githubByHand: 'Scarica a mano da GitHub',
  },

  quit: "Esci dall'app",

  status: {
    read: 'Legge', browse: 'Sfoglia', memory: 'memoria', find: 'Trova', search: 'Cerca', write: 'Scrive', edit: 'Modifica', append: 'Aggiunge a',
    delete: 'Elimina', moveFile: 'Sposta', save: 'Salva', screen: 'Guarda lo schermo', windows: 'Guarda le finestre aperte', rightClick: 'Fa clic destro', doubleClick: 'Fa doppio clic', click: 'Fa clic',
    move: 'Muove il mouse', drag: 'Trascina', mouseDown: 'Preme il tasto del mouse', mouseUp: 'Rilascia il tasto del mouse', scroll: 'Scorre', focus: 'Cambia finestra', type: 'Digita', key: 'Preme', wait: 'Aspetta',
    alarmSet: 'Imposta una sveglia', alarmList: 'Controlla le sveglie', alarmCancel: 'Annulla una sveglia',
    quoted: (text: string) => `«${text}»`,
    minutesLater: (n: number) => `tra ${n} min`,
  },

  scheme: {
    name: (figure: string, preset: string) => `${figure} · ${preset}`,
    note: (figure: string, preset: string) => `Applicato quando l'animaletto passa a «${preset}» di ${figure}`,
  },

  guide: {
    sources: [['Steam', 'steam'], ['YouTube', 'youtube'], ['Reddit', 'reddit'], ['X', 'x'], ['Instagram', 'instagram'], ['TikTok', 'tiktok'], ['GitHub', 'github'], ['Amici', 'friend'], ['Altrove', 'other'], ['Preferisco non dirlo', 'skip']],
    hello: 'Ciao! Sono Coo, e da ora vivo in fondo al tuo schermo. Coo...',
    helloReply: 'Ciao, Coo!',
    askName: 'Come devo chiamarti?',
    nameSend: 'Chiamami così',
    gotName: (name: string) => `${name}, me lo ricordo!`,
    askSource: 'Dove hai sentito parlare di me?',
    sourceThanks: 'Ah, capisco. Coo...',
    askPersona: 'Secondo te, come dovrei essere...',
    personas: {
      coo: { label: 'Piccolo e curioso', line: "Cos'è questo? Vado a dare un'occhiata. Coo..." },
      grail: { label: 'Appiccicoso e goloso', line: 'Cosa stai mangiando? Dammene un morso. Coo...' },
      forge: { label: 'Affidabile e capace', line: "Cosa c'è da fare? Lascia fare a me, ci metto poco. Coo." },
      heart: { label: 'Vivace, sempre con te', line: 'Eccomi! Ti faccio compagnia tutto il giorno. Coo!' },
      winter: { label: 'Quieto e taciturno', line: '...Mm. Coo.' },
      whale: { label: 'DeepSeek Chan', line: "Eccoti di nuovo! Cos'è questo? Fammi vedere. Coo..." },
    },
    dressHint: { text: 'I colori si cambiano in Guardaroba', dress: 'Guardaroba' },
    askRoam: 'Di solito devo starmene in pace o muovermi tanto? Clicca una scheda per vedere cosa farei.',
    roam: {
      off: { label: 'Resta sul posto', level: 'Basso', line: 'Allora resto al mio posto e mi muovo quando mi chiami.' },
      calm: { label: 'Ogni tanto', level: 'Medio', line: 'Ogni tanto faccio un giretto, ma quasi sempre resto dove sono.' },
      free: { label: 'Spesso', level: 'Alto', line: 'Posso correre dappertutto. Coo...!' },
    },
    roamOk: 'Così',
    roamDone: 'Va bene, farò così.',
    wakeTitle: 'Modalità di risposta',
    askWake: 'Modalità di risposta: quando mi punzecchi, mi accarezzi o mi sollevi, quando devo risponderti?',
    wake: {
      none: { label: 'Tranquillo', note: 'I tocchi vengono annotati e ricevono risposta tutti insieme quando parli tu' },
      poke: { label: 'Predefinito', note: 'Risponde solo ai colpetti' },
      all: { label: 'Attivo', note: 'Risponde a tutti i tocchi' },
    },

    askVendor: (first: string) => `Per chiacchierare con te devo collegarmi a un modello. Quale servizio uso? Nel dubbio, scegli ${first}.`,
    vendorOk: 'Usa questo',
    moreVendors: 'Altri…',
    pickModel: (model: string) => `Di default userò ${model}: costa poco e sa leggere le immagini. Per usare un altro modello, scrivi invece il suo nome.`,
    modelOk: 'Usa questo',
    askKey: (name: string) => `Incolla qui la tua API Key di ${name}. Si paga in base all'uso, quindi tieni d'occhio i token.`,
    keySend: 'Collega',
    keyLink: (name: string) => `Non hai ancora una chiave? Ottienine una da ${name}`,
    keyLater: 'Più tardi',
    connecting: 'Connessione…',
    keyOk: (name: string, model: string) => `Collegamento a ${name} riuscito${model ? ` (${model})` : ''}! Ora posso parlare. Coo...`,
    keyFail: (why: string) => `Connessione non riuscita: ${why}. La chiave è completa, e c'è ancora credito sull'account? Prova a incollarla di nuovo.`,
    chatgptAsk: "Premi il pulsante qui sotto e accedi al tuo account ChatGPT nel browser. Quello che dico rientra nell'uso del tuo piano ChatGPT, quindi tieni d'occhio la tua quota.",
    chatgptGo: 'Continua con ChatGPT',
    chatgptWaiting: "Completa l'accesso nel browser. Ti aspetto qui.",
    chatgptFail: (why: string) => `Accesso non riuscito: ${why}. Riproviamo?`,
    keyAlready: (connection: string) => `Un modello è già collegato (${connection}). Facile. Coo...`,
    keySkipped: "Nessun problema; parlerò quando l'avrai aggiunta. Te lo richiederò più tardi.",

    askModel: (name: string, mb: number) => `Per capire cosa dici devo scaricare un modello di riconoscimento vocale (${name}, circa ${mb} MB). Lo scarico ora?`,
    download: 'Scarica',
    notNow: 'Non ora',
    downloading: 'Sto scaricando il modello vocale. Coo...',
    downloaded: 'Fatto! Ora capisco cosa dici.',
    downloadFail: (why: string) => `Il download non è riuscito: ${why}. Puoi riprovare nella pagina Input vocale delle impostazioni.`,
    modelLater: 'Va bene. Più tardi basta un clic nella pagina Input vocale delle impostazioni per scaricarlo.',
    talk: (hint: string) => `Per parlarmi: ${hint}. `,
    talkOff: "L'input vocale ora è spento; puoi accenderlo nella pagina Input vocale delle impostazioni. ",
    talkType: 'Puoi anche tenere il puntatore su di me e cliccare il pulsante del fumetto accanto a me per scrivere.',
    gotIt: 'Capito',
    buttons: 'Tieni il puntatore su di me e accanto spuntano alcuni pulsanti; con il clic destro vedi gli stessi, più impostazioni, pausa ed esci. Scegli quelli che usi di più; potrai cambiarli dopo nelle impostazioni.',
    ok: 'OK',
    persona: 'Come sono e come parlo è scritto nella pagina Prompt di sistema della finestra delle impostazioni. Per cambiarmi, modificalo lì, oppure dimmelo e lo cambio io.',
    personaMark: 'Prompt di sistema',
    personaOk: 'Ho capito',
    finish: MAC
      ? 'Tutto pronto! La mia icona è anche nella barra dei menu; cliccala per cambiare le impostazioni.'
      : process.platform === 'linux'
        ? "Tutto pronto! Per cambiare le impostazioni, fai clic destro su di me per il menu; se la mia icona è nell'area di notifica, puoi cliccare anche quella."
        : "Tutto pronto! La mia icona è anche nell'area di notifica, in basso a destra nella barra delle applicazioni; cliccala per cambiare le impostazioni.",
    go: 'Andiamo',
    dress: 'Prima vestimi',
    back: 'Indietro',
    next: 'Avanti',
    closed: 'Va bene, fermiamoci qui. Per riascoltare la mia presentazione, apri le impostazioni e clicca «Guida» nella pagina Inizio.',

    askFirst: 'Non ho ancora un modello collegato; potrò parlare quando aggiungerai una API Key. Quale servizio uso?',
    askAgain: 'Ancora nessun modello collegato; aggiungi una API Key e potrò farti compagnia. Quale servizio uso?',
    askLater: 'Più tardi',
    noModel: 'Nessun modello collegato. Collegarne uno ora?',
    noModelGo: 'Collega',
    noModelLater: 'Più tardi',
  },

  steam: {
    disconnected: 'Steam non è collegato.',
    notRunning: 'Impossibile raggiungere Steam: non è in esecuzione.',
    notLetIn: 'Steam ha rifiutato la connessione: l’account in uso potrebbe non avere Coopanion.',
    offline: 'Impossibile raggiungere i server di Steam. Controlla la rete e riprova.',
    stalled: 'Il download è fermo da un minuto; Steam potrebbe averlo messo in pausa.',
    busy: 'Steam è occupato. Riprova tra poco.',
    gone: 'Questo oggetto non è più nel Workshop.',
    denied: 'Steam non permette a questo account di farlo.',
    full: 'L’immagine di anteprima è troppo grande o lo spazio su Steam Cloud è esaurito.',
    disk: 'Spazio su disco insufficiente.',
    refused: (code: number) => `Steam non è riuscito a farlo (errore ${code}).`,
  },
};

export default it;
