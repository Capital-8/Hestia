import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  type Component,
  type Id,
  type Project,
} from '@hestia/model';
import { diagnosticarRede } from './diagnosticoRede.ts';
import { resolverComponente } from './instancia.ts';
import { ligacaoNoMundo, posicaoDaPontaNaBolsa } from './ligacoesEncaixe.ts';
import { trechoDeTubo } from './orientarSegmento.ts';
import { posicionarConexao, type ConexaoEncontro, type TipoConexao } from './posicaoConexao.ts';
import { planejarTrocaDeDnDaPeca } from './trocaDnPeca.ts';

/* Trocar o DN de uma peça em linha (registro, tê, joelho): o tubo mantém o DN, a peça muda e entram reduções dos dois lados. */

const SOL = 'fam_pvc_soldavel_tubo_corte';
const RED = 'fam_pvc_soldavel_luva_reducao';
const GAVETA = 'fam_agua_fria_registro_gaveta';
const JOELHO = 'fam_pvc_soldavel_joelho90';

function garantirFamilia(store: ProjectStore, id: Id) {
  const fam = store.project.componentFamilies?.[id] ?? familiaDaBiblioteca(id);
  if (!fam) throw new Error(`Família ausente na biblioteca: ${id}`);
  if (!store.project.componentFamilies?.[id]) store.exec({ type: 'upsertFamily', family: fam });
  return fam;
}

function criarPecaEntreDoisTubos(opts: {
  pecaFamId: Id;
  dn: number;
  centro: [number, number, number];
  dirA: [number, number, number];
  dirB: [number, number, number];
  tipo: TipoConexao;
}): { store: ProjectStore; pecaId: Id; tuboAId: Id; tuboBId: Id } {
  const store = new ProjectStore(createEmptyProject('teste-troca-dn-peca'));
  const famTubo = garantirFamilia(store, SOL);
  const famPeca = garantirFamilia(store, opts.pecaFamId);
  const enc: ConexaoEncontro = {
    tipo: opts.tipo,
    familiaId: famPeca.id,
    direcoes: [opts.dirA, opts.dirB],
    diametros: [opts.dn, opts.dn],
  };
  const pos = posicionarConexao(famPeca, opts.centro, enc);
  if (!pos) throw new Error('Falha ao posicionar a peça no fixture');

  const pecaId = 'pc_1';
  store.exec({
    type: 'addComponent',
    component: {
      id: pecaId,
      kind: 'component',
      familyId: famPeca.id,
      typeId: null,
      levelId: 'lv_0',
      x: pos.x,
      y: pos.y,
      z: pos.z,
      rotation: pos.rotation,
      inclinacao: pos.inclinacao,
      mirrored: false,
      mark: 'PC-01',
      values: pos.values,
    },
  });

  const pecaComp = store.project.elements[pecaId] as Component;
  const portas = (resolverComponente(store.project, pecaComp).ligacoes ?? []).map((l) => ligacaoNoMundo(l, pecaComp));
  const alvo = (ligId: string): [number, number, number] => {
    const porta = portas.find((l) => l.id === ligId);
    if (!porta) throw new Error(`Porta ${ligId} ausente no fixture`);
    return porta.encaixe?.tipo === 'bolsa' && porta.encaixe.profundidade > 0 ? posicaoDaPontaNaBolsa(porta) : porta.posicaoMundo;
  };
  const alvo0 = alvo(pos.ligacoes[0]!);
  const alvo1 = alvo(pos.ligacoes[1]!);

  const fim = (dir: readonly number[], k: number): [number, number, number] => [
    opts.centro[0] + (dir[0] ?? 0) * k,
    opts.centro[1] + (dir[1] ?? 0) * k,
    opts.centro[2] + (dir[2] ?? 0) * k,
  ];
  const tA = trechoDeTubo(fim(opts.dirA, 2), alvo0, famTubo, opts.dn, { id: 'tb_a', levelId: 'lv_0' });
  const tB = trechoDeTubo(alvo1, fim(opts.dirB, 2), famTubo, opts.dn, { id: 'tb_b', levelId: 'lv_0' });
  if (!tA || !tB) throw new Error('Falha ao criar os tubos do fixture');
  store.exec({ type: 'addComponent', component: { ...tA, typeId: null } });
  store.exec({ type: 'addComponent', component: { ...tB, typeId: null } });

  const idLA = famTubo.ligacoes![0]!.id;
  const idLB = famTubo.ligacoes![1]!.id;
  store.exec({ type: 'connectComponents', a: pecaId, ligacaoA: pos.ligacoes[0]!, b: 'tb_a', ligacaoB: idLB, sistemaId: 'sis_peca' });
  store.exec({ type: 'connectComponents', a: pecaId, ligacaoA: pos.ligacoes[1]!, b: 'tb_b', ligacaoB: idLA });
  store.exec({ type: 'renameMepSystem', id: 'sis_peca', nome: 'Água fria teste' });
  return { store, pecaId, tuboAId: 'tb_a', tuboBId: 'tb_b' };
}

function criarTeEntreTresTubos(pecaFamId: Id, dn: number, centro: [number, number, number], dirs: Array<[number, number, number]>): { store: ProjectStore; pecaId: Id; tubos: Id[] } {
  const store = new ProjectStore(createEmptyProject('teste-troca-dn-te'));
  const famTubo = garantirFamilia(store, SOL);
  const famPeca = garantirFamilia(store, pecaFamId);
  const pos = posicionarConexao(famPeca, centro, { tipo: 'te', familiaId: famPeca.id, direcoes: dirs, diametros: dirs.map(() => dn) });
  if (!pos) throw new Error('Falha ao posicionar o tê no fixture');
  store.exec({
    type: 'addComponent',
    component: { id: 'te_1', kind: 'component', familyId: famPeca.id, typeId: null, levelId: 'lv_0', x: pos.x, y: pos.y, z: pos.z, rotation: pos.rotation, inclinacao: pos.inclinacao, mirrored: false, mark: 'TE-01', values: pos.values },
  });
  const peca = store.project.elements.te_1 as Component;
  const portas = (resolverComponente(store.project, peca).ligacoes ?? []).map((l) => ligacaoNoMundo(l, peca));
  const tubos: Id[] = [];
  dirs.forEach((dir, i) => {
    const ligId = pos.ligacoes[i]!;
    const porta = portas.find((l) => l.id === ligId)!;
    const alvo: [number, number, number] = porta.encaixe?.tipo === 'bolsa' && porta.encaixe.profundidade > 0 ? posicaoDaPontaNaBolsa(porta) : porta.posicaoMundo;
    const fim: [number, number, number] = [centro[0] + dir[0] * 2, centro[1] + dir[1] * 2, centro[2] + dir[2] * 2];
    const id = `tt_${i}`;
    const t = trechoDeTubo(fim, alvo, famTubo, dn, { id, levelId: 'lv_0' });
    if (!t) throw new Error('Falha ao criar os tubos do tê no fixture');
    store.exec({ type: 'addComponent', component: { ...t, typeId: null } });
    store.exec({ type: 'connectComponents', a: 'te_1', ligacaoA: ligId, b: id, ligacaoB: famTubo.ligacoes![1]!.id, sistemaId: 'sis_te' });
    tubos.push(id);
  });
  store.exec({ type: 'renameMepSystem', id: 'sis_te', nome: 'Água fria tê' });
  return { store, pecaId: 'te_1', tubos };
}

const componentes = (store: ProjectStore): Component[] => Object.values(store.project.elements).filter(isComponent);const reducoes = (store: ProjectStore): Component[] => componentes(store).filter((c) => c.familyId === RED);
const comprimento = (store: ProjectStore, id: Id): number => Number((store.project.elements[id] as Component).values?.L);
const estruturais = (store: ProjectStore): string[] =>
  diagnosticarRede(store.project)
    .filter((d) => d.codigo === 'conexao_afastada' || d.codigo === 'incompativel' || d.codigo === 'conexoes_coladas' || d.codigo === 'conexao_invalida')
    .map((d) => `${d.codigo}:${d.elementId}`);

describe('trocar o DN de uma peça em linha (o tubo mantém o DN)', () => {
  it('registro DN 20 → DN 25 num tubo DN 20 gera 2 reduções, encurta os tubos e não deixa ponta solta', () => {
    const { store, pecaId, tuboAId, tuboBId } = criarPecaEntreDoisTubos({
      pecaFamId: GAVETA,
      dn: 20,
      centro: [2, 1, 1],
      dirA: [-1, 0, 0],
      dirB: [1, 0, 0],
      tipo: 'luva',
    });
    const snapInicial = JSON.stringify(store.project);
    const lenAntesA = comprimento(store, tuboAId);
    const lenAntesB = comprimento(store, tuboBId);
    expect(reducoes(store)).toHaveLength(0);

    const plano = planejarTrocaDeDnDaPeca(store.project, pecaId, 25);
    expect(plano.ok, plano.motivo).toBe(true);
    expect(plano.reducoes).toBe(2);
    store.transaction('Trocar DN do registro', () => {
      for (const c of plano.comandos) store.exec(c);
    });

    expectedPecaDn25(store, pecaId, tuboAId, tuboBId, lenAntesA, lenAntesB);
    store.undo();
    expect(store.project).toEqual(JSON.parse(snapInicial) as Project);
  });

  it('joelho DN 25 → DN 32 com tubos DN 25 também entra com 2 reduções e trechos curtos de tubo', () => {
    const { store, pecaId, tuboAId, tuboBId } = criarPecaEntreDoisTubos({
      pecaFamId: JOELHO,
      dn: 25,
      centro: [2, 2, 1],
      dirA: [-1, 0, 0],
      dirB: [0, 1, 0],
      tipo: 'curva90',
    });
    const lenAntesA = comprimento(store, tuboAId);
    const lenAntesB = comprimento(store, tuboBId);
    const plano = planejarTrocaDeDnDaPeca(store.project, pecaId, 32);
    expect(plano.ok, plano.motivo).toBe(true);
    expect(plano.reducoes).toBe(2);
    store.transaction('Trocar DN do joelho', () => {
      for (const c of plano.comandos) store.exec(c);
    });

    expect((store.project.elements[pecaId] as Component).values?.DN).toBe(32);
    expect(reducoes(store)).toHaveLength(2);
    expect(comprimento(store, tuboAId)).toBeLessThan(lenAntesA);
    expect(comprimento(store, tuboBId)).toBeLessThan(lenAntesB);
    expect(estruturais(store)).toEqual([]);
    const abertas = diagnosticarRede(store.project).filter((d) => d.codigo === 'ligacao_aberta').map((d) => d.elementId);
    expect(abertas.sort()).toEqual([tuboAId, tuboBId].sort());
  });

  it('tê DN 25 → DN 32 com três tubos DN 25: uma redução por lado e nenhuma ponta solta', () => {
    const { store, pecaId, tubos } = criarTeEntreTresTubos(
      'fam_pvc_soldavel_te',
      25,
      [2, 2, 1],
      [[-1, 0, 0], [1, 0, 0], [0, 1, 0]],
    );
    const snap = JSON.stringify(store.project);
    const antes = tubos.map((id) => comprimento(store, id));
    const plano = planejarTrocaDeDnDaPeca(store.project, pecaId, 32);
    expect(plano.ok, plano.motivo).toBe(true);
    expect(plano.reducoes).toBe(3);
    store.transaction('Trocar DN do tê', () => {
      for (const c of plano.comandos) store.exec(c);
    });
    expect((store.project.elements[pecaId] as Component).values?.DN).toBe(32);
    expect(reducoes(store)).toHaveLength(3);
    tubos.forEach((id, i) => expect(comprimento(store, id)).toBeLessThan(antes[i]!));
    expect(estruturais(store)).toEqual([]);
    const abertas = diagnosticarRede(store.project).filter((d) => d.codigo === 'ligacao_aberta').map((d) => d.elementId);
    expect(abertas.sort()).toEqual([...tubos].sort());
    expect(store.project.sistemasMep?.['sis_te']?.nome).toBe('Água fria tê');
    store.undo();
    expect(JSON.stringify(store.project)).toBe(snap);
  });

  it('peça de bitola composta (tê de redução) é recusada com motivo, em vez de virar um tê comum', () => {
    const store = new ProjectStore(createEmptyProject('teste-dn2'));
    const fam = familiaDaBiblioteca('fam_pvc_esgoto_te_reducao')!;
    store.exec({ type: 'upsertFamily', family: structuredClone(fam) });
    store.exec({
      type: 'addComponent',
      component: { id: 'te_r', kind: 'component', familyId: fam.id, typeId: null, levelId: 'lv_0', x: 0, y: 0, z: 1, rotation: 0, inclinacao: [0, 0], mirrored: false, mark: '', values: { DN: 100, DN2: 75 } },
    });
    const r = planejarTrocaDeDnDaPeca(store.project, 'te_r', 150);
    expect(r.ok).toBe(false);
    expect(r.recusa).toBe('dn_incompativel');
    expect(r.motivo).toBeTruthy();
  });

  it('sem par direto, encadeia reduções: registro DN 20 → DN 50 usa 50x25 e 25x20 em cada lado', () => {
    const { store, pecaId, tuboAId, tuboBId } = criarPecaEntreDoisTubos({
      pecaFamId: GAVETA,
      dn: 20,
      centro: [2, 1, 1],
      dirA: [-1, 0, 0],
      dirB: [1, 0, 0],
      tipo: 'luva',
    });
    const lenAntesA = comprimento(store, tuboAId);
    const lenAntesB = comprimento(store, tuboBId);
    const plano = planejarTrocaDeDnDaPeca(store.project, pecaId, 50);
    expect(plano.ok, plano.motivo).toBe(true);
    expect(plano.reducoes).toBe(4);
    store.transaction('Trocar DN do registro em cadeia', () => {
      for (const c of plano.comandos) store.exec(c);
    });
    expect((store.project.elements[pecaId] as Component).values?.DN).toBe(50);
    expect(reducoes(store)).toHaveLength(4);
    expect(comprimento(store, tuboAId)).toBeLessThan(lenAntesA);
    expect(comprimento(store, tuboBId)).toBeLessThan(lenAntesB);
    expect(estruturais(store)).toEqual([]);
  });

  it('mesmo DN não gera comando; DN que a peça não tem é recusado com o motivo', () => {
    const { store, pecaId } = criarPecaEntreDoisTubos({
      pecaFamId: GAVETA,
      dn: 20,
      centro: [2, 1, 1],
      dirA: [-1, 0, 0],
      dirB: [1, 0, 0],
      tipo: 'luva',
    });
    const igual = planejarTrocaDeDnDaPeca(store.project, pecaId, 20);
    expect(igual).toMatchObject({ ok: true, comandos: [], reducoes: 0 });
    const invalido = planejarTrocaDeDnDaPeca(store.project, pecaId, 63);
    expect(invalido.ok).toBe(false);
    expect(invalido.recusa).toBe('dn_incompativel');
    expect(invalido.motivo).toContain('não possui DN 63');
  });
});

function expectedPecaDn25(store: ProjectStore, pecaId: Id, tuboAId: Id, tuboBId: Id, lenAntesA: number, lenAntesB: number): void {
  const peca = store.project.elements[pecaId] as Component;
  expect(peca.values?.DN).toBe(25);
  expect(reducoes(store)).toHaveLength(2);
  expect(comprimento(store, tuboAId)).toBeLessThan(lenAntesA);
  expect(comprimento(store, tuboBId)).toBeLessThan(lenAntesB);
  expect(estruturais(store)).toEqual([]);

  // Sem pontas soltas: só os extremos afastados dos dois tubos originais continuam abertos.
  const abertas = diagnosticarRede(store.project)
    .filter((d) => d.codigo === 'ligacao_aberta')
    .map((d) => `${d.elementId}:${d.ligacaoId}`)
    .sort();
  expect(abertas).toHaveLength(2);
  for (const chave of abertas) expect(chave.startsWith(`${tuboAId}:`) || chave.startsWith(`${tuboBId}:`)).toBe(true);
  expect(store.project.sistemasMep?.['sis_peca']?.nome).toBe('Água fria teste');
}
