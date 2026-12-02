import { beforeEach, describe, expect, it } from 'vitest';
import { opcoesTubo } from './tuboTool.ts';
import { opcoesEletroduto } from './eletrodutoTool.ts';
import { clickAt, tool } from './testEnv.ts';
import { COR, ELE, ESG, L, pecasDe, preparar, problemas, redeEmL, redeReta, tubosDe, type Ctx } from './modificarMepTestUtil.ts';

/* Ficha F6a, PARTE 2, item 1: Unir sobre tubo e eletroduto. */

beforeEach(() => { opcoesTubo.declividade = 0; opcoesEletroduto.declividade = 0; });
const foto = (ctx: Ctx): string => JSON.stringify(ctx.store.project.elements);

/** Desenha trechos retos separados (cada par é um trecho). */
function trechos(fam: string, dn: number, pares: Array<[[number, number], [number, number]]>, eletrico = false, dns?: number[]): Ctx {
  const { ctx, t } = preparar(fam, dn, 0.5, eletrico);
  pares.forEach(([a, b], i) => {
    if (dns?.[i]) opcoesTubo.dn = dns[i]!;
    clickAt(t, a[0], a[1]);
    clickAt(t, b[0], b[1]);
    t.cancel();
  });
  opcoesTubo.dn = dn;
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

describe('Unir colineares', () => {
  it('esgoto DN 100: dois trechos com folga viram um só de 3 m, rede limpa', () => {
    const ctx = trechos(ESG, 100, [[[0, 0], [1, 0]], [[2, 0], [3, 0]]]);
    unir(ctx, [0.9, 0], [2.1, 0]);
    const ts = tubosDe(ctx, ESG);
    expect(ts).toHaveLength(1);
    expect(L(ts[0]!.tubo.c)).toBeCloseTo(3000, 0);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
  it('apaga a luva e o que sobrar entre eles e liga a ponta de fora ao trecho que ficou', () => {
    const ctx = redeReta(ESG, 100, 3);
    const t0 = tool('split', ctx.env);
    ctx.options.splitTuboInserir = 'luva';
    clickAt(t0, 1.2, 0);
    expect(pecasDe(ctx, 'luva')).toHaveLength(1);
    const falas = unir(ctx, [0.9, 0], [1.6, 0]);
    expect(pecasDe(ctx, 'luva')).toHaveLength(0);
    expect(tubosDe(ctx, ESG)).toHaveLength(1);
    expect(L(tubosDe(ctx, ESG)[0]!.tubo.c)).toBeGreaterThan(2900);
    expect(problemas(ctx.store.project)).toEqual([]);
    expect(falas.join(' ')).toMatch(/unidos/i);
  });
  it('a ligação da ponta de fora do segundo trecho vai para o trecho unido', () => {
    const ctx = redeEmL(ESG, 100);
    // divide o primeiro trecho do L e une de volta: o joelho continua ligado ao trecho unido
    ctx.options.splitTuboInserir = 'luva';
    const t0 = tool('split', ctx.env);
    clickAt(t0, 0.7, 0);
    const antes = pecasDe(ctx).length;
    unir(ctx, [0.6, 0], [0.9, 0]);
    expect(pecasDe(ctx).length).toBe(antes - 1);
    expect(problemas(ctx.store.project)).toEqual([]);
    const joelho = pecasDe(ctx, 'joelho90')[0] ?? pecasDe(ctx).find((c) => Object.keys(c.ligacoes ?? {}).length === 2);
    expect(Object.keys(joelho?.ligacoes ?? {}).length).toBe(2);
  });
  it('eletroduto rígido: une e rede limpa', () => {
    const ctx = trechos(ELE, 20, [[[0, 0], [1, 0]], [[1.5, 0], [2.5, 0]]], true);
    unir(ctx, [0.9, 0], [1.6, 0]);
    expect(tubosDe(ctx, ELE)).toHaveLength(1);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
  it('corrugado: une direto', () => {
    const ctx = trechos(COR, 20, [[[0, 0], [1, 0]], [[1.5, 0], [2.5, 0]]], true);
    unir(ctx, [0.9, 0], [1.6, 0]);
    expect(tubosDe(ctx, COR)).toHaveLength(1);
    expect(L(tubosDe(ctx, COR)[0]!.tubo.c)).toBeCloseTo(2500, 0);
  });
  it('acima do comprimento máximo da barra: une e emenda em barras com a luva do tipo (antes bloqueava)', () => {
    const ctx = trechos(ESG, 100, [[[0, 0], [3, 0]], [[3.5, 0], [7.5, 0]]]);
    unir(ctx, [2.9, 0], [3.6, 0]);
    expect(tubosDe(ctx, ESG)).toHaveLength(2);
    expect(pecasDe(ctx, '_luva')).toHaveLength(1);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
  it('um passo de desfazer', () => {
    const ctx = trechos(ESG, 100, [[[0, 0], [1, 0]], [[2, 0], [3, 0]]]);
    const ant = foto(ctx);
    unir(ctx, [0.9, 0], [2.1, 0]);
    expect(foto(ctx)).not.toBe(ant);
    ctx.store.undo();
    expect(foto(ctx)).toBe(ant);
  });
});

describe('Unir não colineares', () => {
  it('eixos que se cruzam: o canto fecha com joelho e a rede fica limpa', () => {
    const ctx = trechos(ESG, 100, [[[0, 0], [2, 0]], [[3, 1], [3, 3]]]);
    unir(ctx, [1.9, 0], [3, 1.1]);
    expect(pecasDe(ctx).length).toBeGreaterThanOrEqual(1);
    expect(problemas(ctx.store.project)).toEqual([]);
    expect(tubosDe(ctx, ESG)).toHaveLength(2);
  });
  it('eletroduto: canto fecha com curva e rede limpa', () => {
    const ctx = trechos(ELE, 20, [[[0, 0], [2, 0]], [[3, 1], [3, 3]]], true);
    unir(ctx, [1.9, 0], [3, 1.1]);
    expect(pecasDe(ctx).length).toBeGreaterThanOrEqual(1);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
  it('corrugado em canto: liga direto, sem peça', () => {
    const ctx = trechos(COR, 20, [[[0, 0], [2, 0]], [[3, 1], [3, 3]]], true);
    unir(ctx, [1.9, 0], [3, 1.1]);
    expect(problemas(ctx.store.project)).toEqual([]);
    expect(pecasDe(ctx)).toHaveLength(0);
  });
  it('DN diferente em linha reta: entra a redução e a rede fica limpa', () => {
    const ctx = trechos(ESG, 100, [[[0, 0], [1, 0]], [[2, 0], [3, 0]]], false, [100, 75]);
    unir(ctx, [0.9, 0], [2.1, 0]);
    expect(problemas(ctx.store.project)).toEqual([]);
    expect(pecasDe(ctx).length).toBeGreaterThanOrEqual(1);
    expect(tubosDe(ctx, ESG).length).toBeGreaterThanOrEqual(2);
  });
  // Atualizado por decisão (F6b): antes os paralelos deslocados bloqueavam e remetiam à F6b; agora o Unir cria o desvio com duas curvas (casos em tuboDesvio.test.ts).
  it('eixos paralelos deslocados: cria o desvio com duas curvas de 45° e a rede fica limpa (antes: bloqueava)', () => {
    const ctx = trechos(ESG, 100, [[[0, 0], [1, 0]], [[2, 0.5], [3, 0.5]]]);
    const falas = unir(ctx, [0.9, 0], [2.1, 0.5]);
    expect(falas.join(' ')).not.toMatch(/Bloqueado|paralelos e deslocados/);
    expect(pecasDe(ctx, 'joelho45')).toHaveLength(2);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
  it('trechos que já estão ligados por joelho: bloqueia dizendo que já estão ligados', () => {
    const ctx = redeEmL(ESG, 100);
    const ant = foto(ctx);
    const falas = unir(ctx, [1.5, 0], [2, 0.5]);
    expect(foto(ctx)).toBe(ant);
    expect(falas.join(' ')).toMatch(/já estão ligados/);
  });
  it('clicar duas vezes no mesmo trecho pede outro trecho', () => {
    const ctx = trechos(ESG, 100, [[[0, 0], [1, 0]]]);
    const falas = unir(ctx, [0.9, 0], [0.9, 0]);
    expect(falas.length).toBeGreaterThan(0);
  });
  it('prévia viva depois do primeiro clique mostra o plano', () => {
    const ctx = trechos(ESG, 100, [[[0, 0], [1, 0]], [[2, 0], [3, 0]]]);
    const t = tool('joins', ctx.env);
    clickAt(t, 0.9, 0);
    t.move({ raw: { x: 2.1, y: 0 }, shift: false, ctrl: false, alt: false });
    expect(t.preview().length).toBeGreaterThan(1);
  });
});
