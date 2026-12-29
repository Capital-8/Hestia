import { describe, expect, it } from 'vitest';
import { makeTrepadeira, makeWall } from '@hestia/model';
import { makeEnv, P, tool } from './testEnv.ts';

function clicar(y: number): string[] {
  const ctx = makeEnv();
  ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 } }) });
  ctx.store.exec({ type: 'addTrepadeira', trepadeira: makeTrepadeira({ id: 't1', levelId: 'lv_0', hostId: 'w1', especieId: 'clusia', face: 'a', de: 0, ate: 0.5 }) });
  const s = tool('select', ctx.env);
  s.down?.(P(1.5, y));
  s.up?.(P(1.5, y));
  return ctx.sel();
}

describe('trepadeira na planta', () => {
  it('o clique na faixa da face coberta seleciona a trepadeira, não a parede', () => {
    expect(clicar(0.14)).toEqual(['t1']);
  });
  it('o corpo da parede e a outra face continuam da parede', () => {
    expect(clicar(0)).toEqual(['w1']);
    expect(clicar(-0.08)).toEqual(['w1']);
  });
});
