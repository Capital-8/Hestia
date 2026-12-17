import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, isComponent, ProjectStore, type Component } from '@hestia/model';
import { diagnosticarRede, trechoDeTubo } from '@hestia/engine';
import { planejarLigacao } from './ligarRota.ts';
import { ligacoesAbertas } from './tuboApoio.ts';
import { meioDeTubo } from './tuboMeio.ts';
import { aplicarPlanoTrecho } from './tuboPegadoresPlano.ts';
import { FAMILIA_ELETRODUTO, opcoesEletroduto } from './eletrodutoTool.ts';
import { opcoesTubo } from './tuboTool.ts';
import { clickAt, makeEnv, tool } from './testEnv.ts';

const ESG = 'fam_tubo_esgoto';
const ESG_KRONA = 'fam_pvc_esgoto_tubo_corte';
const ELE = FAMILIA_ELETRODUTO;

const comps = (ctx: ReturnType<typeof makeEnv>): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);
const semErrosRede = (ctx: ReturnType<typeof makeEnv>) =>
  diagnosticarRede(ctx.store.project).filter((d) =>
    ['conexao_afastada', 'incompativel', 'conexao_invalida', 'conexoes_coladas', 'ligacao_incompativel'].includes(d.codigo),
  );

function criaTubo(ctx: ReturnType<typeof makeEnv>, fam: string, dn: number, x0: number, y0: number, x1: number, y1: number, z = 0.5) {
  ctx.env.options().componentFamilyId = fam;
  if (fam === ELE || fam.includes('eletr')) {
    opcoesEletroduto.dn = dn;
    opcoesEletroduto.z = z;
    const t = tool('eletroduto', ctx.env);
    clickAt(t, x0, y0);
    clickAt(t, x1, y1);
    t.cancel();
  } else {
    opcoesTubo.dn = dn;
    opcoesTubo.z = z;
    const t = tool('tubo', ctx.env);
    clickAt(t, x0, y0);
    clickAt(t, x1, y1);
    t.cancel();
  }
}

beforeEach(() => {
  opcoesTubo.dn = 100;
  opcoesTubo.z = 0.5;
  opcoesTubo.declividade = 0;
  opcoesTubo.modoCota = 'subir_primeiro';
  opcoesEletroduto.dn = 20;
  opcoesEletroduto.z = 0.5;
  opcoesEletroduto.declividade = 0;
  opcoesEletroduto.familiaId = ELE;
});

describe('ligarRota: planejarLigacao', () => {
  it('liga ponta a ponta em L e mantém a rede limpa após aplicar', () => {
    const ctx = makeEnv();
    criaTubo(ctx, ESG, 100, 0, 0, 2, 0, 0.5);
    criaTubo(ctx, ESG, 100, 4, 2, 4, 4, 0.5);
    const p = ctx.store.project;
    const ab = ligacoesAbertas(p);
    const orig = ab.find((l) => Math.hypot(l.lig.posicaoMundo[0] - 2, l.lig.posicaoMundo[1] - 0) < 0.05)!;
    const dest = ab.find((l) => Math.hypot(l.lig.posicaoMundo[0] - 4, l.lig.posicaoMundo[1] - 2) < 0.05)!;
    const alts = planejarLigacao(p, orig, { tipo: 'porta', alvo: dest });
    expect(alts.length).toBeGreaterThanOrEqual(1);
    expect(alts[0]!.bloqueado).toBeUndefined();
    expect(alts[0]!.trechos).toBe(2);
    const res = aplicarPlanoTrecho(ctx.env, alts[0]!, 'Ligar teste');
    expect(res.ok).toBe(true);
    expect(semErrosRede(ctx)).toEqual([]);
  });

  it('liga ponta aberta ao meio de um tubo com tê/junção (Ramal)', () => {
    const ctx = makeEnv();
    criaTubo(ctx, ESG_KRONA, 100, 0, 0, 4, 0, 0.5);
    criaTubo(ctx, ESG_KRONA, 100, 2, 2, 2, 4, 0.5);
    const p = ctx.store.project;
    const orig = ligacoesAbertas(p).find((l) => Math.hypot(l.lig.posicaoMundo[0] - 2, l.lig.posicaoMundo[1] - 2) < 0.05)!;
    const meio = meioDeTubo(p, ESG_KRONA, { x: 2, y: 0 }, 0.5, 0.2, 0.2, 1)!;
    const alts = planejarLigacao(p, orig, { tipo: 'meio', meio });
    expect(alts[0]!.bloqueado).toBeUndefined();
    expect(['Tê 90°', 'Junção 45°', 'Ramal']).toContain(alts[0]!.rotuloPeca);
    const res = aplicarPlanoTrecho(ctx.env, alts[0]!, 'Ligar ramal');
    expect(res.ok).toBe(true);
    expect(semErrosRede(ctx)).toEqual([]);
  });

  it('liga ponta aberta de tubo à porta de esgoto de um vaso sanitário sem erros na rede', () => {
    const ctx = makeEnv();
    const vasoFam = familiaDaBiblioteca('fam_vaso_sanitario')!;
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(vasoFam) });
    criaTubo(ctx, ESG, 100, 0, 0, 2, 0, 0.2);
    ctx.store.exec({
      type: 'addComponent',
      component: {
        id: 'vaso_1',
        kind: 'component',
        familyId: 'fam_vaso_sanitario',
        typeId: 'vaso360',
        levelId: 'lv_0',
        x: 3.5,
        y: 1.5,
        z: 0.6,
        rotation: 0,
        mirrored: false,
        values: { L: 360, P: 700, A: 400, hB: 200 },
        mark: 'VS-1',
      },
    });
    const p = ctx.store.project;
    const ab = ligacoesAbertas(p);
    const orig = ab.find((l) => l.componentId !== 'vaso_1' && Math.hypot(l.lig.posicaoMundo[0] - 2, l.lig.posicaoMundo[1]) < 0.05)!;
    const dest = ab.find((l) => l.componentId === 'vaso_1' && l.lig.dominio === 'esgoto')!;
    const alts = planejarLigacao(p, orig, { tipo: 'porta', alvo: dest });
    expect(alts[0]!.bloqueado).toBeUndefined();
    const res = aplicarPlanoTrecho(ctx.env, alts[0]!, 'Ligar vaso');
    expect(res.ok).toBe(true);
    expect(semErrosRede(ctx)).toEqual([]);
  });

  it('devolve até 4 alternativas ordenadas por menos trechos e menor comprimento, em ordem estável', () => {
    const ctx = makeEnv();
    criaTubo(ctx, ESG, 100, 0, 0, 1.5, 0, 0.2);
    criaTubo(ctx, ESG, 100, 4, 2, 5.5, 2, 0.8);
    const p = ctx.store.project;
    const ab = ligacoesAbertas(p);
    const orig = ab.find((l) => Math.hypot(l.lig.posicaoMundo[0] - 1.5, l.lig.posicaoMundo[1]) < 0.05)!;
    const dest = ab.find((l) => Math.hypot(l.lig.posicaoMundo[0] - 4, l.lig.posicaoMundo[1] - 2) < 0.05)!;
    const a1 = planejarLigacao(p, orig, { tipo: 'porta', alvo: dest });
    const a2 = planejarLigacao(p, orig, { tipo: 'porta', alvo: dest });
    expect(a1.length).toBeGreaterThanOrEqual(2);
    expect(a1.length).toBeLessThanOrEqual(4);
    for (let i = 1; i < a1.length; i++) {
      const ant = a1[i - 1]!;
      const cur = a1[i]!;
      expect(ant.trechos <= cur.trechos).toBe(true);
      if (ant.trechos === cur.trechos) expect(ant.comprimento).toBeLessThanOrEqual(cur.comprimento + 1e-6);
    }
    expect(a1.map((x) => x.fantasmas)).toEqual(a2.map((x) => x.fantasmas));
  });

  it('bloqueia com Domínios diferentes e DN diferente sem alterar o projeto', () => {
    const ctx = makeEnv();
    criaTubo(ctx, ESG, 100, 0, 0, 2, 0, 0.5);
    criaTubo(ctx, ESG, 50, 3, 1, 5, 1, 0.5);
    criaTubo(ctx, ELE, 20, 0, 2, 2, 2, 0.5);
    const p = ctx.store.project;
    const ab = ligacoesAbertas(p);
    const orig100 = ab.find((l) => l.lig.dominio === 'esgoto' && Math.hypot(l.lig.posicaoMundo[0] - 2) < 0.05)!;
    const dest50 = ab.find((l) => l.lig.dominio === 'esgoto' && Math.hypot(l.lig.posicaoMundo[0] - 3) < 0.05)!;
    const destEle = ab.find((l) => l.lig.dominio === 'eletroduto')!;

    const porDom = planejarLigacao(p, orig100, { tipo: 'porta', alvo: destEle });
    expect(porDom[0]!.bloqueado).toMatch(/Domínios diferentes/);

    const porDn = planejarLigacao(p, orig100, { tipo: 'porta', alvo: dest50 });
    expect(porDn[0]!.bloqueado).toMatch(/DN diferente/);
    expect(comps(ctx).length).toBe(3);
  });

  it('bloqueia rota inviável com motivo claro (além de 30 m ou caixa oposta sem espaço)', () => {
    const ctx = makeEnv();
    criaTubo(ctx, ESG, 100, 0, 0, 2, 0, 0.5);
    criaTubo(ctx, ESG, 100, 40, 0, 42, 0, 0.5);
    const p = ctx.store.project;
    const ab = ligacoesAbertas(p);
    const orig = ab.find((l) => Math.hypot(l.lig.posicaoMundo[0] - 2) < 0.05)!;
    const longe = ab.find((l) => Math.hypot(l.lig.posicaoMundo[0] - 40) < 0.05)!;
    const res = planejarLigacao(p, orig, { tipo: 'porta', alvo: longe });
    expect(res[0]!.bloqueado).toBeTruthy();
  });

  it('liga eletroduto até caixa elétrica respeitando entradas', () => {
    const ctx = makeEnv();
    const cxFam = familiaDaBiblioteca('fam_caixa_4x2') ?? familiaDaBiblioteca('fam_tomada')!;
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(cxFam) });
    const portaModelo = cxFam.ligacoes?.find((l) => l.dominio === 'eletroduto');
    expect(portaModelo).toBeDefined();
    ctx.store.exec({
      type: 'addComponent',
      component: {
        id: 'cx_1',
        kind: 'component',
        familyId: cxFam.id,
        typeId: cxFam.tipoPadrao ?? null,
        levelId: 'lv_0',
        x: 3,
        y: 2,
        z: 0.3,
        rotation: 0,
        mirrored: false,
        values: {},
        mark: 'Q1',
      },
    });
    const p0 = ctx.store.project;
    const alvoCx = ligacoesAbertas(p0).find((l) => l.componentId === 'cx_1' && l.lig.dominio === 'eletroduto')!;
    const dn = Math.round(alvoCx.lig.diametro * 1000) || 20;
    criaTubo(ctx, ELE, dn, 0, 0, 1.5, 0, alvoCx.lig.posicaoMundo[2] - 0.3);
    const p1 = ctx.store.project;
    const origEl = ligacoesAbertas(p1).find((l) => l.componentId !== 'cx_1' && l.lig.dominio === 'eletroduto' && Math.hypot(l.lig.posicaoMundo[0] - 1.5) < 0.05)!;
    const alts = planejarLigacao(p1, origEl, { tipo: 'porta', alvo: alvoCx });
    expect(alts[0]!.bloqueado).toBeUndefined();
    const res = aplicarPlanoTrecho(ctx.env, alts[0]!, 'Ligar eletroduto');
    expect(res.ok).toBe(true);
    expect(semErrosRede(ctx)).toEqual([]);
    const ligCx = ligacoesAbertas(ctx.store.project).filter((l) => l.componentId === 'cx_1' && l.lig.id === alvoCx.lig.id);
    expect(ligCx).toHaveLength(0);
  });

  it('hidrata conexões das regras quando projeto mínimo só tem tubo e aparelho', () => {
    const store = new ProjectStore(createEmptyProject('minimo'));
    const vFam = familiaDaBiblioteca('fam_vaso_sanitario')!;
    const tFam = familiaDaBiblioteca(ESG)!;
    store.exec({ type: 'upsertFamily', family: structuredClone(vFam) });
    store.exec({ type: 'upsertFamily', family: structuredClone(tFam) });
    const lv = store.project.levels[0]!.id;
    store.exec({
      type: 'addComponent',
      component: { id: 'vaso_m', kind: 'component', familyId: 'fam_vaso_sanitario', typeId: 'vaso360', levelId: lv, x: 3.5, y: 1.5, z: 0.6, rotation: 0, mirrored: false, values: { L: 360, P: 700, A: 400, hB: 200 }, mark: 'VS-1' },
    });
    store.exec({ type: 'addComponent', component: trechoDeTubo([0, 0, 0.2], [2, 0, 0.2], tFam, 100, { id: 'tubo_m', levelId: lv })! });
    const p = store.project;
    const orig = ligacoesAbertas(p).find((l) => l.componentId === 'tubo_m' && Math.hypot(l.lig.posicaoMundo[0] - 2) < 0.05)!;
    const dest = ligacoesAbertas(p).find((l) => l.componentId === 'vaso_m' && l.lig.dominio === 'esgoto')!;
    const alts = planejarLigacao(p, orig, { tipo: 'porta', alvo: dest });
    expect(alts[0]!.bloqueado).toBeUndefined();
    const env = { project: () => store.project, exec: (c: Parameters<typeof store.exec>[0]) => store.exec(c), transaction: (l: string, fn: () => void) => store.transaction(l, fn), say: () => {}, done: () => {}, levelId: () => lv, selection: () => [], setSelection: () => {}, gridStep: () => 0.1, metersPerPixel: () => 0.01, options: () => ({} as never) };
    const res = aplicarPlanoTrecho(env as never, alts[0]!, 'Ligar minimo');
    expect(res.ok).toBe(true);
    expect(diagnosticarRede(store.project).filter((d) => ['conexao_afastada', 'incompativel', 'conexao_invalida', 'conexoes_coladas', 'ligacao_incompativel'].includes(d.codigo))).toEqual([]);
  });
});
