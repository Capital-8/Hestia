import { alterarEstruturaCaixaria, criarFamiliaCaixaria, definirMedidaFinal, type Familia } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { listaDePecas } from './listaPecas.ts';
import type { PecaResolvida } from './pecas.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Pés do módulo na resolução (ficha M-C1b). Valores LITERAIS, calculados à mão com a regra de caixariaPes.ts:
 * padrão afastamento 50, passo 800 x 600, lado 40 mm; altura do rodapé 120 mm. Posições em metros (mm / 1000).
 */

const pesDe = (f: Familia): PecaResolvida[] => resolverFamilia(f).pecas.filter((p) => p.id.startsWith('cx_pe_'));

const comPes = (): Familia => {
  const f = criarFamiliaCaixaria();
  expect(alterarEstruturaCaixaria(f, { rodape: { tipo: 'pes', altura: 120, recuo: 0 } })).toBeNull();
  return f;
};

const pecasSobre = (pecas: PecaResolvida[], pontos: Array<[number, number]>): void => {
  expect(pecas).toHaveLength(pontos.length);
  pecas.forEach((p, k) => {
    expect(p.origem[0]).toBeCloseTo(pontos[k]![0], 6);
    expect(p.origem[1]).toBeCloseTo(pontos[k]![1], 6);
    expect(p.extensao[2]).toBeCloseTo(0.12, 6);
    expect(p.espessura).toBeCloseTo(0.12, 6);
    expect(p.tamanho[0]).toBeCloseTo(0.04, 6);
    expect(p.tamanho[1]).toBeCloseTo(0.04, 6);
  });
};

describe('pés do módulo na resolução', () => {
  it('800 x 560: 4 pés nos cantos, 0,12 m de altura, corpo sobe 0,12 m', () => {
    const f = comPes();
    const r = resolverFamilia(f);
    expect(r.erros).toEqual([]);
    const pes = pesDe(f);
    pecasSobre(pes, [[0.05, 0.05], [0.71, 0.05], [0.05, 0.47], [0.71, 0.47]]);
    const base = r.pecas.find((p) => p.id === 'cx_base')!;
    expect(base.origem[2]).toBeCloseTo(0.12, 6);
    expect(r.ferragens.find((g) => g.id === 'cx_fer_pes')?.quantidade).toBe(4);
  });

  it('P = 600: 6 pés, com a estação em profundidade (y = 0,28 m)', () => {
    const f = comPes();
    expect(definirMedidaFinal(f, 'P', 600)).toBeNull();
    pecasSobre(pesDe(f), [[0.05, 0.05], [0.71, 0.05], [0.05, 0.51], [0.71, 0.51], [0.05, 0.28], [0.71, 0.28]]);
    expect(resolverFamilia(f).ferragens.find((g) => g.id === 'cx_fer_pes')?.quantidade).toBe(6);
  });

  it('L = 1600 e P = 560: 6 pés, com a estação em largura (x = 0,78 m)', () => {
    const f = comPes();
    expect(definirMedidaFinal(f, 'L', 1600)).toBeNull();
    pecasSobre(pesDe(f), [[0.05, 0.05], [1.51, 0.05], [0.05, 0.47], [1.51, 0.47], [0.78, 0.05], [0.78, 0.47]]);
    expect(resolverFamilia(f).ferragens.find((g) => g.id === 'cx_fer_pes')?.quantidade).toBe(6);
  });

  it('pés de metal sem chapa: ficam fora das linhas com chapa (plano de corte) e vão para a lista de ferragens', () => {
    // premissa atualizada: liberado pelo dono 12/12 (pé de metal é ferragem; só pé não metálico é peça)
    const f = comPes();
    const r = resolverFamilia(f);
    const pes = r.pecas.filter((p) => p.grupo === 'pes');
    expect(pes.every((p) => p.chapa === null)).toBe(true);
    expect(pes.every((p) => p.material === 'mat_aluminio')).toBe(true);
    const linhas = listaDePecas(r.pecas);
    expect(linhas.filter((l) => l.chapa !== null).some((l) => l.ids.some((id) => id.startsWith('cx_pe_')))).toBe(false);
    expect(linhas.some((l) => l.material === 'mat_aluminio')).toBe(false);
    expect(r.ferragens.find((g) => g.id === 'cx_fer_pes')?.quantidade).toBe(4);
  });

  it('pés de madeira: continuam fora do plano de corte e aparecem na lista de peças', () => {
    const f = comPes();
    const pecas = resolverFamilia(f).pecas.map((p) => (p.grupo === 'pes' ? { ...p, material: 'madeira_macica' } : p));
    const linhas = listaDePecas(pecas);
    const linhaPes = linhas.find((l) => l.ids.some((id) => id.startsWith('cx_pe_')));
    expect(linhaPes?.material).toBe('madeira_macica');
    expect(linhaPes?.quantidade).toBe(4);
    expect(linhaPes?.chapa).toBeNull();
  });

  it('família sem rodape de pés não tem peça cx_pe_* nem ferragem de pé', () => {
    const f = criarFamiliaCaixaria();
    expect(pesDe(f)).toEqual([]);
    expect(resolverFamilia(f).ferragens.some((g) => g.id === 'cx_fer_pes')).toBe(false);
  });
});
