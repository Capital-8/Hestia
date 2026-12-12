import { afterEach, describe, expect, it } from 'vitest';
import { createEmptyProject, type Component, type Project } from '@hestia/model';
import { alternarAdicionando, concluirEdicaoSistema, entrarEdicaoSistema, fecharResumoSistema } from './edicaoSistema.ts';
import { useUi } from './state.ts';

/*
 * Estado de sessão do modo de edição do sistema: entrar mantém só a rede na seleção e abre o navegador; sair guarda o resumo;
 * o submodo de acrescentar peças libera a escolha e, ao desligar, tira da seleção o que ficou fora do sistema.
 */

const S = 'sis_1';

const componente = (id: string, sistemaId?: string, outro?: string): Component => ({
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
  ...(sistemaId && outro ? { ligacoes: { a: { componenteId: outro, ligacaoId: 'b', sistemaId } } } : {}),
});

const projeto = (): Project => {
  const p = createEmptyProject('t');
  p.sistemasMep = { [S]: { id: S, nome: 'Esgoto primário', dominio: 'esgoto' } };
  p.elements.a = componente('a', S, 'b');
  p.elements.b = componente('b', S, 'a');
  p.elements.b.ligacoes = { b: { componenteId: 'a', ligacaoId: 'a', sistemaId: S } };
  p.elements.c = componente('c');
  return p;
};

afterEach(() => useUi.setState({ edicaoSistema: null, resumoSistema: null, selection: [], dialog: null, selectedLevel: null, status: '' }));

describe('sessão do modo de edição do sistema', () => {
  it('recusa sistema inexistente sem mudar o estado', () => {
    useUi.setState({ selection: ['a'] });
    expect(entrarEdicaoSistema(projeto(), 'nao_existe')).toBe(false);
    expect(useUi.getState().edicaoSistema).toBeNull();
    expect(useUi.getState().selection).toEqual(['a']);
  });

  it('entra, isola a seleção na rede e abre o navegador de sistemas', () => {
    useUi.setState({ selection: ['a', 'c'] });
    expect(entrarEdicaoSistema(projeto(), S)).toBe(true);
    expect(useUi.getState().edicaoSistema).toEqual({ sistemaId: S, adicionando: false });
    expect(useUi.getState().dialog).toBe('sistemas');
    expect(useUi.getState().selection).toEqual(['a']);
    expect(useUi.getState().status).toEqual({ key: 'sis_modo_status', args: { nome: 'Esgoto primário' } });
  });

  it('concluir guarda o resumo, sai do modo e limpa a seleção', () => {
    entrarEdicaoSistema(projeto(), S);
    useUi.setState({ selection: ['a', 'b'] });
    const resumo = concluirEdicaoSistema(projeto());
    expect(resumo?.sistemaId).toBe(S);
    expect(resumo?.nome).toBe('Esgoto primário');
    expect(useUi.getState().edicaoSistema).toBeNull();
    expect(useUi.getState().resumoSistema).toEqual(resumo);
    expect(useUi.getState().selection).toEqual([]);
  });

  it('concluir sem modo ativo não faz nada', () => {
    expect(concluirEdicaoSistema(projeto())).toBeNull();
    expect(useUi.getState().resumoSistema).toBeNull();
  });

  it('o submodo de acrescentar libera a escolha e, ao desligar, tira da seleção quem ficou fora', () => {
    const p = projeto();
    entrarEdicaoSistema(p, S);
    alternarAdicionando(p);
    expect(useUi.getState().edicaoSistema?.adicionando).toBe(true);
    useUi.setState({ selection: ['a', 'c'] });
    alternarAdicionando(p);
    expect(useUi.getState().edicaoSistema?.adicionando).toBe(false);
    expect(useUi.getState().selection).toEqual(['a']);
  });

  it('fechar o resumo só limpa o resumo', () => {
    useUi.setState({ resumoSistema: { sistemaId: S, nome: 'x', dominio: 'esgoto', pecas: 0, conexoes: 0, porTipo: [], pontasAbertas: 0, pontas: [], problemas: [] } });
    fecharResumoSistema();
    expect(useUi.getState().resumoSistema).toBeNull();
  });
});
