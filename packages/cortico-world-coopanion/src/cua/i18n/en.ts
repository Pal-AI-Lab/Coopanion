/**
 * English: the text computer use shows people. The keys are zh.ts's; a language other than zh-Hant
 * reads the top-level keys its file leaves out from here. The permission question and the system dialog follow
 * the app language; the console's settings and lamp follow the console request's
 * language. Text the bot reads, the engine's errors included, is not here (model-text.ts).
 */
import type { CuaText } from './index.ts';

const en: CuaText = {
  /** Asking before using the computer; `who` is the bot's name. */
  ask: {
    eachTurn: (who: string) => `${who} wants to use your computer: look at the screen and use the mouse and keyboard. OK this time?`,
    once: (who: string, minutes: number) => `${who} wants to use your mouse and keyboard. OK for the next ${minutes} minutes?`,
    acting: (who: string) => `${who} wants to use your mouse and keyboard. OK this time?`,
    /** The two buttons, of the pet's bubble and of the system dialog; `caption` is the system dialog's title (shown while no pet page is there). */
    caption: 'Computer use',
    yes: 'Yes',
    no: 'Not this time',
    terminal: {
      type: (who: string, window: string, text: string, minutes: number) => `${who} wants to type into the terminal window "${window}":\n${text}\nWhat is typed may run as a command. After a yes, typing and keys in terminal windows and win+r are not asked about again for ${minutes} min. OK?`,
      key: (who: string, window: string, keys: string, minutes: number) => `${who} wants to press ${keys} in the terminal window "${window}". After a yes, typing and keys in terminal windows and win+r are not asked about again for ${minutes} min. OK?`,
      runBox: (who: string, keys: string, minutes: number) => `${who} wants to press ${keys} to open the Run box, which can start programs or run commands. After a yes, typing and keys in terminal windows and win+r are not asked about again for ${minutes} min. OK?`,
    },
  },

  /** Whether this system runs computer use. */
  preflight: {
    noDisplay: 'Computer use needs X11 on Linux (or XWayland under Wayland): DISPLAY is not set.',
    unsupported: 'Computer use runs on Windows, macOS and Linux only.',
  },

  /** The console: the input engine's lamp on the desktop-pet World page. */
  console: {
    engine: 'Input engine',
    screen: (w: number, h: number) => `Screen ${w}×${h}`,
    onDemand: 'Starts when needed',
    exited: (code: number | null) => `The engine process exited (exit code ${code})`,
    allowed: 'Allowed',
    viewOnly: 'Look only',
    asking: 'Asks',
    levels: { 'ask-each-turn': 'Every turn', 'ask-before-acting': 'Before acting', 'ask-once': (minutes: number) => `Once per ${minutes} min`, 'never-ask': 'Never' },
  },

  /** The console's settings. */
  config: {
    group: 'Computer use',
    screenshots: 'Screenshots',
    levels: { 'ask-each-turn': 'Every turn', 'ask-before-acting': 'Before acting', 'ask-once': 'Once', 'never-ask': 'Never' },
    enabled: { title: 'Let Coo use this computer' },
    risksConfirmed: { title: 'Risks confirmed', description: 'When on, the hover button turns computer use on directly, without showing the risks again.' },
    control: { title: 'Allow the mouse and keyboard' },
    permission: { title: 'When to ask you', description: 'Typing in a terminal window or pressing Win+R is asked about once on its own, then not again while the yes lasts.' },
    grantMinutes: { title: 'A yes lasts', suffix: 'min' },
    skipTerminalAsk: { title: 'Turn off asking before terminals and the Run box', description: 'When on, typing in a terminal window or pressing Win+R follows "When to ask you" too. With "Never", Coo can run commands directly.' },
    userIdleMs: { title: 'Stay out of the way for' },
    maxYieldWaitMs: { title: 'Longest wait for you', description: '0 = no waiting.' },
    maxWidth: { title: 'Screenshot max width' },
    maxHeight: { title: 'Screenshot max height' },
    quality: { title: 'Screenshot quality' },
    afterAction: { title: 'Screenshot after each action' },
    settleMs: { title: 'Wait before the screenshot' },
  },
};

export default en;
