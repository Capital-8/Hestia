import { describe, expect, it } from 'vitest';
import type { MultiPolygon } from '@hestia/geom';
import type { SectionResult } from '@hestia/engine';
import { ProjectStore, createEmptyProject, defaultStairTypeId, isWall, makeBeam, makeCeiling, makeColumn, makeRoof, makeSlab, makeStair, makeWall, type Id, type Project } from '@hestia/model';
import { caixaVisivelNoCorte, cotaComSnapNoCorte, pickSectionHeightGrip, sectionHeightCommand, sectionHeightGrips } from './sectionHeightGrips.ts';

/** Retângulo em (t, z). */
const rect = (t0: number, z0: number, t1: number, z1: number): MultiPolygon => [[[{ x: t0, y: z0 }, { x: t1, y: z0 }, { x: t1, y: z1 }, { x: t0, y: z1 }]]];

interface Peça { id: Id; t0: number; z0: number; t1: number; z1: number; campo: 'wallId' | 'columnId' | 'beamId' | 'slabId' | 'ceilingId' | 'stairId' | 'roofId' }

const pecas: Peça[] = [];
function peca(id: Id, campo: Peça['campo'], t0: number, z0: number, t1: number, z1: number): void {
  pecas.push({ id, campo, t0, z0, t1, z1 });
}

/** Resultado sintético: cada peça vira uma região de corte com o dono em `parts` (como o motor entrega). */
function resultado(edges: Array<{ roofId: Id; kind: 'ridge' | 'eave'; a: { x: number; y: number }; b: { x: number; y: number } }> = []): SectionResult {
  return {
    length: 10,
    zMin: 0,
    zMax: 6,
    cut: pecas.map((p) => ({
      materialId: 'mat_concreto',
      polygons: rect(p.t0, p.z0, p.t1, p.z1),
      sources: [{ [p.campo]: p.id } as never],
      parts: [{ origin: { [p.campo]: p.id } as never, polygons: rect(p.t0, p.z0, p.t1, p.z1) }],
    })),
    silhouette: [],
    beyond: [],
    openings: [],
    membranes: [],
    levels: [],
    roofEdges: edges.map((e) => ({ ...e, depth: 0 })),
  } as unknown as SectionResult;
}

function ambiente(): { store: ProjectStore; p: Project } {
  pecas.length = 0;
  const store = new ProjectStore(createEmptyProject());
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, height: 2.8 }) });
  store.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 1, y: 1 }, topLevelId: 'lv_1', height: 3 }) });
  store.exec({ type: 'addBeam', beam: makeBeam({ id: 'b1', typeId: 'bt_conc_15x40', levelId: 'lv_1', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, zOffset: 0 }) });
  store.exec({ type: 'addSlab', slab: makeSlab({ id: 's1', typeId: 'ls_mac12', levelId: 'lv_1', boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }], heightOffset: 0 }) });
  store.exec({ type: 'addCeiling', ceiling: makeCeiling({ id: 'fc1', typeId: 'ct_gesso', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }], heightOffset: 2.6 }) });
  store.exec({ type: 'addRoof', roof: makeRoof({ id: 'r1', typeId: 'rt_ceramica', levelId: 'lv_1', boundary: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }], shape: 'gable', slopePercent: 30, heightOffset: 0 }) });
  store.exec({ type: 'addStair', stair: makeStair({ id: 'st1', typeId: defaultStairTypeId, levelId: 'lv_0', topLevelId: 'lv_1', height: 3 }) });
  return { store, p: store.project };
}

describe('alças de altura no corte/elevação', () => {
  it('parede selecionada: alças no topo e na base, com a cota absoluta', () => {
    const { p } = ambiente();
    peca('w1', 'wallId', 0, 0, 6, 2.8);
    const grips = sectionHeightGrips(p, resultado(), ['w1']);
    expect(grips.map((g) => g.kind)).toEqual(['base', 'top']);
    expect(grips[0]!.at).toEqual({ x: 3, y: 0 });
    expect(grips[1]!.at).toEqual({ x: 3, y: 2.8 });
    expect(pickSectionHeightGrip(grips, { x: 3.01, y: 2.79 }, 0.05)?.kind).toBe('top');
  });

  it('arrastar o topo da parede muda só a altura; a base fica no nível', () => {
    const { store, p } = ambiente();
    peca('w1', 'wallId', 0, 0, 6, 2.8);
    const top = sectionHeightGrips(p, resultado(), ['w1']).find((g) => g.kind === 'top')!;
    expect(sectionHeightCommand(p, top, 3.4)).toMatchObject({ reason: 'ok', z: 3.4 });
    store.exec(sectionHeightCommand(p, top, 3.4).command!);
    const w = store.project.elements.w1!;
    expect(isWall(w)).toBe(true);
    expect(w.kind === 'wall' && w.height).toBeCloseTo(3.4, 9);
    expect(w.kind === 'wall' && w.baseOffset).toBe(0);
  });

  it('topo preso a nível é recusado (locked) e não devolve comando', () => {
    const { store, p } = ambiente();
    const w = store.project.elements.w1!;
    store.exec({ type: 'updateElements', ids: ['w1'], patch: { topLevelId: 'lv_1' } });
    peca('w1', 'wallId', 0, 0, 6, 3);
    const top = sectionHeightGrips(store.project, resultado(), ['w1']).find((g) => g.kind === 'top')!;
    expect(sectionHeightCommand(store.project, top, 4)).toEqual({ command: null, z: 4, reason: 'locked' });
    expect(w.kind).toBe('wall');
    expect(p.levels).toHaveLength(2);
  });

  it('pilar, viga, laje e forro: topo e base com a espessura de cada um', () => {
    const { store, p } = ambiente();
    peca('c1', 'columnId', 0.9, 0, 1.1, 3);
    peca('b1', 'beamId', 0, 2.6, 4, 3);
    peca('s1', 'slabId', 0, 2.88, 4, 3);
    peca('fc1', 'ceilingId', 0, 2.5, 4, 2.6);
    const grips = sectionHeightGrips(p, resultado(), ['c1', 'b1', 's1', 'fc1']);
    const por = (id: Id, kind: string) => grips.find((g) => g.id === id && g.kind === kind)!;
    expect(por('c1', 'top').z).toBeCloseTo(3, 9);
    expect(por('c1', 'base').z).toBeCloseTo(0, 9);
    expect(por('b1', 'top').z).toBeCloseTo(3, 9);
    expect(por('b1', 'base').z).toBeCloseTo(2.6, 9);
    expect(por('s1', 'top').z).toBeCloseTo(3, 9);
    expect(por('s1', 'base').z).toBeCloseTo(3 - 0.12, 9);
    expect(por('fc1', 'top').z).toBeCloseTo(2.6, 9);
    expect(por('fc1', 'base').z).toBeCloseTo(2.5575, 9);

    const topoPilar = sectionHeightCommand(store.project, por('c1', 'top'), 3.2);
    expect(topoPilar.command).toMatchObject({ type: 'updateElements', patch: { topOffset: 0.2 } });
    const topoLaje = sectionHeightCommand(store.project, por('s1', 'top'), 3.3);
    expect(topoLaje.command).toMatchObject({ patch: { heightOffset: 0.3 } });
    const baseForro = sectionHeightCommand(store.project, por('fc1', 'base'), 2.4);
    expect(baseForro.command).toMatchObject({ patch: { heightOffset: 2.443 } });
  });

  it('telhado: beiral desloca a cota, cumeeira e inclinação mudam o percentual', () => {
    const { p } = ambiente();
    peca('r1', 'roofId', 0, 3, 8, 4.6);
    const edges = [
      { roofId: 'r1', kind: 'eave' as const, a: { x: 0, y: 3 }, b: { x: 3, y: 3 } },
      { roofId: 'r1', kind: 'ridge' as const, a: { x: 4, y: 4.6 }, b: { x: 4, y: 4.6 } },
    ];
    const grips = sectionHeightGrips(p, resultado(edges), ['r1']);
    expect(grips.map((g) => g.kind)).toEqual(['roof-eave', 'roof-ridge', 'roof-slope']);
    expect(grips[0]!.at).toEqual({ x: 1.5, y: 3 });
    expect(grips[0]!.roof).toEqual({ eaveZ: 3, ridgeZ: 4.6, run: 2.5 });
    expect(sectionHeightCommand(p, grips[0]!, 3.2).command).toMatchObject({ patch: { heightOffset: 0.2 } });
    expect(sectionHeightCommand(p, grips[1]!, 4.8).command).toMatchObject({ patch: { slopePercent: 72 } });
  });

  it('escada: base e topo ligados aos níveis, com snap da cota', () => {
    const { store, p } = ambiente();
    peca('st1', 'stairId', 0, 0, 3, 3);
    const grips = sectionHeightGrips(p, resultado(), ['st1']);
    const base = grips.find((g) => g.kind === 'base')!;
    const top = grips.find((g) => g.kind === 'top')!;
    expect(cotaComSnapNoCorte(p, 2.97, 0.05)).toBe(3);
    expect(cotaComSnapNoCorte(p, 1.234, 0.05)).toBeCloseTo(1.25, 9);
    expect(sectionHeightCommand(p, top, 2.8).command).toMatchObject({ patch: { topOffset: -0.2 } });
    expect(sectionHeightCommand(p, top, 3).command).toMatchObject({ patch: { topLevelId: 'lv_1', topOffset: 0 } });
    expect(sectionHeightCommand(p, base, 1).command).toMatchObject({ patch: { baseOffset: 1 } });
    expect(sectionHeightCommand(p, base, 0).command).toMatchObject({ patch: { levelId: 'lv_0', baseOffset: 0 } });
    // Um passo de desfazer: o comando é único.
    const cmd = sectionHeightCommand(p, top, 3).command!;
    store.exec(cmd);
    expect((store.project.elements.st1 as { topLevelId: Id }).topLevelId).toBe('lv_1');
  });

  it('sem peça visível não há alça; caixa visível é só do dono', () => {
    const { p } = ambiente();
    peca('w1', 'wallId', 0, 0, 6, 2.8);
    expect(caixaVisivelNoCorte(resultado(), 'w1')).toMatchObject({ minX: 0, minY: 0, maxX: 6, maxY: 2.8 });
    expect(caixaVisivelNoCorte(resultado(), 'c1')).toBeNull();
    expect(sectionHeightGrips(p, resultado(), ['c1'])).toEqual([]);
  });
});
