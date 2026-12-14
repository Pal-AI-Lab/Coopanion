/**
 * English: text of the Core process that people read: the introduction in the pet's bubble, the notes
 * on failed requests and updates, Coopanion's own settings, and what the status bubble says. The keys
 * are zh.ts's; a language other than zh-Hant reads the top-level keys its file leaves out from here.
 */
import type { CoreText } from './index.ts';

const MAC = process.platform === 'darwin';

const en: CoreText = {
  /** Coopanion's own settings, on the Habits page and in the advanced settings. */
  settings: {
    autoUpdate: { title: "Automatic updates", description: "Download updates automatically and install them when you quit. Turning this off stops checks and downloads immediately and prevents downloaded updates from installing automatically." },
    language: { title: 'Language', description: 'The interface and Coo use this language. Takes effect at once.' },
    telemetry: { title: 'Anonymous usage statistics', description: 'Sends usage counts and settings, never conversations, to help improve Coopanion. The fields are listed in docs/TELEMETRY.md.' },
    contextRing: { title: 'Context ring', description: "Shows a ring in the Chat page's input box with how far the conversation is from being tidied up." },
    roundsSoft: { title: 'Wrap-up reminder', suffix: 'requests', description: 'After this many model requests in one wake-up, Coo is reminded to finish the current task and end the turn.' },
    roundsHard: { title: 'Requests per wake-up', suffix: 'requests', description: 'The most model requests in one wake-up; the turn ends when it is reached.' },
  },

  /** The local browser channel's (Coopanion Edge extension) settings and error text sent to it. */
  browserChannel: {
    enabled: { title: 'Local browser channel', description: 'Let the Coopanion Edge extension reach Coo over a local WebSocket. The server listens only on 127.0.0.1:17789 and requires the token below. On by default.' },
    token: { title: 'Channel token', description: 'The extension must send the same token in its hello. Leave it empty to generate and save one; new connections use a changed token immediately.' },
    pageActions: { title: 'Let Coo act in the page', description: 'Lets Coo click, type, scroll, go back and go forward in the connected Coopanion Edge extension. The same switch in the extension must also be on. Password, card and payment fields are never filled.' },
    actConfirmSeconds: { title: 'Time Coo waits for confirmation', description: 'How many seconds Coo waits for your answer before giving up and stopping when a page action asks you to confirm. Range 60–180 seconds.' },
    escalationSensitivity: { title: 'Side panel wake-up sensitivity', description: '0 wakes Coo only when the person asks for Coo; 0.5 on stuck, failed or contradictory excerpts; 1 everything (debugging). The hard limits still apply.' },
    error: {
      unauthorized: 'The local channel token is incorrect',
      protocol: 'The protocol version does not match',
      hello: 'Send hello first',
      busy: 'The previous request is still running; try again shortly',
      badRequest: 'The request is malformed',
      unavailable: 'The model service is temporarily unavailable',
      empty: 'The model returned no text',
      imageTooLarge: 'The screenshot is larger than 4 MiB',
      visionUnavailable: 'The current model cannot take images',
    },
  },

  /** What the pet's bubble says after several model requests in a row failed. */
  failure: {
    text: (n: number, status: number, reason: string, advice: string) => `My last ${n} requests to the model failed. Error${status ? ` ${status}` : ''}: ${reason}.${advice && ` ${advice}`}`,
    reasoningReplay: (n: number) => `My last ${n} requests to the model failed: this service requires the thinking to be sent back before every tool call, and Coopanion has that turned off for it. Please report this to the developers: https://github.com/Pal-AI-Lab/Coopanion/issues`,
    advice: {
      key: 'Check the API Key on the Start page in settings, where you can test the connection.',
      model: 'Check the model name on the Start page in settings, where you can test the connection.',
      later: 'The model service is having trouble or limiting requests; try again in a while.',
    },
    open: 'Open settings',
    ok: 'OK',
  },

  /** The steps of an automatic update, said in the pet's bubble. */
  update: {
    downloading: (v: string) => `Version ${v} is out and downloading in the background; I'll tell you when it's ready.`,
    ready: (v: string) => `Version ${v} is downloaded. Restart to update now? Otherwise it installs the next time you quit the app.`,
    failed: (v: string, why: string) => `Version ${v} did not download: ${why}. You can get it from GitHub yourself.`,
    ok: 'OK', github: 'Download from GitHub', install: 'Restart and update', later: 'Later', gotIt: 'OK',
    trouble: 'Having trouble?', githubByHand: 'Download from GitHub by hand',
  },

  /** The power button in the pet menu's header. */
  quit: 'Quit app',
  noticeLabel: 'App notifications',

  /** The status bubble: the tool Coo is using. */
  status: {
    read: 'Reading', browse: 'Browsing', memory: 'memory', find: 'Looking for', search: 'Searching', write: 'Writing', edit: 'Editing', append: 'Adding to',
    delete: 'Deleting', moveFile: 'Moving', save: 'Saving', screen: 'Looking at the screen', windows: 'Looking at the open windows', rightClick: 'Right-clicking', doubleClick: 'Double-clicking', click: 'Clicking',
    move: 'Moving the mouse', drag: 'Dragging', mouseDown: 'Pressing the mouse button', mouseUp: 'Releasing the mouse button', scroll: 'Scrolling', focus: 'Switching windows', type: 'Typing', key: 'Pressing', wait: 'Waiting',
    alarmSet: 'Setting an alarm', alarmList: 'Checking alarms', alarmCancel: 'Cancelling an alarm',
    /** The words being searched for. */
    quoted: (text: string) => `"${text}"`,
    minutesLater: (n: number) => `in ${n} min`,
  },

  /** The settings window's colour schemes that follow the pet's figure, under 「配色方案」 on the Start page. */
  scheme: {
    name: (figure: string, preset: string) => `${figure} · ${preset}`,
    note: (figure: string, preset: string) => `Put on when the pet changes to ${figure}'s "${preset}"`,
  },

  /** The introduction: what Coo says in its bubble, step by step, on the first start. */
  guide: {
    /** Answers to "Where did you hear about me?" and the ids the statistics report (docs/TELEMETRY.md); the last one skips. */
    sources: [['Steam', 'steam'], ['YouTube', 'youtube'], ['Reddit', 'reddit'], ['X', 'x'], ['Instagram', 'instagram'], ['TikTok', 'tiktok'], ['GitHub', 'github'], ['A friend', 'friend'], ['Somewhere else', 'other'], ['I\'d rather not say', 'skip']],
    hello: 'Hi! I\'m Coo, and I live along the bottom of your screen now. Coo...',
    helloReply: 'Hi, Coo!',
    askName: 'What should I call you?',
    nameSend: 'Call me that',
    gotName: (name: string) => `${name}, got it!`,
    askSource: 'Where did you hear about me?',
    sourceThanks: 'Oh, I see. Coo...',
    askPersona: 'What do you think I should be...',
    /** The persona cards: the words on each, and what Coo says when it is picked. */
    personas: {
      coo: { label: 'Small and curious', line: "What's that? Let me take a peek. Coo..." },
      grail: { label: 'Clingy and greedy', line: 'What are you eating? Share a bite with me. Coo...' },
      forge: { label: 'Reliable and capable', line: "What needs doing? Leave it to me, it won't take long. Coo." },
      heart: { label: 'Lively and always there', line: "I'm here! I'll keep you company all day. Coo!" },
      winter: { label: 'Quiet and wordless', line: '...Mm. Coo.' },
      whale: { label: 'DeepSeek Chan', line: "Welcome back! What's that? Let me see. Coo..." },
    },
    /** The line beside the confirm button; `dress` is the dressing page's name in the settings window, drawn after its icon. */
    dressHint: { text: 'Change the colours in Dress up', dress: 'Dress up' },
    askRoam: 'Should I keep quiet or be lively most of the time? Click one to see what I\'d do.',
    /** Three cards: the name, how lively, and what Coo says when it is picked. */
    roam: {
      off: { label: 'Stay put', level: 'Low', line: 'Then I\'ll stand still and move when you call me.' },
      calm: { label: 'Now and then', level: 'Medium', line: 'I\'ll take a stroll now and then and stay put most of the time.' },
      free: { label: 'Often', level: 'High', line: 'I can run all over the place. Coo...!' },
    },
    roamOk: 'Like that',
    roamDone: 'OK, that\'s how I\'ll be.',
    wakeTitle: 'Response mode',
    askWake: 'Response mode: when you poke me, pat me or pick me up, when should I respond?',
    wake: {
      none: { label: 'Quiet', note: 'Touches are noted and answered together when you next speak' },
      poke: { label: 'Default', note: 'Responds only when poked' },
      all: { label: 'Eager', note: 'Responds to every touch' },
    },

    askVendor: (first: string) => `To chat with you I need to connect to a model. Which service should I use? If you're not sure, pick ${first}.`,
    vendorOk: 'Use this one',
    moreVendors: 'More…',
    pickModel: (model: string) => `By default I'll use ${model}: it's cheap and can read images. To use another model, type its name instead.`,
    modelOk: 'Use this one',
    askKey: (name: string) => `Paste your ${name} API Key here. It's billed by usage, so keep an eye on the tokens.`,
    keySend: 'Connect',
    keyLink: (name: string) => `No key yet? Get one from ${name}`,
    keyLater: 'Later',
    connecting: 'Connecting…',
    keyOk: (name: string, model: string) => `Connected to ${name}${model ? ` (${model})` : ''}! Now I can talk. Coo...`,
    keyFail: (why: string) => `That didn't connect: ${why}. Is the key complete, and is there credit left on the account? Try pasting it again.`,
    chatgptAsk: "Press the button below and sign in to your ChatGPT account in the browser. What I say counts toward your ChatGPT plan's usage, so keep an eye on your quota.",
    chatgptGo: 'Continue with ChatGPT',
    chatgptWaiting: "Finish signing in in the browser. I'll wait here.",
    chatgptFail: (why: string) => `The sign-in didn't work: ${why}. Try again?`,
    keyAlready: (connection: string) => `A model is connected already (${connection}). Easy. Coo...`,
    keySkipped: 'That\'s fine; I\'ll talk once you\'ve added it. I\'ll ask you again later.',

    askModel: (name: string, mb: number) => `To understand what you say, I need to download a speech recognition model (${name}, about ${mb} MB). Download it now?`,
    download: 'Download',
    notNow: 'Not now',
    downloading: 'Downloading the speech model. Coo...',
    downloaded: 'Done! Now I can understand what you say.',
    downloadFail: (why: string) => `The download failed: ${why}. You can try again on the Voice input page in settings.`,
    modelLater: 'OK. One click on the Voice input page in settings downloads it later.',
    talk: (hint: string) => `To talk to me: ${hint}. `,
    talkOff: 'Voice input is off now; you can turn it on on the Voice input page in settings. ',
    talkType: 'You can also rest the pointer on me and click the bubble button beside me to type.',
    gotIt: 'Got it',
    buttons: 'Rest the pointer on me and a few buttons pop up beside me; right-click me and you get the same ones, plus settings, pause and quit. Pick the ones you use most; you can change them later in settings.',
    ok: 'OK',
    persona: 'What I\'m like and how I talk is written on the System prompt page in the settings window. To change me, edit it there, or just tell me and I\'ll change it myself.',
    /** The word in the persona line drawn in the theme colour. */
    personaMark: 'System prompt',
    personaOk: 'Understood',
    finish: MAC
      ? 'All set! My icon is in the menu bar too; click it to change settings.'
      : process.platform === 'linux'
        ? 'All set! To change settings, right-click me for the menu; if my icon is in the tray, clicking it works too.'
        : 'All set! My icon is in the tray at the bottom right of the taskbar too; click it to change settings.',
    go: 'Let\'s go',
    dress: 'Dress me up first',
    /** The back button atop each step; the button of the speech model page once the model was downloaded in the introduction. */
    back: 'Back',
    next: 'Next',
    closed: 'OK, let\'s stop here. To hear my introduction again, open settings and click "Guide" on the Start page.',

    askFirst: 'I\'m not connected to a model yet; I can talk once you add an API Key. Which service should I use?',
    askAgain: 'Still no model connected; add an API Key and I can keep you company. Which service should I use?',
    askLater: 'Later',
    noModel: 'No model is connected. Connect one now?',
    noModelGo: 'Connect',
    noModelLater: 'Later',
  },
};

export default en;
