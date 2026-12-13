import { describe, expect, it } from 'vitest';
import { deltaDoArrasto, eixosDoPlano, pontoMaisProximo, pontosDaCamada, posicaoNaTela, posicaoNormalizada, somarDeltaAoPonto } from './gradeArrasto.ts';

describe('grade FFD na tela', () => {
  it('cada camada tem 9 pontos e o índice usa x mais rápido', () => {
    const pontos = pontosDaCamada([3, 3, 3], 1);
    expect(pontos).toHaveLength(9);
    expect(pontos[0]).toEqual({ indice: 9, i: 0, j: 0 });
    expect(pontos[4]).toEqual({ indice: 13, i: 1, j: 1 });
    expect(pontos[8]).toEqual({ indice: 17, i: 2, j: 2 });
    expect(pontosDaCamada([3, 3, 3], 9)[0]!.indice).toBe(18);
  });

  it('posição normalizada vai de 0 a 1 nas duas direções', () => {
    const p = pontosDaCamada([3, 3, 3], 0);
    expect(posicaoNormalizada(p[0]!, [3, 3, 3])).toEqual([0, 0]);
    expect(posicaoNormalizada(p[8]!, [3, 3, 3])).toEqual([1, 1]);
    expect(posicaoNaTela(p[4]!, [3, 3, 3], 180, 10)).toEqual([100, 100]);
  });

  it('os planos trocam os eixos da tela', () => {
    expect(eixosDoPlano('xy')).toEqual([0, 1]);
    expect(eixosDoPlano('xz')).toEqual([0, 2]);
    expect(eixosDoPlano('yz')).toEqual([1, 2]);
  });

  it('o delta do arrasto respeita o plano e inverte a vertical', () => {
    expect(deltaDoArrasto('xy', 10, 5, 2)).toEqual([20, -10, 0]);
    expect(deltaDoArrasto('xz', 10, 5, 2)).toEqual([20, 0, -10]);
    expect(deltaDoArrasto('yz', 10, 5, 2)).toEqual([0, 20, -10]);
  });

  it('soma o delta sem tocar no eixo perpendicular e acha o ponto mais próximo', () => {
    expect(somarDeltaAoPonto([1, 2, 3], [10, 0, -1])).toEqual([11, 2, 2]);
    const pontos = [
      { ponto: { indice: 0, i: 0, j: 0 }, x: 10, y: 10 },
      { ponto: { indice: 1, i: 1, j: 0 }, x: 110, y: 10 },
    ];
    expect(pontoMaisProximo(30, 30, pontos, 40)?.indice).toBe(0);
    expect(pontoMaisProximo(105, 12, pontos, 40)?.indice).toBe(1);
    expect(pontoMaisProximo(80, 80, pontos, 20)).toBeNull();
  });
});
