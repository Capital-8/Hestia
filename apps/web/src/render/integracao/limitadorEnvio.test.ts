/**
 * W72 — limitador da prévia do painel Render (timers falsos).
 *
 * Mede literalmente quantos envios saem para um arraste de 50 passos a 16 ms e prova o valor final
 * ao soltar. Nada de GPU, DOM ou sessão: só o limitador com o relógio falso do vitest.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INTERVALO_PREVIA_MS, LimitadorDeEnvio, relogioDeEnvioPadrao } from './limitadorEnvio.ts';

describe('LimitadorDeEnvio (W72)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('janela de 100 ms: 50 passos a 16 ms viram 9 envios, com o último valor', () => {
    const enviados: number[] = [];
    const limitador = new LimitadorDeEnvio<number>((valor) => enviados.push(valor), relogioDeEnvioPadrao);
    expect(INTERVALO_PREVIA_MS).toBe(100);
    for (let passo = 0; passo < 50; passo += 1) {
      limitador.empurrar(passo);
      vi.advanceTimersByTime(16);
    }
    // t = 0,100,…,800: um envio por janela; nenhum passo extra virou mensagem.
    expect(enviados).toEqual([0, 6, 12, 18, 24, 31, 37, 43, 49]);
    expect(limitador.contadores()).toEqual({ enviados: 9, coalescidos: 49 });
  });

  it('soltar envia o pendente na hora e cancela o timer (valor final ao soltar)', () => {
    const enviados: number[] = [];
    const limitador = new LimitadorDeEnvio<number>((valor) => enviados.push(valor), relogioDeEnvioPadrao);
    limitador.empurrar(1);
    vi.advanceTimersByTime(10);
    limitador.empurrar(2);
    expect(enviados).toEqual([1]); // dentro da janela nada sai ainda
    limitador.finalizar();
    expect(enviados).toEqual([1, 2]); // o soltar manda o último valor imediatamente
    vi.advanceTimersByTime(500);
    expect(enviados).toEqual([1, 2]); // o timer foi cancelado: nada duplica depois
  });

  it('commit descarta o pendente sem enviar valor atrasado', () => {
    const enviados: number[] = [];
    const limitador = new LimitadorDeEnvio<number>((valor) => enviados.push(valor), relogioDeEnvioPadrao);
    limitador.empurrar(1);
    vi.advanceTimersByTime(10);
    limitador.empurrar(2);
    limitador.descartar();
    vi.advanceTimersByTime(500);
    expect(enviados).toEqual([1]); // o commit manda; a prévia pendente foi descartada
  });

  it('gestos separados por mais de uma janela respondem na hora (leading edge)', () => {
    const enviados: number[] = [];
    const limitador = new LimitadorDeEnvio<number>((valor) => enviados.push(valor), relogioDeEnvioPadrao);
    limitador.empurrar(10);
    vi.advanceTimersByTime(250);
    limitador.empurrar(20);
    expect(enviados).toEqual([10, 20]);
  });
});
