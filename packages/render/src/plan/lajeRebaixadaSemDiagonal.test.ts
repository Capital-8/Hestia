import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import { resolveLevel } from '@hestia/engine';
import { ProjectStore, createEmptyProject, makeFloor, makeSlab, type Project } from '@hestia/model';
import { buildPlanDrawList, type PlanInput } from './build.ts';
import { LIGHT, type PlanDrawList } from './types.ts';
import type { Viewport } from '../viewport.ts';

const P = (x: number, y: number): Vec2 => ({ x, y });
const RECT: Vec2[] = [P(0, 0), P(6, 0), P(6, 4), P(0, 4)];
const DECK: Vec2[] = [P(0.2, 0), P(6, 0), P(6, 4), P(0.2, 4)];
const VIEW: Viewport = { cx: 3, cy: 2, zoom: 100, width: 800, height: 600 };

const input = (p: Project): PlanInput => ({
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
});

/** Segmentos inclinados (dx e dy não nulos) de um anel ou polilinha. */
function diagonais(pts: readonly Vec2[], closed: boolean): Array<[Vec2, Vec2]> {
  const out: Array<[Vec2, Vec2]> = [];
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    if (Math.abs(b.x - a.x) > 1e-9 && Math.abs(b.y - a.y) > 1e-9) out.push([a, b]);
  }
  return out;
}

function semSegmentoDiagonal(dl: PlanDrawList): void {
  expect(dl.fills.length).toBeGreaterThan(0);
  for (const f of dl.fills) {
    for (const poly of f.polygons) {
      for (const ring of poly) expect(diagonais(ring, true), `anel ${JSON.stringify(ring)}`).toEqual([]);
    }
  }
  for (const s of dl.strokes) expect(diagonais(s.pts, s.closed), `traço ${JSON.stringify(s.pts)}`).toEqual([]);
}

/** Laje rebaixada em balanço (membrana + estrutura) sob um piso de deck retangular, como na sacada real. */
function projetoLajeRebaixada(): Project {
  const s = new ProjectStore(createEmptyProject());
  const base = s.project.slabTypes.ls_cobertura!;
  s.exec({
    type: 'upsertSlabType',
    slabType: {
      ...base,
      id: 'ls_v_balanco',
      code: 'LV-2',
      layers: base.layers.map((l) => ({ ...l, materialId: l.function === 'structure' ? 'mat_concreto' : 'mat_argamassa' })),
    },
  });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'L-SACADA', typeId: 'ls_v_balanco', levelId: 'lv_0', boundary: RECT, heightOffset: -0.05 }) });
  s.exec({ type: 'addFloor', floor: makeFloor({ id: 'F-LOGGIA', typeId: 'ft_madeira', levelId: 'lv_0', boundary: DECK, heightOffset: -0.02 }) });
  return s.project;
}

describe('laje rebaixada na planta', () => {
  it('retângulo com heightOffset negativo desenha contorno e hachura, sem segmento diagonal', () => {
    const p = projetoLajeRebaixada();
    const dl = buildPlanDrawList(input(p));
    semSegmentoDiagonal(dl);
    // O preenchimento da laje e o do deck continuam lá (a laje de concreto sem hachura); nenhum traço liga cantos opostos da laje.
    expect(dl.fills.some((f) => f.hatch?.kind === 'concrete')).toBe(false);
    expect(dl.fills.some((f) => f.hatch?.kind === 'horizontal')).toBe(true);
    const opostos = new Set(['0,0|6,4', '6,4|0,0', '6,0|0,4', '0,4|6,0']);
    for (const s of dl.strokes) {
      for (const [a, b] of diagonais(s.pts, s.closed)) {
        expect(opostos.has(`${a.x},${a.y}|${b.x},${b.y}`), `diagonal de canto a canto em ${JSON.stringify([a, b])}`).toBe(false);
      }
    }
  });
});
