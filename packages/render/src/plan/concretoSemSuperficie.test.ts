import { describe, expect, it } from 'vitest';
import type { Polygon, Vec2 } from '@hestia/geom';
import { computeSection, resolveLevel } from '@hestia/engine';
import { ProjectStore, createEmptyProject, makeSlab, superficiePadraoDoMaterial, type Material, type Project } from '@hestia/model';
import { buildPlanDrawList, type PlanInput } from './build.ts';
import { slabFills } from './slabs.ts';
import { buildSectionDrawList, type SectionInput } from '../section/build.ts';
import { drawPlanCpu } from './cpuPlan.ts';
import { estatisticasSegmentosHachura, zerarEstatisticasSegmentosHachura } from './hatch.ts';
import { LIGHT, type FillOp, type PlanDrawList } from './types.ts';
import type { Viewport } from '../viewport.ts';

const P = (x: number, y: number): Vec2 => ({ x, y });
const RECT: Vec2[] = [P(0, 0), P(6, 0), P(6, 4), P(0, 4)];
const VIEW: Viewport = { cx: 3, cy: 2, zoom: 100, width: 800, height: 600 };

const material = (id: string, category?: string): Material => ({
  id,
  name: id,
  color: '#8f9296',
  hatch: 'concrete',
  gloss: 0.1,
  opacity: 1,
  cost: 0,
  unit: 'm3',
  ...(category ? { category } : {}),
});

function slabProject(): Project {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 's', typeId: 'ls_mac12', levelId: 'lv_0', boundary: RECT }) });
  return s.project;
}

function planInput(p: Project): PlanInput {
  return {
    project: p,
    levelId: 'lv_0',
    resolved: resolveLevel(p, 'lv_0', new Map()),
    below: null,
    viewport: VIEW,
    theme: LIGHT,
    dark: false,
    selection: [],
    hover: null,
    preview: [],
    inference: null,
    showGrid: false,
  };
}

describe('concreto e argamassa não têm padrão de superfície', () => {
  it('superficiePadraoDoMaterial devolve none para concreto e argamassa, por id e por categoria', () => {
    for (const id of ['mat_concreto', 'mat_concreto_armado', 'mat_concreto_aparente', 'comp_concreto', 'mat_argamassa']) {
      expect(superficiePadraoDoMaterial(material(id)), id).toEqual({ padrao: 'none' });
    }
    for (const category of ['concrete', 'concreto', 'mortar', 'argamassa']) {
      expect(superficiePadraoDoMaterial(material('material_teste', category)), category).toEqual({ padrao: 'none' });
    }
  });

  it('planta sobre laje de concreto sem piso não emite hachura', () => {
    const p = slabProject();
    const ops = slabFills(p, 'lv_0', LIGHT, false, 'fine', VIEW);
    expect(ops.fills[0]!.hatch).toBeUndefined();
    const dl = buildPlanDrawList(planInput(p));
    expect(dl.fills.length).toBeGreaterThan(0);
    expect(dl.fills.every((f) => f.hatch === undefined)).toBe(true);
  });

  it('corte continua emitindo a hachura de concreto', () => {
    const p = slabProject();
    const input: SectionInput = {
      project: p,
      section: computeSection(p, { a: P(3, -1), b: P(3, 1), depth: 3 }),
      viewport: { cx: 0, cy: 1.5, zoom: 60, width: 800, height: 600 },
      theme: LIGHT,
      dark: false,
      showGrid: false,
    };
    const draw = buildSectionDrawList(input);
    expect(draw.fills.some((f) => f.hatch?.kind === 'concrete')).toBe(true);
  });
});


function contexto(): CanvasRenderingContext2D {
  const falso: Record<string, unknown> = {
    setTransform: () => undefined, beginPath: () => undefined, moveTo: () => undefined, lineTo: () => undefined,
    closePath: () => undefined, fill: () => undefined, stroke: () => undefined, fillRect: () => undefined,
    setLineDash: () => undefined, globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter',
  };
  return falso as unknown as CanvasRenderingContext2D;
}

const rect = (x: number, y: number, w: number, h: number): Polygon => [[P(x, y), P(x + w, y), P(x + w, y + h), P(x, y + h)]];

function fillsDeConcreto(n: number, comHachura: boolean, desloc = 0): FillOp[] {
  return Array.from({ length: n }, (_, i) => ({
    polygons: [rect(desloc + (i % 20) * 4, Math.floor(i / 20) * 3, 3, 2)],
    color: '#eeeeee',
    alpha: 1,
    ...(comHachura ? { hatch: { kind: 'concrete' as const, color: '#333333', tamanho: { larguraM: 1, alturaM: 1 } } } : {}),
  }));
}

function fillsDePiso(n: number, desloc = 0): FillOp[] {
  return Array.from({ length: n }, (_, i) => ({
    polygons: [rect(desloc + (i % 10) * 8, Math.floor(i / 10) * 3, 6, 2)],
    color: '#f5f5f5',
    alpha: 1,
    hatch: { kind: 'horizontal' as const, color: '#444444', tamanho: { larguraM: 0.15, alturaM: 1.2 } },
  }));
}

const lista = (fills: FillOp[]): PlanDrawList => ({ background: '#ffffff', fills, strokes: [], labels: [] });

describe('fluidez ao desenhar concreto sem superfície em cenário grande', () => {
  it('300 elementos: sem hachura de concreto, redesenhar/selecionar/mover/inserir não recalcula os outros, com teto de tempo', () => {
    const ctx = contexto();
    const antigos = [...fillsDeConcreto(200, true, 1000), ...fillsDePiso(100, 1000)];
    const atuais = [...fillsDeConcreto(200, false), ...fillsDePiso(100)];

    zerarEstatisticasSegmentosHachura();
    let t = performance.now();
    drawPlanCpu(ctx, lista(antigos), VIEW, 1);
    const antesMs = performance.now() - t;
    const antes = estatisticasSegmentosHachura();
    expect(antes.geracoes).toBe(300);

    zerarEstatisticasSegmentosHachura();
    t = performance.now();
    drawPlanCpu(ctx, lista(atuais), VIEW, 1);
    const depoisMs = performance.now() - t;
    const depois = estatisticasSegmentosHachura();
    expect(depois.geracoes).toBe(100);

    zerarEstatisticasSegmentosHachura();
    t = performance.now();
    drawPlanCpu(ctx, lista(atuais), VIEW, 1);
    const quenteMs = performance.now() - t;
    expect(estatisticasSegmentosHachura()).toEqual({ geracoes: 0, reusos: 100 });

    // Selecionar/redesenhar o mesmo projeto não refaz hachura; mover ou inserir concreto também não.
    zerarEstatisticasSegmentosHachura();
    drawPlanCpu(ctx, lista(atuais), VIEW, 1);
    expect(estatisticasSegmentosHachura()).toEqual({ geracoes: 0, reusos: 100 });
    zerarEstatisticasSegmentosHachura();
    const movido = atuais.map((f, i) => (i === 0 ? { ...f, polygons: [rect(0.5, 0.5, 3, 2)] } : f));
    drawPlanCpu(ctx, lista(movido), VIEW, 1);
    expect(estatisticasSegmentosHachura()).toEqual({ geracoes: 0, reusos: 100 });
    zerarEstatisticasSegmentosHachura();
    const comNovo = [...atuais, ...fillsDeConcreto(1, false)];
    drawPlanCpu(ctx, lista(comNovo), VIEW, 1);
    expect(estatisticasSegmentosHachura()).toEqual({ geracoes: 0, reusos: 100 });

    // Inserir um piso com superfície: só a hachura do novo é gerada.
    zerarEstatisticasSegmentosHachura();
    drawPlanCpu(ctx, lista([...atuais, ...fillsDePiso(1, 5000)]), VIEW, 1);
    expect(estatisticasSegmentosHachura()).toEqual({ geracoes: 1, reusos: 100 });

    console.log(
      `[fluidez] concreto sem superfície 300 elementos: antes ${antesMs.toFixed(1)} ms (${antes.geracoes} padrões), ` +
      `depois ${depoisMs.toFixed(1)} ms (${depois.geracoes} padrões), quente ${quenteMs.toFixed(1)} ms`,
    );
    expect(antesMs).toBeLessThan(8000);
    expect(depoisMs).toBeLessThan(6000);
    expect(quenteMs).toBeLessThan(1000);
  }, 60_000);
});
