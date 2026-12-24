import { describe, expect, it } from 'vitest';
import { condutoresForaDaCaixa, quadroDeProva } from './quadroFiacaoDentroCasos.ts';

describe('condutores dentro da caixa (eixo, raio e parede)', () => {
  for (const din of [12, 24, 54] as const) {
    for (const montagem of ['embutir', 'sobrepor'] as const) {
      it(`${din} módulos, de ${montagem}: nenhum condutor entra na parede lateral`, () => {
        const { p, c } = quadroDeProva(din, montagem);
        expect(condutoresForaDaCaixa(p, c)).toEqual([]);
      });
    }
  }
});
