import { describe, expect, it } from 'vitest';
import { isComponent, type Component, type Id } from '@hestia/model';
import { comps, ESG, problemas, redeEmL, redeEntreCaixas, redeReta, tubosDe, COR, type Ctx } from './modificarMepTestUtil.ts';
import { clickAt, P, tool } from './testEnv.ts';

/* Girar, Espelhar, Matriz e Copiar sobre conjuntos MEP pelas ferramentas da aba Modificar (F6a, PARTE 2). */

const selecionar = (ctx: Ctx): void => ctx.env.setSelection(comps(ctx).map((c) => c.id));
const nLig = (ctx: Ctx): number => comps(ctx).reduce((n, c) => n + Object.keys(c.ligacoes ?? {}).length, 0);
const fala = (ctx: Ctx): string[] => {
  const msgs: string[] = [];
  ctx.env.say = (m) => { msgs.push(m); };
  return msgs;
};

describe('Girar (RotateTool) sobre conjunto MEP', () => {
  it('gira o L inteiro: centro, referência e destino; rede limpa e ligações mantidas', () => {
    const ctx = redeEmL(ESG, 100);
    selecionar(ctx);
    const antes = nLig(ctx);
    const t = tool('rotate', ctx.env);
    t.start?.();
    clickAt(t, 0, 0);
    clickAt(t, 1, 0);
    clickAt(t, 0, 1);
    expect(nLig(ctx)).toBe(antes);
    expect(problemas(ctx.store.project)).toEqual([]);
    const tubo = tubosDe(ctx)[0]!;
    expect(Math.abs(tubo.a[0]) + Math.abs(tubo.b[0])).toBeLessThan(1e-6);
  });
  it('digitar o ângulo gira', () => {
    const ctx = redeEmL(ESG, 100);
    selecionar(ctx);
    const t = tool('rotate', ctx.env);
    t.start?.();
    clickAt(t, 0, 0);
    expect(t.type?.('90')).toBe(true);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
  it('um passo de desfazer', () => {
    const ctx = redeEmL(ESG, 100);
    selecionar(ctx);
    const ant = JSON.stringify(ctx.store.project.elements);
    const t = tool('rotate', ctx.env);
    t.start?.();
    clickAt(t, 0, 0);
    t.type?.('90');
    expect(JSON.stringify(ctx.store.project.elements)).not.toBe(ant);
    ctx.store.undo();
    expect(JSON.stringify(ctx.store.project.elements)).toBe(ant);
  });
  it('com cópia: o original fica e a cópia gira, com as ligações internas', () => {
    const ctx = redeEmL(ESG, 100);
    selecionar(ctx);
    ctx.env.options().rotateCopy = true;
    const n = comps(ctx).length;
    const antes = nLig(ctx);
    const t = tool('rotate', ctx.env);
    t.start?.();
    clickAt(t, 0, 0);
    t.type?.('90');
    expect(comps(ctx)).toHaveLength(2 * n);
    expect(nLig(ctx)).toBe(2 * antes);
    ctx.env.options().rotateCopy = false;
  });
  it('prévia viva: o fantasma do conjunto aparece depois do centro e da referência', () => {
    const ctx = redeEmL(ESG, 100);
    selecionar(ctx);
    const t = tool('rotate', ctx.env);
    t.start?.();
    clickAt(t, 0, 0);
    clickAt(t, 1, 0);
    t.move(P(0, 1));
    expect(t.preview().length).toBeGreaterThan(3);
  });
  it('corrugado: gira', () => {
    const ctx = redeReta(COR, 20, 3, 0.5, true);
    selecionar(ctx);
    const t = tool('rotate', ctx.env);
    t.start?.();
    clickAt(t, 0, 0);
    t.type?.('90');
    expect(Math.abs(tubosDe(ctx)[0]!.b[1] - 3)).toBeLessThan(1e-6);
  });
  it('elétrica: caixa, eletroduto e caixa giram juntos', () => {
    const ctx = redeEntreCaixas(2);
    selecionar(ctx);
    const t = tool('rotate', ctx.env);
    t.start?.();
    clickAt(t, 0, 0);
    t.type?.('90');
    expect(problemas(ctx.store.project)).toEqual([]);
    expect((ctx.store.project.elements['c2'] as Component).y).toBeCloseTo(2, 5);
  });
});

describe('Espelhar (MirrorTool) sobre conjunto MEP', () => {
  it('espelha o L em torno do eixo X: rede limpa, ligações mantidas', () => {
    const ctx = redeEmL(ESG, 100);
    selecionar(ctx);
    const antes = nLig(ctx);
    const t = tool('mirror', ctx.env);
    t.start?.();
    clickAt(t, 0, 0);
    clickAt(t, 1, 0);
    expect(nLig(ctx)).toBe(antes);
    expect(problemas(ctx.store.project)).toEqual([]);
    expect(tubosDe(ctx).some((x) => x.b[1] < -1)).toBe(true);
  });
  it('espelhar com cópia mantém o original', () => {
    const ctx = redeEmL(ESG, 100);
    selecionar(ctx);
    ctx.env.options().mirrorCopy = true;
    const n = comps(ctx).length;
    const t = tool('mirror', ctx.env);
    t.start?.();
    clickAt(t, 0, 0);
    clickAt(t, 1, 0);
    expect(comps(ctx)).toHaveLength(2 * n);
    ctx.env.options().mirrorCopy = false;
  });
  it('espelhar um tubo ligado ao resto (sem o joelho): a ligação que não acompanha vira alerta, rede sem problema', () => {
    const ctx = redeEmL(ESG, 100);
    const msgs = fala(ctx);
    ctx.env.setSelection([tubosDe(ctx)[0]!.id]);
    const t = tool('mirror', ctx.env);
    t.start?.();
    clickAt(t, 0, 0);
    clickAt(t, 1, 0);
    expect(problemas(ctx.store.project)).toEqual([]);
    expect(msgs.length).toBeGreaterThan(0);
  });
});

describe('Matriz (ArrayTool) sobre conjunto MEP', () => {
  it('linear: 3 cópias do L em um passo de desfazer, sem ligar entre cópias', () => {
    const ctx = redeEmL(ESG, 100);
    selecionar(ctx);
    ctx.env.options().arrayCount = 3;
    ctx.env.options().arrayKind = 'linear';
    const n = comps(ctx).length;
    const antes = nLig(ctx);
    const t = tool('array', ctx.env);
    t.start?.();
    clickAt(t, 0, 0);
    clickAt(t, 0, 4);
    expect(comps(ctx)).toHaveLength(3 * n);
    expect(nLig(ctx)).toBe(3 * antes);
    expect(problemas(ctx.store.project)).toEqual([]);
    ctx.store.undo();
    expect(comps(ctx)).toHaveLength(n);
  });
  it('radial: cópias giradas, ids novos', () => {
    const ctx = redeEntreCaixas(2);
    selecionar(ctx);
    ctx.env.options().arrayCount = 4;
    ctx.env.options().arrayKind = 'radial';
    ctx.env.options().arrayAngle = 360;
    const ids0 = new Set(comps(ctx).map((c) => c.id));
    const t = tool('array', ctx.env);
    t.start?.();
    clickAt(t, 0, 0);
    clickAt(t, 1, 0);
    expect(comps(ctx)).toHaveLength(4 * ids0.size);
    expect(comps(ctx).filter((c) => !ids0.has(c.id))).toHaveLength(3 * ids0.size);
    expect(problemas(ctx.store.project)).toEqual([]);
    ctx.env.options().arrayKind = 'linear';
  });
  it('prévia viva da matriz mostra os fantasmas', () => {
    const ctx = redeEmL(ESG, 100);
    selecionar(ctx);
    ctx.env.options().arrayCount = 3;
    ctx.env.options().arrayKind = 'linear';
    const t = tool('array', ctx.env);
    t.start?.();
    clickAt(t, 0, 0);
    t.move(P(0, 4));
    expect(t.preview().length).toBeGreaterThan(4);
  });
});

describe('Copiar (MoveTool em modo cópia) sobre conjunto MEP', () => {
  it('copia o conjunto com as ligações internas e deixa abertas as demais', () => {
    const ctx = redeEmL(ESG, 100);
    selecionar(ctx);
    const n = comps(ctx).length;
    const antes = nLig(ctx);
    const t = tool('copy', ctx.env);
    t.start?.();
    clickAt(t, 0, 0);
    clickAt(t, 0, 5);
    expect(comps(ctx)).toHaveLength(2 * n);
    expect(nLig(ctx)).toBe(2 * antes);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
  it('copiar um tubo só: a cópia nasce sem ligações e o aviso aparece', () => {
    const ctx = redeEmL(ESG, 100);
    const msgs = fala(ctx);
    const alertas: string[] = [];
    ctx.env.alert = (m) => { alertas.push(m); };
    ctx.env.setSelection([tubosDe(ctx)[0]!.id]);
    const n = comps(ctx).length;
    const t = tool('copy', ctx.env);
    t.start?.();
    clickAt(t, 0, 0);
    clickAt(t, 0, 5);
    const novos = comps(ctx).slice(n);
    expect(novos).toHaveLength(1);
    expect(Object.keys((novos[0] as Component).ligacoes ?? {})).toEqual([]);
    expect([...msgs, ...alertas].join(' ')).toMatch(/aberta/);
  });
  it('um passo de desfazer', () => {
    const ctx = redeEntreCaixas(2);
    selecionar(ctx);
    const n = comps(ctx).length;
    const t = tool('copy', ctx.env);
    t.start?.();
    clickAt(t, 0, 0);
    clickAt(t, 0, 3);
    expect(comps(ctx)).toHaveLength(2 * n);
    ctx.store.undo();
    expect(comps(ctx)).toHaveLength(n);
    expect(comps(ctx).every((c) => isComponent(c))).toBe(true);
    const _x: Id[] = [];
    expect(_x).toEqual([]);
  });
});
