import { describe, expect, it } from 'vitest';
import { makePlanView, makeSlab } from '@hestia/model';
import { makeEnv, P, tool } from './testEnv.ts';
import type { SelectTool } from './selectTool.ts';

function projetoLaje() {
  const ctx = makeEnv();
  ctx.store.exec({
    type: 'addSlab',
    slab: makeSlab({ id: 's1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }] }),
  });
  return ctx;
}

describe('seleção de laje na planta de Estrutura', () => {
  it('na planta de disciplina Estrutura o clique no interior seleciona a laje', () => {
    const store = projetoLaje().store;
    store.exec({ type: 'addPlanView', plan: makePlanView({ id: 'pv_est', levelId: 'lv_0', name: 'Térreo - Estrutura', discipline: 'estrutura' }) });
    const ctx = makeEnv(store, { levelId: 'lv_0', planViewId: 'pv_est' });
    ctx.env.setSelection([]);
    const s = tool('select', ctx.env) as SelectTool;
    s.down(P(2, 1.5));
    s.up(P(2, 1.5));
    expect(ctx.sel()).toEqual(['s1']);
  });

  it('fora da planta de Estrutura o interior continua sem selecionar (só borda e janela)', () => {
    const store = projetoLaje().store;
    store.exec({ type: 'addPlanView', plan: makePlanView({ id: 'pv_arq', levelId: 'lv_0', name: 'Térreo - Arquitetura', discipline: 'arquitetura' }) });
    const ctx = makeEnv(store, { levelId: 'lv_0', planViewId: 'pv_arq' });
    ctx.env.setSelection([]);
    const s = tool('select', ctx.env) as SelectTool;
    s.down(P(2, 1.5));
    s.up(P(2, 1.5));
    expect(ctx.sel()).toEqual([]);
    s.down(P(2, 0));
    s.up(P(2, 0));
    expect(ctx.sel()).toEqual(['s1']);
  });
});
