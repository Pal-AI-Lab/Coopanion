import type { Touch } from './index.ts';
import type { en, stepEn } from './strings.ts';
import { lower } from './lower.ts';

export const S: Partial<typeof en> = {
  nav: 'Discussion',
  title: 'Discussion',
  trace: 'Mode avancé',
  traceHint: "La page Console du mode avancé : contexte, appels d'outils et événements bruts",
  placeholder: (bot: string) => `Message à ${bot}…`,
  connecting: 'Connexion…',
  sendDisconnected: 'Message non envoyé. Renvoyez-le une fois la connexion rétablie.',
  empty: (bot: string) => `Rien n'a encore été dit à ${bot}.`,
  older: 'Messages précédents',
  jumpDate: 'Aller à un moment',
  jumpTime: 'Heure',
  micDenied: 'Le microphone est bloqué : autorisez Coopanion dans les réglages du système',
  micFailed: "Impossible d'ouvrir le microphone",
  heardNothing: "Rien n'a été compris ; répétez",
  dictateLost: "Connexion perdue, l'enregistrement n'a pas été converti en texte",
  newLine: 'Nouveaux messages',
  newCount: (n: number) => `${n} ${n === 1 ? 'nouveau message' : 'nouveaux messages'}`,
  voice: 'Voix',
  idle: 'Inactif',
  thinking: (bot: string) => `${bot} réfléchit…`,
  doing: (what: string) => `Occupé : ${lower(what)}`,
  retry: (at: string) => `Le modèle n'a pas répondu ; nouvel essai à ${at}`,
  handoff: 'Mise en ordre de la conversation précédente',
  contextUsed: (used: string, limit: string) => `Environ ${used} / ${limit} tokens`,
  contextTokens: (used: string) => `Environ ${used} tokens`,
  contextLimit: (limit: string) => `La conversation précédente est mise en ordre à ${limit}`,
  contextLast: (when: string) => `Dernière mise en ordre : ${when}`,
  paused: 'En pause, les messages arrivent à la reprise',
  queuedPaused: 'En pause ; remis à la reprise',
  sendNow: 'Envoyer maintenant',
  sendNowHint: (bot: string) => `Interrompre ce que fait ${bot} et le remettre maintenant`,
  withdrawHint: 'Retour dans la zone de saisie',
  discarded: "Non remis : la file d'attente a été vidée",
  ownAnswer: 'Votre propre réponse…',
  send: 'Envoyer',
  computer: "Utilise l'ordinateur",
  steps: (n: number) => `${n} étape${n > 1 ? 's' : ''}`,
  things: (n: number) => `${n} étape${n > 1 ? 's' : ''} effectuée${n > 1 ? 's' : ''}`,
  runs: (n: number) => `${n} actions à la suite`,
  runsMine: (n: number) => `Vous avez fait ${n} actions à la suite`,
  seconds: (s: number) => `${s} s`,
  imagesUnseen: (bot: string) => `Le modèle actuel ne voit pas les images ; ${bot} apprend seulement combien vous en avez envoyé.`,
  touch: (t: Touch, b: string): string => {
    const out = t.crashed ? `, et ${b} en a eu le tournis un moment` : '';
    switch (t.kind) {
      case 'poke': return t.woke ? `Vous avez réveillé ${b} d'un petit coup` : t.count > 1 ? `Vous avez donné ${t.count} petits coups à ${b}` : `Vous avez donné un petit coup à ${b}`;
      case 'pet': return t.count > 1 ? `Vous avez caressé ${b} plusieurs fois` : `Vous avez caressé ${b}`;
      case 'throw': return `Vous avez soulevé et lancé ${b}${out}`;
      case 'drop': return `Vous avez porté ${b} ailleurs${out}`;
      default: return `${b} a durement touché le sol et en a eu le tournis un moment`;
    }
  },
  figure: (kind: string, name: string, b: string): string => (kind === 'figure' ? `Vous avez changé ${b} en ${name}` : kind === 'dress' ? `Vous avez changé la tenue de ${b}` : `${name} n’a pas pu s’afficher`),
};

export const STEP: Partial<typeof stepEn> = {
  pet_cua_screenshot: "Capture d'écran", pet_cua_click: 'Clic', pet_cua_move: 'Déplacement de la souris', pet_cua_drag: 'Glissement', pet_cua_mouse_down: 'Appui sur le bouton de la souris', pet_cua_mouse_up: 'Relâchement du bouton de la souris', pet_cua_scroll: 'Défilement', pet_cua_type: 'Saisie de texte',
  pet_cua_key: 'Appui sur des touches', pet_cua_windows: 'Liste des fenêtres', pet_cua_focus: 'Changement de fenêtre', pet_cua_wait: 'Attente',
  pet_move_to: 'Marche', pet_act: 'Mouvement', pet_set: 'Modification des réglages', pet_quiet: 'Silence', pet_see_self: "Vérification de l'apparence",
};
