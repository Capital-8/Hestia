import { describe, expect, it, vi } from 'vitest';
import {
  ProjectStore,
  conjuntoPadraoDoPrograma,
  createEmptyProject,
  familiaDaBiblioteca,
  type Project,
} from '@hestia/model';
import { estatisticasSimbolosConjunto, zerarEstatisticasSimbolosConjunto } from '@hestia/engine';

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

import { buildComponentSolids } from './model3d/componentSolids.ts';
import { componentsPlanOps } from './plan/planComponents.ts';
import { LIGHT } from './plan/types.ts';

/*
 * Ficha elet-fix-placa-aparencia: fluidez nos 300 componentes com as placas alteradas (tomada 2P+T, interruptor de 3
 * teclas, tomada dupla 4×4, interruptor triplo e placa modular com cego), em 2D (símbolos de planta) e em 3D (malhas).
 * Mover ou inserir um componente não recalcula os outros; tetos de tempo folgados.
 */

const FAMILIAS: ReadonlyArray<readonly [string, string | null]> = [
  ['fam_tomada_2p_t', 'dn20'],
  ['fam_interruptor_simples', 'triplo'],
  ['fam_tomada_dupla', 'dn20'],
  ['fam_interruptor_triplo', null],
  ['fam_placa_modular', 'm4'],
];

function projetoGrande(nome: string): Project {
  const p = createEmptyProject(nome);
  p.componentFamilies = {};
  for (const [id] of FAMILIAS) p.componentFamilies[id] = structuredClone(familiaDaBiblioteca(id)!);
  let order = 1;
  for (let i = 0; i < 300; i++) {
    const [familyId, typeId] = FAMILIAS[i % FAMILIAS.length]!;
    p.elements[`c${i}`] = {
      id: `c${i}`, kind: 'component', familyId, typeId, levelId: 'lv_0', order: order++,
      x: 1 + (i % 25) * 0.2, y: 1 + Math.floor(i / 25) * 0.2, z: 0, rotation: 0, mirrored: false, mark: `c${i}`,
    };
  }
  return p;
}

const ops = (p: Project, conjunto = conjuntoPadraoDoPrograma()) =>
  componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, { escala: 100, conjuntoSimbolos: conjunto });

describe('fluidez das placas alteradas em planta: 300 componentes', () => {
  it('desenha cada símbolo uma vez, vem do cache por quadro e mover um não recalcula os outros', () => {
    const s = new ProjectStore(projetoGrande('placa-aparencia-2d'));
    const conjunto = conjuntoPadraoDoPrograma();
    zerarEstatisticasSimbolosConjunto();
    const t0 = performance.now();
    const inicial = ops(s.project, conjunto);
    const frio = performance.now() - t0;
    expect(inicial.strokes.length).toBeGreaterThanOrEqual(300);
    const primeira = estatisticasSimbolosConjunto();
    expect(primeira.calculos + primeira.acertos).toBe(300);
    expect(primeira.calculos).toBeLessThanOrEqual(FAMILIAS.length);
    expect(primeira.acertos).toBeGreaterThanOrEqual(300 - FAMILIAS.length);

    zerarEstatisticasSimbolosConjunto();
    const t1 = performance.now();
    for (let i = 0; i < 20; i++) ops(s.project, conjunto);
    const quente = performance.now() - t1;
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 0, acertos: 0 });

    zerarEstatisticasSimbolosConjunto();
    // Move só c0: os símbolos seguem em cache e apenas um acerto é contabilizado.
    s.exec({ type: 'transform', ids: ['c0'], transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } });
    const t2 = performance.now();
    ops(s.project, conjunto);
    const msMove = performance.now() - t2;
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 0, acertos: 1 });
    // units-ok: tetos de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] 300 placas alteradas 2D: frio ${frio.toFixed(1)} ms, 20 quadros ${quente.toFixed(1)} ms, mover ${msMove.toFixed(1)} ms`);
    expect(frio).toBeLessThan(5000);
    expect(quente).toBeLessThan(800);
    expect(msMove).toBeLessThan(2000);
  }, 60_000);

});

describe('fluidez das placas alteradas em 3D: 300 componentes', () => {
  it('mover uma refaz uma malha; inserir outra refaz uma malha; teto de tempo folgado', () => {
    buildComponentSolids(projetoGrande('placa-aparencia-3d-aqua'), 'lv_0');
    const store = new ProjectStore(projetoGrande('placa-aparencia-3d'));
    const inicial = buildComponentSolids(store.project, 'lv_0');
    expect(inicial.length).toBeGreaterThan(0);

    espiao.malhas = 0;
    const t0 = performance.now();
    store.exec({ type: 'updateComponent', id: 'c0', patch: { x: 1.5, y: 1.5 } });
    buildComponentSolids(store.project, 'lv_0');
    const msMove = performance.now() - t0;
    expect(espiao.malhas).toBe(1);
    expect(msMove).toBeLessThan(5000);

    espiao.malhas = 0;
    const t1 = performance.now();
    store.exec({
      type: 'addComponent',
      component: {
        id: 'cNova', kind: 'component', familyId: 'fam_tomada_2p_t', typeId: 'dn20', levelId: 'lv_0',
        x: 50, y: 50, z: 0, rotation: 0, mirrored: false, mark: 'cNova',
      },
    });
    buildComponentSolids(store.project, 'lv_0');
    const msInsert = performance.now() - t1;
    expect(espiao.malhas).toBe(1);
    // units-ok: tetos de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] 300 placas alteradas 3D: mover ${msMove.toFixed(1)} ms, inserir ${msInsert.toFixed(1)} ms`);
    expect(msInsert).toBeLessThan(5000);
  }, 60_000);
});
