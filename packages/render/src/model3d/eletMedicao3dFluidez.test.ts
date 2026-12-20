import { describe, expect, it, vi } from 'vitest';
import { ProjectStore, createEmptyProject, familiaDaBiblioteca, type Component, type Project } from '@hestia/model';

const espiao = vi.hoisted(() => ({ malhas: 0 }));
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    malhaDoComponente: (...a: Parameters<typeof m.malhaDoComponente>) => {
      espiao.malhas++;
      return m.malhaDoComponente(...a);
    },
  };
});

import { buildComponentSolids } from './componentSolids.ts';

const PECAS = [
  ['fam_caixa_medicao', 'mono'],
  ['fam_disjuntor_entrada', 'bi'],
  ['fam_caixa_inspecao_aterramento', 'padrao'],
  ['fam_haste_aterramento', 'padrao'],
  ['fam_eletroduto_entrada_pontalete', 'padrao'],
  ['fam_eletroduto_entrada_curva', 'padrao'],
  ['fam_eletroduto_entrada_ponteira', 'padrao'],
  ['fam_caixa_passagem_entrada', 'cp150'],
  ['fam_medidor', 'dn20'],
  ['fam_quadro_geral', 'dn20'],
] as const;
const TOTAL = 300;

function componente(id: string, familyId: string, typeId: string, i: number): Component {
  return {
    id, kind: 'component', familyId, typeId, levelId: 'lv_0', order: i + 1,
    x: (i % 25) + 0.5, y: Math.floor(i / 25) + 0.5, z: 0, rotation: 0, mirrored: false, mark: id,
  };
}

function projeto(): Project {
  const base = createEmptyProject('elet-medicao-3d');
  const ids = PECAS.map(([id]) => id);
  const componentFamilies = Object.fromEntries(ids.map((id) => [id, structuredClone(familiaDaBiblioteca(id)!)]));
  const elements: Record<string, Component> = {};
  for (let i = 0; i < TOTAL; i++) {
    const [familyId, typeId] = PECAS[i % PECAS.length]!;
    elements[`c${i}`] = componente(`c${i}`, familyId, typeId, i);
  }
  return { ...base, componentFamilies, elements };
}

describe('fluidez da entrada de energia e medição no 3D: mover ou inserir uma não recalcula as outras', () => {
  it('300 peças: mover refaz uma malha, inserir refaz uma malha, excluir/desfazer não refaz as demais', () => {
    buildComponentSolids(projeto(), 'lv_0');
    const store = new ProjectStore(projeto());
    const inicial = buildComponentSolids(store.project, 'lv_0');
    expect(inicial.length).toBeGreaterThan(0);
    expect(espiao.malhas).toBeGreaterThan(0);

    espiao.malhas = 0;
    const t0 = performance.now();
    store.exec({ type: 'updateComponent', id: 'c0', patch: { x: 1.5, y: 1.5 } });
    buildComponentSolids(store.project, 'lv_0');
    const msMov = performance.now() - t0;
    expect(espiao.malhas).toBe(1);
    expect(msMov).toBeLessThan(5000);

    espiao.malhas = 0;
    const t1 = performance.now();
    const [f2, t2] = PECAS[2]!;
    store.exec({ type: 'addComponent', component: componente('cNova', f2, t2, TOTAL) });
    buildComponentSolids(store.project, 'lv_0');
    const msIns = performance.now() - t1;
    expect(espiao.malhas).toBe(1);
    expect(msIns).toBeLessThan(5000);

    espiao.malhas = 0;
    store.exec({ type: 'deleteElements', ids: ['cNova'] });
    buildComponentSolids(store.project, 'lv_0');
    expect(espiao.malhas).toBe(0);

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] 3D 300 peças de entrada/medição: mover ${msMov.toFixed(1)} ms, inserir ${msIns.toFixed(1)} ms`);
  }, 60_000);
});
