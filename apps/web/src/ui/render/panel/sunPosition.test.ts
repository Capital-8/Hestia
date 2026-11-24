/**
 * Posição do sol (W10a §2) — valores literais da ficha, com tolerância de 1,5°.
 *
 * São Paulo: 21/12/2026 ao meio-dia local ≈ 89,9° (sol quase a pino); 21/06/2026 ≈ 43,0°.
 * Equador no equinócio (20/03/2026) ao meio-dia solar ≈ 90°. Antes do nascer, elevação negativa.
 */

import { describe, expect, it } from 'vitest';
import {
  dataCivilValida,
  diaDoAno,
  janelaDoSol,
  normalizarHora,
  passoDoEstudo,
  posicaoDoSol,
} from './sunPosition.ts';

const TOLERANCIA_GRAUS = 1.5;

const pertoDe = (valor: number, esperado: number, tolerancia = TOLERANCIA_GRAUS): void => {
  expect(Math.abs(valor - esperado)).toBeLessThanOrEqual(tolerancia);
};

describe('posicaoDoSol — valores literais da ficha', () => {
  it('São Paulo no solstício de verão, 12:00 local (fuso −3), fica a pino', () => {
    const posicao = posicaoDoSol(-23.55, -46.63, '2026-12-21', 12, -3);
    pertoDe(posicao.elevacaoGraus, 89.9);
  });

  it('São Paulo no solstício de inverno, 12:00 local, fica em 43,0°', () => {
    const posicao = posicaoDoSol(-23.55, -46.63, '2026-06-21', 12, -3);
    pertoDe(posicao.elevacaoGraus, 43.0);
  });

  it('equador (0; 0) no equinócio de 20/03/2026 ao meio-dia solar fica em 90°', () => {
    const posicao = posicaoDoSol(0, 0, '2026-03-20', 12, 0);
    pertoDe(posicao.elevacaoGraus, 90);
  });

  it('antes do nascer a elevação é negativa', () => {
    const posicao = posicaoDoSol(-23.55, -46.63, '2026-06-21', 4, -3);
    expect(posicao.elevacaoGraus).toBeLessThan(0);
  });

  it('azimute horário a partir do norte: leste de manhã, oeste à tarde', () => {
    const manha = posicaoDoSol(0, 0, '2026-03-20', 9, 0);
    const tarde = posicaoDoSol(0, 0, '2026-03-20', 15, 0);
    pertoDe(manha.azimuteGraus, 90);
    pertoDe(tarde.azimuteGraus, 270);
  });

  it('data inválida não inventa sol (NaN nos dois campos)', () => {
    const posicao = posicaoDoSol(-23.55, -46.63, '2026-02-30', 12, -3);
    expect(Number.isNaN(posicao.elevacaoGraus)).toBe(true);
    expect(Number.isNaN(posicao.azimuteGraus)).toBe(true);
  });

  it('é determinística: três chamadas devolvem exatamente o mesmo valor', () => {
    const a = posicaoDoSol(-23.55, -46.63, '2026-12-21', 12, -3);
    const b = posicaoDoSol(-23.55, -46.63, '2026-12-21', 12, -3);
    const c = posicaoDoSol(-23.55, -46.63, '2026-12-21', 12, -3);
    expect(b).toEqual(a);
    expect(c).toEqual(a);
  });
});

describe('calendário e janela do dia', () => {
  it('valida datas civis e o dia do ano (ano bissexto incluso)', () => {
    expect(dataCivilValida('2026-03-20')).toBe(true);
    expect(dataCivilValida('2024-02-29')).toBe(true);
    expect(dataCivilValida('2026-02-29')).toBe(false);
    expect(dataCivilValida('20/03/2026')).toBe(false);
    expect(diaDoAno('2026-03-20')).toBe(79);
    expect(diaDoAno('2024-03-01')).toBe(61);
    expect(diaDoAno('2026-13-01')).toBeNull();
  });

  it('no equador e no equinócio o dia vai de ~05:57 a ~18:03', () => {
    const janela = janelaDoSol(0, 0, '2026-03-20', 0);
    expect(janela.nascer).not.toBeNull();
    expect(janela.por).not.toBeNull();
    pertoDe(janela.nascer ?? 0, 5.94, 0.1);
    pertoDe(janela.por ?? 0, 18.06, 0.1);
  });

  it('dia ou noite polar não têm nascer nem pôr do sol', () => {
    expect(janelaDoSol(80, 0, '2026-06-21', 0)).toEqual({ nascer: null, por: null });
    expect(janelaDoSol(80, 0, '2026-12-21', 0)).toEqual({ nascer: null, por: null });
  });
});

describe('passoDoEstudo — 100 passos em 10 s (≤10 atualizações/s)', () => {
  it('normaliza a hora para [0, 24) antes de gravar no projeto', () => {
    expect(normalizarHora(24)).toBe(0);
    expect(normalizarHora(-1)).toBe(23);
    expect(normalizarHora(25.5)).toBe(1.5);
  });

  it('divide a janela em 100 passos de 0,12 h', () => {
    const passo = passoDoEstudo(6, 6, 18);
    expect(passo.terminou).toBe(false);
    expect(passo.hora).toBeCloseTo(6.12, 10);
  });

  it('termina exatamente no pôr do sol', () => {
    const passo = passoDoEstudo(17.95, 6, 18);
    expect(passo.terminou).toBe(true);
    expect(passo.hora).toBe(18);
  });
});
