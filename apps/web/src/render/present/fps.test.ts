/**
 * Testes do medidor e do agendador do HUD (F1.14) — fps medido, janela de 1 s e ≤10 Hz.
 * Sem DOM e sem espera real: o agendador é injetado e `tick()` é chamado pelo teste.
 */

import { describe, expect, it, vi } from 'vitest';

import { JANELA_FPS_MS, MedidorFps } from './fps.ts';
import { AgendadorHud, DIFERENCA_FPS, INTERVALO_HUD_MS } from './hud.ts';

function agendaHud() {
  let proximo = 0;
  const fila = new Map<number, () => void>();
  return {
    agendar(fn: () => void): number {
      proximo += 1;
      fila.set(proximo, fn);
      return proximo;
    },
    cancelar(id: number): void {
      fila.delete(id);
    },
    rodar(): void {
      const pendentes = [...fila.values()];
      fila.clear();
      for (const fn of pendentes) fn();
    },
    pendentes(): number {
      return fila.size;
    },
  };
}

describe('MedidorFps', () => {
  it('é a média móvel dos quadros da janela de 1 s', () => {
    const medidor = new MedidorFps();
    for (let i = 0; i <= 30; i += 1) medidor.registrar(i * (1_000 / 30));
    expect(medidor.fps(1_000)).toBeCloseTo(30, 1);
    expect(medidor.amostras()).toBe(30);
  });

  it('descarta marcas antigas e cai para zero quando a prévia para', () => {
    const medidor = new MedidorFps();
    medidor.registrar(0);
    medidor.registrar(16);
    expect(medidor.fps(16)).toBeGreaterThan(50);
    expect(medidor.fps(16 + JANELA_FPS_MS + 1)).toBe(0);
    expect(medidor.amostras()).toBe(0);
  });

  it('não vira NaN com instante inválido e exige dois quadros', () => {
    const medidor = new MedidorFps();
    expect(medidor.fps(Number.NaN)).toBe(0);
    medidor.registrar(Number.POSITIVE_INFINITY);
    expect(medidor.amostras()).toBe(0);
    medidor.registrar(10);
    expect(medidor.fps(10)).toBe(0);
    medidor.registrar(10);
    expect(medidor.fps(10)).toBe(0);
  });

  it('limpar zera a janela', () => {
    const medidor = new MedidorFps();
    medidor.registrar(0);
    medidor.registrar(33);
    medidor.limpar();
    expect(medidor.amostras()).toBe(0);
    expect(medidor.fps(33)).toBe(0);
  });
});

describe('AgendadorHud', () => {
  it('atualiza a cada 100 ms — no máximo 10 Hz — e não por frame', () => {
    const agenda = agendaHud();
    let fps = 0;
    const aoAtualizar = vi.fn();
    const agendador = new AgendadorHud({
      lerFps: () => fps,
      aoAtualizar,
      agendar: agenda.agendar,
      cancelar: agenda.cancelar,
    });

    agendador.iniciar();
    expect(agenda.pendentes()).toBe(1);
    fps = 30;
    agenda.rodar();
    expect(aoAtualizar).toHaveBeenCalledTimes(1);
    expect(aoAtualizar).toHaveBeenLastCalledWith(30);

    // Muitos quadros no meio do intervalo não geram chamadas extras: só o timer conta.
    fps = 31;
    expect(aoAtualizar).toHaveBeenCalledTimes(1);
    expect(agenda.pendentes()).toBe(1);
    agendador.parar();
    expect(agenda.pendentes()).toBe(0);
  });

  it('não repinta quando o fps exibido não mudou o suficiente', () => {
    const agenda = agendaHud();
    let fps = 30;
    const aoAtualizar = vi.fn();
    const agendador = new AgendadorHud({
      lerFps: () => fps,
      aoAtualizar,
      agendar: agenda.agendar,
      cancelar: agenda.cancelar,
    });
    agendador.iniciar();
    agenda.rodar();
    fps += DIFERENCA_FPS / 2;
    agenda.rodar();
    expect(aoAtualizar).toHaveBeenCalledTimes(1);
    fps += DIFERENCA_FPS;
    agenda.rodar();
    expect(aoAtualizar).toHaveBeenCalledTimes(2);
    agendador.parar();
  });

  it('sujar força a próxima leitura mesmo com o mesmo valor', () => {
    const agenda = agendaHud();
    const aoAtualizar = vi.fn();
    const agendador = new AgendadorHud({
      lerFps: () => 25,
      aoAtualizar,
      agendar: agenda.agendar,
      cancelar: agenda.cancelar,
    });
    agendador.iniciar();
    agenda.rodar();
    agendador.sujar();
    agenda.rodar();
    expect(aoAtualizar).toHaveBeenCalledTimes(2);
    agendador.parar();
  });

  it('trata leitura inválida como 0 fps', () => {
    const agenda = agendaHud();
    const aoAtualizar = vi.fn();
    const agendador = new AgendadorHud({
      lerFps: () => Number.NaN,
      aoAtualizar,
      agendar: agenda.agendar,
      cancelar: agenda.cancelar,
    });
    agendador.iniciar();
    agenda.rodar();
    expect(aoAtualizar).toHaveBeenCalledWith(0);
    agendador.parar();
  });

  it('publica o intervalo padrão do HUD', () => {
    expect(INTERVALO_HUD_MS).toBe(100);
  });
});
