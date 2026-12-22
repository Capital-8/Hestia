import { describe, expect, it, vi } from 'vitest';
import { ProjectStore, createEmptyProject, familiaDaBiblioteca, type Component, type Project } from '@hestia/model';

/*
 * Ficha elet-lampadas (0.3.1): fluidez 3D das luminárias alteradas (plafon redondo, spot embutido, arandela, fita
 * linear, calha T8 e forro modular) com 300 componentes. Mover ou inserir um refaz uma malha; excluir/desfazer não
 * refaz as demais; malhas-base compartilhadas por família/tipo.
 */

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

const MISTOS: ReadonlyArray<readonly [string, string]> = [
  ['fam_luminaria_plafon_redondo', 'dn20'],
  ['fam_luminaria_spot_embutido', 'dn20'],
  ['fam_luminaria_arandela', 'dn20'],
  ['fam_luminaria_linear', 'dn20'],
  ['fam_luminaria_calha_t8', 't8_1x1200'],
  ['fam_luminaria_forro_modular', 'mod600'],
];
const TOTAL = 300;

function componente(id: string, i: number): Component {
  const [familyId, typeId] = MISTOS[i % MISTOS.length]!;
  return {
    id, kind: 'component', familyId, typeId, levelId: 'lv_0', order: i + 1,
    x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0, rotation: 0, mirrored: false, mark: id,
  };
}

function projeto(): Project {
  const base = createEmptyProject('lampadas-3d-fluidez');
  const componentFamilies = Object.fromEntries([...new Set(MISTOS.map(([id]) => id))].map((id) => [id, structuredClone(familiaDaBiblioteca(id)!)]));
  const elements: Record<string, Component> = {};
  for (let i = 0; i < TOTAL; i++) elements[`c${i}`] = componente(`c${i}`, i);
  return { ...base, componentFamilies, elements };
}

describe('fluidez 3D das luminárias alteradas: 300 componentes das 6 famílias', () => {
  it('mover refaz uma malha, inserir refaz uma malha, excluir/desfazer não refaz as demais; teto folgado', () => {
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
    store.exec({ type: 'addComponent', component: componente('cNova', 1) });
    buildComponentSolids(store.project, 'lv_0');
    const msIns = performance.now() - t1;
    expect(espiao.malhas).toBe(1);
    expect(msIns).toBeLessThan(5000);

    espiao.malhas = 0;
    store.exec({ type: 'deleteElements', ids: ['cNova'] });
    buildComponentSolids(store.project, 'lv_0');
    expect(espiao.malhas).toBe(0);

    espiao.malhas = 0;
    store.exec({ type: 'deleteElements', ids: ['c0'] });
    buildComponentSolids(store.project, 'lv_0');
    expect(espiao.malhas).toBe(0);

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] 3D lampadas 300: mover ${msMov.toFixed(1)} ms, inserir ${msIns.toFixed(1)} ms`);
  }, 60_000);
});
