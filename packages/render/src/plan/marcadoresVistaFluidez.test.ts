import { describe, expect, it } from 'vitest';
import { resolveLevel } from '@hestia/engine';
import {
  ProjectStore, createEmptyProject, defaultStairTypeId, emptyTitleBlock, makeRoom, makeStair, makeWall,
  type Project, type Sheet, type StairCurve, type StairRun,
} from '@hestia/model';
import { buildSheetLayers } from '../sheet/build.ts';
import { sheetCacheStats } from '../sheet/partsCache.ts';
import { PlanFrame, planFrameUpdateOf, type PlanViewState } from './planFrame.ts';
import type { Viewport } from '../viewport.ts';
import { LIGHT } from './types.ts';

/* Fluidez do desenho das marcas de corte/elevação e do desvio dos rótulos: o afastamento é resolvido na geometria em
 * cache, nunca por quadro. Cenário grande (2 níveis, 72 ambientes, 168 paredes, escada, 4 vistas) para contar refações. */

const CELL = 4;
const N = 6;
const V: Viewport = { cx: 12, cy: 12, zoom: 100, width: 900, height: 700 };

function lance(): StairRun {
  const ln = (ax: number, ay: number, bx: number, by: number): StairCurve => ({ a: { x: ax, y: ay }, b: { x: bx, y: by }, sag: 0 });
  return {
    id: 'run', kind: 'run',
    boundaryLeft: [ln(0.5, 2.6, 5, 2.6)],
    boundaryRight: [ln(0.5, 1.4, 5, 1.4)],
    risers: Array.from({ length: 16 }, (_, k) => ln(0.5 + k * 0.28, 1.4, 0.5 + k * 0.28, 2.6)),
    path: [], generatedBy: 'straight',
  };
}

function projetoGrande(): Project {
  const store = new ProjectStore(createEmptyProject('Fluidez marcadores'));
  store.exec({ type: 'upsertLevel', level: { ...store.project.levels[0]!, id: 'lv_1', name: 'Pavimento 2', elevation: 3 } });
  const side = N * CELL;
  for (const levelId of ['lv_0', 'lv_1']) {
    let k = 0;
    const wall = (ax: number, ay: number, bx: number, by: number): void => {
      store.exec({ type: 'addWall', wall: makeWall({ id: `w_${levelId}_${k++}`, typeId: 'wt_alv14', levelId, a: { x: ax, y: ay }, b: { x: bx, y: by }, height: 3 }) });
    };
    for (let j = 0; j <= N; j++) for (let i = 0; i < N; i++) wall(i * CELL, j * CELL, (i + 1) * CELL, j * CELL);
    for (let i = 0; i <= N; i++) for (let j = 0; j < N; j++) wall(i * CELL, j * CELL, i * CELL, (j + 1) * CELL);
    for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) {
      store.exec({ type: 'addRoom', room: makeRoom({ id: `rm_${levelId}_${a}_${b}`, levelId, name: `Sala ${a}.${b}`, number: `${a}${b}`, point: { x: a * CELL + 2, y: b * CELL + 2 } }) });
    }
  }
  store.exec({ type: 'addStair', stair: makeStair({ id: 'st_1', typeId: defaultStairTypeId, levelId: 'lv_0', components: [lance()] }) });
  store.exec({ type: 'addView', view: { id: 'sec_a', name: 'Corte AA', kind: 'section', a: { x: -2, y: side / 2 }, b: { x: side + 2, y: side / 2 }, depth: side } });
  store.exec({ type: 'addView', view: { id: 'sec_b', name: 'Corte BB', kind: 'section', a: { x: side / 2, y: -2 }, b: { x: side / 2, y: side + 2 }, depth: side } });
  store.exec({ type: 'addView', view: { id: 'el_s', name: 'Elevação Sul', kind: 'elevation', a: { x: -1, y: -2 }, b: { x: side + 1, y: -2 }, depth: side + 4 } });
  store.exec({ type: 'addView', view: { id: 'el_n', name: 'Elevação Norte', kind: 'elevation', a: { x: side + 1, y: side + 2 }, b: { x: -1, y: side + 2 }, depth: side + 4 } });
  return store.project;
}

const sheet = (at = { x: 20, y: 20 }): Sheet => ({
  // A1: nas duas posições a vista fica longe do carimbo, que senão a reposiciona na hora de desenhar.
  id: 'sh1', number: 'A-101', name: 'Plantas', size: 'A1', orientation: 'landscape', margin: 10,
  titleBlock: { ...emptyTitleBlock(), project: 'Teste' },
  viewports: [{ id: 'v1', view: { kind: 'plan', levelId: 'lv_0' }, at, size: { w: 270, h: 210 }, scale: 100 }],
});

function estado(p: Project, over: Partial<PlanViewState> = {}): PlanViewState {
  return {
    project: p, version: 1, levelId: 'lv_0', v: V, theme: LIGHT, dark: false, gpu: false, showGrid: false,
    showUnderlay: false, showRoofProjection: false, thinLines: false, selection: [], hover: null,
    preview: [], inference: null, resolve: (id) => resolveLevel(p, id, new Map()),
    ...over,
  };
}

describe('fluidez das marcas e rótulos novos em cenário grande', () => {
  it('mover, selecionar, passar o mouse e inserir não refazem a geometria dos demais; cache da prancha só translada', () => {
    const base = { ...projetoGrande(), sheets: [sheet()] };
    const s = new ProjectStore(base);
    expect(Object.keys(s.project.elements).length).toBeGreaterThan(200);

    const contagem = { geometria: 0, sobreposicao: 0 };
    const frame = new PlanFrame({ setSlot: () => {}, setBackground: () => {} } as never);
    const atualizar = (over: Partial<PlanViewState> = {}): void => {
      const u = planFrameUpdateOf(estado(s.project, over));
      frame.update({
        ...u,
        gpu: false,
        geometry: () => {
          contagem.geometria++;
          return u.geometry();
        },
        overlay: () => {
          contagem.sobreposicao++;
          return u.overlay();
        },
      });
    };
    const tGeom = performance.now();
    atualizar();
    const msGeom = performance.now() - tGeom;
    expect(contagem).toEqual({ geometria: 1, sobreposicao: 1 });
    // Pan, zoom dentro dos limiares, hover, prévia e seleção de parede não refazem a geometria.
    atualizar({ v: { ...V, cx: 13, cy: 11 } });
    atualizar({ v: { ...V, zoom: 110 } });
    atualizar({ hover: 'w_lv_0_0' });
    atualizar({ preview: [{ kind: 'point', at: { x: 2, y: 2 } }] });
    atualizar({ selection: ['w_lv_0_0'] });
    expect(contagem.geometria).toBe(1);
    // 30 quadros de cursor/pan/zoom não refazem a geometria nem a cada quadro.
    const tQuadros = performance.now();
    for (let i = 0; i < 30; i++) atualizar({ v: { ...V, cx: 12 + i * 0.01, cy: 12 }, hover: i % 2 ? 'w_lv_0_1' : 'w_lv_0_2' });
    const msQuadros = performance.now() - tQuadros;
    expect(contagem.geometria).toBe(1);

    // Prancha: desenhar uma vez; mover a vista translada o cache sem recalcular; inserir outra vista não refaz a antiga.
    sheetCacheStats.clear();
    const p1: Project = { ...s.project, sheets: [sheet({ x: 20, y: 20 })] };
    const tSheet = performance.now();
    const l1 = buildSheetLayers(p1, 'sh1')!;
    const msSheet = performance.now() - tSheet;
    expect(sheetCacheStats.parts().misses).toBe(1);
    const partsAntes = l1.layers[0]!.parts;
    const p2: Project = { ...p1, sheets: [sheet({ x: 45, y: 30 })] };
    const tMove = performance.now();
    const l2 = buildSheetLayers(p2, 'sh1')!;
    const msMove = performance.now() - tMove;
    expect(l2.layers[0]!.parts).toBe(partsAntes);
    expect(l2.layers[0]!.shift).toEqual({ x: 25, y: 10 });
    expect(sheetCacheStats.parts().misses).toBe(1);
    const p3: Project = {
      ...p1,
      sheets: [{ ...sheet(), viewports: [...sheet().viewports, { id: 'v2', view: { kind: 'plan', levelId: 'lv_1' }, at: { x: 20, y: 20 }, size: { w: 270, h: 210 }, scale: 100 }] }],
    };
    const tIns = performance.now();
    const l3 = buildSheetLayers(p3, 'sh1')!;
    const msIns = performance.now() - tIns;
    expect(l3.layers[0]!.parts).toBe(partsAntes);
    expect(sheetCacheStats.parts().misses).toBe(2); // só a vista nova

    // units-ok: diagnóstico de fluidez (ms)
    console.log(`[fluidez] marcadores 2 níveis/72 ambientes/4 vistas: geometria fria ${msGeom.toFixed(1)} ms, 30 quadros ${msQuadros.toFixed(1)} ms, prancha fria ${msSheet.toFixed(1)} ms, mover ${msMove.toFixed(1)} ms, inserir vista ${msIns.toFixed(1)} ms`);
    expect(msGeom).toBeLessThan(8000);
    expect(msQuadros).toBeLessThan(1500);
    expect(msSheet).toBeLessThan(8000);
    expect(msMove).toBeLessThan(1000);
    expect(msIns).toBeLessThan(8000);
  }, 60_000);
});
