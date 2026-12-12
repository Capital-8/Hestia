import { describe, expect, it } from 'vitest';
import { createEmptyProject } from './defaults.ts';
import { FAMILIA_ARMARIO } from './familia/exemplos.ts';
import type { Familia, Parametro } from './familia/tipos.ts';
import type { Ligacao } from './familia/tiposLigacao.ts';
import { ProjectStore } from './history.ts';
import type { Component } from './types.ts';

/*
 * Comando `setSistemaDasConexoes` (modo de edição do sistema): põe ou tira peças do sistema lógico sem mexer na geometria, mantém
 * as duas pontas da conexão iguais e apaga o sistema que ficou sem conexão. Um passo de desfazer por chamada.
 */

const lig = (id: string, dominio: Ligacao['dominio'], z: string, dir: string): Ligacao => ({
  id,
  nome: id,
  dominio,
  secao: 'redonda',
  posicao: ['0', '0', z],
  direcao: ['0', '0', dir],
  diametro: '50',
  fluxo: 'ambos',
});

const PARAM_DN: Parametro = { id: 'DN', nome: 'Diâmetro', tipo: 'comprimento', escopo: 'instancia', padrao: 50 };

const familia = (id: string, dominio: Ligacao['dominio']): Familia => ({
  ...structuredClone(FAMILIA_ARMARIO),
  id,
  nome: id,
  parametros: [...FAMILIA_ARMARIO.parametros, PARAM_DN],
  ligacoes: [lig('a', dominio, '0', '-1'), lig('b', dominio, 'L', '1')],
});

const FAM_ESGOTO = familia('fam_esgoto_sis', 'esgoto');
const FAM_AGUA = familia('fam_agua_sis', 'agua_fria');

const componente = (id: string, familyId: string): Omit<Component, 'order'> => ({
  id,
  kind: 'component',
  familyId,
  typeId: null,
  levelId: 'lv_0',
  x: 0,
  y: 0,
  z: 0,
  rotation: 0,
  mirrored: false,
  mark: id,
});

function lojaCom(ids: readonly string[], familyId = FAM_ESGOTO.id): ProjectStore {
  const store = new ProjectStore(createEmptyProject('t'));
  store.exec({ type: 'upsertFamily', family: structuredClone(FAM_ESGOTO) });
  store.exec({ type: 'upsertFamily', family: structuredClone(FAM_AGUA) });
  for (const id of ids) store.exec({ type: 'addComponent', component: componente(id, familyId) });
  return store;
}

const ligar = (store: ProjectStore, a: string, la: string, b: string, lb: string): void => {
  store.exec({ type: 'connectComponents', a, ligacaoA: la, b, ligacaoB: lb });
};

const el = (store: ProjectStore, id: string): Component => store.project.elements[id] as Component;

const sistemaDe = (store: ProjectStore, id: string): string => el(store, id).ligacoes?.b?.sistemaId ?? el(store, id).ligacoes?.a?.sistemaId ?? '';

const sistemaDaPonta = (store: ProjectStore, id: string, ligacaoId: string): string | undefined => el(store, id).ligacoes?.[ligacaoId]?.sistemaId;

describe('setSistemaDasConexoes', () => {
  it('põe a peça escolhida no sistema e leva os vizinhos das conexões dela junto', () => {
    const store = lojaCom(['t1', 't2', 't3', 't4', 't5']);
    ligar(store, 't1', 'b', 't2', 'a');
    ligar(store, 't2', 'b', 't3', 'a');
    ligar(store, 't4', 'b', 't5', 'a');
    const s = sistemaDe(store, 't1');
    const outro = sistemaDe(store, 't4');
    expect(outro).not.toBe(s);

    store.exec({ type: 'setSistemaDasConexoes', sistemaId: s, ids: ['t4'], incluir: true });
    expect(sistemaDaPonta(store, 't4', 'b')).toBe(s);
    expect(sistemaDaPonta(store, 't5', 'a')).toBe(s);
    expect(store.project.sistemasMep?.[outro]).toBeUndefined();
  });

  it('tira a peça do sistema mantendo a conexão; vizinhos que ainda têm outra conexão continuam no sistema', () => {
    const store = lojaCom(['t1', 't2', 't3']);
    ligar(store, 't1', 'b', 't2', 'a');
    ligar(store, 't2', 'b', 't3', 'a');
    const s = sistemaDe(store, 't1');
    store.exec({ type: 'setSistemaDasConexoes', sistemaId: s, ids: ['t1'], incluir: false });
    expect(el(store, 't1').ligacoes?.b?.componenteId).toBe('t2');
    expect(el(store, 't1').ligacoes?.b?.sistemaId).toBeUndefined();
    expect(sistemaDaPonta(store, 't2', 'a')).toBeUndefined();
    expect(sistemaDaPonta(store, 't2', 'b')).toBe(s);
    expect(sistemaDaPonta(store, 't3', 'a')).toBe(s);
  });

  it('desfaz e refaz em um passo só', () => {
    const store = lojaCom(['t1', 't2']);
    ligar(store, 't1', 'b', 't2', 'a');
    const s = sistemaDe(store, 't1');
    const antes = store.project;
    store.exec({ type: 'setSistemaDasConexoes', sistemaId: s, ids: ['t1'], incluir: false });
    expect(sistemaDaPonta(store, 't1', 'b')).toBeUndefined();
    store.undo();
    expect(store.project).toEqual(antes);
    expect(sistemaDaPonta(store, 't1', 'b')).toBe(s);
    store.redo();
    expect(sistemaDaPonta(store, 't1', 'b')).toBeUndefined();
  });

  it('recusa sistema inexistente e porta de outro domínio', () => {
    const store = lojaCom(['t1', 't2']);
    store.exec({ type: 'addComponent', component: componente('w1', FAM_AGUA.id) });
    store.exec({ type: 'addComponent', component: componente('w2', FAM_AGUA.id) });
    ligar(store, 't1', 'b', 't2', 'a');
    ligar(store, 'w1', 'b', 'w2', 'a');
    const s = sistemaDe(store, 't1');
    expect(() => store.exec({ type: 'setSistemaDasConexoes', sistemaId: 'nao_existe', ids: ['t1'], incluir: true })).toThrow(/inexistente/);
    expect(() => store.exec({ type: 'setSistemaDasConexoes', sistemaId: s, ids: ['w1'], incluir: true })).toThrow(/domínio/);
  });

  it('tirar peças que não estão no sistema não muda nada e não lança', () => {
    const store = lojaCom(['t1', 't2', 't3', 't4']);
    ligar(store, 't1', 'b', 't2', 'a');
    ligar(store, 't3', 'b', 't4', 'a');
    const s = sistemaDe(store, 't1');
    const antes = structuredClone(store.project);
    store.exec({ type: 'setSistemaDasConexoes', sistemaId: s, ids: ['t3'], incluir: false });
    expect(store.project).toEqual(antes);
  });
});
