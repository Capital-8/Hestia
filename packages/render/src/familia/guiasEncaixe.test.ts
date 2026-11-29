import { describe, expect, it } from 'vitest';
import { arestasDaGuia, ehTracejada, mmParaMetros } from './guiasEncaixe.ts';

describe('mmParaMetros', () => {
  it('converte mm em m com literais: 400 mm = 0,4 m; -15 mm = -0,015 m', () => {
    expect(mmParaMetros(400)).toBe(0.4);
    expect(mmParaMetros(-15)).toBe(-0.015);
    expect(mmParaMetros(1500)).toBe(1.5);
  });

  it('zero (inclusive -0) vira zero positivo', () => {
    expect(Object.is(mmParaMetros(-0), -0)).toBe(false);
    expect(mmParaMetros(0)).toBe(0);
  });
});

describe('ehTracejada', () => {
  it("'alinha' é tracejada; 'encosta' é linha cheia", () => {
    expect(ehTracejada('alinha')).toBe(true);
    expect(ehTracejada('encosta')).toBe(false);
  });
});

describe('arestasDaGuia', () => {
  // Caixa de 0,5 x 0,6 x 0,7 m, com a face de encaixe em X = 0,4 m.
  const caixa = { min: [0, 0, 0] as const, max: [0.5, 0.6, 0.7] as const };

  it('eixo X: contorno no plano YZ, em X = 0,4 (quatro arestas, fechado)', () => {
    expect(arestasDaGuia(0, 0.4, caixa)).toEqual([
      [
        [0.4, 0, 0],
        [0.4, 0.6, 0],
      ],
      [
        [0.4, 0.6, 0],
        [0.4, 0.6, 0.7],
      ],
      [
        [0.4, 0.6, 0.7],
        [0.4, 0, 0.7],
      ],
      [
        [0.4, 0, 0.7],
        [0.4, 0, 0],
      ],
    ]);
  });

  it('eixo Z: contorno no plano XY, em Z = 0,3', () => {
    const primeira = arestasDaGuia(2, 0.3, caixa)[0];
    expect(primeira).toEqual([
      [0, 0, 0.3],
      [0.5, 0, 0.3],
    ]);
  });
});
