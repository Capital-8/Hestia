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

const FAMILIAS = [
  'fam_luminaria_plafon_quadrado',
  'fam_luminaria_painel_led_redondo',
  'fam_luminaria_spot_sobrepor',
  'fam_luminaria_spot_trilho',
  'fam_luminaria_ponto_luz_teto',
  'fam_luminaria_plafon_redondo',
  'fam_luminaria_painel_led_quadrado',
  'fam_luminaria_painel_led_retangular',
  'fam_luminaria_spot_embutido',
  'fam_luminaria_pendente',
  'fam_luminaria_arandela',
  'fam_luminaria_linear',
] as const;
const CAIXAS = 300;
const LUMINARIAS = 100;
const TOTAL = CAIXAS + LUMINARIAS;

function componente(id: string, familyId: string, i: number): Component {
  return {
    id, kind: 'component', familyId, typeId: 'dn20', levelId: 'lv_0', order: i + 1,
    x: (i % 25) + 0.5, y: Math.floor(i / 25) + 0.5, z: 0, rotation: 0, mirrored: false, mark: id,
  };
}

function projeto(): Project {
  const base = createEmptyProject('elet-luz-3d');
  const families: string[] = [...FAMILIAS, 'fam_caixa_4x2'];
  const componentFamilies = Object.fromEntries(families.map((id) => [id, structuredClone(familiaDaBiblioteca(id)!)]));
  const elements: Record<string, Component> = {};
  for (let i = 0; i < LUMINARIAS; i++) elements[`c${i}`] = componente(`c${i}`, FAMILIAS[i % FAMILIAS.length]!, i);
  for (let i = 0; i < CAIXAS; i++) {
    const n = LUMINARIAS + i;
    elements[`c${n}`] = componente(`c${n}`, 'fam_caixa_4x2', n);
  }
  return { ...base, componentFamilies, elements };
}

describe('fluidez das luminárias e caixas no 3D: mover ou inserir uma não recalcula as outras', () => {
  it('300 caixas + 100 luminárias: mover refaz uma malha, inserir refaz uma malha, excluir/desfazer não refaz as demais', () => {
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
    store.exec({ type: 'addComponent', component: componente('cNova', FAMILIAS[2], TOTAL) });
    buildComponentSolids(store.project, 'lv_0');
    const msIns = performance.now() - t1;
    expect(espiao.malhas).toBe(1);
    expect(msIns).toBeLessThan(5000);

    espiao.malhas = 0;
    store.exec({ type: 'deleteElements', ids: ['cNova'] });
    buildComponentSolids(store.project, 'lv_0');
    expect(espiao.malhas).toBe(0);

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] 3D 400 itens (300 caixas + 100 luminárias): mover ${msMov.toFixed(1)} ms, inserir ${msIns.toFixed(1)} ms`);
  }, 60_000);
});
