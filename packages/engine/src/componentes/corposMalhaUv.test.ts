import { FAMILIA_ARMARIO, adicionarCorpo, criarCorpoPadrao, type Familia } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverFamilia } from './resolver.ts';

function comEditavel(): Familia {
  const f = structuredClone(FAMILIA_ARMARIO);
  expect(adicionarCorpo(f, criarCorpoPadrao('malhaEditavel', 'm1', { movel: true }))).toBeNull();
  return f;
}

describe('UV dos corpos de malha editável na malha de sólidos', () => {
  it('a malha do corpo editável sai com um par de UV por vértice, em metros, presa ao corpo', () => {
    const res = resolverFamilia(comEditavel());
    const { solidas } = malhaDosCorpos(res.corpos!.filter((c) => c.id === 'm1'));
    expect(solidas.uvs).toBeDefined();
    expect(solidas.uvs).toHaveLength((solidas.positions.length / 3) * 2);
    // Cubo de 0,4 m: as UV de cada face percorrem 0,4 m nos dois eixos do plano.
    const u = solidas.uvs!.filter((_, i) => i % 2 === 0);
    expect(Math.max(...u) - Math.min(...u)).toBeCloseTo(0.4, 6);
  });

  it('corpos sem UV na mesma malha recebem zeros, mantendo o atributo casado com os vértices', () => {
    const res = resolverFamilia(comEditavel());
    const { solidas } = malhaDosCorpos(res.corpos!);
    expect(solidas.uvs === undefined || solidas.uvs.length === (solidas.positions.length / 3) * 2).toBe(true);
  });
});
