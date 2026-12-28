import { describe, expect, it } from 'vitest';
import { isColumn, isWall, makeColumn, makeWall } from '@hestia/model';
import { ancoraDoPonteiro } from './ancoragemGesto.ts';
import { makeEnv, P, tool } from './testEnv.ts';
import type { MoveToolAncorado } from './moverAncorado.ts';
import type { PointerInfo } from './types.ts';

/** Ponteiro da 3D: câmera a pino sobre o ponto. */
const em3d = (x: number, y: number): PointerInfo => P(x, y, { ray3d: { origem: [x, y, 10], direcao: [0, 0, -1] } } as Partial<PointerInfo>);

function cena() {
  const ctx = makeEnv();
  ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }) });
  ctx.store.exec({ type: 'addColumn', column: makeColumn({ id: 'p1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 8, y: 2 } }) });
  return ctx;
}

/** Mover por pontos: canto da peça (âncora) até `ate`. */
function mover(ctx: ReturnType<typeof cena>, id: string, canto: [number, number], ate: [number, number]) {
  ctx.env.setSelection([id]);
  const t = tool('move', ctx.env) as unknown as MoveToolAncorado & ReturnType<typeof tool>;
  const a = ancoraDoPonteiro(ctx.env, { x: canto[0], y: canto[1] }, false, false);
  expect(a).not.toBeNull();
  t.definirAncoraSob(a);
  t.move(em3d(...canto));
  t.click(em3d(...canto));
  t.definirAncoraSob(null);
  t.move(em3d(...ate));
  t.click(em3d(...ate));
  return a!;
}

describe('mover por ponto na 3D: parede e pilar', () => {
  it('pilar vai exatamente a distância entre o canto e o destino, num desfazer', () => {
    const ctx = cena();
    const a = mover(ctx, 'p1', [7.9, 1.8], [9, 4]);
    const p = ctx.store.project.elements.p1;
    if (!isColumn(p)) throw new Error('sem pilar');
    expect(p.at.x).toBeCloseTo(8 + 9 - a.x, 3);
    expect(p.at.y).toBeCloseTo(2 + 4 - a.y, 3);
    ctx.store.undo();
    expect(ctx.store.project.elements.p1).toMatchObject({ at: { x: 8, y: 2 } });
  });

  it('parede vai exatamente a distância entre o canto e o destino, num desfazer', () => {
    const ctx = cena();
    const a = mover(ctx, 'w1', [0, -0.07], [1, 3]);
    const w = ctx.store.project.elements.w1;
    if (!isWall(w)) throw new Error('sem parede');
    expect(w.a.x).toBeCloseTo(1 - a.x, 3);
    expect(w.a.y).toBeCloseTo(3 - a.y, 3);
    expect(w.b.x - w.a.x).toBeCloseTo(4, 3);
    ctx.store.undo();
    expect(ctx.store.project.elements.w1).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 4, y: 0 } });
  });
});
