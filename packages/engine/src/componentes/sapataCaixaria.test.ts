import { alterarEstruturaCaixaria, CATALOGO_PADRAO, criarFamiliaCaixaria, definirMedidaFinal, type Familia } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { custoEstimado, listaDePecas, resumirLista } from './listaPecas.ts';
import { pecasParaCorte, planoDeCorte, type ChapaParaCorte } from './planoCorte.ts';
import type { PecaResolvida } from './pecas.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Sapata, pé com roldana e pés de catálogo na resolução (ficha M-C2b). Valores LITERAIS, calculados à mão: 800 x 720 x 560,
 * MDF 18 (esp 0,018 m), recuo 50 mm. Posições em metros; custos pelo catálogo padrão (roldana 75 = 18; roldana 100 freio = 28;
 * regulável 100-150 = 9).
 */

const comRodape = (rodape: Record<string, unknown>): Familia => {
  const f = criarFamiliaCaixaria();
  expect(alterarEstruturaCaixaria(f, { rodape: rodape as never })).toBeNull();
  return f;
};

const sapataDe = (f: Familia): PecaResolvida => {
  const achadas = resolverFamilia(f).pecas.filter((p) => p.id === 'cx_sapata');
  expect(achadas).toHaveLength(1);
  return achadas[0]!;
};

const pesDe = (f: Familia): PecaResolvida[] => resolverFamilia(f).pecas.filter((p) => p.id.startsWith('cx_pe_'));

const pecasSobre = (pecas: PecaResolvida[], pontos: Array<[number, number]>, altura: number): void => {
  expect(pecas).toHaveLength(pontos.length);
  pecas.forEach((p, k) => {
    expect(p.origem[0]).toBeCloseTo(pontos[k]![0], 6);
    expect(p.origem[1]).toBeCloseTo(pontos[k]![1], 6);
    expect(p.espessura).toBeCloseTo(altura, 6);
    expect(p.tamanho[0]).toBeCloseTo(0.04, 6);
    expect(p.tamanho[1]).toBeCloseTo(0.04, 6);
  });
};

const custoDasFerragens = (f: Familia): number =>
  custoEstimado(resumirLista([]), CATALOGO_PADRAO, resolverFamilia(f).ferragens).ferragens;

describe('sapata na resolução', () => {
  it('sentido largura, L = 800: comprimento 0,800, altura 0,100, espessura 0,018, origem (0; 0,050; 0); corpo sobe 0,100', () => {
    const f = comRodape({ tipo: 'sapata', altura: 100 });
    const r = resolverFamilia(f);
    expect(r.erros).toEqual([]);
    const s = sapataDe(f);
    expect(s.tamanho[0]).toBeCloseTo(0.8, 6);
    expect(s.tamanho[1]).toBeCloseTo(0.1, 6);
    expect(s.espessura).toBeCloseTo(0.018, 6);
    expect(s.origem[0]).toBeCloseTo(0, 6);
    expect(s.origem[1]).toBeCloseTo(0.05, 6);
    expect(s.origem[2]).toBeCloseTo(0, 6);
    expect(r.pecas.find((p) => p.id === 'cx_base')!.origem[2]).toBeCloseTo(0.1, 6);
  });

  it('sentido profundidade, P = 560: comprimento 0,510, altura 0,100, origem (0,391; 0,050; 0)', () => {
    const s = sapataDe(comRodape({ tipo: 'sapata', altura: 100, sapataSentido: 'profundidade' }));
    expect(s.tamanho[0]).toBeCloseTo(0.51, 6);
    expect(s.tamanho[1]).toBeCloseTo(0.1, 6);
    expect(s.origem[0]).toBeCloseTo(0.391, 6);
    expect(s.origem[1]).toBeCloseTo(0.05, 6);
  });

  it('medida final L = 1200 no sentido largura: comprimento 1,200', () => {
    const f = comRodape({ tipo: 'sapata', altura: 100 });
    expect(definirMedidaFinal(f, 'L', 1200)).toBeNull();
    expect(sapataDe(f).tamanho[0]).toBeCloseTo(1.2, 6);
  });
});

describe('sapata na lista de peças e no plano de corte', () => {
  it('uma linha cx_sapata, quantidade 1, comprimento 800, com chapa mdf18 e entra no plano de corte', () => {
    const f = comRodape({ tipo: 'sapata', altura: 100 });
    const linhas = listaDePecas(resolverFamilia(f).pecas);
    const linhasSapata = linhas.filter((l) => l.nome === 'Sapata');
    expect(linhasSapata).toHaveLength(1);
    const linha = linhasSapata[0]!;
    expect(linha.quantidade).toBe(1);
    expect(linha.comprimento).toBe(800);
    expect(linha.chapa).toBe('mdf18');

    const chapa: ChapaParaCorte = { largura: 2750, altura: 1830, refilo: 10, veio: false, kerf: 3 };
    const plano = planoDeCorte(pecasParaCorte(linhas), chapa);
    expect(plano.naoCouberam).toEqual([]);
    expect(plano.chapas).toHaveLength(1);
  });
});

describe('pé com roldana', () => {
  it('roldana de 75 mm, 800 x 560: 4 blocos cx_pe_* com altura 0,075; ferragem Pé com roldana (rodízio), código pe_roldana_75', () => {
    const f = comRodape({ tipo: 'roldana', altura: 75 });
    pecasSobre(pesDe(f), [[0.05, 0.05], [0.71, 0.05], [0.05, 0.47], [0.71, 0.47]], 0.075);
    const g = resolverFamilia(f).ferragens.find((x) => x.id === 'cx_fer_pes')!;
    expect(g.nome).toBe('Pé com roldana (rodízio)');
    expect(g.codigo).toBe('pe_roldana_75');
    expect(g.quantidade).toBe(4);
    expect(custoDasFerragens(f)).toBe(72);
  });

  it('P = 600: 6 blocos (mesma regra dos pés)', () => {
    const f = comRodape({ tipo: 'roldana', altura: 75 });
    expect(definirMedidaFinal(f, 'P', 600)).toBeNull();
    expect(pesDe(f)).toHaveLength(6);
    expect(resolverFamilia(f).ferragens.find((x) => x.id === 'cx_fer_pes')!.quantidade).toBe(6);
  });

  it('pesModelo pe_roldana_100_freio troca o código e o custo passa a 112', () => {
    const f = comRodape({ tipo: 'roldana', altura: 100, pesModelo: 'pe_roldana_100_freio' });
    expect(resolverFamilia(f).ferragens.find((x) => x.id === 'cx_fer_pes')!.codigo).toBe('pe_roldana_100_freio');
    expect(custoDasFerragens(f)).toBe(112);
  });
});

describe('pés de catálogo para armários', () => {
  it('pesModelo pe_armario_regulavel_100_150: ferragem Pé regulável com esse código, custo 36', () => {
    const f = comRodape({ tipo: 'pes', altura: 120, pesModelo: 'pe_armario_regulavel_100_150' });
    const g = resolverFamilia(f).ferragens.find((x) => x.id === 'cx_fer_pes')!;
    expect(g.nome).toBe('Pé regulável');
    expect(g.codigo).toBe('pe_armario_regulavel_100_150');
    expect(custoDasFerragens(f)).toBe(36);
  });
});
