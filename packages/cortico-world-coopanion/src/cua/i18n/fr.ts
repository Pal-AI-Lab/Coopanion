import type { Translation } from 'cortico/core/language.ts';
import type { CuaText } from './index.ts';

const fr: Translation<CuaText> = {
  ask: {
    eachTurn: (who: string) => `${who} veut utiliser votre ordinateur : regarder l'écran et utiliser la souris et le clavier. D'accord pour cette fois ?`,
    once: (who: string, minutes: number) => `${who} veut utiliser votre souris et votre clavier. D'accord pour les ${minutes} prochaines minutes ?`,
    acting: (who: string) => `${who} veut utiliser votre souris et votre clavier. D'accord pour cette fois ?`,
    caption: "Contrôle de l'ordinateur",
    yes: 'Oui',
    no: 'Pas cette fois',
    terminal: {
      type: (who: string, window: string, text: string, minutes: number) => `${who} veut saisir dans la fenêtre de terminal « ${window} » :\n${text}\nCe texte peut être exécuté comme une commande. Après un oui, la saisie et les touches dans un terminal ainsi que win+r ne sont plus demandées pendant ${minutes} min. D'accord ?`,
      key: (who: string, window: string, keys: string, minutes: number) => `${who} veut appuyer sur ${keys} dans la fenêtre de terminal « ${window} ». Après un oui, la saisie et les touches dans un terminal ainsi que win+r ne sont plus demandées pendant ${minutes} min. D'accord ?`,
      runBox: (who: string, keys: string, minutes: number) => `${who} veut appuyer sur ${keys} pour ouvrir la boîte Exécuter, qui peut lancer des programmes ou des commandes. Après un oui, la saisie et les touches dans un terminal ainsi que win+r ne sont plus demandées pendant ${minutes} min. D'accord ?`,
    },
  },

  preflight: {
    noDisplay: "Le contrôle de l'ordinateur nécessite X11 sous Linux (ou XWayland sous Wayland) : DISPLAY n'est pas défini.",
    unsupported: "Le contrôle de l'ordinateur ne fonctionne que sous Windows, macOS et Linux.",
  },

  console: {
    engine: "Moteur d'entrée",
    screen: (w: number, h: number) => `Écran ${w}×${h}`,
    onDemand: 'Démarre au besoin',
    exited: (code: number | null) => `Le processus du moteur s'est arrêté (code de sortie ${code})`,
    allowed: 'Autorisé',
    viewOnly: 'Regarder seulement',
    asking: 'Demande',
    levels: { 'ask-each-turn': 'À chaque tour', 'ask-before-acting': "Avant d'agir", 'ask-once': (minutes: number) => `Une fois par ${minutes} min`, 'never-ask': 'Jamais' },
  },

  config: {
    group: "Contrôle de l'ordinateur",
    screenshots: "Captures d'écran",
    levels: { 'ask-each-turn': 'À chaque tour', 'ask-before-acting': "Avant d'agir", 'ask-once': 'Une fois', 'never-ask': 'Jamais' },
    enabled: { title: 'Laisser Coo utiliser cet ordinateur' },
    risksConfirmed: { title: 'Risques confirmés', description: "Activé, le bouton au survol active directement le contrôle de l'ordinateur, sans réafficher les risques." },
    control: { title: 'Autoriser la souris et le clavier' },
    permission: { title: 'Quand vous demander', description: "Une saisie dans un terminal ou Win+R fait l'objet d'une question à part, puis plus aucune tant que le oui est valable." },
    grantMinutes: { title: 'Un oui vaut', suffix: 'min' },
    skipTerminalAsk: { title: 'Désactiver la question avant le terminal et Exécuter', description: 'Activé, la saisie dans un terminal et Win+R suivent aussi « Quand vous demander ». Avec « Jamais », Coo peut exécuter des commandes directement.' },
    userIdleMs: { title: 'Vous laisser la main pendant' },
    maxYieldWaitMs: { title: 'Attente maximale pour vous', description: "0 = pas d'attente." },
    maxWidth: { title: 'Largeur max. des captures' },
    maxHeight: { title: 'Hauteur max. des captures' },
    quality: { title: 'Qualité des captures' },
    afterAction: { title: 'Capture après chaque action' },
    settleMs: { title: 'Attente avant la capture' },
  },
};

export default fr;
