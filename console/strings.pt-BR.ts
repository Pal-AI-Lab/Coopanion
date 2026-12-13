import type { en } from './strings.ts';

export const L: Partial<typeof en> = {
  collapseSidebar: 'Recolher barra lateral', expandSidebar: 'Expandir barra lateral',
  goBack: 'Voltar', goForward: 'Avançar',
  trace: 'Console', integrations: 'Integrações', personaMemory: 'Personalidade e memória', diagnostics: 'Solução de problemas',
  toAdvanced: 'Modo avançado', toAdvancedHint: "Mostrar provedores de modelos, Persona, Memory e diagnóstico",
  toNormal: 'Voltar ao modo normal', toNormalHint: "Mostrar páginas do pet e das extensões World",
  featureLoadFailed: (label: string) => `Falha ao carregar “${label}”`,
  running: 'Em execução', paused: 'Pausado',
  browserGuideHint: 'The browser companion extension is not connected yet: load it in Edge, and Coo can read pages and click for you.',
  browserGuideOpenFolder: 'Open extension folder',
  browserGuideCopyEdge: 'Copy Edge extensions address',
  browserGuideDismiss: "Don't show this again",
  browserGuideOpenInstall: 'Open the install page in your browser',
};
