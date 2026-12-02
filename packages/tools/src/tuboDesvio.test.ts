import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { definirEmendaDeBarra, quantitativosEletricosDoProjeto } from '@hestia/engine';
import { opcoesTubo } from './tuboTool.ts';
import { opcoesEletroduto } from './eletrodutoTool.ts';
import { clickAt, tool } from './testEnv.ts';
import { ELE, ESG, comps, pecasDe, preparar, problemas, type Ctx } from './modificarMepTestUtil.ts';

/* Ficha F6b: nó de desvio (Unir com eixos paralelos e deslocados), eixos cruzados sem conexão e quantitativo de barras. */

beforeEach(() => { opcoesTubo.declividade = 0; opcoesEletroduto.declividade = 0; });
afterEach(() => definirEmendaDeBarra(ELE, undefined));
const foto = (ctx: Ctx): string => JSON.stringify(ctx.store.project.elements);

function paralelos(fam: string, dn: number, a: [[number, number], [number, number]], b: [[number, number], [number, number]], eletrico = false): Ctx {
  const { ctx, t } = preparar(fam, dn, 0.5, eletrico);
  for (const [p, q] of [a, b]) {
    clickAt(t, p[0], p[1]);
    clickAt(t, q[0], q[1]);
    t.cancel();
  }
  return ctx;
}

function unir(ctx: Ctx, p1: [number, number], p2: [number, number]): string[] {
  const falas: string[] = [];
  ctx.env.say = (m: string) => { falas.push(m); };
  const t = tool('joins', ctx.env);
  clickAt(t, p1[0], p1[1]);
  clickAt(t, p2[0], p2[1]);
  return falas;
}

describe('Unir com desvio', () => {
  it('eletroduto DN 20: duas curvas de 90° (o catálogo não tem curva de 45°) e rede limpa', () => {
    const ctx = paralelos(ELE, 20, [[0, 0], [1, 0]], [[2, 0.5], [3, 0.5]], true);
    unir(ctx, [0.9, 0], [2.1, 0.5]);
    expect(pecasDe(ctx, 'curva90')).toHaveLength(2);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('esgoto DN 100: duas curvas de 45° com tubo curto entre elas', () => {
    const ctx = paralelos(ESG, 100, [[0, 0], [1, 0]], [[2, 0.5], [3, 0.5]]);
    const antes = comps(ctx).filter((c) => c.familyId === ESG).length;
    unir(ctx, [0.9, 0], [2.1, 0.5]);
    expect(pecasDe(ctx, 'joelho45')).toHaveLength(2);
    expect(comps(ctx).filter((c) => c.familyId === ESG).length).toBeGreaterThanOrEqual(antes + 1);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('o desvio liga as duas pontas: nenhuma ponta fica aberta onde foi unida', () => {
    const ctx = paralelos(ESG, 100, [[0, 0], [1, 0]], [[2, 0.5], [3, 0.5]]);
    unir(ctx, [0.9, 0], [2.1, 0.5]);
    const ligados = comps(ctx).filter((c) => c.familyId === ESG && Object.keys(c.ligacoes ?? {}).length === 2);
    expect(ligados.length).toBeGreaterThanOrEqual(1);
  });

  it('um único passo de desfazer desfaz o desvio inteiro', () => {
    const ctx = paralelos(ESG, 100, [[0, 0], [1, 0]], [[2, 0.5], [3, 0.5]]);
    const antes = foto(ctx);
    unir(ctx, [0.9, 0], [2.1, 0.5]);
    expect(foto(ctx)).not.toBe(antes);
    ctx.store.undo();
    expect(foto(ctx)).toBe(antes);
  });

  it('deslocamento pequeno demais bloqueia com o mínimo viável e a sugestão, sem gravar', () => {
    const ctx = paralelos(ESG, 100, [[0, 0], [1, 0]], [[2, 0.02], [3, 0.02]]);
    const antes = foto(ctx);
    const falas = unir(ctx, [0.9, 0], [2.1, 0.02]).join(' ');
    expect(foto(ctx)).toBe(antes);
    expect(falas).toMatch(/pequeno demais/);
    expect(falas).toMatch(/Sugestão: afaste os dois eixos para pelo menos \d+ mm/);
  });

  it('pontas próximas demais ao longo do eixo bloqueiam sem gravar', () => {
    const ctx = paralelos(ESG, 100, [[0, 0], [1, 0]], [[1.05, 0.5], [2, 0.5]]);
    const antes = foto(ctx);
    const falas = unir(ctx, [0.9, 0], [1.1, 0.5]).join(' ');
    expect(foto(ctx)).toBe(antes);
    expect(falas).toMatch(/curta demais|pequeno demais/);
  });

  it('eixos que só se cruzam, sem se tocar, não geram conexão', () => {
    const { ctx, t } = preparar(ESG, 100, 0.5, false);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    t.cancel();
    opcoesTubo.z = 1.5;
    clickAt(t, 1, -1);
    clickAt(t, 1, 1);
    t.cancel();
    expect(pecasDe(ctx)).toHaveLength(0);
    expect(comps(ctx).filter((c) => c.familyId === ESG)).toHaveLength(2);
    expect(comps(ctx).every((c) => Object.keys(c.ligacoes ?? {}).length === 0)).toBe(true);
  });
});

describe('quantitativo de barras', () => {
  const q = (ctx: Ctx) => quantitativosEletricosDoProjeto(ctx.store.project);
  function eletroduto(comp: number): Ctx {
    const { ctx, t } = preparar(ELE, 25, 0.5, true);
    clickAt(t, 0, 0);
    clickAt(t, comp, 0);
    t.cancel();
    return ctx;
  }

  it('eletroduto de 10 m: 2 trechos, 2 barras de 6 m e 1 luva DN 25', () => {
    const r = q(eletroduto(10));
    expect(r.eletrodutos[0]).toMatchObject({ bitola: 25, trechos: 2 });
    expect(r.barras).toHaveLength(1);
    expect(r.barras?.[0]).toMatchObject({ bitola: 25, comprimentoBarraM: 6, barras: 2 });
    expect(r.barras?.[0]?.sobraM).toBeCloseTo(2, 1);
    expect(r.luvas).toEqual([{ bitola: 25, quantidade: 1 }]);
  });

  it('eletroduto de 5 m: 1 barra, sem luva', () => {
    const r = q(eletroduto(5));
    expect(r.barras?.[0]?.barras).toBe(1);
    expect(r.luvas).toEqual([]);
  });

  it('13 m: 3 trechos, 2 luvas e 3 barras', () => {
    const r = q(eletroduto(13));
    expect(r.luvas[0]?.quantidade).toBe(2);
    expect(r.barras?.[0]?.barras).toBe(3);
  });

  it('bolsa direta não conta como peça: nenhuma luva', () => {
    definirEmendaDeBarra(ELE, 'bolsa_direta');
    const r = q(eletroduto(10));
    expect(r.luvas).toEqual([]);
    expect(r.barras?.[0]?.barras).toBe(2);
  });

  it('sem eletroduto não há linha de barras', () => {
    const { ctx } = preparar(ELE, 25, 0.5, true);
    expect(q(ctx).barras).toBeUndefined();
  });
});
