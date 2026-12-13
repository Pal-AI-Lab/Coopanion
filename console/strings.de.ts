import type { en } from './strings.ts';

export const L: Partial<typeof en> = {
  collapseSidebar: 'Seitenleiste einklappen', expandSidebar: 'Seitenleiste ausklappen',
  goBack: 'Zurück', goForward: 'Vorwärts',
  trace: 'Konsole', integrations: 'Integrationen', personaMemory: 'Persona & Memory', diagnostics: 'Fehlersuche',
  toAdvanced: 'Erweiterter Modus', toAdvancedHint: "Modellanbieter, Persona, Memory und Diagnose anzeigen",
  toNormal: 'Zurück zum normalen Modus', toNormalHint: "Seiten zum Haustier und zu World-Erweiterungen anzeigen",
  featureLoadFailed: (label: string) => `„${label}“ konnte nicht geladen werden`,
  running: 'Läuft', paused: 'Pausiert',
  browserGuideHint: 'The browser companion extension is not connected yet: load it in Edge, and Coo can read pages and click for you.',
  browserGuideOpenFolder: 'Open extension folder',
  browserGuideCopyEdge: 'Copy Edge extensions address',
  browserGuideDismiss: "Don't show this again",
  browserGuideOpenInstall: 'Open the install page in your browser',
};
