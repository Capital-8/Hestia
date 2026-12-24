import { describe, expect, it } from 'vitest';
import { correnteGeralDoQuadro } from './correnteQuadro.ts';

describe('corrente geral do quadro por tipo de rede', () => {
  it('uma fase, duas fases e três fases: contas literais', () => {
    // 1270 VA / 127 V = 10 A (uma fase).
    expect(correnteGeralDoQuadro([{ tensao: 127, potenciaVA: 1270 }])).toBeCloseTo(10, 9);
    // 11000 VA / 220 V = 50 A (duas fases, tensão entre fases).
    expect(correnteGeralDoQuadro([{ tensao: 220, potenciaVA: 11000 }])).toBeCloseTo(50, 9);
    // 38000 VA / (√3 × 380 V) = 57,721... A (três fases, tensão entre fases).
    expect(correnteGeralDoQuadro([{ tensao: 380, potenciaVA: 38000 }])).toBeCloseTo(38000 / (Math.sqrt(3) * 380), 9);
  });

  it('127 V distribuído em mais de uma fase usa a fase mais carregada, não a soma', () => {
    // 1270 (10 A) + 2540 (20 A) + 3810 (30 A), uma fase cada: a mais carregada é 30 A (a soma seria 60 A).
    expect(correnteGeralDoQuadro([
      { tensao: 127, potenciaVA: 1270 },
      { tensao: 127, potenciaVA: 2540 },
      { tensao: 127, potenciaVA: 3810 },
    ])).toBeCloseTo(30, 9);
    // Quatro cargas iguais de 10 A: R=20, S=10, T=10 → 20 A.
    expect(correnteGeralDoQuadro([
      { tensao: 127, potenciaVA: 1270 },
      { tensao: 127, potenciaVA: 1270 },
      { tensao: 127, potenciaVA: 1270 },
      { tensao: 127, potenciaVA: 1270 },
    ])).toBeCloseTo(20, 9);
  });
});
