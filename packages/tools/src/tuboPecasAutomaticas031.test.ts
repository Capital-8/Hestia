import { beforeEach, describe, expect, it } from 'vitest';
import { familiaDaBiblioteca, isComponent, type Component, type Familia } from '@hestia/model';
import { diagnosticarRede } from '@hestia/engine';
import { opcoesEletroduto } from './eletrodutoTool.ts';
import { opcoesTubo } from './tuboTool.ts';
import { clickAt, makeEnv, tool } from './testEnv.ts';
import type { PointerInfo } from './types.ts';

/*
 * Ficha tubo-pecas-automaticas (031): a ferramenta Tubo gera as peças que o resolvedor de nó já decide quando o usuário traça em
 * planta ou no 3D — redução entre DN do mesmo sistema, luva em trechos colineares do mesmo DN e tipo, tê (90°) e junção 45° na
 * derivação do meio, e curva 45° de forma consistente nos três sistemas (água fria, esgoto e eletroduto).
 */

type Ctx = ReturnType<typeof makeEnv>;

interface Sistema {
  nome: string;
  familia: string;
  dnA: number;
  dnB: number;
  reducao: string;
  luva: string;
  te: string;
  juncao45: string | null;
  curva45: string;
  curva90: string;
  cod?: number;
}

const SISTEMAS: readonly Sistema[] = [
  {
    nome: 'água fria',
    familia: 'fam_tubo_agua_fria',
    dnA: 25,
    dnB: 20,
    reducao: 'fam_agua_fria_reducao',
    luva: 'fam_agua_fria_luva',
    te: 'fam_agua_fria_te',
    juncao45: null,
    curva45: 'fam_agua_fria_joelho45',
    curva90: 'fam_agua_fria_joelho90',
  },
  {
    nome: 'esgoto',
    familia: 'fam_pvc_esgoto_tubo_corte',
    dnA: 100,
    dnB: 75,
    reducao: 'fam_pvc_esgoto_reducao_excentrica',
    luva: 'fam_pvc_esgoto_luva',
    te: 'fam_pvc_esgoto_te',
    juncao45: 'fam_pvc_esgoto_juncao45',
    curva45: 'fam_pvc_esgoto_joelho45',
    curva90: 'fam_pvc_esgoto_joelho90',
    cod: 656,
  },
  {
    nome: 'eletroduto',
    familia: 'fam_eletrica_tubo_corte',
    dnA: 25,
    dnB: 20,
    reducao: 'fam_eletroduto_reducao_real',
    luva: 'fam_eletrica_luva',
    te: 'fam_eletroduto_te_real',
    juncao45: null,
    curva45: 'fam_eletroduto_curva45',
    curva90: 'fam_eletrica_curva90',
  },
];

const comps = (ctx: Ctx): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);
const porFamilia = (ctx: Ctx, id: string): Component[] => comps(ctx).filter((c) => c.familyId === id);
const problemasDeRede = (ctx: Ctx) =>
  diagnosticarRede(ctx.store.project).filter((d) => ['conexao_afastada', 'incompativel', 'conexao_invalida', 'conexoes_coladas', 'ligacao_incompativel'].includes(d.codigo));

function ambiente(s: Sistema, dn: number, ferramenta: 'tubo' | 'eletroduto' = 'tubo') {
  const ctx = makeEnv();
  ctx.env.gridStep = () => 0.01;
  const msgs: string[] = [];
  ctx.env.say = (m: string) => { msgs.push(m); };
  if (ferramenta === 'eletroduto') {
    opcoesEletroduto.familiaId = s.familia;
    opcoesEletroduto.dn = dn;
    opcoesEletroduto.z = 0.5;
    opcoesEletroduto.declividade = 0;
    opcoesEletroduto.modoCota = 'subir_primeiro';
  } else {
    ctx.env.options().componentFamilyId = s.familia;
    opcoesTubo.dn = dn;
    opcoesTubo.z = 0.5;
    opcoesTubo.declividade = 0;
    opcoesTubo.modoCota = 'subir_primeiro';
  }
  const t = tool(ferramenta, ctx.env);
  return { ctx, msgs, t };
}

function mudarDn(_s: Sistema, dn: number, ferramenta: 'tubo' | 'eletroduto'): void {
  if (ferramenta === 'eletroduto') opcoesEletroduto.dn = dn;
  else opcoesTubo.dn = dn;
}

const ptr = (origem: readonly [number, number, number]): PointerInfo => ({
  raw: { x: origem[0], y: origem[1] },
  shift: false,
  ctrl: false,
  alt: false,
  ray3d: { origem, direcao: [0, 0, -1] },
});

function esperaReducao(ctx: Ctx, s: Sistema): Component {
  const reducoes = porFamilia(ctx, s.reducao);
  expect(reducoes).toHaveLength(1);
  const r = reducoes[0] as Component;
  const fam = familiaDaBiblioteca(s.reducao) as Familia;
  if (fam.parametros.some((p) => p.id === 'COD')) {
    expect(r.values?.COD).toBe(s.cod);
  } else {
    expect(r.values?.DN).toBe(s.dnA);
    expect(r.values?.DN2).toBe(s.dnB);
  }
  return r;
}

function temLigacoes(c: Component, n: number): boolean {
  return Object.keys(c.ligacoes ?? {}).filter((k) => (c.ligacoes?.[k]?.componenteId ?? '') !== '').length === n;
}

beforeEach(() => {
  opcoesTubo.dn = 25;
  opcoesTubo.z = 0.5;
  opcoesTubo.declividade = 0;
  opcoesTubo.modoCota = 'subir_primeiro';
  opcoesEletroduto.dn = 20;
  opcoesEletroduto.z = 0.5;
  opcoesEletroduto.declividade = 0;
  opcoesEletroduto.modoCota = 'subir_primeiro';
});

describe('redução automática entre DN do mesmo sistema', () => {
  it.each(SISTEMAS)('$nome: trocar o DN no meio da linha (cadeia) insere a redução', (s) => {
    const { ctx, t } = ambiente(s, s.dnA);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    mudarDn(s, s.dnB, 'tubo');
    clickAt(t, 4, 0);
    esperaReducao(ctx, s);
    expect(porFamilia(ctx, s.familia)).toHaveLength(2);
    expect(temLigacoes(porFamilia(ctx, s.reducao)[0] as Component, 2)).toBe(true);
    expect(problemasDeRede(ctx)).toEqual([]);
  });

  it.each(SISTEMAS)('$nome: ligar dois trechos separados de DN diferente pela ponta insere a redução', (s) => {
    const { ctx, t } = ambiente(s, s.dnA);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    t.cancel();
    mudarDn(s, s.dnB, 'tubo');
    clickAt(t, 2.01, 0.01);
    clickAt(t, 4, 0);
    esperaReducao(ctx, s);
    expect(problemasDeRede(ctx)).toEqual([]);
  });

  it.each(SISTEMAS)('$nome: no 3D, ligar outro DN na ponta existente insere a redução (não vira derivação no fim do tubo)', (s) => {
    const { ctx, t } = ambiente(s, s.dnA);
    t.click(ptr([0, 0, 5]));
    t.click(ptr([2, 0, 5]));
    t.cancel();
    mudarDn(s, s.dnB, 'tubo');
    t.click(ptr([2, 0, 5]));
    t.click(ptr([4, 0, 5]));
    esperaReducao(ctx, s);
    expect(porFamilia(ctx, s.te)).toHaveLength(0);
    expect(porFamilia(ctx, s.familia)).toHaveLength(2);
  });

  it('eletroduto pela ferramenta Eletroduto: redução 25 → 20 entra em linha', () => {
    const s = SISTEMAS.find((x) => x.nome === 'eletroduto')!;
    const { ctx, t } = ambiente(s, 25, 'eletroduto');
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    opcoesEletroduto.dn = 20;
    clickAt(t, 4, 0);
    esperaReducao(ctx, s);
  });

  it('família sem tipo próprio e sem a peça no projeto: avisa e liga direto, sem quebrar', () => {
    const base = familiaDaBiblioteca('fam_tubo_esgoto') as Familia;
    const fake = { ...structuredClone(base), id: 'fam_teste_sem_pecas' };
    const ctx = makeEnv();
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(fake) });
    ctx.env.gridStep = () => 0.01;
    const msgs: string[] = [];
    ctx.env.say = (m: string) => { msgs.push(m); };
    ctx.env.options().componentFamilyId = fake.id;
    opcoesTubo.dn = 100;
    opcoesTubo.z = 0.5;
    opcoesTubo.declividade = 0;
    const t = tool('tubo', ctx.env);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    opcoesTubo.dn = 75;
    clickAt(t, 4, 0);
    expect(porFamilia(ctx, 'fam_esgoto_reducao')).toHaveLength(0);
    expect(porFamilia(ctx, fake.id)).toHaveLength(2);
    expect(msgs.some((m) => m.includes('não está no projeto') || m.includes('trechos ligados direto'))).toBe(true);
  });

  it.each(SISTEMAS)('$nome: projeto que já tem a família do tubo ganha as peças que faltam ao traçar', (s) => {
    const ctx = makeEnv();
    const fam = familiaDaBiblioteca(s.familia) as Familia;
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(fam) });
    ctx.env.gridStep = () => 0.01;
    ctx.env.say = () => {};
    ctx.env.options().componentFamilyId = s.familia;
    opcoesTubo.dn = s.dnA;
    opcoesTubo.z = 0.5;
    opcoesTubo.declividade = 0;
    opcoesTubo.modoCota = 'subir_primeiro';
    const t = tool('tubo', ctx.env);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    mudarDn(s, s.dnB, 'tubo');
    clickAt(t, 4, 0);
    esperaReducao(ctx, s);
    expect(porFamilia(ctx, s.luva).length + porFamilia(ctx, s.familia).length).toBeGreaterThanOrEqual(2);
  });
});

describe('luva em trechos colineares do mesmo DN e tipo', () => {
  it.each(SISTEMAS)('$nome: emenda na continuação da cadeia insere a luva do tipo', (s) => {
    const { ctx, t } = ambiente(s, s.dnA);
    clickAt(t, 0, 0);
    clickAt(t, 1, 0);
    clickAt(t, 2, 0);
    const luvas = porFamilia(ctx, s.luva);
    expect(luvas).toHaveLength(1);
    expect(temLigacoes(luvas[0] as Component, 2)).toBe(true);
    expect(porFamilia(ctx, s.familia)).toHaveLength(2);
  });

  it.each(SISTEMAS)('$nome: um trecho novo encaixado na ponta de outro do mesmo DN recebe luva', (s) => {
    const { ctx, t } = ambiente(s, s.dnA);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    t.cancel();
    clickAt(t, 2, 0);
    clickAt(t, 4, 0);
    const luvas = porFamilia(ctx, s.luva);
    expect(luvas).toHaveLength(1);
    expect(temLigacoes(luvas[0] as Component, 2)).toBe(true);
  });

  it.each(SISTEMAS)('$nome: a divisão automática em barras de 7 m usa a luva do tipo', (s) => {
    const { ctx, t } = ambiente(s, s.dnA);
    clickAt(t, 0, 0);
    clickAt(t, 7, 0);
    expect(porFamilia(ctx, s.familia)).toHaveLength(2);
    expect(porFamilia(ctx, s.luva)).toHaveLength(1);
  });

  it('eletroduto pela ferramenta Eletroduto: dois trechos colineares do mesmo DN ganham luva', () => {
    const s = SISTEMAS.find((x) => x.nome === 'eletroduto')!;
    const { ctx, t } = ambiente(s, 25, 'eletroduto');
    clickAt(t, 0, 0);
    clickAt(t, 1, 0);
    clickAt(t, 2, 0);
    expect(porFamilia(ctx, s.luva)).toHaveLength(1);
  });

  it('duto redondo: trechos colineares do mesmo DN ganham a luva do tipo', () => {
    const ctx = makeEnv();
    ctx.env.gridStep = () => 0.01;
    const msgs: string[] = [];
    ctx.env.say = (m: string) => { msgs.push(m); };
    ctx.env.options().componentFamilyId = 'fam_duto_redondo';
    opcoesTubo.dn = 100;
    opcoesTubo.z = 0.5;
    opcoesTubo.declividade = 0;
    const t = tool('tubo', ctx.env);
    clickAt(t, 0, 0);
    clickAt(t, 1, 0);
    clickAt(t, 2, 0);
    expect(porFamilia(ctx, 'fam_duto_redondo')).toHaveLength(2);
    expect(porFamilia(ctx, 'fam_duto_luva_redonda')).toHaveLength(1);
    expect(comps(ctx)).toHaveLength(3);
    expect(msgs.every((m) => !m.startsWith('Bloqueado:'))).toBe(true);
  });

  it('família de luva ausente no projeto: avisa e liga direto, sem quebrar', () => {
    const base = familiaDaBiblioteca('fam_tubo_esgoto') as Familia;
    const fake = { ...structuredClone(base), id: 'fam_teste_sem_luva' };
    const ctx = makeEnv();
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(fake) });
    ctx.env.gridStep = () => 0.01;
    const msgs: string[] = [];
    ctx.env.say = (m: string) => { msgs.push(m); };
    ctx.env.options().componentFamilyId = fake.id;
    opcoesTubo.dn = 100;
    opcoesTubo.z = 0.5;
    opcoesTubo.declividade = 0;
    const t = tool('tubo', ctx.env);
    clickAt(t, 0, 0);
    clickAt(t, 1, 0);
    clickAt(t, 2, 0);
    expect(porFamilia(ctx, 'fam_esgoto_luva')).toHaveLength(0);
    expect(porFamilia(ctx, fake.id)).toHaveLength(2);
    expect(msgs.some((m) => m.includes('não está no projeto') || m.includes('trechos ligados direto'))).toBe(true);
  });
});

describe('tê e junção 45° na derivação do meio', () => {
  it.each(SISTEMAS)('$nome: ramal a 90° no meio de um trecho gera o tê do tipo', (s) => {
    const { ctx, t } = ambiente(s, s.dnA);
    clickAt(t, 0, 0);
    clickAt(t, 4, 0);
    t.cancel();
    clickAt(t, 2, 0.01);
    clickAt(t, 2, 3);
    const tes = porFamilia(ctx, s.te);
    expect(tes).toHaveLength(1);
    expect(temLigacoes(tes[0] as Component, 3)).toBe(true);
    expect(porFamilia(ctx, s.familia)).toHaveLength(3);
  });

  it('eletroduto pela ferramenta Eletroduto: ramal a 90° gera o tê real', () => {
    const s = SISTEMAS.find((x) => x.nome === 'eletroduto')!;
    const { ctx, t } = ambiente(s, 25, 'eletroduto');
    clickAt(t, 0, 0);
    clickAt(t, 4, 0);
    t.cancel();
    clickAt(t, 2, 0.01);
    clickAt(t, 2, 3);
    expect(porFamilia(ctx, s.te)).toHaveLength(1);
  });

  it('esgoto: ramal a 45° no meio de um trecho gera a junção 45° (e não o tê)', () => {
    const esgoto = SISTEMAS.find((x) => x.nome === 'esgoto')!;
    const { ctx, t } = ambiente(esgoto, esgoto.dnA);
    clickAt(t, 0, 0);
    clickAt(t, 4, 0);
    t.cancel();
    clickAt(t, 2, 0.01);
    clickAt(t, 3, 1);
    const j = porFamilia(ctx, esgoto.juncao45!);
    expect(j).toHaveLength(1);
    expect(temLigacoes(j[0] as Component, 3)).toBe(true);
    expect(porFamilia(ctx, esgoto.te)).toHaveLength(0);
    expect(porFamilia(ctx, esgoto.familia)).toHaveLength(3);
  });

  it('esgoto no 3D: derivação no meio de um trecho gera o tê (90°) e a junção 45°', () => {
    const s = SISTEMAS.find((x) => x.nome === 'esgoto')!;
    const a = ambiente(s, s.dnA);
    a.t.click(ptr([0, 0, 5]));
    a.t.click(ptr([4, 0, 5]));
    a.t.cancel();
    a.t.click(ptr([2, 0, 5]));
    a.t.click(ptr([2, 3, 5]));
    expect(porFamilia(a.ctx, s.te)).toHaveLength(1);

    const b = ambiente(s, s.dnA);
    b.t.click(ptr([0, 8, 5]));
    b.t.click(ptr([4, 8, 5]));
    b.t.cancel();
    b.t.click(ptr([2, 8, 5]));
    b.t.click(ptr([3, 9, 5]));
    expect(porFamilia(b.ctx, s.juncao45!)).toHaveLength(1);
    expect(porFamilia(b.ctx, s.te)).toHaveLength(0);
  });
});

describe('curva 45° consistente nos três sistemas', () => {
  it.each(SISTEMAS)('$nome: dois trechos a 45° em planta usam a curva 45° (nos dois sentidos)', (s) => {
    const { ctx, t } = ambiente(s, s.dnA);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    clickAt(t, 4, 2);
    expect(porFamilia(ctx, s.curva45)).toHaveLength(1);
    expect(porFamilia(ctx, s.curva90)).toHaveLength(0);

    const outro = ambiente(s, s.dnA);
    clickAt(outro.t, 0, 0);
    clickAt(outro.t, 2, 0);
    clickAt(outro.t, 4, -2);
    expect(porFamilia(outro.ctx, s.curva45)).toHaveLength(1);
    expect(porFamilia(outro.ctx, s.curva90)).toHaveLength(0);
  });

  it.each(SISTEMAS)('$nome: 45° com a tolerância de ângulo (46,5° de desvio) também é curva 45°', (s) => {
    const { ctx, t } = ambiente(s, s.dnA);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    clickAt(t, 4, 2.1);
    expect(porFamilia(ctx, s.curva45)).toHaveLength(1);
    expect(porFamilia(ctx, s.curva90)).toHaveLength(0);
  });

  it.each(SISTEMAS)('$nome: no 3D, dois trechos a 45° usam a curva 45°', (s) => {
    const { ctx, t } = ambiente(s, s.dnA);
    t.click(ptr([0, 0, 5]));
    t.click(ptr([2, 0, 5]));
    t.click(ptr([4, 2, 5]));
    expect(porFamilia(ctx, s.curva45)).toHaveLength(1);
    expect(porFamilia(ctx, s.curva90)).toHaveLength(0);
  });

  it('eletroduto pela ferramenta Eletroduto: 45° usa a curva 45° do catálogo', () => {
    const s = SISTEMAS.find((x) => x.nome === 'eletroduto')!;
    const { ctx, t } = ambiente(s, 20, 'eletroduto');
    clickAt(t, 0, 0);
    clickAt(t, 1, 0);
    clickAt(t, 2, 1);
    expect(porFamilia(ctx, s.curva45)).toHaveLength(1);
    expect(porFamilia(ctx, s.curva90)).toHaveLength(0);
  });

  it('desvio de 45° com o mesmo resultado repetido (determinístico)', () => {
    const s = SISTEMAS.find((x) => x.nome === 'água fria')!;
    for (let i = 0; i < 4; i++) {
      const { ctx, t } = ambiente(s, s.dnA);
      clickAt(t, 0, 0);
      clickAt(t, 2, 0);
      clickAt(t, 2 + Math.SQRT2, Math.SQRT2);
      expect(porFamilia(ctx, s.curva45)).toHaveLength(1);
    }
  });

  it.each(SISTEMAS)('$nome: 45° ligando dois trechos separados (pela ponta de partida e pela de chegada)', (s) => {
    const a = ambiente(s, s.dnA);
    clickAt(a.t, 0, 0);
    clickAt(a.t, 2, 0);
    a.t.cancel();
    clickAt(a.t, 2, 0);
    clickAt(a.t, 4, 2);
    expect(porFamilia(a.ctx, s.curva45)).toHaveLength(1);
    expect(porFamilia(a.ctx, s.curva90)).toHaveLength(0);

    const b = ambiente(s, s.dnA);
    clickAt(b.t, 0, 0);
    clickAt(b.t, 2, 0);
    b.t.cancel();
    clickAt(b.t, 4, 2);
    clickAt(b.t, 2, 0);
    expect(porFamilia(b.ctx, s.curva45)).toHaveLength(1);
    expect(porFamilia(b.ctx, s.curva90)).toHaveLength(0);
  });
});
