import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  isStair,
  makeLevel,
  makeSlab,
  ProjectStore,
  stairBaseZ,
  stairTopZ,
  type Stair,
  type StairRun,
} from '@hestia/model';
import { makeEnv, tool } from './testEnv.ts';
import type { PointerInfo } from './types.ts';

/*
 * Onda 2 (0.2.9): escada (stair e stairrun) desenhada na vista 3D, lance a lance. A prévia usa os MESMOS componentes e as
 * mesmas cotas do clique; encadear um segundo lance põe o patamar de giro e a cadeia inteira volta num só Ctrl+Z.
 * Cenário: lv_1 = 3,0 m (laje `sl_p2` no piso), lv_2 = 5,8 m; tipo padrão monólitico (espelho máx. 0,18 m, piso mín. 0,28).
 */

function ambiente(comTerceiro = true) {
  const store = new ProjectStore(createEmptyProject());
  if (comTerceiro) store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_2', name: 'Pav. 3', elevation: 5.8 }) });
  store.exec({
    type: 'addSlab',
    slab: makeSlab({
      id: 'sl_p2', typeId: 'ls_mac12', levelId: 'lv_1',
      boundary: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }], heightOffset: 0,
    }),
  });
  const ctx = makeEnv(store, { levelId: 'lv_0' });
  ctx.env.options().plano3d = { modo: 'face' };
  ctx.env.options().stair = { topLevelId: comTerceiro ? 'lv_2' : undefined, height: 2.8 };
  ctx.env.options().stairRun = { shape: 'straight', width: 1.2, turn: 'left' };
  return ctx;
}

/** Ponteiro 3D sobre a laje do pavimento 2 (z absoluto 3,0). */
function sobreLaje(x: number, y: number): PointerInfo {
  return {
    raw: { x, y }, shift: false, ctrl: false, alt: false,
    ray3d: { origem: [x, y, 12], direcao: [0, 0, -1] },
    superficies3d: [{ elementId: 'sl_p2', ponto: [x, y, 3], distancia: 9 }],
    hit3d: 'sl_p2', hitZ: 3,
  };
}

const escadas = (s: ProjectStore): Stair[] => Object.values(s.project.elements).filter(isStair);
const runs = (s: Stair): StairRun[] => s.components.filter((c): c is StairRun => c.kind === 'run');
const zsDaPrevia = (t: ReturnType<typeof tool>): Set<number> =>
  new Set((t.preview3d?.() ?? []).flatMap((s) => [s.a[2], s.b[2]]).map((z) => Number(z.toFixed(6))));

describe('Escada no 3D: prévia = resultado com os degraus', () => {
  it('lance de 4,20 m no pavimento 2: base em 3,0, topo em 5,8, 16 espelhos de 17,5 cm e piso 28 cm', () => {
    const ctx = ambiente();
    const t = tool('stairrun', ctx.env);
    t.move(sobreLaje(1, 1));
    t.click(sobreLaje(1, 1));
    t.move(sobreLaje(5.2, 1));
    const previa = zsDaPrevia(t);
    // A prévia mostra a base, o primeiro piso, o último piso e o topo: o mesmo que o clique grava.
    expect(previa.has(3)).toBe(true);
    expect(previa.has(3.175)).toBe(true);
    expect(previa.has(5.625)).toBe(true);
    expect(previa.has(5.8)).toBe(true);
    t.click(sobreLaje(5.2, 1));
    const [s] = escadas(ctx.store);
    expect(s).toBeDefined();
    expect(s!.levelId).toBe('lv_1');
    expect(s!.baseOffset).toBe(0);
    expect(s!.topLevelId).toBe('lv_2');
    expect(stairBaseZ(ctx.store.project, s!)).toBeCloseTo(3, 9);
    expect(stairTopZ(ctx.store.project, s!)).toBeCloseTo(5.8, 9);
    const [run] = runs(s!);
    expect(run).toBeDefined();
    expect(run!.risers).toHaveLength(16);
    // Comprimento do lance 4,20 m / 15 pisos = 0,28 m por piso.
    expect(run!.boundaryLeft[0]!.b.x - run!.boundaryLeft[0]!.a.x).toBeCloseTo(4.2, 9);
    expect(ctx.env.levelId()).toBe('lv_0');
  });

  it('sem nível acima: o topo é a altura da barra (2,80 m) e a escada fica no nível clicado', () => {
    const ctx = ambiente(false);
    const t = tool('stair', ctx.env);
    t.move(sobreLaje(1, 1));
    t.click(sobreLaje(1, 1));
    t.move(sobreLaje(5.2, 1));
    t.click(sobreLaje(5.2, 1));
    const [s] = escadas(ctx.store);
    expect(s!.levelId).toBe('lv_1');
    expect(s!.topLevelId).toBeNull();
    expect(stairBaseZ(ctx.store.project, s!)).toBeCloseTo(3, 9);
    expect(stairTopZ(ctx.store.project, s!)).toBeCloseTo(5.8, 9);
  });

  it('comprimento digitado fecha o lance no valor exato', () => {
    const ctx = ambiente();
    const t = tool('stairrun', ctx.env);
    t.move(sobreLaje(1, 1));
    t.click(sobreLaje(1, 1));
    t.move(sobreLaje(2, 1));
    expect(t.inputPrompt()).not.toBeNull();
    expect(t.type('4.2')).toBe(true);
    const [s] = escadas(ctx.store);
    const [run] = runs(s!);
    expect(run!.boundaryLeft[0]!.b.x).toBeCloseTo(5.2, 9);
    expect(run!.risers).toHaveLength(16);
  });
});

describe('Escada no 3D: encadear lances e desfazer', () => {
  it('o segundo lance cria o patamar de giro e um só Ctrl+Z apaga a cadeia inteira', () => {
    const ctx = ambiente();
    const t = tool('stairrun', ctx.env);
    t.move(sobreLaje(1, 1));
    t.click(sobreLaje(1, 1));
    t.move(sobreLaje(3.1, 1));
    t.click(sobreLaje(3.1, 1));
    t.move(sobreLaje(3.1, 3.1));
    t.click(sobreLaje(3.1, 3.1));
    const [s] = escadas(ctx.store);
    expect(s!.components.map((c) => c.kind)).toEqual(['run', 'landing', 'run']);
    const total = runs(s!).reduce((n, r) => n + r.risers.length, 0);
    expect(total).toBe(16);
    expect(s!.topLevelId).toBe('lv_2');
    expect(stairTopZ(ctx.store.project, s!)).toBeCloseTo(5.8, 9);
    ctx.store.undo();
    expect(escadas(ctx.store)).toHaveLength(0);
  });

  it('Esc durante o lance não cria escada', () => {
    const ctx = ambiente();
    const t = tool('stairrun', ctx.env);
    t.move(sobreLaje(1, 1));
    t.click(sobreLaje(1, 1));
    t.move(sobreLaje(3, 1));
    t.cancel();
    expect(escadas(ctx.store)).toHaveLength(0);
  });
});
