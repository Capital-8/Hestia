import { describe, expect, it } from 'vitest';
import { ligacaoNoMundo, resolverComponente } from '../index.ts';
import type { Component } from '@hestia/model';
import { montarCenaLaje, PISO_DE_CIMA_M } from '../../../tools/src/cenaLajeEletrica.testutil.ts';

/* Caixa de teto na laje: deitada, boca para baixo rente à face inferior, corpo dentro da espessura, entradas pelas laterais. */

function caixaDa(o: Parameters<typeof montarCenaLaje>[0]) {
  const { store, caixaId, planoDaCaixa } = montarCenaLaje(o);
  const caixa = store.project.elements[caixaId] as Component;
  const portas = Object.fromEntries((resolverComponente(store.project, caixa).ligacoes ?? []).map((l) => [l.id, ligacaoNoMundo(l, caixa)]));
  return { caixa, portas, planoDaCaixa, luz: store.project.elements.luz as Component };
}

describe('caixa de teto na laje', () => {
  it.each([['sem forro', {}], ['com forro', { forro: true }], ['cobertura', { estrutura: 0.28, cobertura: 0.065 }]] as const)('%s', (_n, o) => {
    const { caixa, portas, planoDaCaixa, luz } = caixaDa(o);
    const estrutura = 'estrutura' in o ? o.estrutura : 0.145;
    const cobertura = 'cobertura' in o ? o.cobertura : 0.05;
    const fundo = PISO_DE_CIMA_M - estrutura - cobertura - 0.005;
    expect(caixa.z).toBeCloseTo(fundo, 6);
    expect(planoDaCaixa.aviso).toBeUndefined();
    // Deitada: o fundo da caixa vira o topo (porta 'e'), dentro da laje; as outras quatro entradas são laterais.
    expect(portas.e!.direcaoMundo[2]).toBeCloseTo(1, 6);
    expect(portas.e!.posicaoMundo[2]).toBeCloseTo(fundo + 0.05, 6);
    for (const id of ['a', 'b', 'c', 'd']) {
      expect(portas[id]!.direcaoMundo[2]).toBeCloseTo(0, 6);
      expect(portas[id]!.posicaoMundo[2]).toBeCloseTo(fundo + 0.025, 6);
    }
    // Centrada sobre o meio da luminária (de 40 cm, com origem no canto), que não muda.
    expect((portas.a!.posicaoMundo[0]! + portas.b!.posicaoMundo[0]!) / 2).toBeCloseTo(3.2, 6);
    expect((portas.c!.posicaoMundo[1]! + portas.d!.posicaoMundo[1]!) / 2).toBeCloseTo(2.2, 6);
    expect(luz.z).toBe(2.65);
  });

  it('laje mais fina que a caixa: rente ao topo, nunca por cima, e avisa', () => {
    const { caixa, portas, planoDaCaixa } = caixaDa({ estrutura: 0.03, cobertura: 0.005 });
    expect(planoDaCaixa.aviso).toBe('laje_mais_fina_que_a_caixa');
    expect(portas.e!.posicaoMundo[2]).toBeCloseTo(PISO_DE_CIMA_M, 6);
    expect(caixa.z).toBeCloseTo(PISO_DE_CIMA_M - 0.05, 6);
  });
});
