import { describe, expect, it } from 'vitest';
import { apararEletrodutos, cortarNasBordas, encostoNoQuadro, linhasDaPeca, PAPEL_ELETRODUTO, alinharQuaseRetos, COR_ELETRODUTO, semSobras } from './planEletrodutoUnifilar.ts';
import { juntarRepetidos, type Percurso } from './planFiacaoPercursos.ts';
import type { StrokeOp } from './types.ts';

/* Eletroduto da planta elétrica: linha contínua até a borda do símbolo, e uma chamada só onde se lê um percurso só. */

const p = (x: number, y: number): { x: number; y: number } => ({ x, y });

describe('linha do eletroduto', () => {
  it('vai de ligação a ligação; a curva do motor só vale quando chega às duas pontas', () => {
    expect(linhasDaPeca([p(0, 0), p(1, 1)])).toEqual([[p(0, 0), p(1, 1)]]);
    const arco = [p(0, 0), p(0.8, 0.2), p(1, 1)];
    expect(linhasDaPeca([p(0, 0), p(1, 1)], arco)).toEqual([arco]);
    // Curva parcial deixaria falha: fica a reta entre as pontas.
    expect(linhasDaPeca([p(0, 0), p(1, 1)], arco.slice(0, 2))).toEqual([[p(0, 0), p(1, 1)]]);
  });

  it('subida não vira traço; a derivação liga a terceira ponta à linha principal', () => {
    expect(linhasDaPeca([p(2, 2), p(2, 2)])).toEqual([]);
    expect(linhasDaPeca([p(0, 0), p(2, 0), p(1, 0.5)])).toEqual([[p(0, 0), p(2, 0)], [p(1, 0.5), p(1, 0)]]);
  });

  it('para na borda do círculo e do retângulo, sem atravessar o símbolo', () => {
    expect(cortarNasBordas([p(0, 0), p(4, 0)], [{ cx: 2, cy: 0, r: 0.5 }])).toEqual([[p(0, 0), p(1.5, 0)], [p(2.5, 0), p(4, 0)]]);
    expect(cortarNasBordas([p(0, 0), p(2, 0)], [{ x0: 1.5, y0: -1, x1: 2.5, y1: 1 }])).toEqual([[p(0, 0), p(1.5, 0)]]);
  });

  it('é levada até o quadro quando para a um palmo dele, e só os traços de eletroduto mudam', () => {
    const quadro = { minX: 0, minY: 0, maxX: 0.4, maxY: 0.2 };
    expect(encostoNoQuadro(p(0.5, 0.1), [quadro])).toEqual(p(0.4, 0.1));
    expect(encostoNoQuadro(p(0.9, 0.1), [quadro])).toBeNull();
    const outro: StrokeOp = { pts: [p(0.5, 0.1), p(2, 0.1)], closed: false, widthPx: 1, color: '#000000', alpha: 1 };
    const strokes: StrokeOp[] = [outro, { ...outro, role: PAPEL_ELETRODUTO }];
    apararEletrodutos(strokes, [], [quadro]);
    expect(strokes).toHaveLength(3);
    expect(strokes[2]!.pts).toEqual([p(0.5, 0.1), p(0.4, 0.1)]);
  });
});

describe('chamadas repetidas', () => {
  const percurso = (id: string, segmentos: Percurso['segmentos'], nos: string[] = []): Percurso => ({ trechoIds: [id], segmentos, ponto: [0, 0], nos });
  const juntar = (a: Percurso, b: Percurso, chaveB = 'x'): number => juntarRepetidos([{ r: a, chave: 'x' }, { r: b, chave: chaveB }], () => [2, 0]).length;

  it('junta o que corre um sobre o outro ou segue em linha reta pela caixa, quando o conteúdo é o mesmo', () => {
    expect(juntar(percurso('a', [[0, 0, 2, 0]]), percurso('b', [[1, 0.05, 3, 0.05]]))).toBe(1);
    expect(juntar(percurso('a', [[0, 0, 2, 0]], ['cx']), percurso('b', [[2, 0, 4, 0]], ['cx']))).toBe(1);
    expect(juntar(percurso('a', [[0, 0, 2, 0]], ['cx']), percurso('b', [[2, 0, 4, 0]], ['cx']), 'y')).toBe(2);
  });

  it('ramo que sai de lado, ou percursos afastados, continuam com a própria chamada', () => {
    expect(juntar(percurso('a', [[0, 0, 2, 0]], ['cx']), percurso('b', [[2, 0, 2, 2]], ['cx']))).toBe(2);
    expect(juntar(percurso('a', [[0, 0, 2, 0]]), percurso('b', [[0, 1, 2, 1]]))).toBe(2);
    expect(juntar(percurso('a', [[0, 0, 8, 0]]), percurso('b', [[1, 0, 7, 0]]))).toBe(2);
  });
});

describe('trecho quase reto', () => {
  const duto = (pts: { x: number; y: number }[]) => ({ pts, closed: false, widthPx: 1, color: COR_ELETRODUTO, alpha: 1, role: PAPEL_ELETRODUTO });

  it('fica ortogonal e a peça vizinha acompanha a ponta movida', () => {
    const strokes = [duto([{ x: 0, y: 0 }, { x: 4, y: 0.07 }]), duto([{ x: 4, y: 0.07 }, { x: 4, y: 1 }])];
    alinharQuaseRetos(strokes);
    expect(strokes[0]!.pts).toEqual([{ x: 0, y: 0 }, { x: 4, y: 0 }]);
    expect(strokes[1]!.pts).toEqual([{ x: 4, y: 0 }, { x: 4, y: 1 }]);
  });

  it('não mexe em diagonal de verdade nem em trecho curto', () => {
    const strokes = [duto([{ x: 0, y: 0 }, { x: 2, y: 1 }]), duto([{ x: 0, y: 0 }, { x: 0.1, y: 0.05 }])];
    alinharQuaseRetos(strokes);
    expect(strokes[0]!.pts[1]).toEqual({ x: 2, y: 1 });
    expect(strokes[1]!.pts[1]).toEqual({ x: 0.1, y: 0.05 });
  });
});

describe('sobra de eletroduto', () => {
  const duto = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ pts: [a, b], closed: false, widthPx: 1, color: COR_ELETRODUTO, alpha: 1, role: PAPEL_ELETRODUTO });
  const caixa = [{ cx: 0, cy: 0, r: 0.25 }, { cx: 3, cy: 0, r: 0.25 }];

  it('o retorno curto além do símbolo some e a ligação entre dois símbolos fica', () => {
    const ligacao = duto({ x: 0.25, y: 0 }, { x: 2.75, y: 0 });
    const sobra = [duto({ x: -0.25, y: 0 }, { x: -0.4, y: 0 }), duto({ x: -0.4, y: 0 }, { x: -0.48, y: 0 })];
    expect(semSobras([ligacao, ...sobra], caixa)).toEqual([ligacao]);
  });

  it('um ramo comprido que sai do símbolo fica', () => {
    const ramo = duto({ x: -0.25, y: 0 }, { x: -1.5, y: 0 });
    expect(semSobras([ramo], caixa)).toEqual([ramo]);
  });
});
