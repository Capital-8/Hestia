import { afterEach, describe, expect, it } from 'vitest';
import { definirComprimentoBarra, definirEmendaDeBarra } from '@hestia/engine';
import { aplicarComprimento } from './tuboComprimento.ts';
import { replanejarBarras } from './tuboReplanejar.ts';
import { sequenciaDe } from './tuboSequencia.ts';
import { ELE, ESG, L, comps, pecasDe, problemas, redeReta, SOL, type Ctx } from './modificarMepTestUtil.ts';

/* Ficha F6c, item 1: emenda automática ao esticar e encurtar uma sequência de barras. */

afterEach(() => {
  for (const f of [ESG, SOL, ELE]) {
    definirComprimentoBarra(f, undefined);
    definirEmendaDeBarra(f, undefined);
  }
});

const amb = (ctx: Ctx) => ({ project: () => ctx.store.project, exec: ctx.env.exec, transaction: ctx.env.transaction });
const barras = (ctx: Ctx, fam = ESG) => comps(ctx).filter((c) => c.familyId === fam).sort((a, b) => a.x - b.x);
const total = (ctx: Ctx, fam = ESG): number => {
  const s = sequenciaDe(ctx.store.project, barras(ctx, fam)[0]!.id)!;
  return Math.hypot(s.p1[0] - s.p0[0], s.p1[1] - s.p0[1], s.p1[2] - s.p0[2]) * 1000;
};

describe('replanejarBarras e comprimento digitável', () => {
  it('reconhece a sequência de 10 m como 2 barras e 1 luva', () => {
    const ctx = redeReta(ESG, 100, 10);
    const s = sequenciaDe(ctx.store.project, barras(ctx)[0]!.id)!;
    expect(s.barras).toHaveLength(2);
    expect(s.luvas.filter(Boolean)).toHaveLength(1);
    expect(sequenciaDe(ctx.store.project, barras(ctx)[1]!.id)!.barras.map((b) => b.id).sort()).toEqual(s.barras.map((b) => b.id).sort());
  });

  it('função pura: 10 m para 14 m pede 3 barras, mantém 2 ids e cria 1', () => {
    const ctx = redeReta(ESG, 100, 10);
    const s = sequenciaDe(ctx.store.project, barras(ctx)[0]!.id)!;
    const r = replanejarBarras(ctx.store.project, [s.barras[0]!.id], { a: s.p0, b: [s.p0[0] + 14, s.p0[1], s.p0[2]] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect([r.antes, r.depois, r.criadas, r.removidas.length, r.mantidas.length]).toEqual([2, 3, 1, 0, 2]);
  });

  it('esticar 10 m para 14 m cria a barra e a emenda nova; ids antigos ficam; rede limpa', () => {
    const ctx = redeReta(ESG, 100, 10);
    const antigos = barras(ctx).map((c) => c.id);
    const r = aplicarComprimento(amb(ctx), antigos[0]!, 14000);
    expect(r.ok).toBe(true);
    const depois = barras(ctx);
    expect(depois).toHaveLength(3);
    expect(pecasDe(ctx, '_luva')).toHaveLength(2);
    for (const id of antigos) expect(depois.map((c) => c.id)).toContain(id);
    for (const c of depois) expect(L(c)).toBeLessThanOrEqual(6000 + 1e-6);
    expect(total(ctx)).toBeCloseTo(14000, 0);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('encurtar 14 m para 5 m remove barras e emendas e fica uma barra só', () => {
    const ctx = redeReta(ESG, 100, 14);
    expect(barras(ctx)).toHaveLength(3);
    const primeira = barras(ctx)[0]!.id;
    const r = aplicarComprimento(amb(ctx), primeira, 5000);
    expect(r.ok).toBe(true);
    expect(barras(ctx)).toHaveLength(1);
    expect(pecasDe(ctx, '_luva')).toHaveLength(0);
    expect(barras(ctx)[0]!.id).toBe(primeira);
    expect(L(barras(ctx)[0])).toBeCloseTo(5000, 0);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('encurtar 14 m para 8 m redistribui o resto (6 + 2 não passa do mínimo: fica 2 barras)', () => {
    const ctx = redeReta(ESG, 100, 14);
    expect(aplicarComprimento(amb(ctx), barras(ctx)[0]!.id, 8000).ok).toBe(true);
    expect(barras(ctx)).toHaveLength(2);
    expect(pecasDe(ctx, '_luva')).toHaveLength(1);
    expect(total(ctx)).toBeCloseTo(8000, 0);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('um tubo único esticado além da barra é emendado (antes bloqueava)', () => {
    const ctx = redeReta(ESG, 100, 3);
    const r = aplicarComprimento(amb(ctx), barras(ctx)[0]!.id, 8000);
    expect(r.ok).toBe(true);
    expect(barras(ctx)).toHaveLength(2);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('desfazer volta tudo em um passo', () => {
    const ctx = redeReta(ESG, 100, 10);
    const antes = JSON.stringify(ctx.store.project.elements);
    aplicarComprimento(amb(ctx), barras(ctx)[0]!.id, 14000);
    expect(JSON.stringify(ctx.store.project.elements)).not.toBe(antes);
    ctx.store.undo();
    expect(JSON.stringify(ctx.store.project.elements)).toBe(antes);
  });

  it('eletroduto DN 32 acima da barra emenda em 2 barras com a luva roscável do catálogo', () => {
    const ctx = redeReta(ELE, 32, 3, 0.5, true);
    const r = aplicarComprimento(amb(ctx), comps(ctx).find((c) => c.familyId === ELE)!.id, 8000);
    expect(r.ok).toBe(true);
    expect(comps(ctx).filter((c) => c.familyId === ELE)).toHaveLength(2);
    expect(comps(ctx).filter((c) => c.familyId === 'fam_eletrica_luva_roscavel')).toHaveLength(1);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
});
