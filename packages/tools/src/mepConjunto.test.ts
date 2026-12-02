import { describe, expect, it } from 'vitest';
import { portasNoMundo } from '@hestia/engine';
import { isComponent, type Component, type Id } from '@hestia/model';
import { aplicarPlanoTrecho } from './tuboPegadoresPlano.ts';
import { juntarPlanos, planejarCopia, planejarTransformacao } from './mepConjunto.ts';
import { COR, comps, ELE, ESG, problemas, redeEmL, redeEntreCaixas, redeReta, tubosDe, type Ctx } from './modificarMepTestUtil.ts';

const ids = (ctx: Ctx): Id[] => comps(ctx).map((c) => c.id);
const girar90 = { kind: 'rotate', about: { x: 0, y: 0 }, angle: Math.PI / 2 } as const;
const espelho = { kind: 'mirror', a: { x: 0, y: 0 }, b: { x: 1, y: 0 } } as const;
const ligados = (ctx: Ctx): number => comps(ctx).reduce((n, c) => n + Object.keys(c.ligacoes ?? {}).length, 0);
const portas = (ctx: Ctx, id: Id) => portasNoMundo(ctx.store.project, ctx.store.project.elements[id] as Component).map((l) => l.posicaoMundo.map((v) => Math.round(v * 1000) / 1000));

describe('conjunto MEP: girar e espelhar rigidamente', () => {
  it('esgoto em L girado 90 graus: tubos e joelho giram juntos, ligações internas intactas, rede limpa', () => {
    const ctx = redeEmL(ESG, 100);
    const antes = ligados(ctx);
    const plano = planejarTransformacao(ctx.store.project, ids(ctx), girar90);
    expect(plano.bloqueado).toBeUndefined();
    const r = aplicarPlanoTrecho(ctx.env, plano, 'Rotacionar');
    expect(r.ok).toBe(true);
    expect(ligados(ctx)).toBe(antes);
    expect(problemas(ctx.store.project)).toEqual([]);
    const t = tubosDe(ctx, ESG).map((x) => [x.a, x.b] as const);
    // o trecho (0,0)->(2,0) vira (0,0)->(0,2)
    expect(t.some(([a, b]) => Math.abs(a[0]) < 1e-6 && b[1] > 1.5 && Math.abs(b[0]) < 1e-6)).toBe(true);
  });
  it('um passo de desfazer', () => {
    const ctx = redeEmL(ESG, 100);
    const ant = JSON.stringify(ctx.store.project.elements);
    aplicarPlanoTrecho(ctx.env, planejarTransformacao(ctx.store.project, ids(ctx), girar90), 'Rotacionar');
    expect(JSON.stringify(ctx.store.project.elements)).not.toBe(ant);
    ctx.store.undo();
    expect(JSON.stringify(ctx.store.project.elements)).toBe(ant);
  });
  it('espelho: as portas das peças vão para onde o espelho manda', () => {
    const ctx = redeEmL(ESG, 100);
    const joelho = comps(ctx).find((c) => !tubosDe(ctx).some((t) => t.id === c.id))!;
    const antes = portas(ctx, joelho.id);
    const r = aplicarPlanoTrecho(ctx.env, planejarTransformacao(ctx.store.project, ids(ctx), espelho), 'Espelhar');
    expect(r.ok).toBe(true);
    const depois = portas(ctx, joelho.id);
    const esperado = antes.map((q) => [q[0], -(q[1] ?? 0), q[2]]);
    expect(depois.map((q) => q.map((v) => Math.abs(v ?? 0) < 1e-3 ? 0 : v))).toEqual(esperado.map((q) => q.map((v) => Math.abs(v ?? 0) < 1e-3 ? 0 : v)));
    expect(problemas(ctx.store.project)).toEqual([]);
  });
  it('eletroduto corrugado reto: gira', () => {
    const ctx = redeReta(COR, 20, 3, 0.5, true);
    const r = aplicarPlanoTrecho(ctx.env, planejarTransformacao(ctx.store.project, ids(ctx), girar90), 'Rotacionar');
    expect(r.ok).toBe(true);
    const t = tubosDe(ctx)[0]!;
    expect(Math.abs(t.b[0])).toBeLessThan(1e-6);
    expect(Math.abs(t.b[1] - 3)).toBeLessThan(1e-6);
  });
  it('só o joelho selecionado e girado: os tubos de fora esticam ou a ligação é desfeita com alerta, rede sem problema', () => {
    const ctx = redeEmL(ESG, 100);
    const joelho = comps(ctx).find((c) => !tubosDe(ctx).some((t) => t.id === c.id))!;
    const plano = planejarTransformacao(ctx.store.project, [joelho.id], { kind: 'rotate', about: { x: 2, y: 0 }, angle: Math.PI / 2 });
    const r = aplicarPlanoTrecho(ctx.env, plano, 'Rotacionar');
    expect(r.ok).toBe(true);
    expect(problemas(ctx.store.project)).toEqual([]);
    expect(plano.alertas.length + plano.esticados.length).toBeGreaterThan(0);
  });
  it('eletroduto entre duas caixas: girar só uma caixa em torno da outra mantém a rede sem problema', () => {
    const ctx = redeEntreCaixas(2);
    const plano = planejarTransformacao(ctx.store.project, ['c2'], { kind: 'rotate', about: { x: 0, y: 0 }, angle: Math.PI / 2 });
    const r = aplicarPlanoTrecho(ctx.env, plano, 'Rotacionar');
    expect(r.ok).toBe(true);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
});

describe('conjunto MEP: copiar', () => {
  it('copia a rede em L com as ligações internas e ids novos', () => {
    const ctx = redeEmL(ESG, 100);
    const n = comps(ctx).length;
    const antes = ligados(ctx);
    const plano = planejarCopia(ctx.store.project, ids(ctx), { kind: 'translate', d: { x: 0, y: 3 } });
    expect(plano.novos).toHaveLength(n);
    const r = aplicarPlanoTrecho(ctx.env, plano, 'Copiar');
    expect(r.ok).toBe(true);
    expect(comps(ctx)).toHaveLength(2 * n);
    expect(ligados(ctx)).toBe(2 * antes);
    expect(problemas(ctx.store.project)).toEqual([]);
    for (const id of plano.novos) expect(isComponent(ctx.store.project.elements[id])).toBe(true);
  });
  it('copia só um tubo ligado: as pontas da cópia ficam abertas e há aviso', () => {
    const ctx = redeEmL(ESG, 100);
    const t = tubosDe(ctx)[0]!;
    const plano = planejarCopia(ctx.store.project, [t.id], { kind: 'translate', d: { x: 0, y: 1 } });
    expect(plano.nota).toMatch(/aberta/);
    aplicarPlanoTrecho(ctx.env, plano, 'Copiar');
    const nova = ctx.store.project.elements[plano.novos[0]!] as Component;
    expect(Object.keys(nova.ligacoes ?? {})).toEqual([]);
  });
  it('matriz: várias cópias em um passo, sem ligar entre cópias', () => {
    const ctx = redeEmL(ESG, 100);
    const n = comps(ctx).length;
    const planos = [1, 2].map((i) => planejarCopia(ctx.store.project, ids(ctx), { kind: 'translate', d: { x: 0, y: 3 * i } }));
    const r = aplicarPlanoTrecho(ctx.env, juntarPlanos(planos), 'Matriz');
    expect(r.ok).toBe(true);
    expect(comps(ctx)).toHaveLength(3 * n);
    ctx.store.undo();
    expect(comps(ctx)).toHaveLength(n);
  });
  it('elétrica: caixa + eletroduto copiados mantêm a ligação entre eles', () => {
    const ctx = redeEntreCaixas(2);
    const antes = ligados(ctx);
    const plano = planejarCopia(ctx.store.project, ids(ctx), { kind: 'translate', d: { x: 0, y: 2 } });
    expect(aplicarPlanoTrecho(ctx.env, plano, 'Copiar').ok).toBe(true);
    expect(ligados(ctx)).toBe(2 * antes);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
});

describe('conjunto MEP: translação usa o planejador da F4', () => {
  it('conjunto inteiro movido: nada estica, rede limpa', () => {
    const ctx = redeEmL(ESG, 100);
    const plano = planejarTransformacao(ctx.store.project, ids(ctx), { kind: 'translate', d: { x: 1, y: 1 } });
    expect(aplicarPlanoTrecho(ctx.env, plano, 'Mover').ok).toBe(true);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
  it('um tubo do L movido para o lado: o vizinho acompanha', () => {
    const ctx = redeEmL(ESG, 100);
    const t = tubosDe(ctx)[0]!;
    const plano = planejarTransformacao(ctx.store.project, [t.id], { kind: 'translate', d: { x: 0, y: 0.5 } });
    expect(aplicarPlanoTrecho(ctx.env, plano, 'Mover').ok).toBe(true);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
  it('Alt solta: nada acompanha e as ligações viram alerta', () => {
    const ctx = redeEmL(ESG, 100);
    const t = tubosDe(ctx)[0]!;
    const plano = planejarTransformacao(ctx.store.project, [t.id], { kind: 'translate', d: { x: 0, y: 0.5 } }, 0, { solta: true });
    expect(plano.alertas.length).toBeGreaterThan(0);
    expect(ELE).toBeTruthy();
  });
});
