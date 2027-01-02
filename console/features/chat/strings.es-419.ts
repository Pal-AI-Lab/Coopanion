import type { Touch } from './index.ts';
import type { en, stepEn } from './strings.ts';
import { lower } from './lower.ts';

export const S: Partial<typeof en> = {
  nav: 'Chat',
  title: 'Chat',
  trace: 'Modo avanzado',
  traceHint: 'La página Consola del modo avanzado: contexto, llamadas a herramientas y eventos sin procesar',
  placeholder: (bot: string) => `Enviar mensaje a ${bot}…`,
  connecting: 'Conectando…',
  sendDisconnected: 'Mensaje no enviado. Envíalo de nuevo cuando vuelva la conexión.',
  empty: (bot: string) => `Todavía no has dicho nada a ${bot}.`,
  older: 'Mensajes anteriores',
  jumpDate: 'Ir a un momento',
  jumpTime: 'Hora',
  micDenied: 'El micrófono está bloqueado: permite que Coopanion lo use en la configuración del sistema',
  micFailed: 'No se pudo abrir el micrófono',
  heardNothing: 'No se entendió; repítelo',
  dictateLost: 'Se perdió la conexión y la grabación no se convirtió en texto',
  newLine: 'Mensajes nuevos',
  newCount: (n: number) => `${n} ${n === 1 ? 'mensaje nuevo' : 'mensajes nuevos'}`,
  voice: 'Voz',
  idle: 'En reposo',
  thinking: (bot: string) => `${bot} está pensando…`,
  doing: (what: string) => `En curso: ${lower(what)}`,
  retry: (at: string) => `El modelo no respondió; se reintentará a las ${at}`,
  handoff: 'Ordenando la conversación anterior',
  contextUsed: (used: string, limit: string) => `Unos ${used} / ${limit} tokens`,
  contextTokens: (used: string) => `Unos ${used} tokens`,
  contextLimit: (limit: string) => `Al llegar a ${limit} se ordena la conversación anterior`,
  contextLast: (when: string) => `Se ordenó por última vez: ${when}`,
  paused: 'En pausa, los mensajes llegan al reanudar',
  queuedPaused: 'En pausa; se entrega al reanudar',
  sendNow: 'Enviar ahora',
  sendNowHint: (bot: string) => `Detener lo que ${bot} está haciendo y entregarlo ahora`,
  withdrawHint: 'De vuelta al cuadro de texto',
  discarded: 'No se entregó: se vació la cola',
  ownAnswer: 'Tu propia respuesta…',
  send: 'Enviar',
  computer: 'Usando la computadora',
  steps: (n: number) => `${n} ${n === 1 ? 'paso' : 'pasos'}`,
  things: (n: number) => `${n} ${n === 1 ? 'paso completado' : 'pasos completados'}`,
  runs: (n: number) => `${n} acciones seguidas`,
  runsMine: (n: number) => `Hiciste ${n} acciones seguidas`,
  seconds: (s: number) => `${s} s`,
  imagesUnseen: (bot: string) => `El modelo actual no puede ver imágenes; ${bot} solo sabe cuántas enviaste.`,
  touch: (t: Touch, b: string): string => {
    const out = t.crashed ? `, y ${b} quedó viendo estrellas un rato` : '';
    switch (t.kind) {
      case 'poke': return t.woke ? `Despertaste a ${b} con un toquecito` : t.count > 1 ? `Diste ${t.count} toquecitos a ${b}` : `Diste un toquecito a ${b}`;
      case 'pet': return t.count > 1 ? `Acariciaste a ${b} varias veces` : `Acariciaste a ${b}`;
      case 'throw': return `Levantaste y lanzaste a ${b}${out}`;
      case 'drop': return `Llevaste a ${b} a otro lugar${out}`;
      default: return `${b} cayó fuerte al suelo y quedó viendo estrellas un rato`;
    }
  },
  figure: (kind: string, name: string, b: string): string => (kind === 'figure' ? `Cambiaste a ${b} por ${name}` : kind === 'dress' ? `Cambiaste el atuendo de ${b}` : `No se pudo mostrar a ${name}`),
};

export const STEP: Partial<typeof stepEn> = {
  pet_cua_screenshot: 'Capturando la pantalla', pet_cua_click: 'Haciendo clic', pet_cua_move: 'Moviendo el mouse', pet_cua_drag: 'Arrastrando', pet_cua_mouse_down: 'Presionando el botón del mouse', pet_cua_mouse_up: 'Soltando el botón del mouse', pet_cua_scroll: 'Desplazando', pet_cua_type: 'Escribiendo',
  pet_cua_key: 'Presionando teclas', pet_cua_windows: 'Viendo las ventanas', pet_cua_focus: 'Cambiando de ventana', pet_cua_wait: 'Esperando',
  pet_move_to: 'Caminando', pet_act: 'Moviéndose', pet_set: 'Ajustando la configuración', pet_quiet: 'Quedándose en silencio', pet_see_self: 'Revisando la apariencia',
};
