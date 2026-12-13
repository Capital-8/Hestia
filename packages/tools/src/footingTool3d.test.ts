import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  findFootingType,
  footingElevationSpan,
  isFooting,
  makeColumn,
  ProjectStore,
  type Footing,
} from '@hestia/model';
import { makeEnv, tool } from './testEnv.ts';
import type { PointerInfo } from './types.ts';

/*
 * Onda 2 (0.2.9): a ferramenta Sapata insere direto na vista 3D pela base comum (plano de trabalho, cálculo único e serviço
 * de snap). A sapata padrão 100×100×40 cm tem o topo no nível de fundação do plano (lv_0 = 0).
 */

function ambiente() {
  const store = new ProjectStore(createEmptyProject());
  store.exec({
    type: 'addColumn',
    column: makeColumn({ id: 'col1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 2 }, topLevelId: 'lv_1', height: 3 }),
  });
  const ctx = makeEnv(store, { levelId: 'lv_0' });
  ctx.env.options().plano3d = { modo: 'nivel' };
  return ctx;
}

/** Ponteiro 3D no plano do nível ativo (sem superfície sob o raio). */
function noPlano(x: number, y: number, z = 0): PointerInfo {
  return { raw: { x, y }, shift: false, ctrl: false, alt: false, ray3d: { origem: [x, y, z + 12], direcao: [0, 0, -1] } };
}

const sapatas = (store: ProjectStore): Footing[] => Object.values(store.project.elements).filter(isFooting);

describe('Sapata no 3D: prévia = resultado e nível de fundação', () => {
  it('clique livre: prévia e sapata no lv_0, topo em 0 e base em −0,4', () => {
    const ctx = ambiente();
    const t = tool('footing', ctx.env);
    const p = noPlano(4, 3);
    t.move(p);
    const previa = t.preview3d?.() ?? [];
    expect(previa.length).toBeGreaterThan(0);
    const xs = previa.flatMap((s) => [s.a[0], s.b[0]]);
    const ys = previa.flatMap((s) => [s.a[1], s.b[1]]);
    const zs = previa.flatMap((s) => [s.a[2], s.b[2]]);
    expect(Math.min(...xs)).toBeCloseTo(3.5, 9);
    expect(Math.max(...xs)).toBeCloseTo(4.5, 9);
    expect(Math.min(...ys)).toBeCloseTo(2.5, 9);
    expect(Math.max(...ys)).toBeCloseTo(3.5, 9);
    expect(Math.min(...zs)).toBeCloseTo(-0.4, 9);
    expect(Math.max(...zs)).toBeCloseTo(0, 9);
    t.click(p);
    const [f] = sapatas(ctx.store);
    expect(f).toBeDefined();
    expect(f!.levelId).toBe('lv_0');
    expect(f!.at).toEqual({ x: 4, y: 3 });
    expect(f!.columnId).toBeNull();
    expect(f!.heightOffset).toBe(0);
    const span = footingElevationSpan(ctx.store.project, f!, findFootingType(ctx.store.project, f!.typeId));
    expect(span.z0).toBeCloseTo(-0.4, 9);
    expect(span.z1).toBeCloseTo(0, 9);
  });

  it('sob pilar existente: o centro do pilar é capturado e a sapata nasce ligada a ele', () => {
    const ctx = ambiente();
    const t = tool('footing', ctx.env);
    const p = noPlano(2.11, 2.09);
    t.move(p);
    const centro = (t.preview3d?.() ?? []).find((s) => s.point);
    expect(centro?.point).toEqual([2, 2, 0]);
    t.click(p);
    const [f] = sapatas(ctx.store);
    expect(f!.at).toEqual({ x: 2, y: 2 });
    expect(f!.columnId).toBe('col1');
    expect(f!.levelId).toBe('lv_0');
  });
});

describe('Sapata no 3D: modo "nos pilares"', () => {
  it('sem pilar sob o cursor: sem prévia e o clique não grava', () => {
    const ctx = ambiente();
    ctx.env.options().footingMode = 'atColumns';
    const t = tool('footing', ctx.env);
    const p = noPlano(6, 6);
    t.move(p);
    expect(t.preview3d?.() ?? []).toEqual([]);
    t.click(p);
    expect(sapatas(ctx.store)).toHaveLength(0);
  });

  it('pilar que já tem sapata é recusado, como na planta', () => {
    const ctx = ambiente();
    ctx.env.options().footingMode = 'atColumns';
    const t = tool('footing', ctx.env);
    t.click(noPlano(2, 2));
    expect(sapatas(ctx.store)).toHaveLength(1);
    const t2 = tool('footing', ctx.env);
    t2.click(noPlano(2, 2));
    expect(sapatas(ctx.store)).toHaveLength(1);
  });
});

describe('Sapata no 3D: desfazer', () => {
  it('a inserção da sapata volta num só passo de desfazer', () => {
    const ctx = ambiente();
    const t = tool('footing', ctx.env);
    t.click(noPlano(4, 3));
    expect(sapatas(ctx.store)).toHaveLength(1);
    ctx.store.undo();
    expect(sapatas(ctx.store)).toHaveLength(0);
  });
});
