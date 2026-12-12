import { describe, expect, it } from 'vitest';
import {
  FAMILIA_ARMARIO,
  ProjectStore,
  createEmptyProject,
  type Component,
  type Familia,
  type Ligacao,
  type Parametro,
} from '@hestia/model';
import { membrosDoSistema, resumoDoSistema, sistemasDoComponente, sistemaPrincipalDoComponente } from './edicaoSistema.ts';

/*
 * Modo de edição do sistema: leitura pura da rede. Cada caso monta um projeto pequeno com uma família de duas portas e conecta
 * os componentes pela própria história, para os conjuntos e contagens saírem do estado real do projeto.
 */

const lig = (id: string, z: string, dir: string): Ligacao => ({
  id,
  nome: id,
  dominio: 'esgoto',
  secao: 'redonda',
  posicao: ['0', '0', z],
  direcao: ['0', '0', dir],
  diametro: '50',
  fluxo: 'ambos',
});

const PARAM_DN: Parametro = { id: 'DN', nome: 'Diâmetro', tipo: 'comprimento', escopo: 'instancia', padrao: 50 };

const FAMILIA_TUBO: Familia = {
  ...structuredClone(FAMILIA_ARMARIO),
  id: 'fam_tubo_edicao',
  nome: 'Tubo de teste',
  parametros: [...FAMILIA_ARMARIO.parametros, PARAM_DN],
  ligacoes: [lig('a', '0', '-1'), lig('b', 'L', '1')],
};

const componente = (id: string): Omit<Component, 'order'> => ({
  id,
  kind: 'component',
  familyId: FAMILIA_TUBO.id,
  typeId: null,
  levelId: 'lv_0',
  x: 0,
  y: 0,
  z: 0,
  rotation: 0,
  mirrored: false,
  mark: id,
});

function lojaCom(ids: readonly string[]): ProjectStore {
  const store = new ProjectStore(createEmptyProject('t'));
  store.exec({ type: 'upsertFamily', family: structuredClone(FAMILIA_TUBO) });
  for (const id of ids) store.exec({ type: 'addComponent', component: componente(id) });
  return store;
}

const liga = (store: ProjectStore, a: string, la: string, b: string, lb: string): void => {
  store.exec({ type: 'connectComponents', a, ligacaoA: la, b, ligacaoB: lb });
};

const el = (store: ProjectStore, id: string): Component => store.project.elements[id] as Component;

/** Sistema gravado numa conexão do componente (o teste falha cedo se a conexão não existir). */
const sistemaDaConexao = (store: ProjectStore, id: string, ligacaoId: string): string => {
  const sistemaId = el(store, id).ligacoes?.[ligacaoId]?.sistemaId;
  if (sistemaId === undefined) throw new Error(`Sem sistema na ligação ${ligacaoId} de ${id}`);
  return sistemaId;
};

describe('leitura do sistema em edição', () => {
  it('membros, conexões e peças por tipo saem das conexões gravadas', () => {
    const store = lojaCom(['t1', 't2']);
    liga(store, 't1', 'b', 't2', 'a');
    const p = store.project;
    const sistemaId = sistemaDaConexao(store, 't1', 'b');
    expect([...membrosDoSistema(p, sistemaId)].sort()).toEqual(['t1', 't2']);
    expect(sistemaPrincipalDoComponente(p, el(store, 't1'))).toBe(sistemaId);
    expect(sistemasDoComponente(p, el(store, 't2')).map((s) => s.id)).toEqual([sistemaId]);

    const resumo = resumoDoSistema(p, sistemaId);
    expect(resumo.pecas).toBe(2);
    expect(resumo.conexoes).toBe(1);
    expect(resumo.porTipo).toEqual([{ nome: 'Tubo de teste', classe: 'tubo', quantidade: 2 }]);
    expect(resumo.pontasAbertas).toBe(2);
    // As peças do caso ficam afastadas no espaço (a conexão é lógica): o diagnóstico aparece no resumo, sem virar ponta aberta.
    expect(resumo.problemas.map((d) => d.codigo)).toEqual(['conexao_afastada']);
  });

  it('cada peça entra uma vez no grupo do tipo e as conexões não são contadas duas vezes', () => {
    const store = lojaCom(['t1', 't2', 't3']);
    liga(store, 't1', 'b', 't2', 'a');
    liga(store, 't2', 'b', 't3', 'a');
    const p = store.project;
    const sistemaId = sistemaDaConexao(store, 't1', 'b');
    const resumo = resumoDoSistema(p, sistemaId);
    expect(resumo.pecas).toBe(3);
    expect(resumo.conexoes).toBe(2);
    expect(resumo.porTipo).toHaveLength(1);
    expect(resumo.porTipo[0]?.quantidade).toBe(3);
    expect(resumo.pontasAbertas).toBe(2);
  });

  it('sistema inexistente não tem membros e o resumo fica vazio sem lançar', () => {
    const p = createEmptyProject('t');
    expect([...membrosDoSistema(p, 'nao_existe')]).toEqual([]);
    const resumo = resumoDoSistema(p, 'nao_existe');
    expect(resumo.nome).toBe('nao_existe');
    expect(resumo.pecas).toBe(0);
    expect(resumo.conexoes).toBe(0);
    expect(resumo.porTipo).toEqual([]);
    expect(resumo.pontasAbertas).toBe(0);
    expect(resumo.problemas).toEqual([]);
  });
});
