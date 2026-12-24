import { describe, expect, it } from 'vitest';
import type { Percurso } from './planFiacaoPercursos.ts';
import { separarPernas } from './planFiacaoPernas.ts';

const percurso = (segmentos: Percurso['segmentos'], nos: string[] = ['cx']) => ({ r: { trechoIds: ['t'], segmentos, ponto: [0, 0], nos } as Percurso });
const caixa = (): [number, number] => [0, 0];
const dobrado = percurso([[0, 0, 2, 0], [2, 0, 2, -3]]);

describe('perna que parece solta ganha os próprios fios', () => {
  it('dobra em cima de outro eletroduto: a perna da caixa e o resto têm chamada', () => {
    const outro = percurso([[2, 1, 2, -1]], []);
    const out = separarPernas([dobrado, outro], caixa, []);
    expect(out.filter((i) => i.r.trechoIds === dobrado.r.trechoIds).map((i) => i.r.segmentos)).toEqual([[[0, 0, 2, 0]], [[2, 0, 2, -3]]]);
  });

  it('passa por baixo de um símbolo que não é ponta dela: idem', () => {
    expect(separarPernas([dobrado], caixa, [{ x0: 0.8, y0: -0.2, x1: 1.2, y1: 0.2 }])).toHaveLength(2);
  });

  it('um percurso dobrado e limpo continua com uma chamada só', () => {
    expect(separarPernas([dobrado], caixa, [])).toEqual([dobrado]);
  });
});
