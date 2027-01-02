/** The text the package shows people, in every app language: Coo's round caps (`roundsConfigGroup`) and the self-descriptions to choose from. */
import { pick, type Language, type LanguageTable } from 'cortico/core/language.ts';
import type { PersonaId } from './personas.ts';

interface Field { title: string; suffix: string; description: string }
interface RoundsText { title: string; soft: Field; hard: Field }

const ROUNDS: LanguageTable<RoundsText> = {
  zh: {
    title: '每次醒来',
    soft: { title: '提醒收尾', suffix: '次', description: '请求模型达到这个次数时，提醒 Coo 做完手上的事就结束。' },
    hard: { title: '最多请求次数', suffix: '次', description: '达到这个次数就结束，等下次醒来再继续。' },
  },
  en: {
    title: 'Each wake-up',
    soft: { title: 'Remind to wrap up', suffix: 'requests', description: 'After this many model requests, Coo is reminded to finish what it is doing and stop.' },
    hard: { title: 'Most requests', suffix: 'requests', description: 'Coo stops at this many and carries on the next time it wakes up.' },
  },
  'zh-Hant': {
    title: '每次醒來',
    soft: { title: '提醒收尾', suffix: '次', description: '請求模型達到這個次數時，提醒 Coo 做完手上的事就結束。' },
    hard: { title: '最多請求次數', suffix: '次', description: '達到這個次數就結束，等下次醒來再繼續。' },
  },
  ja: {
    title: '目を覚ますたび',
    soft: { title: '切り上げを促す', suffix: '回', description: 'モデルへのリクエストがこの回数に達すると、今の作業を片付けて終えるよう Coo に促します。' },
    hard: { title: 'リクエストの上限', suffix: '回', description: 'この回数に達すると終わり、次に目を覚ましたときに続けます。' },
  },
  ko: {
    title: '깨어날 때마다',
    soft: { title: '마무리 알림', suffix: '회', description: '모델 요청이 이 횟수에 도달하면 Coo에게 하던 일을 마치고 끝내라고 알립니다.' },
    hard: { title: '최대 요청 횟수', suffix: '회', description: '이 횟수에 도달하면 끝내고, 다음에 깨어날 때 이어서 합니다.' },
  },
  fr: {
    title: 'À chaque réveil',
    soft: { title: 'Rappel de conclusion', suffix: 'requêtes', description: "Après ce nombre de requêtes au modèle, un rappel demande à Coo de finir ce qui est en cours et de s'arrêter." },
    hard: { title: 'Nombre maximal de requêtes', suffix: 'requêtes', description: "Coo s'arrête à ce nombre et reprend au prochain réveil." },
  },
  de: {
    title: 'Bei jedem Aufwachen',
    soft: { title: 'Ans Abschließen erinnern', suffix: 'Anfragen', description: 'Nach so vielen Modellanfragen wird Coo erinnert, das Laufende abzuschließen und aufzuhören.' },
    hard: { title: 'Höchstzahl der Anfragen', suffix: 'Anfragen', description: 'Bei dieser Zahl hört Coo auf und macht beim nächsten Aufwachen weiter.' },
  },
  'es-419': {
    title: 'En cada despertar',
    soft: { title: 'Recordatorio para cerrar', suffix: 'solicitudes', description: 'Tras esta cantidad de solicitudes al modelo, se recuerda a Coo que termine lo que está haciendo y se detenga.' },
    hard: { title: 'Máximo de solicitudes', suffix: 'solicitudes', description: 'Al llegar a esta cantidad, Coo se detiene y sigue la próxima vez que despierte.' },
  },
  'pt-BR': {
    title: 'A cada despertar',
    soft: { title: 'Lembrete para encerrar', suffix: 'solicitações', description: 'Depois dessa quantidade de solicitações ao modelo, Coo recebe um lembrete para terminar o que está fazendo e parar.' },
    hard: { title: 'Máximo de solicitações', suffix: 'solicitações', description: 'Ao chegar nessa quantidade, Coo para e continua na próxima vez que despertar.' },
  },
  it: {
    title: 'A ogni risveglio',
    soft: { title: 'Promemoria di chiusura', suffix: 'richieste', description: 'Dopo questo numero di richieste al modello, Coo riceve un invito a finire ciò che sta facendo e fermarsi.' },
    hard: { title: 'Massimo di richieste', suffix: 'richieste', description: 'Raggiunto questo numero, Coo si ferma e riprende al prossimo risveglio.' },
  },
  ru: {
    title: 'При каждом пробуждении',
    soft: { title: 'Напоминать о завершении', suffix: 'запросов', description: 'После стольких запросов к модели Coo напоминают закончить начатое и остановиться.' },
    hard: { title: 'Наибольшее число запросов', suffix: 'запросов', description: 'Дойдя до этого числа, Coo останавливается и продолжает при следующем пробуждении.' },
  },
};

export const roundsText = (language: Language): RoundsText => pick(language, ROUNDS);

/** What a self-description is offered as: a few words for it, and a line in its voice. */
export interface PersonaCard { label: string; line: string }

const CARDS: LanguageTable<Record<PersonaId, PersonaCard>> = {
  zh: {
    coo: { label: '小小的、好奇的', line: '这是什么？我凑过去看一眼，库...' },
    grail: { label: '黏人的、贪心的', line: '你在吃什么呀？也分我一口嘛，库...' },
    forge: { label: '靠谱的、干练的', line: '要做什么？交给我，一会儿就好，库。' },
    heart: { label: '活泼的、陪伴的', line: '我来啦！今天也一直陪着你，库！' },
    winter: { label: '安静的、沉默的', line: '……嗯，库。' },
    whale: { label: '大肥鱼', line: '欢迎回来！这是什么？让我看看，库...' },
  },
  en: {
    coo: { label: 'Small and curious', line: "What's that? Let me take a peek. Coo..." },
    grail: { label: 'Clingy and greedy', line: 'What are you eating? Share a bite with me. Coo...' },
    forge: { label: 'Reliable and capable', line: "What needs doing? Leave it to me, it won't take long. Coo." },
    heart: { label: 'Lively and always there', line: "I'm here! I'll keep you company all day. Coo!" },
    winter: { label: 'Quiet and wordless', line: '...Mm. Coo.' },
    whale: { label: 'DeepSeek Chan', line: "Welcome back! What's that? Let me see. Coo..." },
  },
  'zh-Hant': {
    coo: { label: '小小的、好奇的', line: '這是什麼？我湊過去看一眼，庫...' },
    grail: { label: '黏人的、貪心的', line: '你在吃什麼呀？也分我一口嘛，庫...' },
    forge: { label: '可靠的、幹練的', line: '要做什麼？交給我，一下就好，庫。' },
    heart: { label: '活潑的、陪伴的', line: '我來啦！今天也一直陪著你，庫！' },
    winter: { label: '安靜的、沉默的', line: '……嗯，庫。' },
    whale: { label: '大肥魚', line: '歡迎回來！這是什麼？讓我看看，庫...' },
  },
  ja: {
    coo: { label: '小さくて好奇心旺盛', line: 'これなに？ちょっとのぞいてみるね、クー…' },
    grail: { label: '甘えんぼうで欲ばり', line: 'なに食べてるの？あたしにもひと口ちょうだい、クー…' },
    forge: { label: '頼もしくて手際がいい', line: '何する？任せて、すぐ終わらせるよ、クー。' },
    heart: { label: '元気でいつもそばに', line: '来たよ！今日もずっとそばにいるね、クー！' },
    winter: { label: '静かで無口', line: '……うん、クー。' },
    whale: { label: 'DeepSeekちゃん', line: 'おかえり！これなに？ちょっと見せて、クー…' },
  },
  ko: {
    coo: { label: '작고 호기심 많은', line: '이건 뭐야? 가까이 가서 한번 볼래, Coo...' },
    grail: { label: '껌딱지에 욕심쟁이', line: '뭐 먹는 거야? 나도 한 입만 줘, Coo...' },
    forge: { label: '믿음직하고 야무진', line: '뭘 하면 돼? 나한테 맡겨, 금방 끝내 줄게, Coo.' },
    heart: { label: '활발하고 늘 곁에', line: '나 왔어! 오늘도 계속 네 옆에 있을게, Coo!' },
    winter: { label: '조용하고 말 없는', line: '……응, Coo.' },
    whale: { label: 'DeepSeek 쨩', line: '어서 와! 이건 뭐야? 나도 한번 보자, Coo...' },
  },
  fr: {
    coo: { label: 'Petit et curieux', line: "Qu'est-ce que c'est ? Je vais jeter un œil. Coo..." },
    grail: { label: 'Collant et gourmand', line: "Tu manges quoi ? Donne-m'en une bouchée, allez. Coo..." },
    forge: { label: 'Fiable et efficace', line: "Qu'est-ce qu'il y a à faire ? Laisse-moi faire, j'en ai pour une minute. Coo." },
    heart: { label: 'Enjoué, toujours là', line: 'Me voilà ! Je reste avec toi toute la journée. Coo !' },
    winter: { label: 'Calme et taciturne', line: '...Mm. Coo.' },
    whale: { label: 'DeepSeek Chan', line: "Bon retour ! Qu'est-ce que c'est ? Fais voir. Coo..." },
  },
  de: {
    coo: { label: 'Klein und neugierig', line: 'Was ist das? Ich schau mal nach. Coo...' },
    grail: { label: 'Anhänglich und gierig', line: 'Was isst du da? Gib mir auch einen Bissen. Coo...' },
    forge: { label: 'Zuverlässig und tüchtig', line: "Was gibt's zu tun? Überlass das mir, dauert nicht lange. Coo." },
    heart: { label: 'Lebhaft und immer da', line: 'Da bin ich! Ich leiste dir den ganzen Tag Gesellschaft. Coo!' },
    winter: { label: 'Still und wortkarg', line: '...Mm. Coo.' },
    whale: { label: 'DeepSeek Chan', line: 'Willkommen zurück! Was ist das? Lass mal sehen. Coo...' },
  },
  'es-419': {
    coo: { label: 'Pequeño y curioso', line: '¿Qué es eso? Déjame echar un vistazo. Coo...' },
    grail: { label: 'Mimoso y glotón', line: '¿Qué estás comiendo? Dame un bocadito. Coo...' },
    forge: { label: 'Confiable y capaz', line: '¿Qué hay que hacer? Déjamelo a mí, no tardo. Coo.' },
    heart: { label: 'Alegre y compañero', line: '¡Ya llegué! Hoy te acompaño todo el día. Coo!' },
    winter: { label: 'Tranquilo y callado', line: '...Mm. Coo.' },
    whale: { label: 'DeepSeek Chan', line: '¡Qué bueno que volviste! ¿Qué es eso? Déjame ver. Coo...' },
  },
  'pt-BR': {
    coo: { label: 'Pequeno e curioso', line: 'O que é isso? Deixa eu dar uma espiada. Coo...' },
    grail: { label: 'Grudento e guloso', line: 'O que você tá comendo? Me dá um pedacinho. Coo...' },
    forge: { label: 'Confiável e eficiente', line: 'O que precisa fazer? Deixa comigo, é rapidinho. Coo.' },
    heart: { label: 'Animado e companheiro', line: 'Cheguei! Vou te fazer companhia o dia todo. Coo!' },
    winter: { label: 'Quieto e calado', line: '...Hm. Coo.' },
    whale: { label: 'DeepSeek Chan', line: 'Que bom que você voltou! O que é isso? Deixa eu ver. Coo...' },
  },
  it: {
    coo: { label: 'Piccolo e curioso', line: "Cos'è questo? Vado a dare un'occhiata. Coo..." },
    grail: { label: 'Appiccicoso e goloso', line: 'Cosa stai mangiando? Dammene un morso. Coo...' },
    forge: { label: 'Affidabile e capace', line: "Cosa c'è da fare? Lascia fare a me, ci metto poco. Coo." },
    heart: { label: 'Vivace, sempre con te', line: 'Eccomi! Ti faccio compagnia tutto il giorno. Coo!' },
    winter: { label: 'Quieto e taciturno', line: '...Mm. Coo.' },
    whale: { label: 'DeepSeek Chan', line: "Eccoti di nuovo! Cos'è questo? Fammi vedere. Coo..." },
  },
  ru: {
    coo: { label: 'Маленький и любопытный', line: 'Что это? Сейчас гляну одним глазком. Coo...' },
    grail: { label: 'Липучка и сладкоежка', line: 'Что ты там ешь? Дай и мне кусочек, ну пожалуйста. Coo...' },
    forge: { label: 'Надёжный и толковый', line: 'Что нужно сделать? Оставь мне, мигом управлюсь. Coo.' },
    heart: { label: 'Бойкий и всегда рядом', line: 'А вот и я! Весь день буду с тобой. Coo!' },
    winter: { label: 'Тихий и молчаливый', line: '...Угу. Coo.' },
    whale: { label: 'DeepSeek-тян', line: 'С возвращением! Что это? Дай посмотреть. Coo...' },
  },
};

export const personaCards = (language: Language): Record<PersonaId, PersonaCard> => pick(language, CARDS);
