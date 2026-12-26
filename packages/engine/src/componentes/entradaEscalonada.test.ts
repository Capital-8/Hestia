import { describe, expect, it } from 'vitest';
import { ligacoesCompativeis, type LigacaoNoMundo } from './ligacoesEncaixe.ts';

/*
 * Caixa e quadro elétricos têm nocautes escalonados: a mesma caixa recebe eletrodutos de bitolas diferentes. Antes, a entrada valia
 * um só DN (o da instância) e todo trecho de outra bitola saía como "incompatível".
 */

const porta = (diametroMm: number, x: Partial<LigacaoNoMundo> = {}): LigacaoNoMundo => ({
  id: 'a', nome: 'a', dominio: 'eletroduto', secao: 'redonda', diametro: diametroMm / 1000, largura: 0, altura: 0, fluxo: 'ambos',
  aceita: ['eletroduto'], posicao: [0, 0, 0], direcao: [1, 0, 0], posicaoMundo: [0, 0, 0], direcaoMundo: [1, 0, 0], flexivel: true, ...x,
} as LigacaoNoMundo);

describe('entrada de nocaute escalonado', () => {
  const caixa = porta(25, { dnNominal: 20, dnMaximo: 32 });
  it('recebe eletroduto de qualquer bitola até o máximo', () => {
    for (const dn of [20, 25, 32]) expect(ligacoesCompativeis(caixa, porta(dn, { dnNominal: dn })).ok, `DN ${dn}`).toBe(true);
  });
  it('recusa o que passa do máximo', () => {
    expect(ligacoesCompativeis(caixa, porta(40, { dnNominal: 40 }))).toEqual({ ok: false, motivo: 'bitolas diferentes' });
  });
  it('não muda a regra entre dois tubos', () => {
    expect(ligacoesCompativeis(porta(20, { dnNominal: 20 }), porta(32, { dnNominal: 32 })).ok).toBe(false);
  });
});
