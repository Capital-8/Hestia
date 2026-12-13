import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  DEFAULT_JOIN,
  isWall,
  makeLevel,
  makeSlab,
  makeWall,
  ProjectStore,
  wallBaseElevation,
  wallTopElevation,
  type Wall,
} from '@hestia/model';
import { makeEnv, tool } from './testEnv.ts';
import type { PointerInfo } from './types.ts';

/*
 * Onda 2 (0.2.9): a ferramenta Parede desenha direto na vista 3D pela base comum (plano de trabalho, serviço de snap e
 * cálculo único). Pavimentos do cenário: lv_1 = 3,0 m; a laje `sl_p2` é o piso do pavimento 2.
 */

function ambiente() {
  const store = new ProjectStore(createEmptyProject());
  store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pav. 2', elevation: 3 }) });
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

/** Ponteiro 3D descendo sobre uma laje/piso na cota absoluta `z`. */
function sobrePiso(elementId: string, z: number, x: number, y: number): PointerInfo {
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

/** Ponteiro 3D descendo sobre o piso do pavimento 2 (z absoluto 3,0). */
function sobreLaje(x: number, y: number): PointerInfo {
  return sobrePiso('sl_p2', 3, x, y);
}

/** Ponteiro 3D no plano horizontal do nível ativo (sem superfície sob o raio). */
function noPlano(x: number, y: number, extra: Partial<PointerInfo> = {}): PointerInfo {
  return { raw: { x, y }, shift: false, ctrl: false, alt: false, ray3d: { origem: [x, y, 12], direcao: [0, 0, -1] }, ...extra };
}

const paredes = (store: ProjectStore): Wall[] => Object.values(store.project.elements).filter(isWall);
const pontoDaPrevia = (t: ReturnType<typeof tool>, x: number, y: number, z: number): readonly number[] | null =>
  (t.preview3d?.() ?? []).find((s) => s.point && Math.abs(s.point[0] - x) < 1e-6 && Math.abs(s.point[1] - y) < 1e-6 && Math.abs(s.point[2] - z) < 1e-6)?.point ?? null;

describe('Parede no 3D: prévia = resultado e nível do piso clicado', () => {
  it('piso do pavimento 2 com o térreo ativo: parede nasce no lv_1, z 0, com a altura da barra e o mesmo volume da prévia', () => {
    const ctx = ambiente();
    const t = tool('wall', ctx.env);
    const a = sobreLaje(1, 1);
    t.move(a);
    t.click(a);
    const b = sobreLaje(5, 1);
    t.move(b);
    const previa = t.preview3d?.() ?? [];
    expect(previa.length).toBeGreaterThan(0);
    // A prévia mostra o volume no piso (3,0) e no topo (5,8) do pavimento 2.
    const zs = previa.flatMap((s) => [s.a[2], s.b[2]]);
    expect(zs.some((z) => Math.abs(z - 3) < 1e-6)).toBe(true);
    expect(zs.some((z) => Math.abs(z - 5.8) < 1e-6)).toBe(true);
    expect(pontoDaPrevia(t, 5, 1, 3)).not.toBeNull();
    t.click(b);
    const [w] = paredes(ctx.store);
    expect(w).toBeDefined();
    expect(w!.levelId).toBe('lv_1');
    expect(ctx.env.levelId()).toBe('lv_0');
    expect(w!.a).toEqual({ x: 1, y: 1 });
    expect(w!.b).toEqual({ x: 5, y: 1 });
    expect(w!.height).toBe(2.8);
    expect(wallBaseElevation(ctx.store.project, w!)).toBeCloseTo(3, 9);
    expect(wallTopElevation(ctx.store.project, w!)).toBeCloseTo(5.8, 9);
  });

  it('pavimento 3 (5,8 m) também grava no nível do piso clicado, com z relativo 0', () => {
    const ctx = ambiente();
    ctx.store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_2', name: 'Pav. 3', elevation: 5.8 }) });
    ctx.store.exec({
      type: 'addSlab',
      slab: makeSlab({
        id: 'sl_p3',
        typeId: 'ls_mac12',
        levelId: 'lv_2',
        boundary: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }],
        heightOffset: 0,
      }),
    });
    const t = tool('wall', ctx.env);
    const a = sobrePiso('sl_p3', 5.8, 1, 3);
    t.move(a);
    t.click(a);
    const b = sobrePiso('sl_p3', 5.8, 4, 3);
    t.move(b);
    t.click(b);
    const [w] = paredes(ctx.store);
    expect(w!.levelId).toBe('lv_2');
    expect(wallBaseElevation(ctx.store.project, w!)).toBeCloseTo(5.8, 9);
    expect(wallTopElevation(ctx.store.project, w!)).toBeCloseTo(8.6, 9);
  });

  it('altura e deslocamento da barra valem no 3D', () => {
    const ctx = ambiente();
    ctx.env.options().wallHeight = 3.2;
    ctx.env.options().wallBaseOffset = 0.15;
    const t = tool('wall', ctx.env);
    const a = sobreLaje(0, 2);
    t.move(a);
    t.click(a);
    const b = sobreLaje(4, 2);
    t.move(b);
    t.click(b);
    const [w] = paredes(ctx.store);
    expect(w!.height).toBe(3.2);
    expect(wallBaseElevation(ctx.store.project, w!)).toBeCloseTo(3.15, 9);
    expect(wallTopElevation(ctx.store.project, w!)).toBeCloseTo(6.35, 9);
  });
});

describe('Parede no 3D: cadeia e junção de canto', () => {
  it('clique-clique encadeado: a segunda parede começa exatamente no fim da primeira e usa a mesma junção da planta', () => {
    const ctx = ambiente();
    const t = tool('wall', ctx.env);
    for (const [x, y] of [[1, 1], [5, 1]] as const) {
      const p = sobreLaje(x, y);
      t.move(p);
      t.click(p);
    }
    const c = sobreLaje(5, 5);
    t.move(c);
    // A prévia do segundo trecho termina no ponto que o clique grava.
    expect(pontoDaPrevia(t, 5, 5, 3)).not.toBeNull();
    t.click(c);
    const [w1, w2] = paredes(ctx.store);
    expect(w1).toBeDefined();
    expect(w2).toBeDefined();
    expect(w2!.a).toEqual(w1!.b);
    expect(w2!.a).toEqual({ x: 5, y: 1 });
    expect(w1!.joinEnd).toEqual(DEFAULT_JOIN);
    expect(w2!.joinStart).toEqual(DEFAULT_JOIN);
    expect(w1!.levelId).toBe('lv_1');
    expect(w2!.levelId).toBe('lv_1');
  });

  it('duplo clique no mesmo ponto encerra a cadeia sem criar um trecho novo', () => {
    const ctx = ambiente();
    const t = tool('wall', ctx.env);
    for (const [x, y] of [[1, 1], [4, 1]] as const) {
      const p = sobreLaje(x, y);
      t.move(p);
      t.click(p);
    }
    const fim = sobreLaje(4, 1);
    t.move(fim);
    t.click(fim); // segundo clique do par: encerra
    expect(paredes(ctx.store)).toHaveLength(1);
    expect(t.emAndamento?.()).toBe(false);
  });
});

describe('Parede no 3D: snaps e comprimento digitado', () => {
  it('extremidade/meio de parede existente atraem o ponto; Shift trava o último eixo', () => {
    const ctx = makeEnv(new ProjectStore(createEmptyProject()));
    ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'w_base', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 4 }, b: { x: 4, y: 4 } }) });
    const t = tool('wall', ctx.env);
    const a = noPlano(2, 0);
    t.move(a);
    t.click(a);
    // Meio da parede existente em (2,4): a prévia e o clique usam o ponto capturado.
    const meio = noPlano(2, 4.02);
    t.move(meio);
    expect(pontoDaPrevia(t, 2, 4, 0)).not.toBeNull();
    t.click(meio);
    const [, nova] = paredes(ctx.store);
    expect(nova!.b).toEqual({ x: 2, y: 4 });

    // Shift: o primeiro movimento infere o eixo X; o segundo, fora do eixo, continua nele.
    const t2 = tool('wall', ctx.env);
    const c = noPlano(0, 8);
    t2.move(c);
    t2.click(c);
    t2.move(noPlano(4, 8.02));
    const travado = noPlano(4, 8.8, { shift: true });
    t2.move(travado);
    expect(pontoDaPrevia(t2, 4, 8, 0)).not.toBeNull();
    t2.click(travado);
    const [, , comShift] = paredes(ctx.store);
    expect(comShift!.b).toEqual({ x: 4, y: 8 });
  });

  it('digitar o comprimento durante o traço fecha a parede no valor digitado', () => {
    const ctx = ambiente();
    const t = tool('wall', ctx.env);
    const a = sobreLaje(1, 1);
    t.move(a);
    t.click(a);
    t.move(sobreLaje(2, 1));
    expect(t.inputPrompt()).not.toBeNull();
    expect(t.type('3')).toBe(true);
    const [w] = paredes(ctx.store);
    expect(w!.a).toEqual({ x: 1, y: 1 });
    expect(w!.b).toEqual({ x: 4, y: 1 });
    expect(w!.levelId).toBe('lv_1');
  });
});

describe('Parede no 3D: desfazer', () => {
  it('a cadeia inteira volta num só passo de desfazer', () => {
    const ctx = ambiente();
    const t = tool('wall', ctx.env);
    for (const [x, y] of [[1, 1], [5, 1], [5, 5]] as const) {
      const p = sobreLaje(x, y);
      t.move(p);
      t.click(p);
    }
    expect(paredes(ctx.store)).toHaveLength(2);
    ctx.store.undo();
    expect(paredes(ctx.store)).toHaveLength(0);
  });
});
