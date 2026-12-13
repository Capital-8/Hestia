import { describe, expect, it } from 'vitest';
import {
  beamElevationSpan,
  createEmptyProject,
  isBeam,
  makeColumn,
  makeSlab,
  makeWall,
  ProjectStore,
  type Beam,
} from '@hestia/model';
import { makeEnv, tool } from './testEnv.ts';
import type { PointerInfo } from './types.ts';

/*
 * Onda 2 (0.2.9): a ferramenta Viga desenha direto na vista 3D pela base comum (plano de trabalho, cálculo único e serviço
 * de snap). Pilares do cenário vão do lv_0 (0) ao lv_1 (3,0); a viga padrão 15×40 cm tem o topo na cota clicada.
 */

function ambiente() {
  const store = new ProjectStore(createEmptyProject());
  for (const [id, x, y] of [['col1', 1, 1], ['col2', 5, 1], ['col3', 5, 5]] as const) {
    store.exec({
      type: 'addColumn',
      column: makeColumn({ id, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x, y }, topLevelId: 'lv_1', height: 3 }),
    });
  }
  store.exec({
    type: 'addSlab',
    slab: makeSlab({
      id: 'sl_p2',
      typeId: 'ls_mac12',
      levelId: 'lv_1',
      boundary: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }],
      heightOffset: 0,
    }),
  });
  const ctx = makeEnv(store, { levelId: 'lv_0' });
  ctx.env.options().plano3d = { modo: 'face' };
  return ctx;
}

/** Ponteiro 3D sobre o topo de um apoio na cota absoluta `z`. */
function noTopo(elementId: string, x: number, y: number, z: number): PointerInfo {
  return {
    raw: { x, y },
    shift: false,
    ctrl: false,
    alt: false,
    ray3d: { origem: [x, y, z + 9], direcao: [0, 0, -1] },
    superficies3d: [{ elementId, ponto: [x, y, z], distancia: 9 }],
    hit3d: elementId,
    hitZ: z,
  };
}

/** Ponteiro 3D sobre a laje do pavimento 2 (z absoluto 3,0). */
function sobreLaje(x: number, y: number): PointerInfo {
  return noTopo('sl_p2', x, y, 3);
}

const vigas = (store: ProjectStore): Beam[] => Object.values(store.project.elements).filter(isBeam);

describe('Viga no 3D: prévia = resultado e cota do apoio', () => {
  it('entre dois pilares: topo em 3,0, base da viga em 2,6 e nível do topo (lv_1) com zOffset 0', () => {
    const ctx = ambiente();
    const t = tool('beam', ctx.env);
    const a = noTopo('col1', 1.06, 1.04, 3);
    t.move(a);
    t.click(a);
    const b = noTopo('col2', 4.95, 1.03, 3);
    t.move(b);
    const previa = t.preview3d?.() ?? [];
    expect(previa.length).toBeGreaterThan(0);
    const zs = previa.flatMap((s) => [s.a[2], s.b[2]]);
    expect(Math.min(...zs)).toBeCloseTo(2.6, 9);
    expect(Math.max(...zs)).toBeCloseTo(3, 9);
    const xs = previa.flatMap((s) => [s.a[0], s.b[0]]);
    expect(Math.min(...xs)).toBeCloseTo(1, 9);
    expect(Math.max(...xs)).toBeCloseTo(5, 9);
    t.click(b);
    const [v] = vigas(ctx.store);
    expect(v).toBeDefined();
    // O centro do pilar é capturado nos dois extremos.
    expect(v!.a).toEqual({ x: 1, y: 1 });
    expect(v!.b).toEqual({ x: 5, y: 1 });
    expect(v!.levelId).toBe('lv_1');
    expect(v!.zOffset).toBeCloseTo(0, 9);
    const span = beamElevationSpan(ctx.store.project, v!);
    expect(span.z0).toBeCloseTo(2.6, 9);
    expect(span.z1).toBeCloseTo(3, 9);
  });

  it('no topo de uma parede: topo em 2,8, no nível lv_0, com zOffset 2,8', () => {
    const store = new ProjectStore(createEmptyProject());
    store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 2.8 }) });
    const ctx = makeEnv(store);
    ctx.env.options().plano3d = { modo: 'face' };
    const t = tool('beam', ctx.env);
    const a = noTopo('w1', 0.02, 0.02, 2.8);
    t.move(a);
    t.click(a);
    const b = noTopo('w1', 3.98, 0.02, 2.8);
    t.move(b);
    const zs = (t.preview3d?.() ?? []).flatMap((s) => [s.a[2], s.b[2]]);
    expect(Math.min(...zs)).toBeCloseTo(2.4, 9);
    expect(Math.max(...zs)).toBeCloseTo(2.8, 9);
    t.click(b);
    const [v] = vigas(ctx.store);
    expect(v!.a).toEqual({ x: 0, y: 0 });
    expect(v!.b).toEqual({ x: 4, y: 0 });
    expect(v!.levelId).toBe('lv_0');
    expect(v!.zOffset).toBeCloseTo(2.8, 9);
    expect(beamElevationSpan(ctx.store.project, v!).z1).toBeCloseTo(2.8, 9);
  });
});

describe('Viga no 3D: encadeamento', () => {
  it('clique-clique encadeia a segunda viga exatamente no fim da primeira', () => {
    const ctx = ambiente();
    const t = tool('beam', ctx.env);
    for (const [id, x, y] of [['col1', 1, 1], ['col2', 5, 1], ['col3', 5, 5]] as const) {
      const p = noTopo(id, x, y, 3);
      t.move(p);
      t.click(p);
    }
    expect(t.emAndamento?.()).toBe(true);
    const [v1, v2] = vigas(ctx.store);
    expect(v1).toBeDefined();
    expect(v2).toBeDefined();
    expect(v2!.a).toEqual(v1!.b);
    expect(v2!.a).toEqual({ x: 5, y: 1 });
    expect(v2!.b).toEqual({ x: 5, y: 5 });
    expect(v1!.levelId).toBe('lv_1');
    expect(v2!.levelId).toBe('lv_1');
  });
});

describe('Viga no 3D: comprimento digitado', () => {
  it('digitar 4 durante o traço fecha a viga no valor exato', () => {
    const ctx = ambiente();
    const t = tool('beam', ctx.env);
    const a = noTopo('col1', 1, 1, 3);
    t.move(a);
    t.click(a);
    t.move(sobreLaje(4.2, 1));
    expect(t.inputPrompt()).not.toBeNull();
    expect(t.type('4')).toBe(true);
    const [v] = vigas(ctx.store);
    expect(v!.a).toEqual({ x: 1, y: 1 });
    expect(v!.b.x).toBeCloseTo(5, 6);
    expect(v!.b.y).toBeCloseTo(1, 6);
    expect(v!.levelId).toBe('lv_1');
    expect(v!.zOffset).toBeCloseTo(0, 9);
  });
});

describe('Viga no 3D: desfazer', () => {
  it('cada inserção volta num passo de desfazer; o encadeamento não junta as duas', () => {
    const ctx = ambiente();
    const t = tool('beam', ctx.env);
    for (const [id, x, y] of [['col1', 1, 1], ['col2', 5, 1], ['col3', 5, 5]] as const) {
      const p = noTopo(id, x, y, 3);
      t.move(p);
      t.click(p);
    }
    expect(vigas(ctx.store)).toHaveLength(2);
    ctx.store.undo();
    const [restante] = vigas(ctx.store);
    expect(restante!.b).toEqual({ x: 5, y: 1 });
    ctx.store.undo();
    expect(vigas(ctx.store)).toHaveLength(0);
  });
});
