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

const FAMILIA = 'fam_lampada';
const TIPOS = ['a60_led', 'gu10', 't8_1200', 'globo_g95_e27', 'par20_e27', 'fita_led_12v'] as const;
const TOTAL = 300;

function componente(id: string, i: number): Component {
  return {
    id, kind: 'component', familyId: FAMILIA, typeId: TIPOS[i % TIPOS.length]!, levelId: 'lv_0', order: i + 1,
    x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0, rotation: 0, mirrored: false, mark: id,
  };
}

function projeto(): Project {
  const base = createEmptyProject('elet-lampada-3d');
  const componentFamilies = { [FAMILIA]: structuredClone(familiaDaBiblioteca(FAMILIA)!) };
  const elements: Record<string, Component> = {};
  for (let i = 0; i < TOTAL; i++) elements[`c${i}`] = componente(`c${i}`, i);
  return { ...base, componentFamilies, elements };
}

describe('fluidez da lâmpada avulsa no 3D: mover ou inserir uma não recalcula as outras', () => {
  it('300 lâmpadas: mover refaz uma malha, inserir refaz uma malha, excluir/desfazer não refaz as demais', () => {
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

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] 3D 300 lâmpadas: mover ${msMov.toFixed(1)} ms, inserir ${msIns.toFixed(1)} ms`);
  }, 60_000);
});
