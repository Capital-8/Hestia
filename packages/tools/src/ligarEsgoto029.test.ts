import { beforeEach, describe, expect, it } from 'vitest';
import { diagnosticarRede, trechoDeTubo } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca, isComponent, ProjectStore, type Component } from '@hestia/model';
import { declividadeDaLigacao, planejarLigacao } from './ligarRota.ts';
import { ligarTodasAsPortas } from './ligarTodas.ts';
import { ligacoesAbertas } from './tuboApoio.ts';
import { extremosDoTubo } from './tuboGeometria.ts';
import { aplicarPlanoTrecho } from './tuboPegadoresPlano.ts';
import { opcoesTubo } from './tuboTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

/*
 * Ficha h-esgoto (0.2.9): a rota criada pela ferramenta Ligar nasce com a declividade padrão do tipo (não 0 %), o trecho
 * sobe ou desce no sentido do escoamento, e ligar a uma prumada escolhe a porta pela cota (topo se a origem está acima).
 */

const ESG = 'fam_tubo_esgoto';
const AF = 'fam_tubo_agua_fria';
const KRONA = 'fam_pvc_esgoto_tubo_corte';

const componentes = (ctx: ReturnType<typeof makeEnv>): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);

function prumadaEsgoto(ctx: ReturnType<typeof makeEnv>, x: number, y: number): string {
  const fam = familiaDaBiblioteca('fam_prumada_esgoto')!;
  ctx.store.exec({ type: 'upsertFamily', family: structuredClone(fam) });
  const id = 'pr_esg_029';
  ctx.store.exec({
    type: 'addComponent',
    component: {
      id,
      kind: 'component',
      familyId: 'fam_prumada_esgoto',
      typeId: 'dn100',
      levelId: 'lv_0',
      x,
      y,
      z: 0,
      rotation: 0,
      mirrored: false,
      values: { DN: 100, L: 100, P: 100, A: 1000 },
      mark: '',
    },
  });
  return id;
}

beforeEach(() => {
  opcoesTubo.dn = 100;
  opcoesTubo.z = 0.5;
  opcoesTubo.declividade = 0;
  opcoesTubo.modoCota = 'subir_primeiro';
  opcoesTubo.usarDeclividadePadrao = false;
});

describe('Ligar: declividade do esgoto (padrão do tipo, sentido do escoamento)', () => {
  it('sem valor explícito, o esgoto nasce com a declividade padrão do tipo (negativa no sentido da origem ao destino)', () => {
    const d = declividadeDaLigacao(createEmptyProject(), KRONA, 100, 'esgoto', 'saida', 'ambos');
    expect(d).not.toBe(0);
    expect(d).toBeLessThan(0);
  });

  it('origem que recebe (entrada) inverte o sinal: o traçado sobe da origem ao destino', () => {
    const p = createEmptyProject();
    const descendo = declividadeDaLigacao(p, KRONA, 100, 'esgoto', 'saida', 'ambos');
    expect(declividadeDaLigacao(p, KRONA, 100, 'esgoto', 'entrada', 'ambos')).toBe(-descendo);
    expect(declividadeDaLigacao(p, KRONA, 100, 'esgoto', 'ambos', 'saida')).toBe(-descendo);
  });

  it('declividade explícita vale como digitada, inclusive 0', () => {
    const p = createEmptyProject();
    expect(declividadeDaLigacao(p, KRONA, 100, 'esgoto', 'saida', 'ambos', 2)).toBe(2);
    expect(declividadeDaLigacao(p, KRONA, 100, 'esgoto', 'saida', 'ambos', 0)).toBe(0);
  });

  it('família de esgoto genérica (sem tipo próprio) usa a nota de declividade do esgoto, nunca 0', () => {
    const d = declividadeDaLigacao(createEmptyProject(), ESG, 100, 'esgoto', 'saida', 'ambos');
    expect(d).toBeLessThan(0);
  });

  it('tubo sem declividade padrão (água fria) continua horizontal', () => {
    expect(declividadeDaLigacao(createEmptyProject(), AF, 25, 'agua_fria', 'saida', 'ambos')).toBe(0);
  });

  it('a rota criada pela Ligar desce 1 % nos trechos horizontais e a verificação não acusa declividade zero', () => {
    const ctx = makeEnv();
    const fEsg = familiaDaBiblioteca(ESG)!;
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(fEsg) });
    ctx.store.exec({ type: 'addComponent', component: trechoDeTubo([0, 0, 0.6], [2, 0, 0.6], fEsg, 100, { id: 'ta', levelId: 'lv_0' })! });
    ctx.store.exec({ type: 'addComponent', component: trechoDeTubo([6, 2, 0.2], [4, 2, 0.2], fEsg, 100, { id: 'tb', levelId: 'lv_0' })! });
    const ab = ligacoesAbertas(ctx.store.project);
    const orig = ab.find((l) => l.componentId === 'ta' && Math.hypot(l.lig.posicaoMundo[0] - 2, l.lig.posicaoMundo[1]) < 0.01)!;
    const dest = ab.find((l) => l.componentId === 'tb' && Math.hypot(l.lig.posicaoMundo[0] - 4, l.lig.posicaoMundo[1] - 2) < 0.01)!;

    const alts = planejarLigacao(ctx.store.project, orig, { tipo: 'porta', alvo: dest });
    expect(alts[0]!.bloqueado).toBeUndefined();
    // Sentido do escoamento: da origem (cota 0,60) para o destino (cota 0,20), sem nenhum trecho subindo.
    for (const s of alts[0]!.fantasmas) {
      expect(s.b[2]).toBeLessThanOrEqual(s.a[2] + 1e-9);
      const h = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
      if (h > 1e-9) expect(((s.a[2] - s.b[2]) / h) * 100).toBeCloseTo(1, 6);
    }
    expect(alts[0]!.fantasmas.some((s) => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) > 1e-9)).toBe(true);
    const antes = new Set(Object.keys(ctx.store.project.elements));
    expect(aplicarPlanoTrecho(ctx.env, alts[0]!, 'Ligar teste').ok).toBe(true);
    const p = ctx.store.project;
    const novosTubos = new Set(
      Object.values(p.elements)
        .filter(isComponent)
        .filter((c) => !antes.has(c.id) && p.componentFamilies?.[c.familyId]?.categoria === 'tubulacao')
        .map((c) => c.id),
    );
    expect(novosTubos.size).toBeGreaterThan(0);
    // Nenhum trecho de tubo criado pela Ligar pode aparecer na verificação com declividade 0 (ou fora da faixa).
    expect(diagnosticarRede(p).filter((d) => d.codigo === 'inclinacao_fora_limite' && novosTubos.has(d.elementId))).toEqual([]);
  });

  it('a ferramenta Tubo com a declividade padrão ligada desce o esgoto 1 % (não 0 %)', () => {
    const ctx = makeEnv();
    ctx.env.options().componentFamilyId = ESG;
    opcoesTubo.dn = 100;
    opcoesTubo.z = 0.5;
    opcoesTubo.usarDeclividadePadrao = true;
    const t = tool('tubo', ctx.env);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    t.cancel();
    const tubos = componentes(ctx).filter((c) => c.familyId === ESG);
    expect(tubos).toHaveLength(1);
    const ext = extremosDoTubo(ctx.store.project, tubos[0]!);
    expect(ext).not.toBeNull();
    if (ext === null) return;
    expect(((ext.b[2] - ext.a[2]) / 2) * 100).not.toBe(0);
    expect(Math.abs(((ext.b[2] - ext.a[2]) / 2) * 100)).toBeCloseTo(1, 6);
    expect([ext.a[2], ext.b[2]].sort((x, y) => x - y)[0]).toBeCloseTo(0.48, 6);
    expect([ext.a[2], ext.b[2]].sort((x, y) => x - y)[1]).toBeCloseTo(0.5, 9);
  });

  it('Ligar todas sem declividade explícita também cria o esgoto com a declividade do sistema', () => {
    const store = new ProjectStore(createEmptyProject('esgoto-lote-029'));
    const lv = store.project.levels[0]!.id;
    const fVaso = familiaDaBiblioteca('fam_vaso_sanitario')!;
    const fEsg = familiaDaBiblioteca(ESG)!;
    for (const f of [fVaso, fEsg]) store.exec({ type: 'upsertFamily', family: structuredClone(f) });
    store.exec({
      type: 'addComponent',
      component: { id: 'vs1', kind: 'component', familyId: 'fam_vaso_sanitario', typeId: 'vaso360', levelId: lv, x: 3.5, y: 1.5, z: 0.6, rotation: 0, mirrored: false, values: { L: 360, P: 700, A: 400, hB: 200 }, mark: 'VS-1' },
    });
    store.exec({ type: 'addComponent', component: trechoDeTubo([0, 0, 0.2], [7, 0, 0.2], fEsg, 100, { id: 'rede_esg', levelId: lv })! });
    const env = {
      project: () => store.project,
      exec: (c: Parameters<typeof store.exec>[0]) => store.exec(c),
      transaction: (l: string, fn: () => void) => store.transaction(l, fn),
      say: () => {},
      done: () => {},
      levelId: () => lv,
      selection: () => [],
      setSelection: () => {},
      gridStep: () => 0.1,
      metersPerPixel: () => 0.01,
      options: () => ({} as never),
    };
    const antes = new Set(Object.keys(store.project.elements));
    const res = ligarTodasAsPortas(env as never, { ids: ['vs1'] });
    expect(res.ligadas).toBeGreaterThanOrEqual(1);
    const p = store.project;
    const novos = Object.values(p.elements)
      .filter(isComponent)
      .filter((c) => !antes.has(c.id) && p.componentFamilies?.[c.familyId]?.categoria === 'tubulacao');
    expect(novos.length).toBeGreaterThan(0);
    expect(diagnosticarRede(p).filter((d) => d.codigo === 'inclinacao_fora_limite' && novos.some((c) => c.id === d.elementId))).toEqual([]);
  });
});

describe('Ligar a uma prumada: a porta é escolhida pela cota', () => {
  it('origem acima do topo liga no topo; a base continua aberta', () => {
    const ctx = makeEnv();
    ctx.env.options().componentFamilyId = ESG;
    opcoesTubo.dn = 100;
    // Tubo de esgoto elevado (cota 2,5 m), acima do topo da prumada de 1 m.
    opcoesTubo.z = 2.5;
    const t0 = tool('tubo', ctx.env);
    clickAt(t0, -1, 0);
    clickAt(t0, -2, 0);
    t0.cancel();
    const prumadaId = prumadaEsgoto(ctx, 0, 0);
    const orig = ligacoesAbertas(ctx.store.project).find((l) => l.componentId !== prumadaId)!;
    const t = tool('ligar', ctx.env);
    clickAt(t, orig.lig.posicaoMundo[0], orig.lig.posicaoMundo[1]);
    t.move(P(0, 0));
    clickAt(t, 0, 0);
    t.confirm();
    const abertasDaPrumada = ligacoesAbertas(ctx.store.project).filter((l) => l.componentId === prumadaId).map((l) => l.lig.id);
    expect(abertasDaPrumada).toContain('base');
    expect(abertasDaPrumada).not.toContain('topo');
  });

  it('origem abaixo da base liga na base; o topo continua aberto', () => {
    const ctx = makeEnv();
    ctx.env.options().componentFamilyId = ESG;
    opcoesTubo.dn = 100;
    // Tubo de esgoto rebaixado (cota −1 m), abaixo da base da prumada (cota 0).
    opcoesTubo.z = -1;
    const t0 = tool('tubo', ctx.env);
    clickAt(t0, -1, 0);
    clickAt(t0, -2, 0);
    t0.cancel();
    const prumadaId = prumadaEsgoto(ctx, 0, 0);
    const orig = ligacoesAbertas(ctx.store.project).find((l) => l.componentId !== prumadaId)!;
    const t = tool('ligar', ctx.env);
    clickAt(t, orig.lig.posicaoMundo[0], orig.lig.posicaoMundo[1]);
    t.move(P(0, 0));
    clickAt(t, 0, 0);
    t.confirm();
    const abertasDaPrumada = ligacoesAbertas(ctx.store.project).filter((l) => l.componentId === prumadaId).map((l) => l.lig.id);
    expect(abertasDaPrumada).toContain('topo');
    expect(abertasDaPrumada).not.toContain('base');
  });
});
