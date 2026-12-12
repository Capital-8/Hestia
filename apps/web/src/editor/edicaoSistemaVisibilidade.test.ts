import { afterEach, describe, expect, it } from 'vitest';
import { createEmptyProject, type Component, type Id, type Project } from '@hestia/model';
import { useUi } from './state.ts';
import { visibilityOf } from './viewVisibility.ts';

/*
 * Modo de edição do sistema na vista: a rede escolhida fica normal e selecionável; o resto vai para meio-tom e, fora do submodo de
 * acrescentar peças, entra nos bloqueados (não seleciona). A geometria e as famílias não importam aqui: o que decide é a conexão.
 */

const S = 'sis_1';

const componente = (id: string, ligacoes?: Component['ligacoes']): Component => ({
  id,
  kind: 'component',
  familyId: 'fam_x',
  typeId: null,
  levelId: 'lv_0',
  order: 1,
  x: 0,
  y: 0,
  z: 0,
  rotation: 0,
  mirrored: false,
  mark: id,
  ...(ligacoes ? { ligacoes } : {}),
});

const projeto = (): Project => {
  const p = createEmptyProject('t');
  p.sistemasMep = { [S]: { id: S, nome: 'Esgoto', dominio: 'esgoto' } };
  p.elements.a = componente('a', { a: { componenteId: 'b', ligacaoId: 'b', sistemaId: S } });
  p.elements.b = componente('b', { b: { componenteId: 'a', ligacaoId: 'a', sistemaId: S } });
  p.elements.c = componente('c');
  return p;
};

const base = (): void => useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', planViewId: null, sectionId: null, view3dViewId: null, viewTemp: {}, selection: [], edicaoSistema: null });

afterEach(() => base());

describe('modo de edição do sistema na visibilidade da vista', () => {
  it('a rede em edição fica normal e selecionável; o resto fica em meio-tom e bloqueado', () => {
    base();
    useUi.setState({ edicaoSistema: { sistemaId: S, adicionando: false } });
    const vis = visibilityOf(projeto(), useUi.getState());
    for (const id of ['a', 'b'] as Id[]) {
      expect(vis.halftone.has(id)).toBe(false);
      expect(vis.bloqueados.has(id)).toBe(false);
    }
    expect(vis.halftone.has('c')).toBe(true);
    expect(vis.bloqueados.has('c')).toBe(true);
  });

  it('no submodo de acrescentar peças o resto continua em meio-tom, mas volta a ser selecionável', () => {
    base();
    useUi.setState({ edicaoSistema: { sistemaId: S, adicionando: true } });
    const vis = visibilityOf(projeto(), useUi.getState());
    expect(vis.halftone.has('c')).toBe(true);
    expect(vis.bloqueados.has('c')).toBe(false);
  });

  it('sem o modo a vista volta ao comportamento normal', () => {
    base();
    const vis = visibilityOf(projeto(), useUi.getState());
    expect(vis.halftone.has('c')).toBe(false);
  });
});
