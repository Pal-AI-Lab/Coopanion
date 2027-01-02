import type { Touch } from './index.ts';
import type { en, stepEn } from './strings.ts';
import { lower } from './lower.ts';

export const S: Partial<typeof en> = {
  nav: 'Chat',
  title: 'Chat',
  trace: 'Modo avançado',
  traceHint: 'A página Console do modo avançado: contexto, chamadas de ferramentas e eventos brutos',
  placeholder: (bot: string) => `Mensagem para ${bot}…`,
  connecting: 'Conectando…',
  sendDisconnected: 'Mensagem não enviada. Envie de novo quando a conexão voltar.',
  empty: (bot: string) => `Nada foi dito para ${bot} ainda.`,
  older: 'Mensagens anteriores',
  jumpDate: 'Ir para um momento',
  jumpTime: 'Horário',
  micDenied: 'O microfone está bloqueado: permita o Coopanion nas configurações do sistema',
  micFailed: 'Não foi possível abrir o microfone',
  heardNothing: 'Não deu para entender; repita',
  dictateLost: 'A conexão caiu e a gravação não foi convertida em texto',
  newLine: 'Novas mensagens',
  newCount: (n: number) => `${n} ${n === 1 ? 'nova mensagem' : 'novas mensagens'}`,
  voice: 'Voz',
  idle: 'Livre',
  thinking: (bot: string) => `${bot} está pensando…`,
  doing: (what: string) => `Agora: ${lower(what)}`,
  retry: (at: string) => `O modelo não respondeu; nova tentativa às ${at}`,
  handoff: 'Organizando a conversa anterior',
  contextUsed: (used: string, limit: string) => `Cerca de ${used} / ${limit} tokens`,
  contextTokens: (used: string) => `Cerca de ${used} tokens`,
  contextLimit: (limit: string) => `Ao chegar a ${limit}, a conversa anterior é organizada`,
  contextLast: (when: string) => `Organizada pela última vez: ${when}`,
  paused: 'Em pausa, as mensagens chegam ao retomar',
  queuedPaused: 'Em pausa; entregue ao retomar',
  sendNow: 'Enviar agora',
  sendNowHint: (bot: string) => `Interromper o que ${bot} está fazendo e entregar agora`,
  withdrawHint: 'De volta para a caixa de texto',
  discarded: 'Não entregue: a fila foi esvaziada',
  ownAnswer: 'Sua própria resposta…',
  send: 'Enviar',
  computer: 'Usando o computador',
  steps: (n: number) => `${n} ${n === 1 ? 'etapa' : 'etapas'}`,
  things: (n: number) => `${n} ${n === 1 ? 'etapa concluída' : 'etapas concluídas'}`,
  runs: (n: number) => `${n} ações seguidas`,
  runsMine: (n: number) => `Você fez ${n} ações seguidas`,
  seconds: (s: number) => `${s} s`,
  imagesUnseen: (bot: string) => `O modelo atual não consegue ver imagens; ${bot} só fica sabendo quantas você enviou.`,
  touch: (t: Touch, b: string): string => {
    const out = t.crashed ? `, e ${b} ficou com tontura por um tempo` : '';
    switch (t.kind) {
      case 'poke': return t.woke ? `Você cutucou ${b} até acordar` : t.count > 1 ? `Você cutucou ${b} ${t.count} vezes` : `Você cutucou ${b}`;
      case 'pet': return t.count > 1 ? `Você fez carinho em ${b} várias vezes` : `Você fez carinho em ${b}`;
      case 'throw': return `Você pegou e arremessou ${b}${out}`;
      case 'drop': return `Você levou ${b} para outro lugar${out}`;
      default: return `${b} caiu com tudo no chão e ficou com tontura por um tempo`;
    }
  },
  figure: (kind: string, name: string, b: string): string => (kind === 'figure' ? `Você mudou ${b} para ${name}` : kind === 'dress' ? `Você trocou a roupa de ${b}` : `Falha ao exibir ${name}`),
};

export const STEP: Partial<typeof stepEn> = {
  pet_cua_screenshot: 'Capturando a tela', pet_cua_click: 'Clicando', pet_cua_move: 'Movendo o mouse', pet_cua_drag: 'Arrastando', pet_cua_mouse_down: 'Pressionando o botão do mouse', pet_cua_mouse_up: 'Soltando o botão do mouse', pet_cua_scroll: 'Rolando', pet_cua_type: 'Digitando',
  pet_cua_key: 'Pressionando teclas', pet_cua_windows: 'Listando janelas', pet_cua_focus: 'Trocando de janela', pet_cua_wait: 'Esperando',
  pet_move_to: 'Andando', pet_act: 'Mexendo-se', pet_set: 'Ajustando as configurações', pet_quiet: 'Fazendo silêncio', pet_see_self: 'Conferindo a aparência',
};
