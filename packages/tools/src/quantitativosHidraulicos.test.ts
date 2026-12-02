import { afterEach, describe, expect, it } from 'vitest';
import { definirComprimentoBarra, quantitativosHidraulicosDoProjeto } from '@hestia/engine';
import { clickAt } from './testEnv.ts';
import { COR, ELE, ESG, preparar, redeEmL, redeReta, SOL } from './modificarMepTestUtil.ts';

/* Ficha F6c, item 3: quantitativo de tubos hidráulicos por barra (engine). */

afterEach(() => { for (const f of [ESG, SOL, ELE]) definirComprimentoBarra(f, undefined); });

describe('quantitativosHidraulicosDoProjeto', () => {
  it('projeto sem tubo: tudo vazio', () => {
    const { ctx } = preparar(ESG, 100);
    const q = quantitativosHidraulicosDoProjeto(ctx.store.project);
    expect(q.tubos).toEqual([]);
    expect(q.conexoes).toEqual([]);
    expect(q.totalBarras).toBe(0);
  });

  it('10 m de esgoto DN 100: 2 barras reais de 6 m, sobra = barras x 6 m menos os cortes, 1 luva de emenda', () => {
    const q = quantitativosHidraulicosDoProjeto(redeReta(ESG, 100, 10).store.project);
    expect(q.tubos).toHaveLength(1);
    const t = q.tubos[0]!;
    expect([t.bitola, t.trechos, t.barras, t.comprimentoBarraM]).toEqual([100, 2, 2, 6]);
    expect(t.sobraM).toBeCloseTo(12 - t.comprimentoM, 6);
    expect(t.cortesM).toHaveLength(2);
    expect(q.luvasDeEmenda).toBe(1);
  });

  it('14 m: 3 barras e 2 luvas; a barra editável de 3 m muda a conta (5 barras)', () => {
    const q = quantitativosHidraulicosDoProjeto(redeReta(ESG, 100, 14).store.project);
    expect(q.tubos[0]!.barras).toBe(3);
    expect(q.luvasDeEmenda).toBe(2);
    definirComprimentoBarra(ESG, 3000);
    const q3 = quantitativosHidraulicosDoProjeto(redeReta(ESG, 100, 14).store.project);
    expect(q3.tubos[0]!.barras).toBe(5);
    expect(q3.tubos[0]!.comprimentoBarraM).toBe(3);
  });

  it('o comprimento total e os totais do projeto somam as linhas', () => {
    const q = quantitativosHidraulicosDoProjeto(redeReta(ESG, 100, 13).store.project);
    expect(q.totalTubosM).toBeCloseTo(q.tubos[0]!.comprimentoM, 9);
    expect(q.totalBarras).toBe(q.tubos[0]!.barras);
    expect(q.totalSobraM).toBeCloseTo(q.tubos[0]!.sobraM ?? 0, 9);
  });

  it('um tubo curto ocupa uma barra inteira e a sobra aparece', () => {
    const q = quantitativosHidraulicosDoProjeto(redeReta(ESG, 100, 2).store.project);
    expect(q.tubos[0]!.barras).toBe(1);
    expect(q.tubos[0]!.sobraM).toBeCloseTo(6 - q.tubos[0]!.comprimentoM, 6);
  });

  it('cortes de tubos diferentes de mesmo DN se empacotam na mesma barra (first-fit decreasing)', () => {
    const { ctx, t } = preparar(ESG, 100, 0.5);
    for (const [a, b] of [[0, 2], [3, 5], [6, 8]] as const) {
      clickAt(t, a, 0);
      clickAt(t, b, 0);
      t.cancel();
    }
    const q = quantitativosHidraulicosDoProjeto(ctx.store.project);
    expect(q.tubos[0]!.trechos).toBe(3);
    expect(q.tubos[0]!.barras).toBe(1);
  });

  it('conexões por tipo e DN: o L de esgoto traz o joelho de DN 100', () => {
    const q = quantitativosHidraulicosDoProjeto(redeEmL(ESG, 100).store.project);
    const joelho = q.conexoes.find((c) => c.categoria === 'curva90');
    expect(joelho).toBeDefined();
    expect(joelho!.bitola).toBe(100);
    expect(joelho!.quantidade).toBe(1);
  });

  it('soldável e esgoto no mesmo projeto ficam em linhas separadas por família', () => {
    const { ctx, t } = preparar(ESG, 100, 0.5);
    clickAt(t, 0, 0);
    clickAt(t, 3, 0);
    t.cancel();
    const q = quantitativosHidraulicosDoProjeto(redeReta(SOL, 25, 3).store.project);
    expect(q.tubos).toHaveLength(1);
    expect(q.tubos[0]!.bitola).toBe(25);
    expect(quantitativosHidraulicosDoProjeto(ctx.store.project).tubos[0]!.bitola).toBe(100);
  });

  it('eletroduto não entra no quantitativo hidráulico', () => {
    const q = quantitativosHidraulicosDoProjeto(redeReta(ELE, 20, 3, 0.5, true).store.project);
    expect(q.tubos).toEqual([]);
  });

  it('corrugado (sem barra) não aparece como tubo hidráulico', () => {
    const q = quantitativosHidraulicosDoProjeto(redeReta(COR, 20, 3, 0.5, true).store.project);
    expect(q.tubos).toEqual([]);
  });
});
