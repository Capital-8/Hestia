import { describe, expect, it } from 'vitest';
import type { MultiPolygon } from '@hestia/geom';
import type { SectionResult } from '@hestia/engine';
import { ProjectStore, createEmptyProject, isOpening, makeWall, wallTopElevation, type Opening, type Wall } from '@hestia/model';
import { precisaAvisoCorte, sectionHeightCommand, sectionHeightGrips, type SectionToolContext, type ToolEnv } from '@hestia/tools';
import { makeEnv, tool } from '@hestia/tools/src/testEnv.ts';
import { moveLevel } from './levelActions.ts';
import { sectionHandleCommand } from './sectionHandles.ts';

const rect = (t0: number, z0: number, t1: number, z1: number): MultiPolygon => [[[{ x: t0, y: z0 }, { x: t1, y: z0 }, { x: t1, y: z1 }, { x: t0, y: z1 }]]];

/** Ambiente de elevação com a parede de frente e um resultado mínimo, como o controlador entrega à ferramenta. */
function elevacao() {
  const store = new ProjectStore(createEmptyProject());
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, height: 2.8 }) });
  const resultado = {
    length: 10, zMin: 0, zMax: 2.8,
    cut: [],
    silhouette: [],
    beyond: [{ wallId: 'w1', materialId: 'mat_alv', layerIndex: 0, depth: 0.2, polygons: rect(0, 0, 10, 2.8) }],
    openings: [], membranes: [], levels: [],
  } as unknown as SectionResult;
  const ctx = makeEnv(store);
  const sec: SectionToolContext = {
    id: 'v1',
    line: { a: { x: 0, y: -5 }, b: { x: 10, y: -5 }, depth: 6 },
    elevation: true,
    annotations: () => ({ dimensions: [], texts: [], detailLines: [], detailRegions: [], filledRegions: [], tags: [] }),
    setAnnotations: () => {},
    inferContext: () => ({}) as never,
    result: () => resultado,
  };
  const env: ToolEnv = { ...ctx.env, isSectionView: () => true, section: () => sec };
  store.exec({ type: 'addView', view: { id: 'v1', name: 'Elevação', kind: 'elevation', a: sec.line!.a, b: sec.line!.b, depth: 6 } });
  return { ...ctx, env, resultado };
}

const aberturas = (store: ProjectStore): Opening[] => Object.values(store.project.elements).filter(isOpening);

describe('ferramentas de corte/elevação na interface', () => {
  it('insere a janela no clique e o peitoril arrastado grava um passo de desfazer', () => {
    const { store, env } = elevacao();
    const t = tool('window', env);
    t.click({ raw: { x: 4, y: 1.6 }, shift: false, ctrl: false, alt: false });
    const [janela] = aberturas(store);
    expect(janela).toBeDefined();
    expect(janela!.offset).toBeCloseTo(4, 9);

    const cmd = sectionHandleCommand(store.project, { openingId: janela!.id, kind: 'sill', at: { x: 4, y: 1.1 } }, 1.3);
    expect(cmd).toMatchObject({ type: 'updateElements', patch: { sillOverride: 1.3 } });
    store.exec(cmd!);
    expect((store.project.elements[janela!.id] as Opening).sillOverride).toBeCloseTo(1.3, 9);
    store.undo();
    expect((store.project.elements[janela!.id] as Opening).sillOverride).toBeNull();
  });

  it('mover o nível leva junto a parede cujo topo está vinculado a ele', () => {
    const store = new ProjectStore(createEmptyProject());
    store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, topLevelId: 'lv_1', height: 2.8 }) });
    expect(wallTopElevation(store.project, store.project.elements.w1 as Wall)).toBeCloseTo(3, 9);
    const r = moveLevel(store, 'lv_1', 3.5);
    expect(r.ok).toBe(true);
    expect(wallTopElevation(store.project, store.project.elements.w1 as Wall)).toBeCloseTo(3.5, 9);
  });

  it('criar nível no corte: dois cliques na mesma cota gravam o nível e a extensão na vista', () => {
    const { store, env } = elevacao();
    const t = tool('level', env);
    t.click({ raw: { x: 2, y: 4 }, shift: false, ctrl: false, alt: false });
    t.click({ raw: { x: 6, y: 4 }, shift: false, ctrl: false, alt: false });
    const nivel = store.project.levels.find((l) => Math.abs(l.elevation - 4) < 1e-9);
    expect(nivel).toBeDefined();
    expect(store.project.views.find((v) => v.id === 'v1')!.levelExtents![nivel!.id]).toEqual({ a: 2, b: 6 });
    store.undo();
    expect(store.project.levels.some((l) => l.id === nivel!.id)).toBe(false);
  });

  it('arrastar o topo da parede e desfazer em um passo', () => {
    const { store, resultado } = elevacao();
    const top = sectionHeightGrips(store.project, resultado, ['w1']).find((g) => g.kind === 'top')!;
    const cmd = sectionHeightCommand(store.project, top, 3.2).command!;
    store.exec(cmd);
    expect((store.project.elements.w1 as { height: number }).height).toBeCloseTo(3.2, 9);
    store.undo();
    expect((store.project.elements.w1 as { height: number }).height).toBeCloseTo(2.8, 9);
  });

  it('bloqueio no corte usa o contrato de modos e o aviso já existente', () => {
    for (const id of ['room', 'roomsep', 'floor', 'slab', 'ceiling', 'furniture', 'wall', 'pool'] as const) {
      expect(precisaAvisoCorte(id), id).toBe(true);
    }
    for (const id of ['select', 'level', 'dimension', 'text', 'door', 'window', 'beam', 'move'] as const) {
      expect(precisaAvisoCorte(id), id).toBe(false);
    }
  });
});
