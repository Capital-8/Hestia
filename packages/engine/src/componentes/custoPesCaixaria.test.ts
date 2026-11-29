import { alterarEstruturaCaixaria, CATALOGO_PADRAO, criarFamiliaCaixaria, definirMedidaFinal, type Familia } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { custoEstimado, resumirLista } from './listaPecas.ts';
import type { FerragemResolvida } from './pecas.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Custo dos pés no orçamento (ficha M-C1c). Valores LITERAIS: pé regulável do catálogo padrão custa 4; pino custa 0,3.
 * Caixaria 800 x 560 com pés de 120 mm: 4 pés; com P = 600: 6 pés.
 */

const comPes = (): Familia => {
  const f = criarFamiliaCaixaria();
  expect(alterarEstruturaCaixaria(f, { rodape: { tipo: 'pes', altura: 120 } })).toBeNull();
  return f;
};

const ferragensDe = (f: Familia): FerragemResolvida[] => resolverFamilia(f).ferragens;
const parcelaFerragens = (ferragens: FerragemResolvida[]): number =>
  custoEstimado(resumirLista([]), CATALOGO_PADRAO, ferragens).ferragens;

describe('custo dos pés no orçamento', () => {
  it('ferragem de pés tem quantidade 4 e código pe; custo 16 pelo catálogo padrão', () => {
    const f = comPes();
    const pe = ferragensDe(f).find((g) => g.id === 'cx_fer_pes');
    expect(pe?.quantidade).toBe(4);
    expect(pe?.codigo).toBe('pe');
    expect(parcelaFerragens(ferragensDe(f))).toBe(16);
  });

  it('P = 600: 6 pés e custo 24', () => {
    const f = comPes();
    expect(definirMedidaFinal(f, 'P', 600)).toBeNull();
    expect(parcelaFerragens(ferragensDe(f))).toBe(24);
  });

  it('ferragem com id do catálogo continua casando por id: pino 10 x 0,3 = 3', () => {
    const pino: FerragemResolvida = { id: 'pino', nome: 'Pino', codigo: null, quantidade: 10, custo: null };
    expect(parcelaFerragens([pino])).toBe(3);
  });

  it('sem id do catálogo, casa pelo código: id próprio com codigo pe, quantidade 2 = 8', () => {
    const outra: FerragemResolvida = { id: 'cx_fer_outra', nome: 'Outra', codigo: 'pe', quantidade: 2, custo: null };
    expect(parcelaFerragens([outra])).toBe(8);
  });

  it('custo próprio da ferragem prevalece sobre o catálogo', () => {
    const propria: FerragemResolvida = { id: 'pe', nome: 'Pé', codigo: 'pe', quantidade: 2, custo: 5 };
    expect(parcelaFerragens([propria])).toBe(10);
  });
});
