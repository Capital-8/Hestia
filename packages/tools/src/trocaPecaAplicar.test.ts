import { describe, expect, it } from 'vitest';
import { diagnosticarRede, posicionarConexao, trechoDeTubo } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca, isComponent, ProjectStore, type Component } from '@hestia/model';
import { opcoesTubo } from './tuboTool.ts';
import { clickAt, makeEnv, tool } from './testEnv.ts';
import { aplicarReaplicarTipo, aplicarTrocaDePeca, opcoesDeTrocaComum } from './trocaPecaAplicar.ts';

const ESG_KRONA = 'fam_pvc_esgoto_tubo_corte';
const JOELHO = 'fam_pvc_esgoto_joelho90';
const CURVA = 'fam_pvc_esgoto_curva90_longa';
const TE = 'fam_pvc_esgoto_te';
const JUNCAO = 'fam_pvc_esgoto_juncao45';

const semErrosRede = (p: ReturnType<typeof makeEnv>['store']['project']) =>
  diagnosticarRede(p).filter((d) =>
    ['conexao_afastada', 'incompativel', 'conexao_invalida', 'conexoes_coladas', 'ligacao_incompativel'].includes(d.codigo),
  );

function criaCanto(ctx: ReturnType<typeof makeEnv>) {
  ctx.env.options().componentFamilyId = ESG_KRONA;
  opcoesTubo.dn = 100;
  opcoesTubo.z = 0.5;
  opcoesTubo.declividade = 0;
  const t = tool('tubo', ctx.env);
  clickAt(t, 0, 0);
  clickAt(t, 2, 0);
  clickAt(t, 2, 2);
  t.cancel();
}

function criaRamal(ctx: ReturnType<typeof makeEnv>) {
  criaCanto(ctx);
  // Acrescenta ramo no meio do primeiro trecho para gerar um Tê 90°.
  ctx.env.options().componentFamilyId = ESG_KRONA;
  opcoesTubo.dn = 100;
  opcoesTubo.z = 0.5;
  opcoesTubo.declividade = 0;
  const t = tool('tubo', ctx.env);
  clickAt(t, 1, 0);
  clickAt(t, 1, 2);
  t.cancel();
}

describe('trocaPecaAplicar (M11)', () => {
  it('troca joelho 90 por curva 90 longa e desfaz tudo com 1 undo()', () => {
    const ctx = makeEnv();
    criaCanto(ctx);
    const snapAntes = JSON.stringify(ctx.store.project);
    const joelho = Object.values(ctx.store.project.elements).filter(isComponent).find((c) => c.familyId === JOELHO)!;
    expect(joelho).toBeDefined();

    const opts = opcoesDeTrocaComum(ctx.store.project, [joelho.id]);
    expect(opts.some((o) => o.familyId === CURVA && o.compativel)).toBe(true);

    const res = aplicarTrocaDePeca(ctx.env, [joelho.id], CURVA);
    expect(res.ok).toBe(true);
    expect(res.trocadas).toBe(1);
    expect((ctx.store.project.elements[joelho.id] as Component).familyId).toBe(CURVA);
    expect(semErrosRede(ctx.store.project)).toEqual([]);

    ctx.store.undo();
    expect(JSON.stringify(ctx.store.project)).toBe(snapAntes);
  });

  it('calcula interseção comum em seleção múltipla e troca todas em 1 transação', () => {
    const ctx = makeEnv();
    ctx.env.options().componentFamilyId = ESG_KRONA;
    opcoesTubo.dn = 100;
    opcoesTubo.z = 0.5;
    opcoesTubo.declividade = 0;
    const t = tool('tubo', ctx.env);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    clickAt(t, 2, 2);
    clickAt(t, 4, 2);
    t.cancel();

    const joelhos = Object.values(ctx.store.project.elements).filter(isComponent).filter((c) => c.familyId === JOELHO);
    expect(joelhos.length).toBe(2);
    const ids = joelhos.map((j) => j.id);
    const comum = opcoesDeTrocaComum(ctx.store.project, ids);
    expect(comum.some((c) => c.familyId === CURVA && c.compativel)).toBe(true);

    const snap = JSON.stringify(ctx.store.project);
    const res = aplicarTrocaDePeca(ctx.env, ids, CURVA);
    expect(res.ok).toBe(true);
    expect(res.trocadas).toBe(2);
    expect(ids.every((id) => (ctx.store.project.elements[id] as Component).familyId === CURVA)).toBe(true);
    expect(semErrosRede(ctx.store.project)).toEqual([]);

    ctx.store.undo();
    expect(JSON.stringify(ctx.store.project)).toBe(snap);
  });

  it('refaz ramal automaticamente ao trocar tê 90° <-> junção 45° em 1 transação', () => {
    const ctx = makeEnv();
    criaRamal(ctx);
    const te = Object.values(ctx.store.project.elements).filter(isComponent).find((c) => c.familyId === TE);
    expect(te).toBeDefined();
    const snapAntes = JSON.stringify(ctx.store.project);

    const r1 = aplicarTrocaDePeca(ctx.env, [te!.id], JUNCAO);
    expect(r1, JSON.stringify(r1)).toMatchObject({ ok: true, refezRamal: 1 });
    expect((ctx.store.project.elements[te!.id] as Component).familyId).toBe(JUNCAO);
    expect(semErrosRede(ctx.store.project)).toEqual([]);

    // Volta para Tê 90° e depois desfaz com 2 undos até o snapAntes.
    const r2 = aplicarTrocaDePeca(ctx.env, [te!.id], TE);
    expect(r2.ok).toBe(true);
    expect((ctx.store.project.elements[te!.id] as Component).familyId).toBe(TE);
    expect(semErrosRede(ctx.store.project)).toEqual([]);

    ctx.store.undo();
    ctx.store.undo();
    expect(JSON.stringify(ctx.store.project)).toBe(snapAntes);
  });

  it('reaplica regra editada do tipo na rede inteira em 1 transação', () => {
    const base = createEmptyProject('reap');
    const store = new ProjectStore(base);
    const lv = store.project.levels[0]!.id;
    const fTubo = familiaDaBiblioteca(ESG_KRONA)!;
    const fJoelho = familiaDaBiblioteca(JOELHO)!;
    const fCurva = familiaDaBiblioteca(CURVA)!;
    for (const f of [fTubo, fJoelho, fCurva]) store.exec({ type: 'upsertFamily', family: structuredClone(f) });

    const t1 = trechoDeTubo([0, 0, 0.5], [2, 0, 0.5], fTubo, 100, { id: 't1', levelId: lv })!;
    const t2 = trechoDeTubo([2, 0, 0.5], [2, 2, 0.5], fTubo, 100, { id: 't2', levelId: lv })!;
    const pos = posicionarConexao(fJoelho, [2, 0, 0.5], { tipo: 'curva90', familiaId: JOELHO, direcoes: [[-1, 0, 0], [0, 1, 0]], diametros: [100, 100] })!;
    store.exec({ type: 'addComponent', component: t1 });
    store.exec({ type: 'addComponent', component: t2 });
    store.exec({ type: 'addComponent', component: { id: 'j1', kind: 'component', familyId: JOELHO, typeId: pos.typeId ?? null, levelId: lv, x: pos.x, y: pos.y, z: pos.z, rotation: pos.rotation, inclinacao: pos.inclinacao, mirrored: false, values: pos.values, mark: '' } });
    const idA = fTubo.ligacoes![0]!.id;
    const idB = fTubo.ligacoes![1]!.id;
    store.exec({ type: 'connectComponents', a: 'j1', ligacaoA: pos.ligacoes[0]!, b: 't1', ligacaoB: idB });
    store.exec({ type: 'connectComponents', a: 'j1', ligacaoA: pos.ligacoes[1]!, b: 't2', ligacaoB: idA });
    store.exec({ type: 'setTipoTubulacaoEdicao', tipoId: 'pvc_esgoto', edicao: { regras: { curva90: CURVA } } });

    const env = { project: () => store.project, exec: (c: Parameters<typeof store.exec>[0]) => store.exec(c), transaction: (l: string, fn: () => void) => store.transaction(l, fn), say: () => {}, done: () => {}, levelId: () => lv, selection: () => ['t1'], setSelection: () => {}, gridStep: () => 0.1, metersPerPixel: () => 0.01, options: () => ({} as never) };
    const snap = JSON.stringify(store.project);
    const res = aplicarReaplicarTipo(env as never, 't1');
    expect(res.ok).toBe(true);
    expect(res.trocadas).toBe(1);
    expect((store.project.elements['j1'] as Component).familyId).toBe(CURVA);

    store.undo();
    expect(JSON.stringify(store.project)).toBe(snap);
  });
});
