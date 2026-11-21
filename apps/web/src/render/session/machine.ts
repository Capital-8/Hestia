/**
 * Máquina de estados pura da `RenderSession` (F1.12; `FLUXO §3.2/§3.3/§3.4`).
 *
 * Sem DOM, sem React e sem I/O: `transitar` recebe o estado, o evento e o contexto e devolve o
 * próximo estado, a pausa e os **efeitos** que o store deve executar. Toda transição de `§3.3` está
 * coberta aqui (inclusive as pausas automáticas que retomam e a manual que não retoma).
 */

import type { RenderPauseReason, RenderSessionState } from './types.ts';

export type EfeitoSessao =
  | 'iniciar-backend'
  | 'encerrar-backend'
  | 'enviar-cancelamento'
  | 'aplicar-deltas'
  | 'novo-job';

export type EventoSessao =
  | { tipo: 'abrir'; temCena: boolean }
  | { tipo: 'iniciar' }
  | { tipo: 'tentar-de-novo' }
  | { tipo: 'cancelar-preparacao' }
  | { tipo: 'primeiro-frame' }
  | { tipo: 'falha'; escopo: 'session' | 'job' }
  | { tipo: 'pausar'; motivo: RenderPauseReason }
  | { tipo: 'retomar' }
  | { tipo: 'aba-oculta' }
  | { tipo: 'aba-visivel' }
  | { tipo: 'aba-inativa' }
  | { tipo: 'aba-ativa' }
  | { tipo: 'galeria-abre' }
  | { tipo: 'galeria-fecha' }
  | { tipo: 'still-pedido' }
  | { tipo: 'job-aceito' }
  | { tipo: 'job-progresso' }
  | { tipo: 'job-done' }
  | { tipo: 'job-cancelado' }
  | { tipo: 'job-erro' }
  | { tipo: 'voltar-previa' }
  | { tipo: 'navegar' }
  | { tipo: 'ajuste' }
  | { tipo: 'dispensar-erro' }
  | { tipo: 'retry-still' }
  | { tipo: 'fechar'; confirmado?: boolean };

export interface ContextoTransicao {
  /** Backend pronto + cena e settings pináveis. */
  podeCapturar: boolean;
  temJob: boolean;
  escopoErro: 'session' | 'job' | null;
  erroRetentavel: boolean;
}

export interface ResultadoTransicao {
  estado: RenderSessionState;
  pausa: RenderPauseReason | null;
  efeitos: EfeitoSessao[];
}

const parado = (estado: RenderSessionState, pausa: RenderPauseReason | null = null): ResultadoTransicao => ({
  estado,
  pausa,
  efeitos: [],
});

/**
 * Próximo estado. Evento fora da tabela devolve o estado atual intacto (a UI não muda por engano).
 * `fechar` durante o still exige `confirmado` (`FLUXO §3.3`, `E6`).
 */
export function transitar(
  estado: RenderSessionState,
  pausa: RenderPauseReason | null,
  evento: EventoSessao,
  ctx: ContextoTransicao,
): ResultadoTransicao {
  switch (estado) {
    case 'idle':
      switch (evento.tipo) {
        case 'abrir':
          return evento.temCena
            ? { estado: 'preparing', pausa: null, efeitos: ['iniciar-backend'] }
            : parado('idle');
        case 'iniciar':
        case 'tentar-de-novo':
          return { estado: 'preparing', pausa: null, efeitos: ['iniciar-backend'] };
        case 'falha':
          return parado('error');
        case 'fechar':
          return { estado: 'idle', pausa: null, efeitos: ['encerrar-backend'] };
        default:
          return parado('idle');
      }

    case 'preparing':
      switch (evento.tipo) {
        case 'primeiro-frame':
          return parado('preview');
        case 'cancelar-preparacao':
          return { estado: 'idle', pausa: null, efeitos: ['encerrar-backend'] };
        case 'falha':
          return parado('error');
        case 'fechar':
          return { estado: 'idle', pausa: null, efeitos: ['encerrar-backend'] };
        default:
          return parado('preparing');
      }

    case 'preview':
      switch (evento.tipo) {
        case 'pausar':
          return parado('paused', 'user');
        case 'aba-oculta':
          return parado('paused', 'hidden');
        case 'aba-inativa':
          return parado('paused', 'inactive');
        case 'galeria-abre':
          return parado('paused', 'gallery');
        case 'still-pedido':
          return ctx.podeCapturar
            ? { estado: 'rendering-still', pausa: null, efeitos: ['novo-job'] }
            : parado('preview');
        case 'falha':
          return parado('error');
        case 'fechar':
          return { estado: 'idle', pausa: null, efeitos: ['encerrar-backend'] };
        default:
          return parado('preview');
      }

    case 'paused':
      switch (evento.tipo) {
        case 'retomar':
          return parado('preview');
        case 'aba-visivel':
          return pausa === 'hidden' ? parado('preview') : parado('paused', pausa);
        case 'aba-ativa':
          return pausa === 'inactive' ? parado('preview') : parado('paused', pausa);
        case 'galeria-fecha':
          return pausa === 'gallery' ? parado('preview') : parado('paused', pausa);
        case 'pausar':
          // Uma pausa manual sobre uma pausa automática passa a ser `user`: não retoma sozinha.
          return parado('paused', 'user');
        case 'still-pedido':
          return ctx.podeCapturar
            ? { estado: 'rendering-still', pausa: null, efeitos: ['novo-job'] }
            : parado('paused', pausa);
        case 'falha':
          return parado('error');
        case 'fechar':
          return { estado: 'idle', pausa: null, efeitos: ['encerrar-backend'] };
        default:
          return parado('paused', pausa);
      }

    case 'rendering-still':
      switch (evento.tipo) {
        case 'job-aceito':
        case 'job-progresso':
          return parado('rendering-still');
        case 'job-done':
          return parado('done');
        case 'job-cancelado':
          return { estado: 'preview', pausa: null, efeitos: ['aplicar-deltas'] };
        case 'job-erro':
        case 'falha':
          return parado('error');
        case 'fechar':
          return evento.confirmado
            ? { estado: 'idle', pausa: null, efeitos: ['enviar-cancelamento', 'encerrar-backend'] }
            : parado('rendering-still');
        default:
          return parado('rendering-still');
      }

    case 'done':
      switch (evento.tipo) {
        case 'voltar-previa':
        case 'navegar':
        case 'ajuste':
          return { estado: 'preview', pausa: null, efeitos: ['aplicar-deltas'] };
        case 'still-pedido':
          return ctx.podeCapturar
            ? { estado: 'rendering-still', pausa: null, efeitos: ['novo-job'] }
            : parado('done');
        // `FLUXO §3.3` não tem `done → paused(gallery)`: em `done` a galeria é sobreposição e o
        // resultado continua em foco; só `voltar-previa`/`navegar`/`ajuste` saem de `done`.
        case 'falha':
          return parado('error');
        case 'fechar':
          return { estado: 'idle', pausa: null, efeitos: ['encerrar-backend'] };
        default:
          return parado('done');
      }

    case 'error':
      switch (evento.tipo) {
        case 'tentar-de-novo':
          return ctx.escopoErro === 'session'
            ? { estado: 'preparing', pausa: null, efeitos: ['iniciar-backend'] }
            : parado('error');
        case 'retry-still':
          return ctx.escopoErro === 'job' && ctx.erroRetentavel
            ? { estado: 'rendering-still', pausa: null, efeitos: ['novo-job'] }
            : parado('error');
        case 'dispensar-erro':
          return ctx.escopoErro === 'job'
            ? { estado: 'preview', pausa: null, efeitos: ['aplicar-deltas'] }
            : parado('error');
        case 'fechar':
          return { estado: 'idle', pausa: null, efeitos: ['encerrar-backend'] };
        default:
          return parado('error');
      }

    default:
      return parado(estado, pausa);
  }
}

/** Estados em que a prévia desenha (a câmera pode enviar poses). */
export const DESENHA_PREVIA: ReadonlySet<RenderSessionState> = new Set(['preview', 'rendering-still']);

/** Estados em que o usuário pode iniciar um still (`FLUXO §3.2`). */
export const PODE_CAPTURAR: ReadonlySet<RenderSessionState> = new Set(['preview', 'paused', 'done']);

/** `true` quando fechar exige confirmação (job vivo, `FLUXO §3.3`, `E6`). */
export function fechamentoPrecisaConfirmacao(estado: RenderSessionState, temJob: boolean): boolean {
  return estado === 'rendering-still' || (temJob && estado !== 'idle');
}
