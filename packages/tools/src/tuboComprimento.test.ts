import { beforeEach, describe, expect, it } from 'vitest';
import { opcoesTubo } from './tuboTool.ts';
import { opcoesEletroduto } from './eletrodutoTool.ts';
import { aplicarComprimento, planejarComprimento, pontaDoComprimento } from './tuboComprimento.ts';
import { trocarBitolaDoTubo } from './trocaBitolaAplicar.ts';
import { COR, ELE, ESG, L, problemas, redeEmL, redeReta, SOL, tubosDe, type Ctx } from './modificarMepTestUtil.ts';

/* Ficha F6a, PARTE 2, item 6: comprimento digitável e troca de tipo/bitola do trecho selecionado. */

beforeEach(() => { opcoesTubo.declividade = 0; opcoesEletroduto.declividade = 0; });
const foto = (ctx: Ctx): string => JSON.stringify(ctx.store.project.elements);
const amb = (ctx: Ctx) => ({ project: () => ctx.store.project, exec: ctx.env.exec, transaction: ctx.env.transaction });

describe('comprimento digitável', () => {
  it('ponta livre: estica o trecho ao comprimento digitado, rede limpa', () => {
    const ctx = redeReta(ESG, 100, 3);
    const t = tubosDe(ctx)[0]!;
    const r = aplicarComprimento(amb(ctx), t.id, 4000);
    expect(r.ok).toBe(true);
    expect(L(tubosDe(ctx)[0]!.tubo.c)).toBeCloseTo(4000, 0);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
  it('encurta também', () => {
    const ctx = redeReta(ESG, 100, 3);
    aplicarComprimento(amb(ctx), tubosDe(ctx)[0]!.id, 2000);
    expect(L(tubosDe(ctx)[0]!.tubo.c)).toBeCloseTo(2000, 0);
  });
  it('a ponta escolhida é a que anda: a outra fica no lugar', () => {
    const ctx = redeReta(ESG, 100, 3);
    const t = tubosDe(ctx)[0]!;
    aplicarComprimento(amb(ctx), t.id, 2000, 'a');
    const n = tubosDe(ctx)[0]!;
    expect(Math.abs(n.b[0] - 3)).toBeLessThan(1e-6);
    expect(Math.abs(n.a[0] - 1)).toBeLessThan(1e-6);
  });
  it('trecho do L ligado ao joelho por uma ponta: estica a ponta livre', () => {
    const ctx = redeEmL(ESG, 100);
    const t = tubosDe(ctx)[0]!;
    expect(pontaDoComprimento(ctx.store.project, t.id)).toBe('a');
    const r = aplicarComprimento(amb(ctx), t.id, 2500);
    expect(r.ok).toBe(true);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
  it('ponta ligada ao joelho: a conexão acompanha e o outro trecho estica (rede limpa)', () => {
    const ctx = redeEmL(ESG, 100);
    const t = tubosDe(ctx)[0]!;
    const r = aplicarComprimento(amb(ctx), t.id, 2500, 'b');
    expect(r.ok).toBe(true);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
  it('acima da barra do tipo: emenda em barras com a luva do tipo, rede limpa (antes bloqueava por comprimento máximo)', () => {
    const ctx = redeReta(ESG, 100, 3);
    const r = aplicarComprimento(amb(ctx), tubosDe(ctx)[0]!.id, 7000);
    expect(r.ok).toBe(true);
    expect(tubosDe(ctx, ESG)).toHaveLength(2);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
  it('comprimento zero ou negativo: bloqueia', () => {
    const ctx = redeReta(ESG, 100, 3);
    expect(planejarComprimento(ctx.store.project, tubosDe(ctx)[0]!.id, 0).bloqueado).toMatch(/maior que zero/);
  });
  it('um passo de desfazer', () => {
    const ctx = redeReta(ESG, 100, 3);
    const ant = foto(ctx);
    aplicarComprimento(amb(ctx), tubosDe(ctx)[0]!.id, 4000);
    ctx.store.undo();
    expect(foto(ctx)).toBe(ant);
  });
  it('eletroduto rígido', () => {
    const ctx = redeReta(ELE, 20, 3, 0.5, true);
    expect(aplicarComprimento(amb(ctx), tubosDe(ctx)[0]!.id, 2000).ok).toBe(true);
    expect(L(tubosDe(ctx)[0]!.tubo.c)).toBeCloseTo(2000, 0);
  });
  it('corrugado: estica até o L máximo da família (a emenda de rolo é a F6b); acima bloqueia', () => {
    const ctx = redeReta(COR, 20, 3, 0.5, true);
    expect(aplicarComprimento(amb(ctx), tubosDe(ctx)[0]!.id, 5500).ok).toBe(true);
    expect(L(tubosDe(ctx)[0]!.tubo.c)).toBeCloseTo(5500, 0);
    expect(aplicarComprimento(amb(ctx), tubosDe(ctx)[0]!.id, 8000).ok).toBe(false);
  });
  it('mesmo comprimento: nada a gravar', () => {
    const ctx = redeReta(ESG, 100, 3);
    const ant = foto(ctx);
    expect(aplicarComprimento(amb(ctx), tubosDe(ctx)[0]!.id, 3000).ok).toBe(true);
    expect(foto(ctx)).toBe(ant);
  });
});

describe('troca de bitola do trecho selecionado', () => {
  it('esgoto DN 100 → 75 no trecho do L: conexões trocadas, rede limpa, um passo de desfazer', () => {
    const ctx = redeEmL(ESG, 100);
    const ant = foto(ctx);
    const r = trocarBitolaDoTubo(amb(ctx), tubosDe(ctx)[0]!.id, 75);
    expect(r.ok).toBe(true);
    expect(problemas(ctx.store.project)).toEqual([]);
    expect(tubosDe(ctx).some((x) => x.tubo.dn === 75)).toBe(true);
    ctx.store.undo();
    expect(foto(ctx)).toBe(ant);
  });
  it('soldável reto: troca de bitola sem peças', () => {
    const ctx = redeReta(SOL, 25, 3);
    const r = trocarBitolaDoTubo(amb(ctx), tubosDe(ctx)[0]!.id, 32);
    expect(r.ok).toBe(true);
    expect(tubosDe(ctx)[0]!.tubo.dn).toBe(32);
  });
  it('eletroduto rígido DN 20 → 25', () => {
    const ctx = redeReta(ELE, 20, 3, 0.5, true);
    expect(trocarBitolaDoTubo(amb(ctx), tubosDe(ctx)[0]!.id, 25).ok).toBe(true);
    expect(tubosDe(ctx)[0]!.tubo.dn).toBe(25);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
  it('eletroduto em L com curva: troca a bitola e a rede fica limpa', () => {
    const ctx = redeEmL(ELE, 20, 0.5, true);
    const r = trocarBitolaDoTubo(amb(ctx), tubosDe(ctx)[0]!.id, 25);
    expect(r.ok).toBe(true);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
  it('corrugado: troca a bitola sem conexões', () => {
    const ctx = redeReta(COR, 20, 3, 0.5, true);
    const r = trocarBitolaDoTubo(amb(ctx), tubosDe(ctx)[0]!.id, 25);
    expect(r.ok).toBe(true);
    expect(tubosDe(ctx)[0]!.tubo.dn).toBe(25);
  });
  it('bitola inexistente no tipo: recusa com motivo e não grava', () => {
    const ctx = redeReta(ESG, 100, 3);
    const ant = foto(ctx);
    const r = trocarBitolaDoTubo(amb(ctx), tubosDe(ctx)[0]!.id, 63);
    expect(r.ok).toBe(false);
    expect(foto(ctx)).toBe(ant);
  });
});
