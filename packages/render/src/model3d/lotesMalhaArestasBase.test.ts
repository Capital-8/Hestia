import { afterEach, describe, expect, it } from 'vitest';
import { createEmptyProject, FAMILIA_ARMARIO, type Component, type Project } from '@hestia/model';
import { buildComponentSolids, definirTetoCacheComponentes, limparCacheComponentes, TETO_CACHE_COMPONENTES_BYTES } from './componentSolids.ts';
import { arestasDosLotes, estatisticasArestasBase } from './lotesMalha3d.ts';

function projetoArmario(n: number): Project {
  const base = createEmptyProject('arestas-base');
  const levelId = base.levels[0]!.id;
  const elements: Record<string, Component> = {};
  for (let i = 0; i < n; i++) {
    const id = `c${i}`;
    elements[id] = {
      id,
      kind: 'component',
      familyId: FAMILIA_ARMARIO.id,
      typeId: 'A80',
      levelId,
      order: i + 1,
      x: i * 2,
      y: 0,
      z: 0,
      rotation: 0,
      mirrored: false,
      mark: id,
    };
  }
  return {
    ...base,
    componentFamilies: { [FAMILIA_ARMARIO.id]: structuredClone(FAMILIA_ARMARIO) },
    elements,
  };
}

describe('reuso de arestas base dos componentes', () => {
  afterEach(() => {
    definirTetoCacheComponentes(TETO_CACHE_COMPONENTES_BYTES);
    limparCacheComponentes();
    estatisticasArestasBase.calculos = 0;
  });

  it('calcula as arestas uma vez por malha base e ângulo, e aplica só a matriz por instância', () => {
    limparCacheComponentes();
    estatisticasArestasBase.calculos = 0;
    const p1 = projetoArmario(1);
    const l1 = buildComponentSolids(p1, p1.levels[0]!.id);
    const g1 = arestasDosLotes(l1, 30)!;
    const vertices1 = g1.getAttribute('position').count;
    expect(vertices1).toBeGreaterThan(0);
    expect(estatisticasArestasBase.calculos).toBe(5);
    g1.dispose();

    limparCacheComponentes();
    estatisticasArestasBase.calculos = 0;
    const p3 = projetoArmario(3);
    const l3 = buildComponentSolids(p3, p3.levels[0]!.id);
    const g3 = arestasDosLotes(l3, 30)!;
    expect(g3.getAttribute('position').count).toBe(vertices1 * 3);
    expect(estatisticasArestasBase.calculos).toBe(5);

    // Segunda chamada com os mesmos lotes e o mesmo ângulo: nenhum cálculo novo.
    const g3b = arestasDosLotes(l3, 30)!;
    expect(g3b.getAttribute('position').count).toBe(vertices1 * 3);
    expect(estatisticasArestasBase.calculos).toBe(5);
    g3b.dispose();
    g3.dispose();

    // Outro ângulo exige o cálculo por base uma vez.
    const g3outro = arestasDosLotes(l3, 15)!;
    expect(g3outro.getAttribute('position').count).toBeGreaterThan(0);
    expect(estatisticasArestasBase.calculos).toBe(10);
    g3outro.dispose();
  });
});
