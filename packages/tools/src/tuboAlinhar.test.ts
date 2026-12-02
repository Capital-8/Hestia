import { beforeEach, describe, expect, it } from 'vitest';
import { drawWall } from './testEnv.ts';
import { opcoesTubo } from './tuboTool.ts';
import { opcoesEletroduto } from './eletrodutoTool.ts';
import { clickAt, P, tool } from './testEnv.ts';
import { COR, ELE, ESG, preparar, problemas, redeEmL, tubosDe, type Ctx } from './modificarMepTestUtil.ts';

/* Ficha F6a, PARTE 2, item 2: Alinhar sobre tubo e eletroduto (cota, eixo, ponta). */

beforeEach(() => { opcoesTubo.declividade = 0; opcoesEletroduto.declividade = 0; });
const foto = (ctx: Ctx): string => JSON.stringify(ctx.store.project.elements);

/** Dois trechos paralelos: A em y = 0 (cota za) e B em y = 2 (cota zb). */
function dois(fam: string, dn: number, za: number, zb: number, eletrico = false): Ctx {
  const { ctx, t } = preparar(fam, dn, za, eletrico);
  clickAt(t, 0, 0);
  clickAt(t, 3, 0);
  t.cancel();
  if (eletrico) opcoesEletroduto.z = zb;
  else opcoesTubo.z = zb;
  clickAt(t, 0, 2);
  clickAt(t, 3, 2);
  t.cancel();
  return ctx;
}

const zDe = (ctx: Ctx, y: number): number => tubosDe(ctx).find((t) => Math.abs(t.a[1] - y) < 1e-6 || Math.abs(t.b[1] - y) < 1e-6)!.a[2];

function alinhar(ctx: Ctx, ref: [number, number], alvo: [number, number], mod: Partial<{ shift: boolean; ctrl: boolean; alt: boolean }> = {}): string[] {
  const falas: string[] = [];
  ctx.env.say = (m: string) => { falas.push(m); };
  const t = tool('align', ctx.env);
  clickAt(t, ref[0], ref[1]);
  clickAt(t, alvo[0], alvo[1], mod);
  return falas;
}

describe('Alinhar cota', () => {
  it('esgoto: o segundo trecho vai à cota do primeiro, rede limpa', () => {
    const ctx = dois(ESG, 100, 0.5, 0.8);
    alinhar(ctx, [1.5, 0], [1.5, 2]);
    expect(zDe(ctx, 2)).toBeCloseTo(0.5, 5);
    expect(zDe(ctx, 0)).toBeCloseTo(0.5, 5);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
  it('eletroduto rígido', () => {
    const ctx = dois(ELE, 20, 0.5, 0.9, true);
    alinhar(ctx, [1.5, 0], [1.5, 2]);
    expect(zDe(ctx, 2)).toBeCloseTo(0.5, 5);
  });
  it('corrugado', () => {
    const ctx = dois(COR, 20, 0.5, 0.9, true);
    alinhar(ctx, [1.5, 0], [1.5, 2]);
    expect(zDe(ctx, 2)).toBeCloseTo(0.5, 5);
  });
  it('um passo de desfazer', () => {
    const ctx = dois(ESG, 100, 0.5, 0.8);
    const ant = foto(ctx);
    alinhar(ctx, [1.5, 0], [1.5, 2]);
    expect(foto(ctx)).not.toBe(ant);
    ctx.store.undo();
    expect(foto(ctx)).toBe(ant);
  });
  it('mesma cota: não grava e diz que já está', () => {
    const ctx = dois(ESG, 100, 0.5, 0.5);
    const ant = foto(ctx);
    const falas = alinhar(ctx, [1.5, 0], [1.5, 2]);
    expect(foto(ctx)).toBe(ant);
    expect(falas.join(' ')).toMatch(/já está/);
  });
  it('trecho do L ligado ao joelho: o tubo horizontal não inclina; a ligação é desfeita com alerta e a rede fica limpa', () => {
    const ctx = redeEmL(ESG, 100);
    const alertas: string[] = [];
    ctx.env.alert = (m) => { alertas.push(m); };
    const t = tool('align', ctx.env);
    t.move(P(0.5, 0));
    expect(t.type?.('0.7')).toBe(true);
    expect(alertas.join(' ')).toMatch(/desfeita/);
    expect(problemas(ctx.store.project)).toEqual([]);
    expect(tubosDe(ctx)[0]!.a[2]).toBeCloseTo(0.7, 5);
  });
  it('nível digitado: alinha o trecho sob o cursor à cota', () => {
    const ctx = dois(ESG, 100, 0.5, 0.8);
    const t = tool('align', ctx.env);
    t.move(P(1.5, 2));
    expect(t.inputPrompt()).toMatch(/nível/);
    expect(t.type?.('0.6')).toBe(true);
    expect(zDe(ctx, 2)).toBeCloseTo(0.6, 5);
  });
  it('prévia viva da cota: fantasma do trecho na cota da referência', () => {
    const ctx = dois(ESG, 100, 0.5, 0.8);
    const t = tool('align', ctx.env);
    clickAt(t, 1.5, 0);
    t.move(P(1.5, 2));
    expect(t.preview().length).toBeGreaterThan(1);
  });
});

describe('Alinhar eixo em planta', () => {
  it('Shift: o trecho anda de lado até o eixo da referência', () => {
    const ctx = dois(ESG, 100, 0.5, 0.5);
    alinhar(ctx, [1.5, 0], [1.5, 2], { shift: true });
    expect(tubosDe(ctx).every((t) => Math.abs(t.a[1]) < 1e-6 && Math.abs(t.b[1]) < 1e-6)).toBe(true);
  });
  it('parede como referência: o tubo vai para o eixo da parede', () => {
    const { ctx, t } = preparar(ESG, 100, 0.5);
    clickAt(t, 0, 1);
    clickAt(t, 3, 1);
    t.cancel();
    drawWall(ctx.env, [0, 3], [4, 3]);
    const a = tool('align', ctx.env);
    clickAt(a, 2, 3);
    clickAt(a, 1.5, 1);
    expect(tubosDe(ctx).every((x) => Math.abs(x.a[1] - 3) < 0.2)).toBe(true);
    expect(Math.abs(tubosDe(ctx)[0]!.a[1] - 1)).toBeGreaterThan(0.1);
  });
  it('eixos não paralelos: bloqueia com motivo', () => {
    const { ctx, t } = preparar(ESG, 100, 0.5);
    clickAt(t, 0, 0);
    clickAt(t, 3, 0);
    t.cancel();
    clickAt(t, 5, 0);
    clickAt(t, 5, 3);
    t.cancel();
    const ant = foto(ctx);
    const falas = alinhar(ctx, [1.5, 0], [5, 1.5], { shift: true });
    expect(foto(ctx)).toBe(ant);
    expect(falas.join(' ')).toMatch(/não são paralelos/);
  });
});

describe('Alinhar ponta', () => {
  it('trecho inclinado (declividade): a ponta mais perto vai à cota da referência, rede limpa', () => {
    const { ctx, t } = preparar(ESG, 100, 0.5);
    opcoesTubo.declividade = 0.01;
    clickAt(t, 0, 2);
    clickAt(t, 3, 2);
    t.cancel();
    opcoesTubo.declividade = 0;
    clickAt(t, 0, 0);
    clickAt(t, 3, 0);
    t.cancel();
    const alvo0 = tubosDe(ctx).find((x) => Math.abs(x.a[1] - 2) < 1e-6)!;
    const zFim = Math.max(alvo0.a[2], alvo0.b[2]);
    alinhar(ctx, [1.5, 0], [0.1, 2], { ctrl: true });
    const alvo = tubosDe(ctx).find((x) => Math.abs(x.a[1] - 2) < 1e-6)!;
    const alta = alvo.a[0] < alvo.b[0] ? alvo.a : alvo.b;
    expect(Math.abs(alta[2] - zFim) < 1e-9 || Math.abs(Math.min(alvo.a[2], alvo.b[2]) - 0.5) < 1e-6).toBe(true);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
  it('trecho horizontal sem declividade: bloqueia com motivo e sugere alinhar o trecho inteiro, sem gravar', () => {
    const ctx = dois(ESG, 100, 0.5, 0.8);
    const ant = foto(ctx);
    const falas = alinhar(ctx, [1.5, 0], [2.9, 2], { ctrl: true });
    expect(foto(ctx)).toBe(ant);
    expect(falas.join(' ')).toMatch(/Bloqueado.*alinhe a cota do trecho inteiro/);
  });
});
