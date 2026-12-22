import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import { resolveLevel } from '@hestia/engine';
import {
  ProjectStore,
  createEmptyProject,
  makeCeiling,
  makeFloor,
  makeSlab,
  type Project,
} from '@hestia/model';
import { buildPlanDrawList, type PlanInput } from './build.ts';
import { LIGHT, type PlanDrawList } from './types.ts';
import { filledRegionOps } from './regionOps.ts';
import { partsOf } from '../sheet/convert.ts';
import type { Espessura } from './types.ts';
import type { Viewport } from '../viewport.ts';

const P = (x: number, y: number): Vec2 => ({ x, y });
const RECT: Vec2[] = [P(0, 0), P(6, 0), P(6, 4), P(0, 4)];
/** Polígono em L: a diagonal do retângulo envolvente passa pelo vazio entre os dois braços. */
const L: Vec2[] = [P(0, 0), P(6, 0), P(6, 2), P(3, 2), P(3, 5), P(0, 5)];
const VIEW: Viewport = { cx: 3, cy: 2.5, zoom: 100, width: 800, height: 600 };

const input = (p: Project, over: Partial<PlanInput> = {}): PlanInput => ({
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
  ...over,
});

/** Aresta inclinada (dx e dy não nulos) de um anel ou polilinha. */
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

/** Na planta, nenhum preenchimento nem traço pode carregar a diagonal interna da triangulação. */
function semArestaInterna(dl: PlanDrawList): void {
  expect(dl.fills.length).toBeGreaterThan(0);
  for (const f of dl.fills) {
    for (const poly of f.polygons) {
      for (const ring of poly) {
        expect(ring.length, 'anel triangular é triangulação vazando no preenchimento').not.toBe(3);
        expect(diagonais(ring, true), `anel ${JSON.stringify(ring)}`).toEqual([]);
      }
    }
  }
  for (const s of dl.strokes) expect(diagonais(s.pts, s.closed), `traço ${JSON.stringify(s.pts)}`).toEqual([]);
}

function projetoSlab(boundary: Vec2[], extra: { heightOffset?: number } = {}): Project {
  const s = new ProjectStore(createEmptyProject());
  const base = s.project.slabTypes.ls_mac12!;
  s.exec({
    type: 'upsertSlabType',
    slabType: { ...base, id: 'ls_v_balanco', code: 'LV-2', layers: base.layers.map((l) => ({ ...l, materialId: 'mat_concreto' })) },
  });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 's', typeId: 'ls_v_balanco', levelId: 'lv_0', boundary, ...extra }) });
  return s.project;
}

function projetoFloor(boundary: Vec2[]): Project {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'addFloor', floor: makeFloor({ id: 'f', typeId: 'ft_laje12', levelId: 'lv_0', boundary }) });
  return s.project;
}

function projetoCeiling(boundary: Vec2[]): Project {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'addCeiling', ceiling: makeCeiling({ id: 'c', typeId: 'ct_gesso', levelId: 'lv_0', boundary }) });
  s.exec({ type: 'setLevelViewRange', levelId: 'lv_0', patch: { direction: 'up' } });
  return s.project;
}

function projetoRegiao(boundary: Vec2[]): Project {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'addDetailRegion', levelId: 'lv_0', item: { id: 'dr', typeId: 'frt_grama', boundary } });
  return s.project;
}

describe('preenchimentos sem aresta interna da triangulação', () => {
  for (const [nome, boundary] of [['retângulo', RECT], ['polígono em L', L]] as const) {
    it(`${nome}: laje, piso, forro e região preenchida não mostram segmentos internos na lista de desenho`, () => {
      semArestaInterna(buildPlanDrawList(input(projetoSlab(boundary))));
      semArestaInterna(buildPlanDrawList(input(projetoFloor(boundary))));
      semArestaInterna(buildPlanDrawList(input(projetoCeiling(boundary))));
      semArestaInterna(buildPlanDrawList(input(projetoRegiao(boundary))));
      // Região preenchida também diretamente pelas operações do desenho: contorno só nos anéis da região.
      const ops = filledRegionOps({
        p: projetoRegiao(boundary),
        region: { id: 'dr', typeId: 'frt_grama', boundary },
        scale: 100,
        projecao: { widthPx: 1, papel: { mm: 0.18, escala: 100 } } as Espessura,
        ink: LIGHT.ink,
        select: LIGHT.select,
        selected: false,
        paper: LIGHT.bg,
      });
      for (const s of ops.frente.strokes) expect(diagonais(s.pts, s.closed)).toEqual([]);
      for (const f of ops.frente.fills) for (const poly of f.polygons) for (const ring of poly) expect(diagonais(ring, true)).toEqual([]);
    });

    it(`${nome}: prancha/PDF não recebe triângulos internos no preenchimento`, () => {
      const p = projetoRegiao(boundary);
      const dl = buildPlanDrawList(input(p));
      const partes = partsOf(dl, (q) => q, LIGHT);
      for (const f of partes.fills) for (const poly of f.polygons) for (const ring of poly) expect(diagonais(ring, true)).toEqual([]);
    });
  }

  it('laje rebaixada (heightOffset negativo) não ganha diagonal de canto a canto', () => {
    const p = projetoSlab(RECT, { heightOffset: -0.05 });
    const dl = buildPlanDrawList(input(p));
    semArestaInterna(dl);
    const preenchimento = dl.fills[0]!;
    expect(preenchimento.hatch?.kind).toBe('concrete');
    expect(preenchimento.polygons).toEqual([[RECT]]);
    expect(dl.strokes).toEqual([]);
  });
});
