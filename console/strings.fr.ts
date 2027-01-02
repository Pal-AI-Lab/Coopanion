import type { en } from './strings.ts';

export const L: Partial<typeof en> = {
  collapseSidebar: 'Réduire la barre latérale', expandSidebar: 'Développer la barre latérale',
  goBack: 'Précédent', goForward: 'Suivant',
  menu: 'Menu',
  trace: 'Console', personaMemory: 'Personnalité et mémoire', diagnostics: 'Dépannage',
  toAdvanced: 'Mode avancé', toAdvancedHint: "Afficher la personnalité, la mémoire et le diagnostic",
  toNormal: 'Revenir au mode normal', toNormalHint: "Afficher les pages du compagnon et des extensions World",
  featureLoadFailed: (label: string) => `Échec du chargement de « ${label} »`,
  running: 'En marche', paused: 'En pause',
};
