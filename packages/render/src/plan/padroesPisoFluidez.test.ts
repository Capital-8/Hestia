import { describe, expect, it } from 'vitest';
import type { Polygon } from '@hestia/geom';
import { estatisticasPadraoHachura, zerarEstatisticasPadraoHachura } from '@hestia/model';
import { drawPlanCpu } from './cpuPlan.ts';
import { estatisticasSegmentosHachura, zerarEstatisticasSegmentosHachura } from './hatch.ts';
import type { FillOp, PlanDrawList } from './types.ts';

function contexto(): CanvasRenderingContext2D {
  const falso: Record<string, unknown> = {
    setTransform: () => undefined, beginPath: () => undefined, moveTo: () => undefined, lineTo: () => undefined,
    closePath: () => undefined, fill: () => undefined, stroke: () => undefined, fillRect: () => undefined,
    setLineDash: () => undefined, globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter',
  };
  return falso as unknown as CanvasRenderingContext2D;
}

const rect = (x: number, y: number, w: number, h: number): Polygon => [[
  { x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h },
]];

/** 300 pisos com os padrões novos em tamanho real: metade cerâmica (grade 0,6 m) e metade madeira (réguas 0,15 × 1,2 m). */
function elementos(): FillOp[] {
  return Array.from({ length: 300 }, (_, i) => {
    const x = (i % 20) * 4;
    const y = Math.floor(i / 20) * 3;
    return i % 2 === 0
      ? { polygons: [rect(x, y, 3, 2)], color: '#eeeeee', alpha: 1, hatch: { kind: 'tileGrid', color: '#333333', tamanho: { larguraM: 0.6, alturaM: 0.6 } } }
      : { polygons: [rect(x, y, 3, 2)], color: '#dddddd', alpha: 1, hatch: { kind: 'planks', color: '#444444', tamanho: { larguraM: 0.15, alturaM: 1.2 } } };
  });
}

const lista = (fills: FillOp[]): PlanDrawList => ({ background: '#ffffff', fills, strokes: [], labels: [] });
const VIEW = { cx: 40, cy: 15, zoom: 100, width: 1200, height: 800 };

describe('fluidez dos padrões de piso novos: 300 elementos', () => {
  it('cache por padrão e por contorno: redesenhar não recalcula; mover/inserir refaz só o alterado', () => {
    const fills = elementos();
    zerarEstatisticasPadraoHachura();
    zerarEstatisticasSegmentosHachura();
    const ctx = contexto();
    let t = performance.now();
    drawPlanCpu(ctx, lista(fills), VIEW, 1);
    const frio = performance.now() - t;
    expect(estatisticasSegmentosHachura().geracoes).toBe(300);
    expect(estatisticasPadraoHachura().builds).toBe(2);
    zerarEstatisticasPadraoHachura();
    zerarEstatisticasSegmentosHachura();
    t = performance.now();
    drawPlanCpu(ctx, lista(fills), VIEW, 1);
    const quente = performance.now() - t;
    expect(estatisticasSegmentosHachura().geracoes).toBe(0);
    expect(estatisticasSegmentosHachura().reusos).toBe(300);
    expect(estatisticasPadraoHachura().builds).toBe(0);
    zerarEstatisticasSegmentosHachura();
    const movido = fills.map((f, i) => (i === 0 ? { ...f, polygons: [rect(0.5, 0.5, 3, 2)] } : f));
    drawPlanCpu(ctx, lista(movido), VIEW, 1);
    expect(estatisticasSegmentosHachura().geracoes).toBe(1);
    expect(estatisticasSegmentosHachura().reusos).toBe(299);
    zerarEstatisticasSegmentosHachura();
    drawPlanCpu(ctx, lista([...fills, { ...fills[0]!, polygons: [rect(100, 100, 3, 2)] }]), VIEW, 1);
    expect(estatisticasSegmentosHachura().geracoes).toBe(1);
    expect(estatisticasSegmentosHachura().reusos).toBe(300);
    console.log(`[fluidez] padrões de piso 300 elementos: frio ${frio.toFixed(1)} ms, quente ${quente.toFixed(1)} ms`);
    expect(frio).toBeLessThan(6000);
    expect(quente).toBeLessThan(1200);
  }, 60_000);
});
