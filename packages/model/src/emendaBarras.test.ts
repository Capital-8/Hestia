import { describe, expect, it } from 'vitest';
import { partirNoComprimentoMaximo } from './emendaBarras.ts';

type P3 = [number, number, number];
const comp = (p: readonly P3[]): number => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i]![0], q[1] - p[i]![1], q[2] - p[i]![2]), 0);

describe('emenda de barras mais longas que a barra comprada', () => {
  it('divide em pedaços iguais, cada um dentro do limite, com o transpasse entre eles', () => {
    const pecas = partirNoComprimentoMaximo([[0, 0, 0], [17.14, 0, 0]], 12, 0.252, 0.0063)!;
    expect(pecas).toHaveLength(2);
    for (const p of pecas) expect(comp(p)).toBeCloseTo((17.14 + 0.252) / 2, 6);
    expect(pecas[0]!.at(-1)![0] - pecas[1]![0]![0]).toBeCloseTo(0.252, 6);
    // a segunda fica ao lado, não em cima
    expect(Math.abs(pecas[1]![0]![1])).toBeCloseTo(0.0063, 9);
  });

  it('mantém as pontas dobradas nas peças das extremidades e conserva o aço mais os transpasses', () => {
    const pecas = partirNoComprimentoMaximo([[0, -0.2, 0], [0, 0, 0], [30, 0, 0], [30, -0.2, 0]], 12, 0.4, 0.01)!;
    expect(pecas).toHaveLength(3);
    expect(pecas.reduce((s, p) => s + comp(p), 0)).toBeCloseTo(30.4 + 2 * 0.4, 6);
    for (const p of pecas) expect(comp(p)).toBeLessThanOrEqual(12);
    expect(pecas[0]![0]).toEqual([0, -0.2, 0]);
  });

  it('não mexe no que cabe inteiro, em laço fechado ou com o limite desligado', () => {
    expect(partirNoComprimentoMaximo([[0, 0, 0], [11.9, 0, 0]], 12, 0.4, 0.01)).toBeNull();
    expect(partirNoComprimentoMaximo([[0, 0, 0], [8, 0, 0], [8, 8, 0], [0, 0, 0]], 12, 0.4, 0.01)).toBeNull();
    expect(partirNoComprimentoMaximo([[0, 0, 0], [20, 0, 0]], 0, 0.4, 0.01)).toBeNull();
  });
});
