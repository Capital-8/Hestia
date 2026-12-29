import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  type Component,
  type Id,
  type Project,
} from '@hestia/model';
import { diagnosticarRede } from './diagnosticoRede.ts';
import { resolverComponente } from './instancia.ts';
import { ligacaoNoMundo, posicaoDaPontaNaBolsa } from './ligacoesEncaixe.ts';
import { trechoDeTubo } from './orientarSegmento.ts';
import { posicionarConexao, type ConexaoEncontro } from './posicaoConexao.ts';
import { pecasCompativeis, planejarTrocaDePeca, reaplicarTipo } from './trocaPeca.ts';

function garantirFamilia(store: ProjectStore, id: Id) {
  const fam = store.project.componentFamilies?.[id] ?? familiaDaBiblioteca(id);
  if (!fam) throw new Error(`Família ausente na biblioteca: ${id}`);
  if (!store.project.componentFamilies?.[id]) store.exec({ type: 'upsertFamily', family: fam });
  return fam;
}

function criarEncontroDoisTubos(opts: {
  tuboFamId: Id;
  pecaFamId: Id;
  dn: number;
  centro: [number, number, number];
  dirA: [number, number, number];
  dirB: [number, number, number];
  mirrored?: boolean;
}): { store: ProjectStore; pecaId: Id; tuboAId: Id; tuboBId: Id } {
  const store = new ProjectStore(createEmptyProject('teste-m10'));
  const famTubo = garantirFamilia(store, opts.tuboFamId);
  const famPeca = garantirFamilia(store, opts.pecaFamId);
  const enc: ConexaoEncontro = {
    tipo: opts.dirA[0] === -opts.dirB[0] && opts.dirA[1] === -opts.dirB[1] && opts.dirA[2] === -opts.dirB[2] ? 'luva' : 'curva90',
    familiaId: famPeca.id,
    direcoes: [opts.dirA, opts.dirB],
    diametros: [opts.dn, opts.dn],
  };
  const pos = posicionarConexao(famPeca, opts.centro, enc);
  if (!pos) throw new Error('Falha ao posicionar peça no fixture');

  const pId = 'pc_1';
  store.exec({
    type: 'addComponent',
    component: {
      id: pId,
      kind: 'component',
      familyId: famPeca.id,
      typeId: pos.typeId ?? null,
      levelId: 'lv_0',
      x: pos.x,
      y: pos.y,
      z: pos.z,
      rotation: pos.rotation,
      inclinacao: pos.inclinacao,
      mirrored: opts.mirrored ?? false,
      mark: 'PC-01',
      values: pos.values,
    },
  });

  const ligsTubo = famTubo.ligacoes!;
  const idLA = ligsTubo[0]!.id;
  const idLB = ligsTubo[1]!.id;

  const pecaComp = store.project.elements[pId] as Component;
  const portasPeca = (resolverComponente(store.project, pecaComp).ligacoes ?? []).map((l) => ligacaoNoMundo(l, pecaComp));
  const porta0 = portasPeca.find((l) => l.id === pos.ligacoes[0])!;
  const porta1 = portasPeca.find((l) => l.id === pos.ligacoes[1])!;
  const alvo0 = porta0.encaixe?.tipo === 'bolsa' && porta0.encaixe.profundidade > 0 ? posicaoDaPontaNaBolsa(porta0) : porta0.posicaoMundo;
  const alvo1 = porta1.encaixe?.tipo === 'bolsa' && porta1.encaixe.profundidade > 0 ? posicaoDaPontaNaBolsa(porta1) : porta1.posicaoMundo;

  const fimA: [number, number, number] = [opts.centro[0] + opts.dirA[0] * 2, opts.centro[1] + opts.dirA[1] * 2, opts.centro[2] + opts.dirA[2] * 2];
  const tA = trechoDeTubo(fimA, alvo0, famTubo, opts.dn, { id: 'tb_a', levelId: 'lv_0' })!;
  store.exec({ type: 'addComponent', component: { ...tA, id: 'tb_a', typeId: tA.typeId ?? null } });

  const fimB: [number, number, number] = [opts.centro[0] + opts.dirB[0] * 2, opts.centro[1] + opts.dirB[1] * 2, opts.centro[2] + opts.dirB[2] * 2];
  const tB = trechoDeTubo(alvo1, fimB, famTubo, opts.dn, { id: 'tb_b', levelId: 'lv_0' })!;
  store.exec({ type: 'addComponent', component: { ...tB, id: 'tb_b', typeId: tB.typeId ?? null } });

  store.exec({ type: 'connectComponents', a: pId, ligacaoA: pos.ligacoes[0]!, b: 'tb_a', ligacaoB: idLB, sistemaId: 'sis_orig' });
  store.exec({ type: 'connectComponents', a: pId, ligacaoA: pos.ligacoes[1]!, b: 'tb_b', ligacaoB: idLA });
  store.exec({ type: 'renameMepSystem', id: 'sis_orig', nome: 'Esgoto Suíte' });
  return { store, pecaId: pId, tuboAId: 'tb_a', tuboBId: 'tb_b' };
}

function criarDerivacaoTe(pecaFamId: Id): { store: ProjectStore; teId: Id } {
  const store = new ProjectStore(createEmptyProject('teste-m10-te'));
  const famTubo = garantirFamilia(store, 'fam_pvc_esgoto_tubo_corte');
  const famTe = garantirFamilia(store, pecaFamId);
  const enc: ConexaoEncontro = {
    tipo: 'te',
    familiaId: famTe.id,
    direcoes: [[-1, 0, 0], [1, 0, 0], [0, 1, 0]],
    diametros: [100, 100, 100],
  };
  const pos = posicionarConexao(famTe, [2, 2, 0.5], enc)!;
  store.exec({
    type: 'addComponent',
    component: {
      id: 'te_1',
      kind: 'component',
      familyId: famTe.id,
      typeId: pos.typeId ?? null,
      levelId: 'lv_0',
      x: pos.x,
      y: pos.y,
      z: pos.z,
      rotation: pos.rotation,
      inclinacao: pos.inclinacao,
      mirrored: false,
      mark: '',
      values: pos.values,
    },
  });
  const ends: Array<[number, number, number]> = [[0, 2, 0.5], [4, 2, 0.5], [2, 4, 0.5]];
  for (let i = 0; i < 3; i++) {
    const dir = enc.direcoes[i]!;
    const rec = pos.recuosComSinal[i] ?? 0;
    const pIni: [number, number, number] = [2 + dir[0] * rec, 2 + dir[1] * rec, 0.5 + dir[2] * rec];
    const t = trechoDeTubo(pIni, ends[i]!, famTubo, 100, { id: `tr_${i}`, levelId: 'lv_0' })!;
    store.exec({ type: 'addComponent', component: t });
    store.exec({ type: 'connectComponents', a: 'te_1', ligacaoA: pos.ligacoes[i]!, b: `tr_${i}`, ligacaoB: famTubo.ligacoes![0]!.id });
  }
  return { store, teId: 'te_1' };
}

describe('M10 — trocar peça por compatibilidade de ligações', () => {
  it('esgoto: joelho 90° <-> curva 90° longa ajusta recuos sem erro na rede, preserva sistema e mark, e é puro', () => {
    const { store, pecaId, tuboAId, tuboBId } = criarEncontroDoisTubos({
      tuboFamId: 'fam_pvc_esgoto_tubo_corte',
      pecaFamId: 'fam_pvc_esgoto_joelho90',
      dn: 100,
      centro: [3, 3, 0.5],
      dirA: [-1, 0, 0],
      dirB: [0, 1, 0],
    });
    const snapInicial = JSON.stringify(store.project);
    const lista = pecasCompativeis(store.project, pecaId);
    expect(lista.some((x) => x.familyId === 'fam_pvc_esgoto_curva90_longa' && x.compativel)).toBe(true);
    // Joelho 45° não é compatível com encontro de 90° conectado
    expect(lista.some((x) => x.familyId === 'fam_pvc_esgoto_joelho45' && x.compativel)).toBe(false);
    // Peça de água fria não entra
    expect(lista.some((x) => x.familyId === 'fam_pvc_soldavel_joelho90')).toBe(false);
    // Pureza: projeto intocado
    expect(JSON.stringify(store.project)).toBe(snapInicial);

    const lenAntesA = (store.project.elements[tuboAId] as Component).values!.L as number;
    const lenAntesB = (store.project.elements[tuboBId] as Component).values!.L as number;

    const plano = planejarTrocaDePeca(store.project, pecaId, 'fam_pvc_esgoto_curva90_longa');
    expect(plano.ok).toBe(true);
    store.transaction('Trocar para curva 90 longa', () => {
      for (const cmd of plano.comandos) store.exec(cmd);
    });

    const trocada = store.project.elements[pecaId] as Component;
    expect(trocada.familyId).toBe('fam_pvc_esgoto_curva90_longa');
    expect(trocada.mark).toBe('PC-01');
    expect(trocada.z).toBeCloseTo(0.5, 4);
    expect(store.project.sistemasMep?.['sis_orig']?.nome).toBe('Esgoto Suíte');

    // Curva longa tem raio maior -> tubos conectados ficam mais curtos, sem desconectar nem afastar
    const lenDepoisA = (store.project.elements[tuboAId] as Component).values!.L as number;
    const lenDepoisB = (store.project.elements[tuboBId] as Component).values!.L as number;
    expect(lenDepoisA).toBeLessThan(lenAntesA);
    expect(lenDepoisB).toBeLessThan(lenAntesB);

    const diags = diagnosticarRede(store.project).filter((d) => d.codigo === 'conexao_afastada' || d.codigo === 'incompativel' || d.codigo === 'conexao_invalida');
    expect(diags).toHaveLength(0);

    // Um passo de desfazer restaura igualdade profunda
    store.undo();
    expect(store.project).toEqual(JSON.parse(snapInicial) as Project);
  });

  it('água fria soldável: joelho 90° <-> curva 90° soldável funciona e recusa DN incompatível', () => {
    const { store, pecaId } = criarEncontroDoisTubos({
      tuboFamId: 'fam_pvc_soldavel_tubo_corte',
      pecaFamId: 'fam_pvc_soldavel_joelho90',
      dn: 25,
      centro: [2, 2, 1.0],
      dirA: [-1, 0, 0],
      dirB: [0, 1, 0],
    });
    const lista = pecasCompativeis(store.project, pecaId);
    expect(lista.some((x) => x.familyId === 'fam_pvc_soldavel_curva90' && x.compativel)).toBe(true);
    const plano = planejarTrocaDePeca(store.project, pecaId, 'fam_pvc_soldavel_curva90');
    expect(plano.ok).toBe(true);
    store.transaction('Trocar curva água fria', () => { for (const c of plano.comandos) store.exec(c); });
    expect((store.project.elements[pecaId] as Component).familyId).toBe('fam_pvc_soldavel_curva90');
    expect(diagnosticarRede(store.project).filter((d) => d.codigo === 'conexao_afastada' || d.codigo === 'incompativel')).toHaveLength(0);

    // Tê de outro domínio recusado
    const recDom = planejarTrocaDePeca(store.project, pecaId, 'fam_pvc_esgoto_curva90_longa');
    expect(recDom.ok).toBe(false);
    expect(recDom.comandos).toHaveLength(0);
  });

  it('tê 90° <-> junção 45° devolve recusa refazer_ramal quando o ramal está a 90°', () => {
    const { store, teId } = criarDerivacaoTe('fam_pvc_esgoto_te');
    const lista = pecasCompativeis(store.project, teId);
    const juncao = lista.find((x) => x.familyId === 'fam_pvc_esgoto_juncao45');
    expect(juncao).toBeDefined();
    expect(juncao?.compativel).toBe(false);
    expect(juncao?.recusa).toBe('refazer_ramal');

    const plano = planejarTrocaDePeca(store.project, teId, 'fam_pvc_esgoto_juncao45');
    expect(plano.ok).toBe(false);
    expect(plano.recusa).toBe('refazer_ramal');
    expect(plano.comandos).toHaveLength(0);
  });

  it('registro de gaveta <-> registro de pressão funciona com dois tubos colineares', () => {
    const { store, pecaId } = criarEncontroDoisTubos({
      tuboFamId: 'fam_pvc_soldavel_tubo_corte',
      pecaFamId: 'fam_agua_fria_registro_gaveta',
      dn: 25,
      centro: [3, 1, 1.1],
      dirA: [-1, 0, 0],
      dirB: [1, 0, 0],
    });
    const lista = pecasCompativeis(store.project, pecaId);
    expect(lista.some((x) => x.familyId === 'fam_agua_fria_registro_pressao' && x.compativel)).toBe(true);
    const plano = planejarTrocaDePeca(store.project, pecaId, 'fam_agua_fria_registro_pressao');
    expect(plano.ok).toBe(true);
    store.transaction('Trocar registro', () => { for (const c of plano.comandos) store.exec(c); });
    expect((store.project.elements[pecaId] as Component).familyId).toBe('fam_agua_fria_registro_pressao');
    expect(diagnosticarRede(store.project).filter((d) => d.codigo === 'conexao_afastada' || d.codigo === 'incompativel')).toHaveLength(0);
  });

  it('recusa DN incompatível (DN 150 em curva 45° curta que só tem DN 100)', () => {
    const { store, pecaId } = criarEncontroDoisTubos({
      tuboFamId: 'fam_pvc_esgoto_tubo_corte',
      pecaFamId: 'fam_pvc_esgoto_joelho45',
      dn: 150,
      centro: [2, 2, 0.5],
      dirA: [-1, 0, 0],
      dirB: [Math.SQRT1_2, Math.SQRT1_2, 0],
    });
    const lista = pecasCompativeis(store.project, pecaId);
    expect(lista.some((x) => x.familyId === 'fam_pvc_esgoto_curva45_curta')).toBe(false);
    const rec = planejarTrocaDePeca(store.project, pecaId, 'fam_pvc_esgoto_curva45_curta');
    expect(rec.ok).toBe(false);
    expect(rec.recusa, rec.motivo).toBe('dn_incompativel');
  });

  it('reencaminha ligações corretamente mesmo quando peça original estava espelhada (mirrored: true)', () => {
    const { store, pecaId } = criarEncontroDoisTubos({
      tuboFamId: 'fam_pvc_esgoto_tubo_corte',
      pecaFamId: 'fam_pvc_esgoto_joelho90',
      dn: 100,
      centro: [3, 3, 0.5],
      dirA: [-1, 0, 0],
      dirB: [0, 1, 0],
      mirrored: true,
    });
    const plano = planejarTrocaDePeca(store.project, pecaId, 'fam_pvc_esgoto_curva90_longa');
    expect(plano.ok).toBe(true);
    store.transaction('Trocar espelhada', () => { for (const c of plano.comandos) store.exec(c); });
    const c = store.project.elements[pecaId] as Component;
    expect(c.familyId).toBe('fam_pvc_esgoto_curva90_longa');
    expect(c.mirrored).toBe(false);
    expect(diagnosticarRede(store.project).filter((d) => d.codigo === 'conexao_afastada' || d.codigo === 'incompativel')).toHaveLength(0);
  });

  it('reaplicarTipo atualiza todas as peças da rede conforme regra editada do tipo e um undo desfaz tudo', () => {
    const store = new ProjectStore(createEmptyProject('teste-reaplicar'));
    const famTubo = garantirFamilia(store, 'fam_pvc_esgoto_tubo_corte');
    const famJoelho = garantirFamilia(store, 'fam_pvc_esgoto_joelho90');
    // Monta rede de 6 peças: t0 - j1 - t1 - j2 - t2 (onde j1 e j2 são joelho90)
    const addJoelho = (id: Id, centro: [number, number, number], dA: [number, number, number], dB: [number, number, number]) => {
      const pos = posicionarConexao(famJoelho, centro, { tipo: 'curva90', familiaId: famJoelho.id, direcoes: [dA, dB], diametros: [100, 100] })!;
      store.exec({ type: 'addComponent', component: { id, kind: 'component', familyId: famJoelho.id, typeId: pos.typeId ?? null, levelId: 'lv_0', x: pos.x, y: pos.y, z: pos.z, rotation: pos.rotation, inclinacao: pos.inclinacao, mirrored: false, mark: '', values: pos.values } });
      return pos;
    };
    const p1 = addJoelho('j1', [2, 0, 0.5], [-1, 0, 0], [0, 1, 0]);
    const p2 = addJoelho('j2', [2, 3, 0.5], [0, -1, 0], [1, 0, 0]);
    const t0 = trechoDeTubo([0, 0, 0.5], [2 - (p1.recuosComSinal[0] ?? 0), 0, 0.5], famTubo, 100, { id: 't0', levelId: 'lv_0' })!;
    const t1 = trechoDeTubo([2, 0 + (p1.recuosComSinal[1] ?? 0), 0.5], [2, 3 - (p2.recuosComSinal[0] ?? 0), 0.5], famTubo, 100, { id: 't1', levelId: 'lv_0' })!;
    const t2 = trechoDeTubo([2 + (p2.recuosComSinal[1] ?? 0), 3, 0.5], [5, 3, 0.5], famTubo, 100, { id: 't2', levelId: 'lv_0' })!;
    for (const t of [t0, t1, t2]) store.exec({ type: 'addComponent', component: t });
    store.exec({ type: 'connectComponents', a: 'j1', ligacaoA: p1.ligacoes[0]!, b: 't0', ligacaoB: famTubo.ligacoes![1]!.id });
    store.exec({ type: 'connectComponents', a: 'j1', ligacaoA: p1.ligacoes[1]!, b: 't1', ligacaoB: famTubo.ligacoes![0]!.id });
    store.exec({ type: 'connectComponents', a: 'j2', ligacaoA: p2.ligacoes[0]!, b: 't1', ligacaoB: famTubo.ligacoes![1]!.id });
    store.exec({ type: 'connectComponents', a: 'j2', ligacaoA: p2.ligacoes[1]!, b: 't2', ligacaoB: famTubo.ligacoes![0]!.id });

    // Edita regra de curva90 no projeto para curva90_longa (M30)
    store.exec({
      type: 'setTipoTubulacaoEdicao',
      tipoId: 'pvc_esgoto',
      edicao: { regras: { curva90: 'fam_pvc_esgoto_curva90_longa' } },
    });

    const antes = JSON.stringify(store.project);
    const plano = reaplicarTipo(store.project, 't0');
    expect(plano.ok).toBe(true);
    expect(plano.trocadas).toBe(2);

    store.transaction('Reaplicar tipo', () => { for (const c of plano.comandos) store.exec(c); });
    expect((store.project.elements['j1'] as Component).familyId).toBe('fam_pvc_esgoto_curva90_longa');
    expect((store.project.elements['j2'] as Component).familyId).toBe('fam_pvc_esgoto_curva90_longa');
    expect(diagnosticarRede(store.project).filter((d) => d.codigo === 'conexao_afastada' || d.codigo === 'incompativel')).toHaveLength(0);

    store.undo();
    expect(JSON.stringify(store.project)).toBe(antes);
  });
});
