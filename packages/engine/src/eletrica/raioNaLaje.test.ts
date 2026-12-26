import { describe, expect, it } from 'vitest';
import { ajustarAoRaio, faltaDeRaio } from './raioNaLaje.ts';
import { afastarParalelos } from './desvioNaLaje.ts';
import type { V3 } from './rotaPorTuboBase.ts';

describe('raio de curvatura do flexível na laje', () => {
  const rota: V3[] = [[0, 0, 0], [0.3, 0, 0], [1.5, 0, 0], [1.55, 0.05, 0], [1.6, 0, 0], [3, 0, 0], [3, 1, 0]];

  it('simplifica o zigue-zague que não comporta o raio e mantém as pontas', () => {
    expect(faltaDeRaio(rota, 0.19).total).toBeGreaterThan(0);
    const nova = ajustarAoRaio(rota, 0.19, () => true);
    expect(faltaDeRaio(nova, 0.19).total).toBe(0);
    expect(nova[0]).toEqual(rota[0]);
    expect(nova[nova.length - 1]).toEqual(rota[rota.length - 1]);
  });

  it('não troca a rota quando nenhuma troca é válida', () => {
    expect(ajustarAoRaio(rota, 0.19, () => false)).toEqual(rota);
  });

  it('afasta para o lado o trecho que correria sobre outro eletroduto', () => {
    const vizinho = { a: [0, 0, 3] as V3, b: [4, 0, 3] as V3, raio: 0.0125 };
    const plano = afastarParalelos([{ x: 0, y: 0 }, { x: 4, y: 0 }], [vizinho], 0.016, 3, () => true);
    expect(plano.length).toBe(4);
    expect(Math.abs(plano[1]!.y)).toBeGreaterThan(0.028);
    expect(plano[3]).toEqual({ x: 4, y: 0 });
  });
});
