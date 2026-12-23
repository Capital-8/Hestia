import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, estatisticasPadraoHachura, makeSlab, zerarEstatisticasPadraoHachura, type Layer, type Project } from '@hestia/model';
import { slabFills, slabSelectionOps } from './slabs.ts';
import { drawPlanCpu } from './cpuPlan.ts';
import { estatisticasSegmentosHachura, zerarEstatisticasSegmentosHachura } from './hatch.ts';
import { LIGHT, type PlanDrawList } from './types.ts';
import type { Viewport } from '../viewport.ts';

function contexto(): CanvasRenderingContext2D {
  const falso: Record<string, unknown> = {
    setTransform: () => undefined, beginPath: () => undefined, moveTo: () => undefined, lineTo: () => undefined,
    closePath: () => undefined, fill: () => undefined, stroke: () => undefined, fillRect: () => undefined,
    setLineDash: () => undefined, globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter',
  };
  return falso as unknown as CanvasRenderingContext2D;
}

const VIEW: Viewport = { cx: 40, cy: 22, zoom: 100, width: 1400, height: 900 };
const P = (x: number, y: number) => ({ x, y });
const rect = (x: number, y: number) => [P(x, y), P(x + 3, y), P(x + 3, y + 2), P(x, y + 2)];

function camadas(materialId: string): Layer[] {
  return [
    { function: 'finish1', materialId, thickness: 0.02, wraps: false },
    { function: 'structure', materialId: 'mat_concreto', thickness: 0.12, wraps: false },
  ];
}

/** 300 lajes: 100 com acabamento de madeira, 100 de cerâmica e 100 só de concreto. */
function cenarioGrande(): Project {
  const s = new ProjectStore(createEmptyProject('acabamento-laje-fluidez'));
  const base = s.project.slabTypes.ls_mac12!;
  s.exec({ type: 'upsertSlabType', slabType: { ...base, id: 'ls_mad_f', code: 'LJ-MF', layers: camadas('mat_madeira') } });
  s.exec({ type: 'upsertSlabType', slabType: { ...base, id: 'ls_cer_f', code: 'LJ-CF', layers: camadas('mat_ceramica') } });
  for (let i = 0; i < 300; i++) {
    const x = (i % 20) * 4;
    const y = Math.floor(i / 20) * 3;
    const typeId = i % 3 === 0 ? 'ls_mac12' : i % 2 === 0 ? 'ls_mad_f' : 'ls_cer_f';
    s.exec({ type: 'addSlab', slab: makeSlab({ id: `s${i}`, typeId, levelId: 'lv_0', boundary: rect(x, y) }) });
  }
  return s.project;
}

function desenhar(p: Project): PlanDrawList {
  const ops = slabFills(p, 'lv_0', LIGHT, false, 'medium', VIEW, undefined, undefined);
  const dl: PlanDrawList = { background: '#ffffff', fills: ops.fills, strokes: ops.strokes, labels: ops.labels };
  drawPlanCpu(contexto(), dl, VIEW, 1);
  return dl;
}

describe('fluidez do acabamento de laje em cenário grande (300 lajes)', () => {
  it('desenhar, selecionar, mover ou inserir um não recalcula a hachura dos outros; teto de tempo folgado', () => {
    const p0 = cenarioGrande();
    const store = new ProjectStore(p0);
    zerarEstatisticasPadraoHachura();
    zerarEstatisticasSegmentosHachura();
    let t = performance.now();
    desenhar(store.project);
    const frio = performance.now() - t;
    const primeiro = estatisticasSegmentosHachura();
    expect(primeiro.geracoes).toBe(200);
    expect(estatisticasPadraoHachura().builds).toBe(2);

    // Redesenhar (inclusive com seleção) reusa tudo.
    zerarEstatisticasPadraoHachura();
    zerarEstatisticasSegmentosHachura();
    t = performance.now();
    desenhar(store.project);
    const quente = performance.now() - t;
    expect(estatisticasSegmentosHachura()).toEqual({ geracoes: 0, reusos: 200 });
    expect(estatisticasPadraoHachura().builds).toBe(0);

    // Selecionar uma laje não gera nem recalcula hachura de nenhuma (a seleção é sobreposição, não entidade nova).
    zerarEstatisticasSegmentosHachura();
    const sel = slabSelectionOps(store.project, 'lv_0', ['s0'], null, LIGHT, VIEW);
    drawPlanCpu(contexto(), { background: '#ffffff', fills: sel.fills, strokes: sel.strokes, labels: sel.labels }, VIEW, 1);
    expect(estatisticasSegmentosHachura()).toEqual({ geracoes: 0, reusos: 0 });

    // Mover uma laje: só o contorno dela é novo; as outras 199 hachuras continuam no cache.
    zerarEstatisticasSegmentosHachura();
    t = performance.now();
    store.exec({ type: 'updateElements', ids: ['s1'], patch: { boundary: rect(0.5, 0.5) } });
    desenhar(store.project);
    const msMover = performance.now() - t;
    expect(estatisticasSegmentosHachura()).toEqual({ geracoes: 1, reusos: 199 });

    // Inserir uma laje com acabamento: só a nova é gerada; as 200 existentes são reusadas.
    zerarEstatisticasSegmentosHachura();
    t = performance.now();
    store.exec({ type: 'addSlab', slab: makeSlab({ id: 's_nova', typeId: 'ls_mad_f', levelId: 'lv_0', boundary: rect(80, 45) }) });
    desenhar(store.project);
    const msInserir = performance.now() - t;
    expect(estatisticasSegmentosHachura()).toEqual({ geracoes: 1, reusos: 200 });

    // Desfazer/refazer mantém o mesmo cache de padrões e segmentos dos demais.
    zerarEstatisticasPadraoHachura();
    zerarEstatisticasSegmentosHachura();
    store.undo();
    desenhar(store.project);
    store.redo();
    desenhar(store.project);
    expect(estatisticasPadraoHachura().builds).toBe(0);
    expect(estatisticasSegmentosHachura().geracoes).toBeLessThanOrEqual(2);

    console.log(
      `[fluidez] acabamento de laje 300 lajes: frio ${frio.toFixed(1)} ms (${primeiro.geracoes} padrões), ` +
      `quente ${quente.toFixed(1)} ms, mover ${msMover.toFixed(1)} ms (1 novo/199 reusos), inserir ${msInserir.toFixed(1)} ms (1 novo/200 reusos)`,
    );
    expect(frio).toBeLessThan(8000);
    expect(quente).toBeLessThan(1200);
    expect(msMover).toBeLessThan(3000);
    expect(msInserir).toBeLessThan(3000);
  }, 60_000);
});
