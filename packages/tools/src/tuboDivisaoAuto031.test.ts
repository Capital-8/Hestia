import { beforeEach, describe, expect, it } from 'vitest';
import { categoriaDaFamilia, quantitativosHidraulicosDoProjeto, quantitativosMepDoProjeto } from '@hestia/engine';
import { isComponent, type Component } from '@hestia/model';
import { ehFamiliaDeTuboContinuo, opcoesTubo } from './tuboTool.ts';
import { clickAt, makeEnv, tool } from './testEnv.ts';
import type { PointerInfo } from './types.ts';

/* Ficha 031 tubo-divisao-auto: o trecho que passa do comprimento comercial/máximo da família é dividido automaticamente em segmentos
 * (luva quando o catálogo tem a peça; bolsa direta ou sem peça no tubo contínuo), com aviso discreto, em planta, 3D, prumada e
 * diagonal, num passo de desfazer, e refletido nos quantitativos. O pontalete de entrada não é tubo contínuo. */

const comps = (ctx: ReturnType<typeof makeEnv>): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);
const daFamilia = (ctx: ReturnType<typeof makeEnv>, id: string): Component[] => comps(ctx).filter((c) => c.familyId === id);
const categoria = (id: string) => categoriaDaFamilia(id)?.categoria ?? null;
const pecas = (ctx: ReturnType<typeof makeEnv>): Component[] => comps(ctx).filter((c) => categoria(c.familyId) !== null);

function ambiente(familia: string, dn = 100) {
  const ctx = makeEnv();
  ctx.env.gridStep = () => 0.01;
  const msgs: string[] = [];
  ctx.env.say = (m: string) => { msgs.push(m); };
  ctx.env.options().componentFamilyId = familia;
  opcoesTubo.dn = dn;
  opcoesTubo.z = 0.5;
  opcoesTubo.declividade = 0;
  opcoesTubo.modoCota = 'subir_primeiro';
  return { ctx, msgs, t: tool('tubo', ctx.env) };
}

const ptr = (origem: readonly [number, number, number]): PointerInfo => ({
  raw: { x: origem[0], y: origem[1] },
  shift: false,
  ctrl: false,
  alt: false,
  ray3d: { origem, direcao: [0, 0, -1] },
});

beforeEach(() => {
  opcoesTubo.dn = 100;
  opcoesTubo.z = 0.5;
  opcoesTubo.declividade = 0;
  opcoesTubo.modoCota = 'subir_primeiro';
});

describe('divisão automática por comprimento na ferramenta Tubo', () => {
  it('duto redondo de 7 m vira 2 segmentos iguais com luva, com aviso e sem bloquear', () => {
    const { ctx, msgs, t } = ambiente('fam_duto_redondo', 100);
    clickAt(t, 0, 0);
    clickAt(t, 7, 0);
    const tubos = daFamilia(ctx, 'fam_duto_redondo');
    expect(tubos).toHaveLength(2);
    const comprimentos = tubos.map((c) => Number(c.values?.P)).sort((a, b) => a - b);
    expect(comprimentos[0]).toBeCloseTo(3450, 0);
    expect(comprimentos[1]).toBeCloseTo(3450, 0);
    expect(pecas(ctx)).toHaveLength(1);
    expect(categoria(pecas(ctx)[0]!.familyId)).toBe('luva');
    expect(msgs.some((m) => m.startsWith('Bloqueado:'))).toBe(false);
    expect(msgs.join(' ')).toMatch(/trecho dividido em 2 segmentos/);
    ctx.store.undo();
    expect(comps(ctx)).toHaveLength(0);
  });

  it('duto retangular de 7 m também é dividido em 2 segmentos iguais com luva e desfaz num passo', () => {
    const { ctx, msgs, t } = ambiente('fam_duto_retangular', 100);
    clickAt(t, 0, 0);
    clickAt(t, 7, 0);
    const tubos = daFamilia(ctx, 'fam_duto_retangular');
    expect(tubos).toHaveLength(2);
    expect(tubos.map((c) => Number(c.values?.P)).sort((a, b) => a - b).map((v) => Math.round(v))).toEqual([3450, 3450]);
    expect(pecas(ctx)).toHaveLength(1);
    expect(categoria(pecas(ctx)[0]!.familyId)).toBe('luva');
    expect(msgs.join(' ')).toMatch(/trecho dividido em 2 segmentos/);
    expect(msgs.some((m) => m.startsWith('Bloqueado:'))).toBe(false);
    ctx.store.undo();
    expect(comps(ctx)).toHaveLength(0);
  });

  it('eletroduto rígido de 7 m vira 2 segmentos com 1 luva da biblioteca, sem bloquear', () => {
    const { ctx, msgs, t } = ambiente('fam_eletrica_tubo_corte', 25);
    clickAt(t, 0, 0);
    clickAt(t, 7, 0);
    expect(daFamilia(ctx, 'fam_eletrica_tubo_corte')).toHaveLength(2);
    const conexoes = pecas(ctx);
    expect(conexoes).toHaveLength(1);
    expect(categoria(conexoes[0]!.familyId)).toBe('luva');
    expect(msgs.some((m) => m.startsWith('Bloqueado:'))).toBe(false);
    expect(msgs.join(' ')).toMatch(/trecho dividido em 2 segmentos/);
    ctx.store.undo();
    expect(comps(ctx)).toHaveLength(0);
  });

  it('tubo contínuo com bolsa e ponta (esgoto PVC) de 7 m vira 2 segmentos sem peça', () => {
    const { ctx, msgs, t } = ambiente('fam_pvc_esgoto_tubo', 100);
    clickAt(t, 0, 0);
    clickAt(t, 7, 0);
    expect(daFamilia(ctx, 'fam_pvc_esgoto_tubo')).toHaveLength(2);
    expect(pecas(ctx)).toHaveLength(0);
    expect(msgs.join(' ')).toMatch(/trecho dividido em 2 segmentos/);
    expect(msgs.join(' ')).toMatch(/bolsa direta|sem peça/);
    expect(msgs.some((m) => m.startsWith('Bloqueado:'))).toBe(false);
  });

  it('resto curto é redistribuído para não ficar abaixo do mínimo da família (eletrocalha de 6,02 m com mínimo 50 mm)', () => {
    const { ctx, msgs, t } = ambiente('fam_eletrocalha_perfurada_reta', 100);
    clickAt(t, 0, 0);
    clickAt(t, 6.02, 0);
    const tubos = daFamilia(ctx, 'fam_eletrocalha_perfurada_reta');
    expect(tubos).toHaveLength(2);
    for (const c of tubos) expect(Number(c.values?.L)).toBeCloseTo(3010, 0);
    expect(pecas(ctx)).toHaveLength(0);
    expect(msgs.join(' ')).toMatch(/trecho dividido em 2 segmentos/);
    expect(msgs.join(' ')).toMatch(/sem peça/);
  });

  it('trecho de 13 m vira 3 segmentos com 2 luvas e o aviso diz 3 segmentos', () => {
    const { ctx, msgs, t } = ambiente('fam_pvc_soldavel_tubo_corte', 25);
    clickAt(t, 0, 0);
    clickAt(t, 13, 0);
    expect(daFamilia(ctx, 'fam_pvc_soldavel_tubo_corte')).toHaveLength(3);
    expect(pecas(ctx).filter((c) => categoria(c.familyId) === 'luva')).toHaveLength(2);
    expect(msgs.join(' ')).toMatch(/trecho dividido em 3 segmentos/);
    ctx.store.undo();
    expect(comps(ctx)).toHaveLength(0);
  });
});

describe('divisão automática em prumada vertical, diagonal e 3D', () => {
  it('prumada vertical de 7 m é dividida em 2 segmentos verticais com luva, e desfaz tudo em um passo', () => {
    const { ctx, msgs, t } = ambiente('fam_pvc_esgoto_tubo_corte', 100);
    opcoesTubo.z = 0;
    clickAt(t, 0, 0);
    opcoesTubo.z = 7;
    clickAt(t, 0, 0);
    const tubos = daFamilia(ctx, 'fam_pvc_esgoto_tubo_corte');
    expect(tubos).toHaveLength(2);
    for (const c of tubos) {
      expect(Math.abs(c.inclinacao?.[0] ?? 0)).toBeLessThan(1e-6);
      expect(Number(c.values?.L)).toBeLessThanOrEqual(6000 + 1e-6);
    }
    expect(pecas(ctx).filter((c) => categoria(c.familyId) === 'luva')).toHaveLength(1);
    expect(msgs.join(' ')).toMatch(/trecho dividido em 2 segmentos/);
    expect(msgs.some((m) => m.startsWith('Bloqueado:'))).toBe(false);
    ctx.store.undo();
    expect(comps(ctx)).toHaveLength(0);
  });

  it('diagonal de 45° com 7,07 m é dividida em 2 segmentos inclinados com luva', () => {
    const { ctx, msgs, t } = ambiente('fam_pvc_soldavel_tubo_corte', 25);
    opcoesTubo.modoCota = 'diagonal';
    opcoesTubo.z = 0;
    clickAt(t, 0, 0);
    opcoesTubo.z = 5;
    clickAt(t, 5, 0);
    const tubos = daFamilia(ctx, 'fam_pvc_soldavel_tubo_corte');
    expect(tubos).toHaveLength(2);
    for (const c of tubos) {
      expect(Math.abs((c.inclinacao?.[0] ?? 0) - Math.PI / 4)).toBeLessThan(1e-4);
      expect(Number(c.values?.L)).toBeLessThanOrEqual(6000 + 1e-6);
    }
    expect(pecas(ctx)).toHaveLength(1);
    expect(categoria(pecas(ctx)[0]!.familyId)).toBe('luva');
    expect(msgs.join(' ')).toMatch(/trecho dividido em 2 segmentos/);
    expect(msgs.some((m) => m.startsWith('Bloqueado:'))).toBe(false);
  });

  it('traçado 3D de 7 m é dividido em 2 segmentos com luva e sem bloquear', () => {
    const { ctx, msgs, t } = ambiente('fam_pvc_soldavel_tubo_corte', 25);
    t.click(ptr([0, 0, 5]));
    t.move(ptr([7, 0, 5]));
    t.click(ptr([7, 0, 5]));
    expect(daFamilia(ctx, 'fam_pvc_soldavel_tubo_corte')).toHaveLength(2);
    expect(pecas(ctx)).toHaveLength(1);
    expect(categoria(pecas(ctx)[0]!.familyId)).toBe('luva');
    expect(msgs.join(' ')).toMatch(/trecho dividido em 2 segmentos/);
    expect(msgs.some((m) => m.startsWith('Bloqueado:'))).toBe(false);
    ctx.store.undo();
    expect(comps(ctx)).toHaveLength(0);
  });
});

describe('quantitativo e pontalete', () => {
  it('o quantitativo hidráulico e o MEP contam os segmentos e a luva da divisão automática', () => {
    const { ctx, t } = ambiente('fam_pvc_soldavel_tubo_corte', 25);
    clickAt(t, 0, 0);
    clickAt(t, 7, 0);
    const q = quantitativosHidraulicosDoProjeto(ctx.store.project);
    expect(q.tubos).toHaveLength(1);
    expect(q.tubos[0]!.bitola).toBe(25);
    expect(q.tubos[0]!.trechos).toBe(2);
    expect(q.luvasDeEmenda).toBe(1);
    expect(q.conexoes.find((c) => c.categoria === 'luva')?.quantidade).toBe(1);
    const qm = quantitativosMepDoProjeto(ctx.store.project);
    expect(qm.tubulacao).toHaveLength(1);
    expect(qm.tubulacao[0]!.trechos).toBe(2);
    expect(qm.conexoesTubo.find((c) => c.familiaId.includes('luva'))?.quantidade).toBe(1);
  });

  it('o pontalete de entrada não é tubo contínuo e não é traçado pela ferramenta Tubo', () => {
    expect(ehFamiliaDeTuboContinuo('fam_eletroduto_entrada_pontalete')).toBe(false);
    expect(ehFamiliaDeTuboContinuo('fam_duto_redondo')).toBe(true);
    const { ctx, msgs, t } = ambiente('fam_eletroduto_entrada_pontalete', 100);
    clickAt(t, 0, 0);
    clickAt(t, 3, 0);
    expect(comps(ctx)).toHaveLength(0);
    expect(msgs.join(' ')).toMatch(/não é um trecho contínuo/);
  });
});
