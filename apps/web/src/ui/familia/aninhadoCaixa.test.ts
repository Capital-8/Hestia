import type { PecaResolvida } from '@hestia/engine';
import { describe, expect, it } from 'vitest';
import { caixaMmDoAninhado } from './aninhadoCaixa.ts';

/* Valores literais calculados à mão (metros na entrada, mm na saída). */

function peca(extra: Pick<PecaResolvida, 'id' | 'origem' | 'extensao'> & Partial<PecaResolvida>): PecaResolvida {
  return {
    nome: 'p', indice: 1, papel: 'painel', eixo: 'z', vazio: false,
    tamanho: [extra.extensao[0], extra.extensao[1]], espessura: extra.extensao[2],
    contorno: null, material: null, fita: null, veio: null, grupo: null, chapa: null,
    usinagens: [], deAninhado: null, ...extra,
  };
}

const pecas = [
  peca({ id: 'a/1', origem: [0.1, 0.2, 0], extensao: [0.018, 0.5, 0.7], deAninhado: 'a' }),
  peca({ id: 'a/2', origem: [0.482, 0.2, 0], extensao: [0.018, 0.5, 0.7], deAninhado: 'a' }),
  peca({ id: 'b/1', origem: [5, 5, 5], extensao: [0.1, 0.1, 0.1], deAninhado: 'b' }),
  peca({ id: 'a/v', origem: [9, 9, 9], extensao: [0.1, 0.1, 0.1], deAninhado: 'a', vazio: true }),
];

describe('caixaMmDoAninhado', () => {
  it('envolve as peças do aninhado, ignorando as vazias', () => {
    expect(caixaMmDoAninhado(pecas, 'a')).toEqual({ id: 'a', min: [100, 200, 0], max: [500, 700, 700] });
  });

  it('outro aninhado tem a própria caixa', () => {
    expect(caixaMmDoAninhado(pecas, 'b')).toEqual({ id: 'b', min: [5000, 5000, 5000], max: [5100, 5100, 5100] });
  });

  it('id sem peças e lista vazia devolvem null', () => {
    expect(caixaMmDoAninhado(pecas, 'z')).toBeNull();
    expect(caixaMmDoAninhado([], 'a')).toBeNull();
  });

  it('instâncias de repetir entram todas na união', () => {
    const rep = [
      peca({ id: 'a[1]/x', origem: [0, 0, 0], extensao: [0.1, 0.1, 0.1], deAninhado: 'a' }),
      peca({ id: 'a[2]/x', origem: [0.3, 0, 0], extensao: [0.1, 0.1, 0.1], deAninhado: 'a' }),
    ];
    expect(caixaMmDoAninhado(rep, 'a')).toEqual({ id: 'a', min: [0, 0, 0], max: [400, 100, 100] });
  });
});
