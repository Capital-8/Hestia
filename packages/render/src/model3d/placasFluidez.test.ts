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

const PLACA = 'fam_inc_placa_saida';

function projetoComPlacas(n: number): Project {
  const base = createEmptyProject('placas-fluidez');
  const f = structuredClone(familiaDaBiblioteca(PLACA)!);
  const elements: Record<string, Component> = {};
  for (let i = 0; i < n; i++) {
    const id = `p${i}`;
    elements[id] = {
      id, kind: 'component', familyId: PLACA, typeId: 'p300', levelId: 'lv_0',
      order: i + 1, x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0,
      rotation: 0, mirrored: i % 2 === 0, mark: id,
    };
  }
  return { ...base, componentFamilies: { [PLACA]: f }, elements };
}

describe('fluidez das placas no 3D: mover ou inserir uma não recalcula as outras', () => {
  it('300 placas: mover uma refaz uma malha; inserir outra refaz uma malha; teto de tempo folgado', () => {
    // Aquecimento da biblioteca e das malhas locais compartilhadas.
    buildComponentSolids(projetoComPlacas(4), 'lv_0');
    const store = new ProjectStore(projetoComPlacas(300));
    const inicial = buildComponentSolids(store.project, 'lv_0');
    expect(inicial.length).toBeGreaterThan(0);
    expect(espiao.malhas).toBeGreaterThan(0);

    espiao.malhas = 0;
    const t0 = performance.now();
    store.exec({ type: 'updateComponent', id: 'p0', patch: { x: 1.5, y: 1.5 } });
    buildComponentSolids(store.project, 'lv_0');
    const msMov = performance.now() - t0;
    expect(espiao.malhas).toBe(1);
    expect(msMov).toBeLessThan(5000);

    espiao.malhas = 0;
    const t1 = performance.now();
    store.exec({
      type: 'addComponent',
      component: {
        id: 'pNova', kind: 'component', familyId: PLACA, typeId: 'p300', levelId: 'lv_0',
        x: 50, y: 50, z: 0, rotation: 0, mirrored: false, mark: 'pNova',
      },
    });
    buildComponentSolids(store.project, 'lv_0');
    const msIns = performance.now() - t1;
    expect(espiao.malhas).toBe(1);
    expect(msIns).toBeLessThan(5000);
  }, 60_000);
});
