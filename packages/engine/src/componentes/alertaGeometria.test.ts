import { describe, expect, it } from 'vitest';
import {
  caixasDeResolucao,
  diagnosticoDeGeometria,
  excessoForaDe,
  problemasDeGeometria,
  sobreposicao,
  tamanhoTotalDasCaixas,
  type CaixaAlerta,
} from './alertaGeometria.ts';
import type { PecaResolvida } from './pecas.ts';

const caixa = (id: string, min: [number, number, number], max: [number, number, number], extra: Partial<CaixaAlerta> = {}): CaixaAlerta => ({
  id, nome: id, papel: 'prateleira', min, max, vazio: false, folga: 0, ...extra,
});
const MOVEL = { min: [0, 0, 0] as const, max: [1000, 600, 2100] as const };

describe('alerta de geometria: peça fora do contorno', () => {
  it('prateleira dentro do móvel não alerta', () => {
    const p = caixa('pr', [18, 0, 1000], [982, 580, 1018]);
    expect(problemasDeGeometria([p], MOVEL)).toEqual([]);
  });

  it('prateleira fixada que passa 372 mm da lateral direita de um móvel de 1000 mm alerta', () => {
    const p = caixa('pr', [672, 0, 1000], [1382, 580, 1018]);
    expect(problemasDeGeometria([p], MOVEL)).toEqual([{ tipo: 'fora_do_contorno', ids: ['pr'], mm: 382 }]);
  });

  it('a tolerância de 1 mm não alerta por arredondamento', () => {
    const p = caixa('pr', [-0.6, 0, 1000], [999.4, 580, 1018]);
    expect(problemasDeGeometria([p], MOVEL)).toEqual([]);
  });

  it('a folga do acabamento deixa o tampo e a lateral de acabamento saírem sem alerta, até o limite da folga', () => {
    const tamp = caixa('cx_tamp_dir', [1000, 0, 0], [1018, 580, 2100], { folga: 20 });
    expect(problemasDeGeometria([tamp], MOVEL)).toEqual([]);
    const forte = caixa('cx_tamp_dir', [1000, 0, 0], [1045, 580, 2100], { folga: 20 });
    expect(problemasDeGeometria([forte], MOVEL)).toEqual([{ tipo: 'fora_do_contorno', ids: ['cx_tamp_dir'], mm: 25 }]);
  });

  it('excessoForaDe pega o maior excesso entre os eixos e aceita folga', () => {
    expect(excessoForaDe(caixa('a', [-30, 0, 0], [10, 10, 10]), MOVEL)).toBe(30);
    expect(excessoForaDe(caixa('a', [-30, 0, 0], [10, 10, 10]), MOVEL, 30)).toBe(0);
    expect(excessoForaDe(caixa('a', [0, 0, 0], [1000, 600, 2100]), MOVEL)).toBe(0);
  });
});

describe('alerta de geometria: peças que se atravessam', () => {
  it('prateleira encostada em lateral (face com face) não alerta', () => {
    const lateral = caixa('lat', [0, 0, 0], [18, 600, 2100], { papel: 'lateral' });
    const pr = caixa('pr', [18, 0, 1000], [982, 580, 1018]);
    expect(problemasDeGeometria([lateral, pr], MOVEL)).toEqual([]);
  });

  it('prateleira que entra 30 mm na lateral alerta, com a sobreposição mínima nos eixos', () => {
    const lateral = caixa('lat', [0, 0, 0], [18, 600, 2100], { papel: 'lateral' });
    const pr = caixa('pr', [-12, 0, 1000], [982, 580, 1018]);
    const p = problemasDeGeometria([lateral, pr], MOVEL).filter((x) => x.tipo === 'atravessa');
    expect(p).toEqual([{ tipo: 'atravessa', ids: ['lat', 'pr'], mm: 18 }]);
  });

  it('sobreposição abaixo da tolerância não é atravessamento; encostada não é sobreposição', () => {
    const a = caixa('a', [0, 0, 0], [100, 100, 100]);
    expect(sobreposicao(a, caixa('b', [100, 0, 0], [200, 100, 100]))).toBe(0);
    expect(sobreposicao(a, caixa('b', [99.5, 0, 0], [200, 100, 100]))).toBe(0.5);
    expect(problemasDeGeometria([a, caixa('b', [99.5, 0, 0], [200, 100, 100])], { min: [0, 0, 0], max: [300, 300, 300] })).toEqual([]);
    expect(sobreposicao(a, caixa('b', [50, 50, 50], [150, 150, 150]))).toBe(50);
  });

  it('peça vazia (recorte) não entra no alerta', () => {
    const a = caixa('a', [0, 0, 0], [100, 100, 100]);
    const vazia = caixa('v', [10, 10, 10], [90, 90, 90], { vazio: true });
    expect(problemasDeGeometria([a, vazia], { min: [0, 0, 0], max: [100, 100, 100] })).toEqual([]);
  });
});

describe('tamanho total do móvel com tampo e laterais de acabamento', () => {
  it('a caixa envolvente inclui tampo (20 mm à frente) e laterais de acabamento (18 mm de cada lado)', () => {
    const base = caixa('base', [18, 0, 0], [1182, 580, 18], { papel: 'base' });
    const lat = caixa('lat', [0, 0, 0], [18, 580, 850], { papel: 'lateral' });
    const tamp = caixa('cx_tamp_dir', [1182, 0, 0], [1200, 580, 850], { papel: 'painel' });
    const tampo = caixa('tp', [-20, -20, 850], [1220, 600, 868], { papel: 'tampo' });
    expect(tamanhoTotalDasCaixas([base, lat, tamp, tampo])).toEqual({ x: 1240, y: 620, z: 868 });
  });

  it('sem peças não vivas, devolve null', () => {
    expect(tamanhoTotalDasCaixas([caixa('v', [0, 0, 0], [1, 1, 1], { vazio: true })])).toBeNull();
  });
});

describe('caixasDeResolucao', () => {
  it('converte m em mm, marca acabamento e folga por papel, e vazia quando não tem extensão', () => {
    const peca = (over: Partial<PecaResolvida>): PecaResolvida => ({
      id: 'cx_lat', nome: 'Lateral', indice: 1, papel: 'lateral', eixo: 'x', vazio: false, origem: [0, 0, 0],
      tamanho: [0.6, 2.1], espessura: 0.018, extensao: [0.018, 0.6, 2.1], contorno: null, material: null, fita: null, veio: null, ...over,
    } as PecaResolvida);
    const [lat, tamp, porta, sem, pux] = caixasDeResolucao([
      peca({}),
      peca({ id: 'cx_tamp_dir', origem: [1.182, 0, 0] }),
      peca({ id: 'porta', papel: 'porta', indice: 2 }),
      peca({ id: 'x', extensao: [0, 1, 1] }),
      peca({ id: 'cx_pux_v1', papel: 'generica', origem: [0.7, -0.05, 0.3], extensao: [0.01, 0.03, 0.16] }),
    ]);
    expect(lat!.max).toEqual([18, 600, 2100]);
    expect(lat!.folga).toBe(0);
    expect(tamp!.folga).toBe(20);
    expect(porta!.id).toBe('porta#2');
    expect(porta!.folga).toBe(40);
    expect(sem!.vazio).toBe(true);
    // E10: puxador e corrediça saem à frente da porta e recebem folga própria.
    expect(pux!.folga).toBe(60);
    const problemas = problemasDeGeometria([pux!], { min: [0, 0, 0], max: [800, 560, 720] });
    expect(problemas).toEqual([]);
  });
});

describe('diagnóstico para o editor', () => {
  const peca = (id: string, origem: [number, number, number], extensao: [number, number, number], papel = 'prateleira'): PecaResolvida => ({
    id, nome: id, indice: 1, papel, eixo: 'z', vazio: false, origem, tamanho: [extensao[0], extensao[1]], espessura: extensao[2],
    extensao, contorno: null, material: null, fita: null, veio: null,
  } as PecaResolvida);

  it('sem L, A e P válidos não há diagnóstico', () => {
    expect(diagnosticoDeGeometria([peca('pr', [0, 0, 0], [1, 1, 1])], { L: 1000 }).problemas).toEqual([]);
  });

  it('prateleira fixada fora de um móvel de 1000 mm aparece com o índice da peça e o nome', () => {
    const pecas = [peca('lat', [0, 0, 0], [0.018, 0.6, 2.1], 'lateral'), peca('pr', [0.672, 0, 1.0], [0.71, 0.58, 0.018])];
    const r = diagnosticoDeGeometria(pecas, { L: 1000, A: 2100, P: 600 });
    expect(r.problemas.map((p) => p.ids)).toEqual([['pr']]);
    expect(r.indices).toEqual([1]);
    expect(r.nomes['pr']).toBe('pr');
  });
});
