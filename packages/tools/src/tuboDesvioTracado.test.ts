import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { definirEmendaDeBarra } from '@hestia/engine';
import { opcoesTubo } from './tuboTool.ts';
import { opcoesEletroduto } from './eletrodutoTool.ts';
import { clickAt, P } from './testEnv.ts';
import { ELE, ESG, comps, pecasDe, preparar, problemas, type Ctx } from './modificarMepTestUtil.ts';

/* Ficha F6c, item 2: o nó de desvio no TRAÇADO NOVO (clique numa porta de tubo de eixo paralelo e deslocado). */

beforeEach(() => { opcoesTubo.declividade = 0; opcoesEletroduto.declividade = 0; });
afterEach(() => definirEmendaDeBarra(ELE, undefined));
const foto = (ctx: Ctx): string => JSON.stringify(ctx.store.project.elements);

/** Dois tubos paralelos (a: início→fim, b: início→fim) e a ferramenta pronta para traçar entre as pontas. */
function cenario(fam: string, dn: number, a: [[number, number], [number, number]], b: [[number, number], [number, number]], eletrico = false) {
  const { ctx, t } = preparar(fam, dn, 0.5, eletrico);
  for (const [p, q] of [a, b]) {
    clickAt(t, p[0], p[1]);
    clickAt(t, q[0], q[1]);
    t.cancel();
  }
  return { ctx, t };
}

describe('desvio no traçado novo', () => {
  it('esgoto DN 100: clicar a ponta de um tubo e a porta do outro (paralelo e deslocado) gera duas curvas de 45° com tubo curto', () => {
    const { ctx, t } = cenario(ESG, 100, [[0, 0], [1, 0]], [[3, 0.5], [4, 0.5]]);
    const antes = comps(ctx).filter((c) => c.familyId === ESG).length;
    clickAt(t, 1, 0);
    clickAt(t, 3, 0.5);
    expect(pecasDe(ctx, 'joelho45')).toHaveLength(2);
    expect(comps(ctx).filter((c) => c.familyId === ESG).length).toBeGreaterThanOrEqual(antes + 1);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('eletroduto DN 20 (sem curva de 45° no catálogo): duas curvas de 90° em Z', () => {
    const { ctx, t } = cenario(ELE, 20, [[0, 0], [1, 0]], [[3, 0.5], [4, 0.5]], true);
    clickAt(t, 1, 0);
    clickAt(t, 3, 0.5);
    expect(pecasDe(ctx, 'curva90')).toHaveLength(2);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('a prévia viva mostra o desvio em fantasma (sem vermelho) antes do clique', () => {
    const { ctx, t } = cenario(ESG, 100, [[0, 0], [1, 0]], [[3, 0.5], [4, 0.5]]);
    clickAt(t, 1, 0);
    t.move(P(3, 0.5));
    const itens = t.preview();
    expect(itens.some((i) => i.kind === 'line' && i.tone === 'invalid')).toBe(false);
    expect(itens.some((i) => i.kind === 'polygon' && i.dashed === true)).toBe(true);
    expect(pecasDe(ctx, 'joelho45')).toHaveLength(0);
  });

  it('sem espaço para o desvio: bloqueia, não grava e a fala traz o mínimo viável em mm', () => {
    const { ctx, t } = cenario(ESG, 100, [[0, 0], [1, 0]], [[1.1, 0.3], [2, 0.3]]);
    const falas: string[] = [];
    ctx.env.say = (m: string) => { falas.push(m); };
    const antes = foto(ctx);
    clickAt(t, 1, 0);
    clickAt(t, 1.1, 0.3);
    expect(foto(ctx)).toBe(antes);
    expect(falas.join(' ')).toMatch(/Bloqueado/);
    expect(falas.join(' ')).toMatch(/\d+ mm/);
  });

  it('a prévia do desvio sem espaço fica vermelha', () => {
    const { t } = cenario(ESG, 100, [[0, 0], [1, 0]], [[1.1, 0.3], [2, 0.3]]);
    clickAt(t, 1, 0);
    t.move(P(1.1, 0.3));
    expect(t.preview().some((i) => i.kind === 'line' && i.tone === 'invalid')).toBe(true);
  });

  it('o desvio do traçado é UM passo de desfazer', () => {
    const { ctx, t } = cenario(ESG, 100, [[0, 0], [1, 0]], [[3, 0.5], [4, 0.5]]);
    const antes = foto(ctx);
    clickAt(t, 1, 0);
    clickAt(t, 3, 0.5);
    expect(foto(ctx)).not.toBe(antes);
    ctx.store.undo();
    expect(foto(ctx)).toBe(antes);
  });

  it('eixos no MESMO eixo não geram desvio: o trecho reto liga as duas pontas', () => {
    const { ctx, t } = cenario(ESG, 100, [[0, 0], [1, 0]], [[3, 0], [4, 0]]);
    clickAt(t, 1, 0);
    clickAt(t, 3, 0);
    expect(pecasDe(ctx, 'joelho45')).toHaveLength(0);
    expect(pecasDe(ctx, 'joelho90')).toHaveLength(0);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('o desvio liga as duas pontas: nenhuma das duas fica aberta', () => {
    const { ctx, t } = cenario(ESG, 100, [[0, 0], [1, 0]], [[3, 0.5], [4, 0.5]]);
    clickAt(t, 1, 0);
    clickAt(t, 3, 0.5);
    const ligadas = comps(ctx).filter((c) => c.familyId === ESG && Object.keys(c.ligacoes ?? {}).length === 2);
    expect(ligadas.length).toBeGreaterThanOrEqual(1);
    const abertas = comps(ctx).filter((c) => c.familyId === ESG && Object.keys(c.ligacoes ?? {}).length === 0);
    expect(abertas).toHaveLength(0);
  });
});
