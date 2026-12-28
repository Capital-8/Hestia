import { describe, expect, it } from 'vitest';
import { isOpening, type Opening } from '@hestia/model';
import { ancoraDoPonteiro } from './ancoragemGesto.ts';
import { makeEnv, P, tool, walls } from './testEnv.ts';
import type { Tool, ToolEnv } from './types.ts';

const door = (id: string, hostId: string, offset: number, flipHand = false, flipFacing = false): Opening => ({
  id,
  kind: 'door',
  typeId: 'ot_p80',
  hostId,
  offset,
  flipHand,
  flipFacing,
  sillOverride: null,
  mark: '',
});
const window_ = (id: string, hostId: string, offset: number): Opening => ({
  id,
  kind: 'window',
  typeId: 'ot_j120',
  hostId,
  offset,
  flipHand: false,
  flipFacing: false,
  sillOverride: null,
  mark: '',
});

/** Casa em L com uma porta e uma janela na parede de baixo. */
function cena() {
  const ctx = makeEnv();
  const t = tool('wall', ctx.env);
  for (const [x, y] of [[0, 0], [8, 0], [8, 6]] as const) { t.move(P(x, y)); t.click(P(x, y)); }
  t.cancel?.();
  const [baixo, lado] = walls(ctx.store);
  ctx.store.exec({ type: 'addOpening', opening: door('d1', baixo!.id, 1.5) });
  ctx.store.exec({ type: 'addOpening', opening: window_('j1', baixo!.id, 5) });
  return { ctx, baixo: baixo!, lado: lado! };
}
const aberturas = (ctx: ReturnType<typeof makeEnv>) => Object.values(ctx.store.project.elements).filter(isOpening);
const nova = (ctx: ReturnType<typeof makeEnv>) => aberturas(ctx).find((o) => o.id !== 'd1' && o.id !== 'j1');

function copiar(t: Tool, env: ToolEnv, de: [number, number], para: [number, number]) {
  for (const [x, y] of [de, para]) {
    const p = P(x, y);
    (t as unknown as { definirAncoraSob(a: unknown): void }).definirAncoraSob(ancoraDoPonteiro(env, p.raw, x === para[0] && y === para[1], true));
    t.move(p);
    if (x === para[0] && y === para[1]) expect(t.preview().some((i) => i.kind === 'line')).toBe(true);
    t.click(p);
  }
}

describe('copiar porta e janela', () => {
  for (const [id, x] of [['d1', 1.5], ['j1', 5]] as const) {
    it(`${id}: cópia na mesma parede, um desfazer`, () => {
      const { ctx, baixo } = cena();
      ctx.env.setSelection([id]);
      copiar(tool('copy', ctx.env), ctx.env, [x, 0], [x + 1.6, 0]);
      expect(nova(ctx)).toMatchObject({ hostId: baixo.id });
      expect(nova(ctx)!.offset).toBeCloseTo(x + 1.6, 2);
      ctx.store.undo();
      expect(aberturas(ctx)).toHaveLength(2);
    });

    it(`${id}: cópia em outra parede`, () => {
      const { ctx, lado } = cena();
      ctx.env.setSelection([id]);
      copiar(tool('copy', ctx.env), ctx.env, [x, 0], [8, 3]);
      expect(nova(ctx)).toMatchObject({ hostId: lado.id });
      expect(nova(ctx)!.offset).toBeCloseTo(3, 1);
    });
  }

  it('não cria cópia sobreposta', () => {
    const { ctx } = cena();
    ctx.env.setSelection(['d1']);
    const t = tool('copy', ctx.env);
    for (const [x, y] of [[1.5, 0], [1.8, 0]] as const) { t.move(P(x, y)); t.click(P(x, y)); }
    expect(aberturas(ctx)).toHaveLength(2);
  });
});
