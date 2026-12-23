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

/** 200 pisos (grade 0,6 m) + 200 paredes (fiadas 0,24 × 0,065 m), todos com tamanho real. */
function elementos(): FillOp[] {
  const pisos: FillOp[] = Array.from({ length: 200 }, (_, i) => ({
    polygons: [rect((i % 20) * 4, Math.floor(i / 20) * 3, 3, 2)],
    color: '#eeeeee', alpha: 1,
    hatch: { kind: 'cross', color: '#333333', tamanho: { larguraM: 0.6, alturaM: 0.6 } },
  }));
  const paredes: FillOp[] = Array.from({ length: 200 }, (_, i) => ({
    polygons: [rect((i % 20) * 4, Math.floor(i / 20) * 3, 3, 0.15)],
    color: '#dddddd', alpha: 1,
    hatch: { kind: 'exposedBrick', color: '#444444', tamanho: { larguraM: 0.24, alturaM: 0.065 } },
  }));
  return [...pisos, ...paredes];
}

const lista = (fills: FillOp[]): PlanDrawList => ({ background: '#ffffff', fills, strokes: [], labels: [] });
const VIEW = { cx: 40, cy: 15, zoom: 100, width: 1200, height: 800 };

describe('fluidez da hachura real na CPU: 400 elementos (pisos e paredes)', () => {
  it('desenha uma vez, redesenha sem gerar traços nem padrão; mover ou inserir só refaz o elemento alterado', () => {
    const fills = elementos();
    zerarEstatisticasPadraoHachura();
    zerarEstatisticasSegmentosHachura();
    const ctx = contexto();
    let t = performance.now();
    drawPlanCpu(ctx, lista(fills), VIEW, 1);
    const frio = performance.now() - t;
    expect(estatisticasSegmentosHachura().geracoes).toBe(400);
    const padroesFrios = estatisticasPadraoHachura().builds;
    expect(padroesFrios).toBe(2);

    zerarEstatisticasPadraoHachura();
    zerarEstatisticasSegmentosHachura();
    t = performance.now();
    drawPlanCpu(ctx, lista(fills), VIEW, 1);
    const quente = performance.now() - t;
    expect(estatisticasSegmentosHachura().geracoes).toBe(0);
    expect(estatisticasSegmentosHachura().reusos).toBe(400);
    expect(estatisticasPadraoHachura().builds).toBe(0);

    // Projeto re-resolvido (novos objetos de polígono com as mesmas coordenadas): nenhum traço é refeito.
    zerarEstatisticasSegmentosHachura();
    const reResolvido = fills.map((f) => ({ ...f, polygons: f.polygons.map((p) => p.map((r) => r.map((q) => ({ ...q })))) }));
    drawPlanCpu(ctx, lista(reResolvido), VIEW, 1);
    expect(estatisticasSegmentosHachura().geracoes).toBe(0);
    expect(estatisticasSegmentosHachura().reusos).toBe(400);

    // Mover um piso: só o contorno dele é novo.
    zerarEstatisticasSegmentosHachura();
    const movido = fills.map((f, i) => (i === 0 ? { ...f, polygons: [rect(0.5, 0.5, 3, 2)] } : f));
    drawPlanCpu(ctx, lista(movido), VIEW, 1);
    expect(estatisticasSegmentosHachura().geracoes).toBe(1);
    expect(estatisticasSegmentosHachura().reusos).toBe(399);

    // Inserir uma parede: só a nova é gerada.
    zerarEstatisticasSegmentosHachura();
    const comNova = [...fills, { ...fills[200]!, polygons: [rect(100, 100, 3, 0.15)] }];
    drawPlanCpu(ctx, lista(comNova), VIEW, 1);
    expect(estatisticasSegmentosHachura().geracoes).toBe(1);
    expect(estatisticasSegmentosHachura().reusos).toBe(400);

    console.log(`[fluidez] hachura real CPU 400 elementos: frio ${frio.toFixed(1)} ms, quente ${quente.toFixed(1)} ms`);
    expect(frio).toBeLessThan(8000);
    expect(quente).toBeLessThan(1200);
  }, 60_000);
});
