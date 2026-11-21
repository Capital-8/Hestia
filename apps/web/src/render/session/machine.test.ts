/**
 * Transições da `RenderSession` (F1.12; `FLUXO §3.3`). Toda linha da tabela tem um caso; as
 * pausas automáticas retomam e a manual (`user`) não.
 */

import { describe, expect, it } from 'vitest';
import { fechamentoPrecisaConfirmacao, transitar, type ContextoTransicao, type EventoSessao } from './machine.ts';
import type { RenderPauseReason, RenderSessionState } from './types.ts';

const ctx = (parcial: Partial<ContextoTransicao> = {}): ContextoTransicao => ({
  podeCapturar: true,
  temJob: false,
  escopoErro: null,
  erroRetentavel: false,
  ...parcial,
});

const ir = (
  estado: RenderSessionState,
  evento: EventoSessao,
  pausa: RenderPauseReason | null = null,
  contexto = ctx(),
): ReturnType<typeof transitar> => transitar(estado, pausa, evento, contexto);

describe('máquina de estados da sessão (§3.3)', () => {
  it('idle: abrir com cena prepara; sem cena continua idle', () => {
    expect(ir('idle', { tipo: 'abrir', temCena: true })).toEqual({ estado: 'preparing', pausa: null, efeitos: ['iniciar-backend'] });
    expect(ir('idle', { tipo: 'abrir', temCena: false })).toEqual({ estado: 'idle', pausa: null, efeitos: [] });
    expect(ir('idle', { tipo: 'iniciar' })).toEqual({ estado: 'preparing', pausa: null, efeitos: ['iniciar-backend'] });
    expect(ir('idle', { tipo: 'tentar-de-novo' })).toEqual({ estado: 'preparing', pausa: null, efeitos: ['iniciar-backend'] });
    expect(ir('idle', { tipo: 'fechar' }).efeitos).toEqual(['encerrar-backend']);
  });

  it('preparing: primeiro frame vai a preview; cancelar volta a idle; falha vira error', () => {
    expect(ir('preparing', { tipo: 'primeiro-frame' })).toEqual({ estado: 'preview', pausa: null, efeitos: [] });
    expect(ir('preparing', { tipo: 'cancelar-preparacao' })).toEqual({ estado: 'idle', pausa: null, efeitos: ['encerrar-backend'] });
    expect(ir('preparing', { tipo: 'falha', escopo: 'session' }).estado).toBe('error');
    expect(ir('preparing', { tipo: 'fechar' })).toEqual({ estado: 'idle', pausa: null, efeitos: ['encerrar-backend'] });
  });

  it('preview: cada motivo de pausa entra em paused com o motivo certo', () => {
    expect(ir('preview', { tipo: 'pausar', motivo: 'user' })).toEqual({ estado: 'paused', pausa: 'user', efeitos: [] });
    expect(ir('preview', { tipo: 'aba-oculta' })).toEqual({ estado: 'paused', pausa: 'hidden', efeitos: [] });
    expect(ir('preview', { tipo: 'aba-inativa' })).toEqual({ estado: 'paused', pausa: 'inactive', efeitos: [] });
    expect(ir('preview', { tipo: 'galeria-abre' })).toEqual({ estado: 'paused', pausa: 'gallery', efeitos: [] });
  });

  it('preview: still só começa com backend pronto; falha vira error', () => {
    expect(ir('preview', { tipo: 'still-pedido' })).toEqual({ estado: 'rendering-still', pausa: null, efeitos: ['novo-job'] });
    expect(ir('preview', { tipo: 'still-pedido' }, null, ctx({ podeCapturar: false })).estado).toBe('preview');
    expect(ir('preview', { tipo: 'falha', escopo: 'session' }).estado).toBe('error');
    expect(ir('preview', { tipo: 'fechar' })).toEqual({ estado: 'idle', pausa: null, efeitos: ['encerrar-backend'] });
  });

  it('paused: retomar é explícito; só a pausa automática correspondente retoma sozinha', () => {
    expect(ir('paused', { tipo: 'retomar' }, 'user').estado).toBe('preview');
    expect(ir('paused', { tipo: 'aba-visivel' }, 'hidden').estado).toBe('preview');
    expect(ir('paused', { tipo: 'aba-visivel' }, 'user')).toEqual({ estado: 'paused', pausa: 'user', efeitos: [] });
    expect(ir('paused', { tipo: 'aba-visivel' }, 'inactive')).toEqual({ estado: 'paused', pausa: 'inactive', efeitos: [] });
    expect(ir('paused', { tipo: 'aba-ativa' }, 'inactive').estado).toBe('preview');
    expect(ir('paused', { tipo: 'aba-ativa' }, 'user')).toEqual({ estado: 'paused', pausa: 'user', efeitos: [] });
    expect(ir('paused', { tipo: 'galeria-fecha' }, 'gallery').estado).toBe('preview');
    expect(ir('paused', { tipo: 'galeria-fecha' }, 'hidden')).toEqual({ estado: 'paused', pausa: 'hidden', efeitos: [] });
    expect(ir('paused', { tipo: 'pausar', motivo: 'user' }, 'hidden')).toEqual({ estado: 'paused', pausa: 'user', efeitos: [] });
    expect(ir('paused', { tipo: 'still-pedido' }, 'user')).toEqual({ estado: 'rendering-still', pausa: null, efeitos: ['novo-job'] });
    expect(ir('paused', { tipo: 'fechar' }, 'user').estado).toBe('idle');
  });

  it('rendering-still: done, cancelado, erro e fechamento com confirmação', () => {
    expect(ir('rendering-still', { tipo: 'job-aceito' }).estado).toBe('rendering-still');
    expect(ir('rendering-still', { tipo: 'job-progresso' }).estado).toBe('rendering-still');
    expect(ir('rendering-still', { tipo: 'job-done' }).estado).toBe('done');
    expect(ir('rendering-still', { tipo: 'job-cancelado' })).toEqual({ estado: 'preview', pausa: null, efeitos: ['aplicar-deltas'] });
    expect(ir('rendering-still', { tipo: 'job-erro' }).estado).toBe('error');
    expect(ir('rendering-still', { tipo: 'falha', escopo: 'session' }).estado).toBe('error');
    expect(ir('rendering-still', { tipo: 'fechar' }).estado).toBe('rendering-still');
    expect(ir('rendering-still', { tipo: 'fechar', confirmado: true })).toEqual({
      estado: 'idle',
      pausa: null,
      efeitos: ['enviar-cancelamento', 'encerrar-backend'],
    });
  });

  it('done: voltar/navegar/ajuste retornam à prévia e aplicam deltas', () => {
    for (const evento of [{ tipo: 'voltar-previa' }, { tipo: 'navegar' }, { tipo: 'ajuste' }] as EventoSessao[]) {
      expect(ir('done', evento)).toEqual({ estado: 'preview', pausa: null, efeitos: ['aplicar-deltas'] });
    }
    expect(ir('done', { tipo: 'still-pedido' })).toEqual({ estado: 'rendering-still', pausa: null, efeitos: ['novo-job'] });
    // `FLUXO §3.3` não inventa `done → paused(gallery)`: a galeria é sobreposição e o resultado fica.
    expect(ir('done', { tipo: 'galeria-abre' })).toEqual({ estado: 'done', pausa: null, efeitos: [] });
    expect(ir('done', { tipo: 'galeria-fecha' })).toEqual({ estado: 'done', pausa: null, efeitos: [] });
    expect(ir('done', { tipo: 'fechar' }).estado).toBe('idle');
  });

  it('error: retry de sessão, retry de job retentável e dispensa preservam a cena', () => {
    expect(ir('error', { tipo: 'tentar-de-novo' }, null, ctx({ escopoErro: 'session' }))).toEqual({
      estado: 'preparing',
      pausa: null,
      efeitos: ['iniciar-backend'],
    });
    expect(ir('error', { tipo: 'tentar-de-novo' }, null, ctx({ escopoErro: 'job' })).estado).toBe('error');
    expect(ir('error', { tipo: 'dispensar-erro' }, null, ctx({ escopoErro: 'job' }))).toEqual({
      estado: 'preview',
      pausa: null,
      efeitos: ['aplicar-deltas'],
    });
    expect(ir('error', { tipo: 'dispensar-erro' }, null, ctx({ escopoErro: 'session' })).estado).toBe('error');
    expect(ir('error', { tipo: 'retry-still' }, null, ctx({ escopoErro: 'job', erroRetentavel: true }))).toEqual({
      estado: 'rendering-still',
      pausa: null,
      efeitos: ['novo-job'],
    });
    expect(ir('error', { tipo: 'retry-still' }, null, ctx({ escopoErro: 'job', erroRetentavel: false })).estado).toBe('error');
    expect(ir('error', { tipo: 'fechar' }).estado).toBe('idle');
  });

  it('evento fora da tabela não muda o estado', () => {
    expect(ir('preview', { tipo: 'primeiro-frame' }).estado).toBe('preview');
    expect(ir('preparing', { tipo: 'job-done' }).estado).toBe('preparing');
    expect(ir('idle', { tipo: 'pausar', motivo: 'user' }).estado).toBe('idle');
  });

  it('fechar com job ativo pede confirmação', () => {
    expect(fechamentoPrecisaConfirmacao('rendering-still', true)).toBe(true);
    expect(fechamentoPrecisaConfirmacao('preview', true)).toBe(true);
    expect(fechamentoPrecisaConfirmacao('preview', false)).toBe(false);
    expect(fechamentoPrecisaConfirmacao('idle', false)).toBe(false);
  });
});
