import { alterarEstruturaCaixaria, criarFamiliaCaixaria, type Familia } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { listaDePecas } from './listaPecas.ts';
import { pecasParaCorte, planoDeCorte, type ChapaParaCorte } from './planoCorte.ts';
import type { PecaResolvida } from './pecas.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Sapata por lados na resolução (ficha M-C2b). Valores LITERAIS, calculados à mão: L 800, P 560, MDF 18 (esp 0,018 m), recuo 50 mm,
 * altura 100 mm. Posições e tamanhos em metros.
 */

const comLados = (lados: string[]): Familia => {
  const f = criarFamiliaCaixaria();
  expect(alterarEstruturaCaixaria(f, { rodape: { tipo: 'sapata', altura: 100, recuo: 50, sapataLados: lados as never } })).toBeNull();
  return f;
};

const peca = (f: Familia, id: string): PecaResolvida => {
  const achadas = resolverFamilia(f).pecas.filter((p) => p.id === id);
  expect(achadas).toHaveLength(1);
  return achadas[0]!;
};

describe('sapata por lados na resolução', () => {
  it('frente e esquerda: frente comprimento 0,800, origem y 0,050; esquerda comprimento 0,474, origem y 0,068, altura 0,100, origem x 0', () => {
    const f = comLados(['frente', 'esquerda']);
    expect(resolverFamilia(f).erros).toEqual([]);
    const frente = peca(f, 'cx_sapata_frente');
    expect(frente.tamanho[0]).toBeCloseTo(0.8, 6);
    expect(frente.origem[1]).toBeCloseTo(0.05, 6);
    const esq = peca(f, 'cx_sapata_esq');
    expect(esq.tamanho[0]).toBeCloseTo(0.474, 6);
    expect(esq.origem[1]).toBeCloseTo(0.068, 6);
    expect(esq.tamanho[1]).toBeCloseTo(0.1, 6);
    expect(esq.origem[0]).toBeCloseTo(0, 6);
  });

  it('só fundo: comprimento 0,800, origem y 0,542 (560 − 18)', () => {
    const fundo = peca(comLados(['fundo']), 'cx_sapata_fundo');
    expect(fundo.tamanho[0]).toBeCloseTo(0.8, 6);
    expect(fundo.origem[1]).toBeCloseTo(0.542, 6);
  });

  it('só direita: origem x 0,782 (800 − 18)', () => {
    const dir = peca(comLados(['direita']), 'cx_sapata_dir');
    expect(dir.origem[0]).toBeCloseTo(0.782, 6);
    expect(dir.origem[1]).toBeCloseTo(0.068, 6);
    expect(dir.tamanho[0]).toBeCloseTo(0.474, 6);
  });

  it('quatro lados: frente + fundo somam 1,600; esquerda e direita 0,474 cada', () => {
    const f = comLados(['frente', 'fundo', 'esquerda', 'direita']);
    const pecas = resolverFamilia(f).pecas.filter((p) => p.id.startsWith('cx_sapata'));
    expect(pecas).toHaveLength(4);
    const comp = (id: string): number => pecas.find((p) => p.id === id)!.tamanho[0];
    expect(comp('cx_sapata_frente') + comp('cx_sapata_fundo')).toBeCloseTo(1.6, 6);
    expect(comp('cx_sapata_esq')).toBeCloseTo(0.474, 6);
    expect(comp('cx_sapata_dir')).toBeCloseTo(0.474, 6);
  });

  it('lista de peças: cada peça de sapata entra no plano de corte com chapa mdf18', () => {
    const f = comLados(['frente', 'esquerda']);
    const linhas = listaDePecas(resolverFamilia(f).pecas);
    const linhasSapata = linhas.filter((l) => l.nome === 'Sapata');
    expect(linhasSapata).toHaveLength(2);
    expect(linhasSapata.every((l) => l.chapa === 'mdf18' && l.quantidade === 1)).toBe(true);

    const chapa: ChapaParaCorte = { largura: 2750, altura: 1830, refilo: 10, veio: false, kerf: 3 };
    const plano = planoDeCorte(pecasParaCorte(linhas), chapa);
    expect(plano.naoCouberam).toEqual([]);
    expect(plano.chapas).toHaveLength(1);
  });
});
