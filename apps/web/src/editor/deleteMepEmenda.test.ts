import { beforeEach, describe, expect, it } from 'vitest';
import { posicionarConexao, trechoDeTubo } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca, isComponent, ProjectStore, type Component, type Familia, type Project } from '@hestia/model';
import { deleteSelectionIn } from './deleteIds.ts';
import { useUi } from './state.ts';

/*
 * Exclusão geral (Delete / comando Excluir) de peça em linha: a peça que une dois tubos alinhados com a mesma família e
 * DN sai com emenda (os tubos viram um trecho só, na mesma transação do apagar). Peça desalinhada (joelho) sai sem mexer
 * nos tubos. Tudo num passo de desfazer.
 */

const SOL = 'fam_pvc_soldavel_tubo_corte';
const GAV = 'fam_agua_fria_registro_gaveta';
const ESG = 'fam_pvc_esgoto_tubo_corte';
const JOELHO = 'fam_pvc_esgoto_joelho90';

const familia = (id: string): Familia => structuredClone(familiaDaBiblioteca(id) as Familia);
const componentes = (p: Project): Component[] => Object.values(p.elements).filter(isComponent);
const tubosDe = (p: Project, familyId: string): Component[] => componentes(p).filter((c) => c.familyId === familyId);

function novoProjeto(): { store: ProjectStore; lv: string } {
  const store = new ProjectStore(createEmptyProject('emenda-mep'));
  const lv = store.project.levels[0]!.id;
  return { store, lv };
}

/** Tubo reto com um registro no meio: t1 (0→2) + registro + t2 (2→4), mesmo DN. */
function cenarioRegistro(): ProjectStore {
  const { store, lv } = novoProjeto();
  const fTubo = familia(SOL);
  const fReg = familia(GAV);
  store.exec({ type: 'upsertFamily', family: fTubo });
  store.exec({ type: 'upsertFamily', family: fReg });
  const t1 = trechoDeTubo([0, 0, 0.5], [2, 0, 0.5], fTubo, 25, { id: 't1', levelId: lv })!;
  const t2 = trechoDeTubo([2, 0, 0.5], [4, 0, 0.5], fTubo, 25, { id: 't2', levelId: lv })!;
  const pos = posicionarConexao(fReg, [2, 0, 0.5], { tipo: 'luva', familiaId: GAV, direcoes: [[-1, 0, 0], [1, 0, 0]], diametros: [25, 25] })!;
  store.exec({ type: 'addComponent', component: t1 });
  store.exec({ type: 'addComponent', component: t2 });
  store.exec({
    type: 'addComponent',
    component: {
      id: 'reg',
      kind: 'component',
      familyId: GAV,
      typeId: pos.typeId ?? null,
      levelId: lv,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      rotation: pos.rotation,
      inclinacao: pos.inclinacao,
      mirrored: false,
      values: pos.values,
      mark: 'REG',
    },
  });
  store.exec({ type: 'connectComponents', a: 'reg', ligacaoA: pos.ligacoes[0]!, b: 't1', ligacaoB: fTubo.ligacoes![1]!.id });
  store.exec({ type: 'connectComponents', a: 'reg', ligacaoA: pos.ligacoes[1]!, b: 't2', ligacaoB: fTubo.ligacoes![0]!.id });
  return store;
}

/** Tubo em L com joelho no canto (tubos perpendiculares: não emenda). */
function cenarioJoelho(): ProjectStore {
  const { store, lv } = novoProjeto();
  const fTubo = familia(ESG);
  const fJoelho = familia(JOELHO);
  store.exec({ type: 'upsertFamily', family: fTubo });
  store.exec({ type: 'upsertFamily', family: fJoelho });
  const t1 = trechoDeTubo([0, 0, 0.5], [2, 0, 0.5], fTubo, 100, { id: 't1', levelId: lv })!;
  const t2 = trechoDeTubo([2, 0, 0.5], [2, 2, 0.5], fTubo, 100, { id: 't2', levelId: lv })!;
  const pos = posicionarConexao(fJoelho, [2, 0, 0.5], { tipo: 'curva90', familiaId: JOELHO, direcoes: [[-1, 0, 0], [0, 1, 0]], diametros: [100, 100] })!;
  store.exec({ type: 'addComponent', component: t1 });
  store.exec({ type: 'addComponent', component: t2 });
  store.exec({
    type: 'addComponent',
    component: {
      id: 'j1',
      kind: 'component',
      familyId: JOELHO,
      typeId: pos.typeId ?? null,
      levelId: lv,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      rotation: pos.rotation,
      inclinacao: pos.inclinacao,
      mirrored: false,
      values: pos.values,
      mark: 'J1',
    },
  });
  store.exec({ type: 'connectComponents', a: 'j1', ligacaoA: pos.ligacoes[0]!, b: 't1', ligacaoB: fTubo.ligacoes![1]!.id });
  store.exec({ type: 'connectComponents', a: 'j1', ligacaoA: pos.ligacoes[1]!, b: 't2', ligacaoB: fTubo.ligacoes![0]!.id });
  return store;
}

function selecionar(store: ProjectStore, ids: string[]): void {
  useUi.setState({ view: 'plan', planKind: 'floor', sectionId: null, areaPlanId: null, levelId: store.project.levels[0]!.id, selection: ids });
}

describe('excluir peça em linha emenda os tubos (Delete comum)', () => {
  beforeEach(() => {
    useUi.setState({ selection: [], areaPlanId: null });
  });

  it('registro num tubo reto: apaga a peça e deixa 1 tubo contínuo', async () => {
    const store = cenarioRegistro();
    selecionar(store, ['reg']);
    await deleteSelectionIn(store);

    expect(store.project.elements['reg']).toBeUndefined();
    const tubos = tubosDe(store.project, SOL);
    expect(tubos).toHaveLength(1);
    // O trecho sobrevivente cobre o tubo inteiro (0→4 m), seja qual for o id preservado pela emenda.
    expect(Number(tubos[0]!.values?.L)).toBeCloseTo(4000, 0);
  });

  it('joelho: apaga a peça e NÃO emenda (os dois tubos continuam separados)', async () => {
    const store = cenarioJoelho();
    selecionar(store, ['j1']);
    await deleteSelectionIn(store);

    expect(store.project.elements['j1']).toBeUndefined();
    expect(tubosDe(store.project, ESG)).toHaveLength(2);
  });

  it('Ctrl+Z restaura a peça e os 2 tubos num passo', async () => {
    const store = cenarioRegistro();
    const antes = structuredClone(store.project);
    selecionar(store, ['reg']);
    await deleteSelectionIn(store);
    expect(tubosDe(store.project, SOL)).toHaveLength(1);

    store.undo();
    expect(tubosDe(store.project, SOL)).toHaveLength(2);
    expect(store.project.elements['reg']).toBeDefined();
    expect(store.project).toEqual(antes);
  });
});
