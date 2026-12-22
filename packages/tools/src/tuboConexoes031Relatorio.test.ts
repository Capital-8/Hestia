import { beforeEach, describe, expect, it } from 'vitest';
import { diagnosticarRede } from '@hestia/engine';
import { familiaDaBiblioteca, isComponent, type Component, type Familia } from '@hestia/model';
import { opcoesTubo } from './tuboTool.ts';
import { clickAt, makeEnv, tool } from './testEnv.ts';
import type { PointerInfo } from './types.ts';

/*
 * Ficha hidro-conexoes (031): os casos exatos da conferência visual do relatório de tubos, com as famílias reais da biblioteca
 * (água fria soldável DN 25/20 e esgoto PVC DN 50/100): joelho 45° na quina de 45°, redução na troca de DN e tê/junção 45°
 * na derivação do meio de um trecho de esgoto.
 */

const AGUA = 'fam_pvc_soldavel_tubo_corte';
const ESGOTO = 'fam_pvc_esgoto_tubo_corte';
const JOELHO45_AGUA = 'fam_pvc_soldavel_joelho45';
const JOELHO90_AGUA = 'fam_pvc_soldavel_joelho90';
const JOELHO45_ESGOTO = 'fam_pvc_esgoto_joelho45';
const JOELHO90_ESGOTO = 'fam_pvc_esgoto_joelho90';
const REDUCAO_AGUA = 'fam_pvc_soldavel_luva_reducao';
const REDUCAO_ESGOTO = 'fam_pvc_esgoto_reducao_excentrica';
const TE_ESGOTO = 'fam_pvc_esgoto_te';
const JUNCAO45_ESGOTO = 'fam_pvc_esgoto_juncao45';

type Ctx = ReturnType<typeof makeEnv>;
const comps = (ctx: Ctx): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);
const porFamilia = (ctx: Ctx, id: string): Component[] => comps(ctx).filter((c) => c.familyId === id);
const problemas = (ctx: Ctx) => diagnosticarRede(ctx.store.project).filter((d) => ['conexao_afastada', 'incompativel', 'conexao_invalida', 'conexoes_coladas', 'ligacao_incompativel', 'dn_incoerente'].includes(d.codigo));
const ligacoesDe = (c: Component): number => Object.keys(c.ligacoes ?? {}).filter((k) => (c.ligacoes?.[k]?.componenteId ?? '') !== '').length;

function ambiente(familia: string, dn: number): Ctx {
  const ctx = makeEnv();
  ctx.env.gridStep = () => 0.01;
  ctx.env.say = () => {};
  ctx.env.options().componentFamilyId = familia;
  opcoesTubo.dn = dn;
  opcoesTubo.z = 0.5;
  opcoesTubo.declividade = 0;
  opcoesTubo.modoCota = 'subir_primeiro';
  return ctx;
}

function trecho(ctx: Ctx, a: readonly [number, number], b: readonly [number, number]): void {
  const t = tool('tubo', ctx.env);
  clickAt(t, a[0], a[1]);
  clickAt(t, b[0], b[1]);
  t.cancel();
}

const ptr = (origem: readonly [number, number, number]): PointerInfo => ({
  raw: { x: origem[0], y: origem[1] },
  shift: false,
  ctrl: false,
  alt: false,
  ray3d: { origem, direcao: [0, 0, -1] },
});

const CODIGO_REDUCAO: Record<string, Record<string, number>> = {
  fam_pvc_esgoto_reducao_excentrica: { '50x100': 655, '100x50': 655 },
  fam_pvc_soldavel_luva_reducao: { '25x20': 450, '20x25': 450 },
};

function confereReducao(ctx: Ctx, familiaId: string, par: string): void {
  const reducoes = porFamilia(ctx, familiaId);
  expect(reducoes).toHaveLength(1);
  const r = reducoes[0] as Component;
  expect(ligacoesDe(r)).toBe(2);
  const fam = familiaDaBiblioteca(familiaId) as Familia;
  if (fam.parametros.some((p) => p.id === 'COD')) {
    expect(r.values?.COD).toBe(CODIGO_REDUCAO[familiaId]?.[par]);
  } else {
    expect(r.values?.DN).toBe(Number(par.split('x')[0]));
    expect(r.values?.DN2).toBe(Number(par.split('x')[1]));
  }
  expect(problemas(ctx)).toEqual([]);
}

beforeEach(() => {
  opcoesTubo.dn = 25;
  opcoesTubo.z = 0.5;
  opcoesTubo.declividade = 0;
  opcoesTubo.modoCota = 'subir_primeiro';
});

describe('relatório: quina de 45° gera joelho 45° (água e esgoto)', () => {
  it('água fria soldável DN 25: quina de 45° em planta gera joelho 45°, não joelho 90°', () => {
    const ctx = ambiente(AGUA, 25);
    const t = tool('tubo', ctx.env);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    clickAt(t, 4, 2);
    const j45 = porFamilia(ctx, JOELHO45_AGUA);
    expect(j45).toHaveLength(1);
    expect(porFamilia(ctx, JOELHO90_AGUA)).toHaveLength(0);
    expect(ligacoesDe(j45[0] as Component)).toBe(2);
    expect(j45[0]?.values?.DN).toBe(25);
    expect(problemas(ctx)).toEqual([]);
  });

  it('esgoto PVC DN 50: quina de 45° em planta gera joelho 45°, não joelho 90°', () => {
    const ctx = ambiente(ESGOTO, 50);
    const t = tool('tubo', ctx.env);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    clickAt(t, 4, 2);
    const j45 = porFamilia(ctx, JOELHO45_ESGOTO);
    expect(j45).toHaveLength(1);
    expect(porFamilia(ctx, JOELHO90_ESGOTO)).toHaveLength(0);
    expect(ligacoesDe(j45[0] as Component)).toBe(2);
    expect(j45[0]?.values?.DN).toBe(50);
    expect(problemas(ctx)).toEqual([]);
  });

  it('quina vertical → diagonal (e diagonal → vertical) a 45° gera joelho 45° (água DN 25 e esgoto DN 50)', () => {
    for (const [familia, dn, j45, j90] of [
      [AGUA, 25, JOELHO45_AGUA, JOELHO90_AGUA],
      [ESGOTO, 50, JOELHO45_ESGOTO, JOELHO90_ESGOTO],
    ] as const) {
      const a = ambiente(familia, dn);
      const ta = tool('tubo', a.env);
      clickAt(ta, 0, 0);
      clickAt(ta, 0, 2);
      clickAt(ta, Math.SQRT2, 2 + Math.SQRT2);
      expect(porFamilia(a, j45)).toHaveLength(1);
      expect(porFamilia(a, j90)).toHaveLength(0);

      const b = ambiente(familia, dn);
      const tb = tool('tubo', b.env);
      clickAt(tb, 0, 0);
      clickAt(tb, 2, 0);
      clickAt(tb, 2 + Math.SQRT2, Math.SQRT2);
      clickAt(tb, 2 + Math.SQRT2, Math.SQRT2 + 2);
      expect(porFamilia(b, j45)).toHaveLength(2);
      expect(porFamilia(b, j90)).toHaveLength(0);
      expect(problemas(b)).toEqual([]);
    }
  });

  it('água fria soldável DN 25 e esgoto DN 50: 45° nos dois sentidos e no 3D', () => {
    for (const [familia, dn, j45, j90] of [
      [AGUA, 25, JOELHO45_AGUA, JOELHO90_AGUA],
      [ESGOTO, 50, JOELHO45_ESGOTO, JOELHO90_ESGOTO],
    ] as const) {
      const a = ambiente(familia, dn);
      const ta = tool('tubo', a.env);
      clickAt(ta, 0, 0);
      clickAt(ta, 2, 0);
      clickAt(ta, 4, -2);
      expect(porFamilia(a, j45)).toHaveLength(1);
      expect(porFamilia(a, j90)).toHaveLength(0);

      const b = ambiente(familia, dn);
      const tb = tool('tubo', b.env);
      tb.click(ptr([0, 0, 5]));
      tb.click(ptr([2, 0, 5]));
      tb.click(ptr([4, 2, 5]));
      tb.cancel();
      expect(porFamilia(b, j45)).toHaveLength(1);
      expect(porFamilia(b, j90)).toHaveLength(0);
    }
  });
});

describe('relatório: troca de DN gera peça de redução (25→20 e 50→100)', () => {
  it('água fria soldável DN 25 → 20 na continuação da linha gera a luva de redução 25x20 (COD 450)', () => {
    const ctx = ambiente(AGUA, 25);
    const t = tool('tubo', ctx.env);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    opcoesTubo.dn = 20;
    clickAt(t, 4, 0);
    confereReducao(ctx, REDUCAO_AGUA, '25x20');
    expect(porFamilia(ctx, 'fam_pvc_soldavel_luva')).toHaveLength(0);
    expect(porFamilia(ctx, AGUA).map((c) => c.values?.DN).sort((x, y) => Number(x) - Number(y))).toEqual([20, 25]);
  });

  it('esgoto PVC DN 50 → 100 na continuação da linha gera a redução excêntrica 100x50 (COD 655)', () => {
    const ctx = ambiente(ESGOTO, 50);
    const t = tool('tubo', ctx.env);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    opcoesTubo.dn = 100;
    clickAt(t, 4, 0);
    confereReducao(ctx, REDUCAO_ESGOTO, '50x100');
    expect(porFamilia(ctx, 'fam_pvc_esgoto_luva')).toHaveLength(0);
    expect(porFamilia(ctx, 'fam_pvc_esgoto_joelho90')).toHaveLength(0);
    expect(porFamilia(ctx, ESGOTO).map((c) => c.values?.DN).sort((x, y) => Number(x) - Number(y))).toEqual([50, 100]);
  });

  it('esgoto PVC DN 100 → 50 e água DN 20 → 25 (sentido inverso) usam a mesma redução do par', () => {
    const esg = ambiente(ESGOTO, 100);
    const te = tool('tubo', esg.env);
    clickAt(te, 0, 0);
    clickAt(te, 2, 0);
    opcoesTubo.dn = 50;
    clickAt(te, 4, 0);
    confereReducao(esg, REDUCAO_ESGOTO, '100x50');

    const agua = ambiente(AGUA, 20);
    const ta = tool('tubo', agua.env);
    clickAt(ta, 0, 0);
    clickAt(ta, 2, 0);
    opcoesTubo.dn = 25;
    clickAt(ta, 4, 0);
    confereReducao(agua, REDUCAO_AGUA, '20x25');
  });

  it('ligar dois trechos separados de DN diferente pela ponta gera a redução (água 25→20 e esgoto 50→100)', () => {
    const agua = ambiente(AGUA, 25);
    trecho(agua, [0, 0], [2, 0]);
    opcoesTubo.dn = 20;
    trecho(agua, [2.01, 0.01], [4, 0]);
    confereReducao(agua, REDUCAO_AGUA, '25x20');

    const esg = ambiente(ESGOTO, 50);
    trecho(esg, [0, 0], [2, 0]);
    opcoesTubo.dn = 100;
    trecho(esg, [2.01, 0.01], [4, 0]);
    confereReducao(esg, REDUCAO_ESGOTO, '50x100');
    expect(porFamilia(esg, 'fam_pvc_esgoto_joelho90')).toHaveLength(0);
  });
});

describe('relatório: derivação no meio de um tubo de esgoto gera tê ou junção', () => {
  it('esgoto PVC DN 50: ramal a 90° no meio gera o tê com 3 ligações', () => {
    const ctx = ambiente(ESGOTO, 50);
    trecho(ctx, [0, 0], [4, 0]);
    const t = tool('tubo', ctx.env);
    clickAt(t, 2, 0.01);
    clickAt(t, 2, 3);
    const tes = porFamilia(ctx, TE_ESGOTO);
    expect(tes).toHaveLength(1);
    expect(ligacoesDe(tes[0] as Component)).toBe(3);
    expect(tes[0]?.values?.DN).toBe(50);
    expect(porFamilia(ctx, ESGOTO)).toHaveLength(3);
    expect(problemas(ctx)).toEqual([]);
  });

  it('esgoto PVC DN 100: ramal a 90° no meio gera o tê e ramal a 45° gera a junção 45°', () => {
    const a = ambiente(ESGOTO, 100);
    trecho(a, [0, 0], [4, 0]);
    const ta = tool('tubo', a.env);
    clickAt(ta, 2, 0.01);
    clickAt(ta, 2, 3);
    expect(porFamilia(a, TE_ESGOTO)).toHaveLength(1);
    expect(ligacoesDe(porFamilia(a, TE_ESGOTO)[0] as Component)).toBe(3);

    const b = ambiente(ESGOTO, 100);
    trecho(b, [0, 0], [4, 0]);
    const tb = tool('tubo', b.env);
    clickAt(tb, 2, 0.01);
    clickAt(tb, 3, 1);
    expect(porFamilia(b, JUNCAO45_ESGOTO)).toHaveLength(1);
    expect(porFamilia(b, TE_ESGOTO)).toHaveLength(0);
    expect(ligacoesDe(porFamilia(b, JUNCAO45_ESGOTO)[0] as Component)).toBe(3);
  });

  it('esgoto PVC DN 50 no 3D: derivação a 90° gera tê e a 45° gera junção 45°', () => {
    const a = ambiente(ESGOTO, 50);
    const ta = tool('tubo', a.env);
    ta.click(ptr([0, 0, 5]));
    ta.click(ptr([4, 0, 5]));
    ta.cancel();
    ta.click(ptr([2, 0, 5]));
    ta.click(ptr([2, 3, 5]));
    ta.cancel();
    expect(porFamilia(a, TE_ESGOTO)).toHaveLength(1);

    const b = ambiente(ESGOTO, 50);
    const tb = tool('tubo', b.env);
    tb.click(ptr([0, 8, 5]));
    tb.click(ptr([4, 8, 5]));
    tb.cancel();
    tb.click(ptr([2, 8, 5]));
    tb.click(ptr([3, 9, 5]));
    tb.cancel();
    expect(porFamilia(b, JUNCAO45_ESGOTO)).toHaveLength(1);
    expect(porFamilia(b, TE_ESGOTO)).toHaveLength(0);
  });
});
