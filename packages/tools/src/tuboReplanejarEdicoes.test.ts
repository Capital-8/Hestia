import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { definirComprimentoBarra, definirEmendaDeBarra } from '@hestia/engine';
import { opcoesTubo } from './tuboTool.ts';
import { opcoesEletroduto } from './eletrodutoTool.ts';
import { clickAt, tool } from './testEnv.ts';
import { aplicarComprimento } from './tuboComprimento.ts';
import { membrosDe, planejarCopia, planejarTransformacao } from './mepConjunto.ts';
import { aplicarPlanoTrecho } from './tuboPegadoresPlano.ts';
import { planejarUniao } from './tuboUnir.ts';
import { planejarDivisao } from './tuboDividir.ts';
import { sequenciaDe } from './tuboSequencia.ts';
import { COR, ELE, ESG, L, arrastarComSelecionar, comps, pecasDe, preparar, problemas, redeReta, SOL, type Ctx } from './modificarMepTestUtil.ts';

/* Ficha F6c, item 1: cada ferramenta de edição sobre uma SEQUÊNCIA de barras (trecho lógico) recalcula as emendas. */

beforeEach(() => { opcoesTubo.declividade = 0; opcoesEletroduto.declividade = 0; });
afterEach(() => {
  for (const f of [ESG, SOL, ELE]) {
    definirComprimentoBarra(f, undefined);
    definirEmendaDeBarra(f, undefined);
  }
});

const amb = (ctx: Ctx) => ({ project: () => ctx.store.project, exec: ctx.env.exec, transaction: ctx.env.transaction });
const barras = (ctx: Ctx, fam = ESG) => comps(ctx).filter((c) => c.familyId === fam).sort((a, b) => a.x - b.x);
const foto = (ctx: Ctx): string => JSON.stringify(ctx.store.project.elements);
const span = (ctx: Ctx, id: string): number => {
  const s = sequenciaDe(ctx.store.project, id)!;
  return Math.hypot(s.p1[0] - s.p0[0], s.p1[1] - s.p0[1], s.p1[2] - s.p0[2]) * 1000;
};

describe('pegadores sobre a sequência', () => {
  it('arrastar a ponta de 10 m para 14 m: 3 barras, 2 luvas, ids antigos mantidos, rede limpa', () => {
    const ctx = redeReta(ESG, 100, 10);
    const antigos = barras(ctx).map((c) => c.id);
    const ultima = barras(ctx)[1]!;
    ctx.env.setSelection([ultima.id]);
    arrastarComSelecionar(ctx, [10, 0], [14, 0]);
    const depois = barras(ctx);
    expect(depois).toHaveLength(3);
    expect(pecasDe(ctx, '_luva')).toHaveLength(2);
    for (const id of antigos) expect(depois.map((c) => c.id)).toContain(id);
    expect(span(ctx, depois[0]!.id)).toBeCloseTo(14000, 0);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('arrastar a ponta de 10 m para 5 m: uma barra só, sem luva', () => {
    const ctx = redeReta(ESG, 100, 10);
    ctx.env.setSelection([barras(ctx)[1]!.id]);
    arrastarComSelecionar(ctx, [10, 0], [5, 0]);
    expect(barras(ctx)).toHaveLength(1);
    expect(pecasDe(ctx, '_luva')).toHaveLength(0);
    expect(L(barras(ctx)[0])).toBeCloseTo(5000, 0);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('o gesto inteiro (esticar com emenda nova) é UM passo de desfazer', () => {
    const ctx = redeReta(ESG, 100, 10);
    const antes = foto(ctx);
    ctx.env.setSelection([barras(ctx)[1]!.id]);
    arrastarComSelecionar(ctx, [10, 0], [14, 0]);
    expect(foto(ctx)).not.toBe(antes);
    ctx.store.undo();
    expect(foto(ctx)).toBe(antes);
  });

  it('pegando a ponta da PRIMEIRA barra no início, a sequência estica para o outro lado', () => {
    const ctx = redeReta(ESG, 100, 10);
    ctx.env.setSelection([barras(ctx)[0]!.id]);
    arrastarComSelecionar(ctx, [0, 0], [-4, 0]);
    expect(barras(ctx)).toHaveLength(3);
    expect(span(ctx, barras(ctx)[0]!.id)).toBeCloseTo(14000, 0);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('o meio de uma barra leva o trecho lógico inteiro: mesmas barras e luvas, só deslocadas', () => {
    const ctx = redeReta(ESG, 100, 10);
    const ids = barras(ctx).map((c) => c.id);
    ctx.env.setSelection([ids[0]!]);
    arrastarComSelecionar(ctx, [3, 0], [3, 1]);
    const depois = barras(ctx);
    expect(depois).toHaveLength(2);
    expect(pecasDe(ctx, '_luva')).toHaveLength(1);
    expect(depois.every((c) => Math.abs(c.y - 1) < 1e-6)).toBe(true);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
});

describe('comprimento digitável', () => {
  it('digitar 14 m numa barra da sequência vale para o trecho lógico inteiro', () => {
    const ctx = redeReta(ESG, 100, 10);
    const r = aplicarComprimento(amb(ctx), barras(ctx)[1]!.id, 14000);
    expect(r.ok).toBe(true);
    expect(barras(ctx)).toHaveLength(3);
    expect(span(ctx, barras(ctx)[0]!.id)).toBeCloseTo(14000, 0);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('digitar 5 m na sequência de 14 m remove as barras e as luvas que sobram', () => {
    const ctx = redeReta(ESG, 100, 14);
    expect(aplicarComprimento(amb(ctx), barras(ctx)[2]!.id, 5000).ok).toBe(true);
    expect(barras(ctx)).toHaveLength(1);
    expect(pecasDe(ctx, '_luva')).toHaveLength(0);
  });

  it('o comprimento igual ao atual não mexe em nada', () => {
    const ctx = redeReta(ESG, 100, 10);
    const antes = foto(ctx);
    expect(aplicarComprimento(amb(ctx), barras(ctx)[0]!.id, span(ctx, barras(ctx)[0]!.id)).ok).toBe(true);
    expect(foto(ctx)).toBe(antes);
  });

  it('soldável DN 25: 8 m viram 2 barras e voltam a 1 ao encurtar para 4 m', () => {
    const ctx = redeReta(SOL, 25, 3);
    expect(aplicarComprimento(amb(ctx), barras(ctx, SOL)[0]!.id, 8000).ok).toBe(true);
    expect(barras(ctx, SOL)).toHaveLength(2);
    expect(aplicarComprimento(amb(ctx), barras(ctx, SOL)[0]!.id, 4000).ok).toBe(true);
    expect(barras(ctx, SOL)).toHaveLength(1);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('barra do tipo editável: barra de 3 m, 10 m viram 4 barras e 14 m viram 5', () => {
    definirComprimentoBarra(ESG, 3000);
    const ctx = redeReta(ESG, 100, 10);
    expect(barras(ctx)).toHaveLength(4);
    expect(aplicarComprimento(amb(ctx), barras(ctx)[0]!.id, 14000).ok).toBe(true);
    expect(barras(ctx)).toHaveLength(5);
    for (const c of barras(ctx)) expect(L(c)).toBeLessThanOrEqual(3000 + 1e-6);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
});

describe('emenda do eletroduto e limite do corrugado', () => {
  it('eletroduto do catálogo DN 32: o pegador acima da barra emenda em 2 barras com a luva roscável', () => {
    const ctx = redeReta(ELE, 32, 3, 0.5, true);
    ctx.env.setSelection([barras(ctx, ELE)[0]!.id]);
    arrastarComSelecionar(ctx, [3, 0], [9, 0]);
    expect(barras(ctx, ELE)).toHaveLength(2);
    expect(comps(ctx).filter((c) => c.familyId === 'fam_eletrica_luva_roscavel')).toHaveLength(1);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('eletroduto DN 32: o comprimento digitável acima da barra emenda em barras', () => {
    const ctx = redeReta(ELE, 32, 3, 0.5, true);
    const r = aplicarComprimento(amb(ctx), barras(ctx, ELE)[0]!.id, 9000);
    expect(r.ok).toBe(true);
    expect(barras(ctx, ELE)).toHaveLength(2);
    expect(comps(ctx).filter((c) => c.familyId === 'fam_eletrica_luva_roscavel')).toHaveLength(1);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('eletroduto DN 20 (tem luva): o mesmo gesto emenda em barras', () => {
    const ctx = redeReta(ELE, 20, 3, 0.5, true);
    expect(aplicarComprimento(amb(ctx), barras(ctx, ELE)[0]!.id, 9000).ok).toBe(true);
    expect(barras(ctx, ELE).length).toBeGreaterThanOrEqual(2);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('corrugado acima do máximo da família continua bloqueando', () => {
    const ctx = redeReta(COR, 20, 3, 0.5, true);
    const r = aplicarComprimento(amb(ctx), barras(ctx, COR)[0]!.id, 9000);
    expect(r.ok).toBe(false);
  });
});

describe('Unir colineares acima da barra', () => {
  it('duas barras de 4 m ligadas viram 8 m emendados em 2 barras e a rede fica limpa', () => {
    const { ctx, t } = preparar(ESG, 100, 0.5);
    for (const [a, b] of [[0, 4], [4.5, 8.5]] as const) {
      clickAt(t, a, 0);
      clickAt(t, b, 0);
      t.cancel();
    }
    const falas: string[] = [];
    ctx.env.say = (m: string) => { falas.push(m); };
    const u = tool('joins', ctx.env);
    clickAt(u, 3.9, 0);
    clickAt(u, 4.6, 0);
    expect(barras(ctx).length).toBe(2);
    expect(pecasDe(ctx, '_luva')).toHaveLength(1);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('o plano da união acima da barra não bloqueia', () => {
    const { ctx, t } = preparar(ESG, 100, 0.5);
    for (const [a, b] of [[0, 4], [4.5, 8.5]] as const) {
      clickAt(t, a, 0);
      clickAt(t, b, 0);
      t.cancel();
    }
    const [A, B] = barras(ctx);
    const plano = planejarUniao(ctx.store.project, { id: A!.id, at: { x: 3.9, y: 0 } }, { id: B!.id, at: { x: 4.6, y: 0 } });
    expect(plano.bloqueado).toBeUndefined();
  });
});

describe('Dividir sobre a sequência', () => {
  it('ponto no meio de uma barra: divide a barra e a sequência passa a ter 3 barras', () => {
    const ctx = redeReta(ESG, 100, 10);
    const b0 = barras(ctx)[0]!;
    const plano = planejarDivisao(ctx.store.project, b0.id, { x: 2, y: 0 }, 'luva');
    expect(aplicarPlanoTrecho(ctx.env, plano, 'Dividir').ok).toBe(true);
    expect(barras(ctx)).toHaveLength(3);
    expect(pecasDe(ctx, '_luva')).toHaveLength(2);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('ponto na emenda: abre a emenda (a luva sai e as duas barras ficam com a ponta livre)', () => {
    const ctx = redeReta(ESG, 100, 10);
    const luva = pecasDe(ctx, '_luva')[0]!;
    const plano = planejarDivisao(ctx.store.project, barras(ctx)[0]!.id, { x: luva.x, y: luva.y }, 'luva');
    expect(plano.nota).toMatch(/Emenda aberta/);
    expect(aplicarPlanoTrecho(ctx.env, plano, 'Dividir').ok).toBe(true);
    expect(barras(ctx)).toHaveLength(2);
    expect(pecasDe(ctx, '_luva')).toHaveLength(0);
    expect(barras(ctx).every((c) => Object.keys(c.ligacoes ?? {}).length <= 1)).toBe(true);
    expect(sequenciaDe(ctx.store.project, barras(ctx)[0]!.id)!.barras).toHaveLength(1);
  });

  it('o clique do Dividir no vão da luva abre a emenda (ferramenta)', () => {
    const ctx = redeReta(ESG, 100, 10);
    const luva = pecasDe(ctx, '_luva')[0]!;
    ctx.env.say = () => {};
    const s = tool('split', ctx.env);
    clickAt(s, luva.x, luva.y);
    expect(pecasDe(ctx, '_luva')).toHaveLength(0);
    expect(barras(ctx)).toHaveLength(2);
  });

  it('abrir a emenda é um passo de desfazer', () => {
    const ctx = redeReta(ESG, 100, 10);
    const antes = foto(ctx);
    const luva = pecasDe(ctx, '_luva')[0]!;
    ctx.env.say = () => {};
    clickAt(tool('split', ctx.env), luva.x, luva.y);
    ctx.store.undo();
    expect(foto(ctx)).toBe(antes);
  });
});

describe('Deslocar, Paralelo e Copiar com sequências', () => {
  it('uma barra selecionada leva a sequência inteira (barras e luvas)', () => {
    const ctx = redeReta(ESG, 100, 10);
    const membros = membrosDe(ctx.store.project, [barras(ctx)[0]!.id]);
    expect(membros).toHaveLength(3);
  });

  it('Deslocar uma barra move o trecho lógico inteiro e a rede fica limpa', () => {
    const ctx = redeReta(ESG, 100, 10);
    const plano = planejarTransformacao(ctx.store.project, [barras(ctx)[0]!.id], { kind: 'translate', d: { x: 0, y: 2 } });
    expect(aplicarPlanoTrecho(ctx.env, plano, 'Deslocar').ok).toBe(true);
    expect(barras(ctx).every((c) => Math.abs(c.y - 2) < 1e-6)).toBe(true);
    expect(pecasDe(ctx, '_luva')).toHaveLength(1);
    expect(problemas(ctx.store.project)).toEqual([]);
  });

  it('Copiar copia a sequência inteira: 4 barras e 2 luvas, ligações internas refeitas', () => {
    const ctx = redeReta(ESG, 100, 10);
    const plano = planejarCopia(ctx.store.project, [barras(ctx)[0]!.id], { kind: 'translate', d: { x: 0, y: 2 } });
    expect(aplicarPlanoTrecho(ctx.env, plano, 'Copiar').ok).toBe(true);
    expect(barras(ctx)).toHaveLength(4);
    expect(pecasDe(ctx, '_luva')).toHaveLength(2);
    const nova = barras(ctx).find((c) => Math.abs(c.y - 2) < 1e-6)!;
    expect(sequenciaDe(ctx.store.project, nova.id)!.barras).toHaveLength(2);
  });
});

describe('Verificar rede e leitura da sequência', () => {
  it('a Verificar rede não acusa as emendas como erro (10, 13 e 25 m)', () => {
    for (const m of [10, 13, 25]) {
      const ctx = redeReta(ESG, 100, m);
      expect(problemas(ctx.store.project)).toEqual([]);
    }
  });

  it('dois trechos colineares do mesmo DN emendados pelo traçado formam sequência de 2 barras com luva', () => {
    const { ctx, t } = preparar(ESG, 100, 0.5);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    clickAt(t, 4, 0);
    t.cancel();
    expect(sequenciaDe(ctx.store.project, barras(ctx)[0]!.id)!.barras).toHaveLength(2);
    expect(pecasDe(ctx, '_luva')).toHaveLength(1);
  });

  it('as pontas de fora da sequência acompanham: esticar com joelho na ponta leva o joelho', () => {
    const { ctx, t } = preparar(ESG, 100, 0.5);
    clickAt(t, 0, 0);
    clickAt(t, 10, 0);
    clickAt(t, 10, 3);
    t.cancel();
    const primeira = barras(ctx).sort((a, b) => a.x - b.x)[0]!;
    const r = aplicarComprimento(amb(ctx), primeira.id, 12000, 'b');
    expect(r.ok).toBe(true);
    expect(barras(ctx).filter((c) => c.familyId === ESG).length).toBeGreaterThanOrEqual(3);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
});
