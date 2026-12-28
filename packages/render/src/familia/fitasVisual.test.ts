import { describe, expect, it } from 'vitest';
import { COR_FITA_PADRAO, ESPESSURA_FITA_PADRAO_MM, fitasDaPeca, type FitaVisual } from './fitasVisual.ts';

/** Peça horizontal (eixo z): u = X, v = Y, w = Z. Origem (1, 2, 3), 0,500 × 0,400 × 0,018 m. */
const pecaZ = {
  eixo: 'z' as const,
  origem: [1, 2, 3] as [number, number, number],
  tamanho: [0.5, 0.4] as [number, number],
  espessura: 0.018,
  vazio: false,
  fita: { n: 'f_n', s: 'f_s', l: 'f_l', o: 'f_o' },
};

const fitas: Record<string, FitaVisual> = {
  f_n: { cor: '#112233', espessura: 1 },
  f_s: { cor: '#445566', espessura: 0.45 },
  f_l: { cor: '#778899', espessura: 2 },
  f_o: {},
};

describe('faixas de fita no 3D (0.2.9)', () => {
  it('peça horizontal: uma faixa por lado, avançando para fora com a espessura da fita', () => {
    const faixas = fitasDaPeca(pecaZ, fitas);
    expect(faixas.map((f) => f.lado)).toEqual(['n', 's', 'l', 'o']);

    const [n, s, l, o] = faixas;
    // n: v = b (Y = 2,400) para fora +1 mm; ao longo de u (X) e da espessura (Z).
    expect(n!.centro[0]).toBeCloseTo(1.25, 9);
    expect(n!.centro[1]).toBeCloseTo(2.4005, 9);
    expect(n!.centro[2]).toBeCloseTo(3.009, 9);
    expect(n!.tamanho[0]).toBeCloseTo(0.5, 9);
    expect(n!.tamanho[1]).toBeCloseTo(0.001, 9);
    expect(n!.tamanho[2]).toBeCloseTo(0.018, 9);
    // s: v = 0 (Y = 2,000) para fora -0,45 mm.
    expect(s!.centro[0]).toBeCloseTo(1.25, 9);
    expect(s!.centro[1]).toBeCloseTo(1.999775, 9);
    expect(s!.centro[2]).toBeCloseTo(3.009, 9);
    expect(s!.tamanho[1]).toBeCloseTo(0.00045, 9);
    // l: u = a (X = 1,5) para fora +2 mm; ao longo de v (Y).
    expect(l!.centro[0]).toBeCloseTo(1.501, 9);
    expect(l!.centro[1]).toBeCloseTo(2.2, 9);
    expect(l!.tamanho[0]).toBeCloseTo(0.002, 9);
    expect(l!.tamanho[1]).toBeCloseTo(0.4, 9);
    // o: u = 0 (X = 1,0) para fora -0,45 mm (padrão) e cor padrão.
    expect(o!.centro[0]).toBeCloseTo(0.999775, 9);
    expect(o!.tamanho[0]).toBeCloseTo(ESPESSURA_FITA_PADRAO_MM / 1000, 9);
    expect(o!.cor).toBe(COR_FITA_PADRAO);
  });

  it('a cor vem do catálogo (#rrggbb) e inválida cai no creme padrão', () => {
    expect(fitasDaPeca(pecaZ, fitas).map((f) => f.cor)).toEqual([
      0x112233, 0x445566, 0x778899, COR_FITA_PADRAO,
    ]);
    expect(fitasDaPeca(pecaZ, { ...fitas, f_n: { cor: 'vermelho' } })[0]!.cor).toBe(COR_FITA_PADRAO);
  });

  it('peça vertical em X: eixo da espessura vira X e a frente é a aresta oeste', () => {
    const faixas = fitasDaPeca({
      eixo: 'x', origem: [0, 0, 0], tamanho: [0.6, 0.7], espessura: 0.018, vazio: false,
      fita: { o: 'f_s' },
    }, { f_s: { espessura: 2 } });
    expect(faixas).toHaveLength(1);
    expect(faixas[0]!.lado).toBe('o');
    expect(faixas[0]!.centro[0]).toBeCloseTo(0.009, 9);
    expect(faixas[0]!.centro[1]).toBeCloseTo(-0.001, 9);
    expect(faixas[0]!.centro[2]).toBeCloseTo(0.35, 9);
    expect(faixas[0]!.tamanho[0]).toBeCloseTo(0.018, 9);
    expect(faixas[0]!.tamanho[1]).toBeCloseTo(0.002, 9);
    expect(faixas[0]!.tamanho[2]).toBeCloseTo(0.7, 9);
  });

  it('peça vertical em Y: a espessura vira Y e a faixa acompanha', () => {
    const faixas = fitasDaPeca({
      eixo: 'y', origem: [0, 0, 0], tamanho: [0.6, 0.7], espessura: 0.018, vazio: false,
      fita: { s: 'f_s' },
    }, { f_s: { espessura: 1 } });
    expect(faixas[0]!.centro[0]).toBeCloseTo(0.3, 9);
    expect(faixas[0]!.centro[1]).toBeCloseTo(0.009, 9);
    expect(faixas[0]!.centro[2]).toBeCloseTo(-0.0005, 9);
    expect(faixas[0]!.tamanho[0]).toBeCloseTo(0.6, 9);
    expect(faixas[0]!.tamanho[1]).toBeCloseTo(0.018, 9);
    expect(faixas[0]!.tamanho[2]).toBeCloseTo(0.001, 9);
  });

  it('peça vazia, sem fita ou com medida inválida não desenha faixa', () => {
    expect(fitasDaPeca({ ...pecaZ, vazio: true })).toEqual([]);
    expect(fitasDaPeca({ ...pecaZ, fita: null })).toEqual([]);
    expect(fitasDaPeca({ ...pecaZ, tamanho: [0, 0.4] })).toEqual([]);
  });
});

describe('fita padrão das famílias', () => {
  it('segue a cor da chapa: não desenha faixa, e as outras fitas da mesma peça continuam', () => {
    const peca = { ...pecaZ, fita: { n: 'fita_pvc', s: 'fita_pvc', l: 'f_l', o: 'fita_pvc' } };
    expect(fitasDaPeca(peca, { ...fitas, fita_pvc: { cor: '#e8e1d2' } }).map((f) => f.lado)).toEqual(['l']);
  });
});
