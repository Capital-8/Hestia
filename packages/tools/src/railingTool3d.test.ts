import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  isGuardaCorpo,
  isSlab,
  makeSlab,
  ProjectStore,
  type GuardaCorpo,
} from '@hestia/model';
import { makeEnv, tool } from './testEnv.ts';
import type { PointerInfo } from './types.ts';

/*
 * Onda 2 (0.2.9): guarda-corpo na vista 3D. Traço clique-clique sobre a laje, ou um clique só para hospedar numa escada,
 * numa rampa ou na borda da laje. A altura é a do tipo (1,10 m no tipo padrão) e a prévia mostra a altura real.
 * Cenário: lv_1 = 3,0 m com a laje `sl_p2` (0..12 x 0..8) no piso.
 */

function ambiente() {
  const store = new ProjectStore(createEmptyProject());
  store.exec({
    type: 'addSlab',
    slab: makeSlab({
      id: 'sl_p2', typeId: 'ls_mac12', levelId: 'lv_1',
      boundary: [{ x: 0, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 8 }, { x: 0, y: 8 }], heightOffset: 0,
    }),
  });
  const ctx = makeEnv(store, { levelId: 'lv_0' });
  ctx.env.options().plano3d = { modo: 'face' };
  ctx.env.options().railingTypeId = 'gct_balaustres';
  ctx.env.options().stairRun = { shape: 'straight', width: 1.2, turn: 'left' };
  ctx.env.options().ramp = { shape: 'straight', turn: 'left', mode: 'length', height: 0.6 };
  return ctx;
}

/** Ponteiro 3D sobre uma superfície na cota absoluta `z`. */
function sobre(elementId: string, z: number, x: number, y: number): PointerInfo {
  return {
    raw: { x, y }, shift: false, ctrl: false, alt: false,
    ray3d: { origem: [x, y, z + 12], direcao: [0, 0, -1] },
    superficies3d: [{ elementId, ponto: [x, y, z], distancia: 12 }],
    hit3d: elementId, hitZ: z,
  };
}

const sobreLaje = (x: number, y: number): PointerInfo => sobre('sl_p2', 3, x, y);
const guardaCorpos = (s: ProjectStore): GuardaCorpo[] => Object.values(s.project.elements).filter(isGuardaCorpo);
const zsDaPrevia = (t: ReturnType<typeof tool>): number[] => (t.preview3d?.() ?? []).flatMap((s) => [s.a[2], s.b[2]]);

describe('Guarda-corpo no 3D: traço sobre a laje', () => {
  it('dois pontos sobre a laje criam o caminho manual no nível dela, com a altura do tipo na prévia', () => {
    const ctx = ambiente();
    const t = tool('railing', ctx.env);
    t.move(sobreLaje(1, 1));
    t.click(sobreLaje(1, 1));
    t.move(sobreLaje(1, 5));
    const zs = zsDaPrevia(t);
    expect(Math.min(...zs)).toBeCloseTo(3, 9);
    // Tipo padrão: 1,10 m do piso ao topo do corrimão.
    expect(Math.max(...zs)).toBeCloseTo(4.1, 9);
    t.click(sobreLaje(1, 5));
    t.confirm();
    const [g] = guardaCorpos(ctx.store);
    expect(g).toBeDefined();
    expect(g!.levelId).toBe('lv_1');
    expect(g!.cotaBase).toBeCloseTo(0, 9);
    expect(g!.hospedeiro.tipo).toBe('manual');
    if (g!.hospedeiro.tipo === 'manual') {
      expect(g!.hospedeiro.caminho.map((p) => `${p.x},${p.y},${p.dz}`)).toEqual(['1,1,0', '1,5,0']);
    }
    expect(g!.altura).toBeNull();
  });

  it('Esc cancela o caminho sem gravar', () => {
    const ctx = ambiente();
    const t = tool('railing', ctx.env);
    t.move(sobreLaje(1, 1));
    t.click(sobreLaje(1, 1));
    t.move(sobreLaje(1, 5));
    t.cancel();
    expect(guardaCorpos(ctx.store)).toHaveLength(0);
  });

  it('o caminho volta num só Ctrl+Z', () => {
    const ctx = ambiente();
    const t = tool('railing', ctx.env);
    t.move(sobreLaje(1, 1));
    t.click(sobreLaje(1, 1));
    t.move(sobreLaje(1, 5));
    t.click(sobreLaje(1, 5));
    t.confirm();
    expect(guardaCorpos(ctx.store)).toHaveLength(1);
    ctx.store.undo();
    expect(guardaCorpos(ctx.store)).toHaveLength(0);
  });
});

describe('Guarda-corpo no 3D: hospedagem automática', () => {
  it('um clique na escada hospeda o guarda-corpo nela', () => {
    const ctx = ambiente();
    const stairTool = tool('stairrun', ctx.env);
    stairTool.move(sobreLaje(1, 1));
    stairTool.click(sobreLaje(1, 1));
    stairTool.move(sobreLaje(5.2, 1));
    stairTool.click(sobreLaje(5.2, 1));
    const stair = Object.values(ctx.store.project.elements).find((e) => e.kind === 'stair')!;
    const t = tool('railing', ctx.env);
    const p = sobre(stair.id, 3.2, 3, 1);
    t.move(p);
    t.click(p);
    const [g] = guardaCorpos(ctx.store);
    expect(g).toBeDefined();
    expect(g!.hospedeiro.tipo).toBe('escada');
    if (g!.hospedeiro.tipo === 'escada') expect(g!.hospedeiro.escadaId).toBe(stair.id);
    // A segunda tentativa na mesma escada avisa e não duplica.
    t.move(p);
    t.click(p);
    expect(guardaCorpos(ctx.store)).toHaveLength(1);
  });

  it('um clique na rampa hospeda o guarda-corpo nela', () => {
    const ctx = ambiente();
    const rampTool = tool('ramp', ctx.env);
    rampTool.move(sobreLaje(1, 1));
    rampTool.click(sobreLaje(1, 1));
    rampTool.move(sobreLaje(9, 1));
    rampTool.click(sobreLaje(9, 1));
    const ramp = Object.values(ctx.store.project.elements).find((e) => e.kind === 'ramp')!;
    const t = tool('railing', ctx.env);
    const p = sobre(ramp.id, 3.1, 4, 1);
    t.move(p);
    t.click(p);
    const [g] = guardaCorpos(ctx.store);
    expect(g).toBeDefined();
    expect(g!.hospedeiro.tipo).toBe('rampa');
    if (g!.hospedeiro.tipo === 'rampa') expect(g!.hospedeiro.rampaId).toBe(ramp.id);
  });

  it('um clique na borda da laje cria o caminho pela aresta mais próxima', () => {
    const ctx = ambiente();
    const t = tool('railing', ctx.env);
    t.move(sobreLaje(0.05, 4));
    t.click(sobreLaje(0.05, 4));
    const [g] = guardaCorpos(ctx.store);
    expect(g).toBeDefined();
    expect(g!.hospedeiro.tipo).toBe('manual');
    if (g!.hospedeiro.tipo === 'manual') {
      expect(g!.hospedeiro.uso).toBe('borda-laje');
      expect(g!.hospedeiro.referenciaId).toBe('sl_p2');
      expect(g!.hospedeiro.caminho).toHaveLength(2);
      expect(g!.hospedeiro.caminho[0]!.x).toBeCloseTo(0, 9);
      expect(g!.hospedeiro.caminho[1]!.x).toBeCloseTo(0, 9);
    }
  });

  it('a laje continua sendo laje (o guarda-corpo não vira elemento da laje)', () => {
    const ctx = ambiente();
    expect(Object.values(ctx.store.project.elements).filter(isSlab)).toHaveLength(1);
  });
});
