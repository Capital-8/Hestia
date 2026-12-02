import { afterEach, describe, expect, it } from 'vitest';
import { definirComprimentoBarra, definirEmendaDeBarra } from '@hestia/engine';
import { COR, ELE, ESG, SOL, comps, L, pecasDe, preparar, problemas } from './modificarMepTestUtil.ts';
import { clickAt } from './testEnv.ts';

/* Barras e emendas automáticas (ficha F6b): trecho maior que a barra do tipo é dividido em barras com a emenda do tipo. */

afterEach(() => {
  for (const f of [ESG, SOL, ELE]) {
    definirComprimentoBarra(f, undefined);
    definirEmendaDeBarra(f, undefined);
  }
});

const tubos = (ctx: ReturnType<typeof preparar>['ctx'], fam: string) => comps(ctx).filter((c) => c.familyId === fam).sort((a, b) => a.x - b.x);

function trecho(fam: string, dn: number, comp: number, eletrico = false, z = 0.5) {
  const { ctx, t } = preparar(fam, dn, z, eletrico);
  clickAt(t, 0, 0);
  clickAt(t, comp, 0);
  t.cancel();
  return ctx;
}

describe('esgoto Krona DN 100', () => {
  it('10 m em um clique viram 2 barras com luva entre elas (o tubo_corte não tem bolsa)', () => {
    const ctx = trecho(ESG, 100, 10);
    const ts = tubos(ctx, ESG);
    expect(ts).toHaveLength(2);
    expect(pecasDe(ctx, '_luva')).toHaveLength(1);
    expect(L(ts[0])).toBeCloseTo(6000, 0);
    expect(L(ts[0]) + L(ts[1]) + 2 * 0).toBeLessThan(10000);
    expect(ctx.store.project.elements).toBeDefined();
  });

  it('a Verificar rede não acusa afastada, colada nem incompatível nas emendas', () => {
    const ctx = trecho(ESG, 100, 10);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('13 m viram 3 barras e 2 luvas, todas dentro da barra', () => {
    const ctx = trecho(ESG, 100, 13);
    const ts = tubos(ctx, ESG);
    expect(ts).toHaveLength(3);
    expect(pecasDe(ctx, '_luva')).toHaveLength(2);
    for (const c of ts) expect(L(c)).toBeLessThanOrEqual(6000 + 1e-6);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('trecho que cabe numa barra não ganha emenda', () => {
    const ctx = trecho(ESG, 100, 5);
    expect(tubos(ctx, ESG)).toHaveLength(1);
    expect(pecasDe(ctx, '_luva')).toHaveLength(0);
  });

  it('comprimento de barra editável: barra de 3 m divide 10 m em 4', () => {
    definirComprimentoBarra(ESG, 3000);
    const ctx = trecho(ESG, 100, 10);
    expect(tubos(ctx, ESG)).toHaveLength(4);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('um passo de desfazer remove as barras e as luvas', () => {
    const ctx = trecho(ESG, 100, 10);
    ctx.store.undo();
    expect(comps(ctx)).toHaveLength(0);
  });
});

describe('bolsa direta', () => {
  it('liga barra com barra sem peça e a rede fica limpa', () => {
    definirEmendaDeBarra(ESG, 'bolsa_direta');
    const ctx = trecho(ESG, 100, 10);
    const ts = tubos(ctx, ESG);
    expect(ts).toHaveLength(2);
    expect(pecasDe(ctx)).toHaveLength(0);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
});

describe('soldável e eletroduto', () => {
  it('soldável DN 25 de 8 m: 2 barras e 1 luva', () => {
    const ctx = trecho(SOL, 25, 8);
    expect(tubos(ctx, SOL)).toHaveLength(2);
    expect(pecasDe(ctx, '_luva')).toHaveLength(1);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('eletroduto DN 25 de 10 m: 2 barras e 1 luva', () => {
    const ctx = trecho(ELE, 25, 10, true);
    expect(tubos(ctx, ELE)).toHaveLength(2);
    expect(pecasDe(ctx, '_luva')).toHaveLength(1);
  });

  it('eletroduto DN 32 não tem luva no catálogo: bloqueia com motivo e sugestão e nada é gravado', () => {
    const { ctx, t } = preparar(ELE, 32, 0.5, true);
    const falas: string[] = [];
    ctx.env.say = (m: string) => falas.push(m);
    clickAt(t, 0, 0);
    clickAt(t, 10, 0);
    expect(falas.join(' ')).toMatch(/Bloqueado: .*não tem luva de DN 32/);
    expect(falas.join(' ')).toMatch(/Sugestão/);
    expect(comps(ctx)).toHaveLength(0);
  });

  it('corrugado em rolo não tem emenda: nunca ganha luva', () => {
    const ctx = trecho(COR, 20, 5, true);
    expect(comps(ctx).filter((c) => c.familyId === COR)).toHaveLength(1);
    expect(pecasDe(ctx)).toHaveLength(0);
  });
});
