import { describe, expect, it } from 'vitest';
import { ndcDoPonteiroNoRect } from './gizmoAninhado.ts';

describe('ndcDoPonteiroNoRect', () => {
  const rect = { left: 100, top: 50, width: 400, height: 200 };

  it('centro do canvas vai para (0, 0)', () => {
    expect(ndcDoPonteiroNoRect(300, 150, rect)).toEqual({ x: 0, y: 0 });
  });

  it('canto superior esquerdo vai para (-1, 1) e inferior direito para (1, -1): Y cresce para cima', () => {
    expect(ndcDoPonteiroNoRect(100, 50, rect)).toEqual({ x: -1, y: 1 });
    expect(ndcDoPonteiroNoRect(500, 250, rect)).toEqual({ x: 1, y: -1 });
  });

  it('ponto a um quarto da largura e da altura de cima', () => {
    const p = ndcDoPonteiroNoRect(200, 100, rect);
    expect(p.x).toBeCloseTo(-0.5, 6);
    expect(p.y).toBeCloseTo(0.5, 6);
  });

  it('canvas sem área devolve (0, 0) em vez de dividir por zero', () => {
    expect(ndcDoPonteiroNoRect(300, 150, { left: 0, top: 0, width: 0, height: 200 })).toEqual({ x: 0, y: 0 });
  });
});
