import { describe, expect, it } from 'vitest';
import {
  columnElevationSpan,
  createEmptyProject,
  isColumn,
  makeLevel,
  makeSlab,
  makeWall,
  ProjectStore,
  type Column,
} from '@hestia/model';
import { makeEnv, tool } from './testEnv.ts';
import type { PointerInfo } from './types.ts';

/*
 * Onda 2 (0.2.9): a ferramenta Pilar insere direto na vista 3D pela base comum (plano de trabalho, cálculo único e serviço
 * de snap). Níveis do cenário: lv_0 = 0 m; lv_1 = 3,0 m. O pilar padrão 20×40 cm e a altura padrão 2,8 m.
 */

function ambiente() {
  const store = new ProjectStore(createEmptyProject());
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

/** Ponteiro 3D descendo sobre uma superfície na cota absoluta `z`. */
function sobreSuperficie(elementId: string, z: number, x: number, y: number): PointerInfo {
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

/** Ponteiro 3D no plano horizontal do nível ativo (sem superfície sob o raio). */
function noPlano(x: number, y: number, z = 0): PointerInfo {
  return { raw: { x, y }, shift: false, ctrl: false, alt: false, ray3d: { origem: [x, y, z + 12], direcao: [0, 0, -1] } };
}

const pilares = (store: ProjectStore): Column[] => Object.values(store.project.elements).filter(isColumn);

describe('Pilar no 3D: prévia = resultado e nível/cota', () => {
  it('piso do pavimento 2 com o térreo ativo: pilar nasce no lv_1, base 3,0 e topo no nível de cima (6,0), igual à prévia', () => {
    const ctx = ambiente();
    ctx.store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_2', name: 'Pav. 3', elevation: 6 }) });
    const t = tool('column', ctx.env);
    const p = sobreSuperficie('sl_p2', 3, 2, 2);
    t.move(p);
    const previa = t.preview3d?.() ?? [];
    expect(previa.length).toBeGreaterThan(0);
    const zs = previa.flatMap((s) => [s.a[2], s.b[2]]);
    // A prévia mostra o volume da base (3,0) ao topo (6,0) do nível de cima.
    expect(Math.min(...zs)).toBeCloseTo(3, 9);
    expect(Math.max(...zs)).toBeCloseTo(6, 9);
    t.click(p);
    const [c] = pilares(ctx.store);
    expect(c).toBeDefined();
    expect(c!.levelId).toBe('lv_1');
    expect(c!.at).toEqual({ x: 2, y: 2 });
    const span = columnElevationSpan(ctx.store.project, c!);
    expect(span.z0).toBeCloseTo(3, 9);
    expect(span.z1).toBeCloseTo(6, 9);
  });

  it('com o nível ativo (lv_0): base em 0 e topo no lv_1 (3,0)', () => {
    const ctx = ambiente();
    const t = tool('column', ctx.env);
    const p = noPlano(1.5, 1.5);
    t.move(p);
    const zs = (t.preview3d?.() ?? []).flatMap((s) => [s.a[2], s.b[2]]);
    expect(Math.min(...zs)).toBeCloseTo(0, 9);
    expect(Math.max(...zs)).toBeCloseTo(3, 9);
    t.click(p);
    const [c] = pilares(ctx.store);
    expect(c!.levelId).toBe('lv_0');
    expect(c!.topLevelId).toBe('lv_1');
    expect(c!.height).toBeCloseTo(3, 9);
    const span = columnElevationSpan(ctx.store.project, c!);
    expect(span.z0).toBeCloseTo(0, 9);
    expect(span.z1).toBeCloseTo(3, 9);
  });

  it('sem nível acima, o topo fica na altura da barra (2,8 m)', () => {
    const ctx = ambiente();
    const t = tool('column', ctx.env);
    const p = sobreSuperficie('sl_p2', 3, 4, 4);
    t.move(p);
    t.click(p);
    const [c] = pilares(ctx.store);
    expect(c!.levelId).toBe('lv_1');
    expect(c!.topLevelId).toBeNull();
    expect(c!.height).toBeCloseTo(2.8, 9);
    expect(columnElevationSpan(ctx.store.project, c!).z1).toBeCloseTo(5.8, 9);
  });
});

describe('Pilar no 3D: snaps de parede', () => {
  it('captura a extremidade e o meio de uma parede existente', () => {
    const store = new ProjectStore(createEmptyProject());
    store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 4 }, b: { x: 4, y: 4 } }) });
    const ctx = makeEnv(store);

    const naPonta = tool('column', ctx.env);
    naPonta.click(noPlano(0.02, 4.03));
    const meio = tool('column', ctx.env);
    meio.click(noPlano(2.02, 4.03));

    const [ponta, centro] = pilares(ctx.store);
    expect(ponta!.at.x).toBeCloseTo(0, 9);
    expect(ponta!.at.y).toBeCloseTo(4, 9);
    expect(centro!.at.x).toBeCloseTo(2, 9);
    expect(centro!.at.y).toBeCloseTo(4, 9);
  });
});

describe('Pilar no 3D: Espaço e desfazer', () => {
  it('Espaço gira 90°: a prévia e o pilar gravado trocam de lado (20×40 vira 40×20)', () => {
    const ctx = ambiente();
    const t = tool('column', ctx.env);
    const p = sobreSuperficie('sl_p2', 3, 2, 2);
    t.move(p);
    const antes = (t.preview3d?.() ?? []).flatMap((s) => [s.a[0], s.b[0]]);
    expect(Math.max(...antes) - Math.min(...antes)).toBeCloseTo(0.2, 9);
    t.space!();
    const depois = (t.preview3d?.() ?? []).flatMap((s) => [s.a[0], s.b[0]]);
    expect(Math.max(...depois) - Math.min(...depois)).toBeCloseTo(0.4, 9);
    t.click(p);
    const [c] = pilares(ctx.store);
    expect(c!.rotation).toBeCloseTo(Math.PI / 2, 9);
  });

  it('a inserção do pilar volta num só passo de desfazer', () => {
    const ctx = ambiente();
    const t = tool('column', ctx.env);
    t.click(sobreSuperficie('sl_p2', 3, 2, 2));
    expect(pilares(ctx.store)).toHaveLength(1);
    ctx.store.undo();
    expect(pilares(ctx.store)).toHaveLength(0);
  });
});
