import { describe, expect, it } from 'vitest';
import { faixasDosParalelos } from './planEletrodutoParalelos.ts';

const linha = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y1 }];

describe('eletrodutos paralelos no desenho', () => {
  it('abre os encostados com o passo pedido, mantendo ordem e centro', () => {
    const linhas = [linha(0, 0, 2, 0), linha(0, 0.02, 2, 0.02), linha(0, 0.03, 2, 0.03)];
    const ys = faixasDosParalelos(linhas, 0.06).linhas.map((l) => l[0]!.y);
    expect(ys[1]! - ys[0]!).toBeCloseTo(0.06);
    expect(ys[2]! - ys[1]!).toBeCloseTo(0.06);
    expect((ys[0]! + ys[1]! + ys[2]!) / 3).toBeCloseTo(0.05 / 3);
  });

  it('não mexe em quem já está afastado nem em linhas sobrepostas', () => {
    const linhas = [linha(0, 0, 2, 0), linha(0, 0.5, 2, 0.5), linha(3, 0, 5, 0), linha(3, 0, 5, 0)];
    expect(faixasDosParalelos(linhas, 0.06).linhas).toEqual(linhas);
  });

  it('não entorta um trecho cuja ponta encosta em outra faixa', () => {
    const linhas = [linha(0, 0, 2, 0), linha(2, 0, 3, 0), linha(2.5, 0.02, 4, 0.02)];
    for (const l of faixasDosParalelos(linhas, 0.06).linhas) expect(l[0]!.y).toBeCloseTo(l[1]!.y);
  });

  it('leva junto a derivação que encosta no meio do trecho', () => {
    const linhas = [linha(0, 0, 2, 0), linha(0, 0.02, 2, 0.02), linha(1, 0.02, 1, 1)];
    const novas = faixasDosParalelos(linhas, 0.06).linhas;
    expect(novas[2]![0]!.y).toBeCloseTo(novas[1]![0]!.y);
  });
});
