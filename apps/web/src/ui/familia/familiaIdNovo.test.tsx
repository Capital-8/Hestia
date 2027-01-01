import { createRequire } from 'node:module';
import type React from 'react';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createEmptyProject, criarFamiliaCaixaria, FAMILIA_ARMARIO, FAMILIA_GERADOR_SOFA, type Component, type Familia, type FormaCorpo, type Project } from '@hestia/model';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { editor } from '../../editor/controller.ts';
import { useI18n, type Lang } from '../../editor/i18n.ts';
import { copiaParaTipo, criarVariacao, familiaDeMalhaImportada, pontoDePartida } from './criadorMoveis.ts';
import { CHAVE_RECENTES, lerRecentes, registrarRecente } from './criadorRecentes.ts';
import { CHAVE_MEUS_CATALOGOS, guardarItem } from './familiaCatalogoMep.ts';
import { FamiliaCatalogoMep } from './FamiliaCatalogoMep.tsx';
import { FamiliaFaixa } from './FamiliaFaixa.tsx';
import { FamiliaNovo } from './FamiliaNovo.tsx';
import { familiaParaAbrir } from './FamiliaNovoMeus.tsx';
import { criarCopiaDeFamilia, reiniciarIdsAbertos } from './familiaNovo.ts';
import { useFamilia } from './familiaStore.ts';
import { CHAVE_MEUS_MODELOS, guardarModelo, lerMeusModelos, type Armazenamento } from './meusModelos.ts';

/*
 * Peça nova não toma o id de outra guardada: o registro da sessão some ao reabrir o Hestia, então os ids também vêm de
 * "Meus modelos", "Recentes", do projeto aberto e da família em edição. E "Carregar como nova" quando o id já é de outra
 * família do projeto. As telas rodam sem DOM: `tela` guarda o estado entre desenhos e os botões desenhados, para clicar.
 */

interface BotaoDesenhado { children?: unknown; 'aria-label'?: string; onClick?: (e: unknown) => void }

const tela = vi.hoisted(() => ({ estados: [] as unknown[], vez: 0, botoes: [] as BotaoDesenhado[] }));

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const useState = (inicial?: unknown): [unknown, (v: unknown) => void] => {
    const i = tela.vez++;
    if (!(i in tela.estados)) tela.estados[i] = typeof inicial === 'function' ? (inicial as () => unknown)() : inicial;
    return [tela.estados[i], (v) => { tela.estados[i] = typeof v === 'function' ? (v as (a: unknown) => unknown)(tela.estados[i]) : v; }];
  };
  const useSyncExternalStore = ((assinar: never, ler: never) => real.useSyncExternalStore(assinar, ler, ler)) as typeof real.useSyncExternalStore;
  return { ...real, useState, useSyncExternalStore, default: { ...real, useState, useSyncExternalStore } };
});

const anotar = vi.hoisted(() => (real: Record<string, unknown>): Record<string, unknown> => {
  const embrulhar = (nome: string): unknown => (tipo: unknown, props: BotaoDesenhado, ...resto: unknown[]) => {
    if (tipo === 'button') tela.botoes.push(props);
    return (real[nome] as (...a: unknown[]) => unknown)(tipo, props, ...resto);
  };
  return { ...real, ...Object.fromEntries(['jsx', 'jsxs', 'jsxDEV'].filter((n) => typeof real[n] === 'function').map((n) => [n, embrulhar(n)])) };
});
vi.mock('react/jsx-runtime', async (importOriginal) => anotar(await importOriginal()));
vi.mock('react/jsx-dev-runtime', async (importOriginal) => anotar(await importOriginal()));

const desenhar = (componente: ComponentType): string => {
  tela.vez = 0;
  tela.botoes = [];
  return renderToStaticMarkup(createElement(componente));
};
const textoDe = (v: unknown): string => (Array.isArray(v) ? v.map(textoDe).join('') : typeof v === 'string' ? v : '');
const abrirTela = (componente: ComponentType): string => { tela.estados = []; return desenhar(componente); };
/** Clica no botão com esse texto (ou `aria-label`) no último desenho e desenha de novo. */
const clicar = (componente: ComponentType, rotulo: string): string => {
  const botao = tela.botoes.find((b) => b['aria-label'] === rotulo || textoDe(b.children) === rotulo);
  if (botao === undefined) throw new Error(`botão não desenhado: ${rotulo}`);
  botao.onClick!({ currentTarget: null });
  return desenhar(componente);
};

class Memoria implements Armazenamento {
  readonly itens = new Map<string, string>();
  getItem(chave: string): string | null { return this.itens.get(chave) ?? null; }
  setItem(chave: string, valor: string): void { this.itens.set(chave, valor); }
}

const estado = () => useFamilia.getState();
const abrirProjeto = (familias: readonly Familia[] = [], componentes: readonly Component[] = []): Project => {
  const p = createEmptyProject('teste-ids');
  if (familias.length > 0) p.componentFamilies = Object.fromEntries(familias.map((f) => [f.id, structuredClone(f)]));
  for (const c of componentes) p.elements[c.id] = c;
  editor.load(p, 'teste-ids.hestia.json');
  return p;
};
/** O que fechar e reabrir o Hestia faz com os ids: some o registro da sessão e o editor volta ao móvel inicial. */
const reabrirHestia = (): void => {
  estado().novaFamilia(structuredClone(FAMILIA_ARMARIO));
  reiniciarIdsAbertos();
  abrirProjeto();
};

const MALHA: Extract<FormaCorpo, { tipo: 'malha' }> = {
  tipo: 'malha', largura: '500', profundidade: '500', altura: '900', posicoes: [0, 0, 0, 1, 0, 0, 0, 1, 1], indices: [0, 1, 2], dimensaoBase: [0.5, 0.5, 0.9],
};

const criarNoCatalogoMep = (): Familia => {
  abrirTela(FamiliaCatalogoMep);
  clicar(FamiliaCatalogoMep, 'Meus catálogos');
  clicar(FamiliaCatalogoMep, 'Criar família');
  return estado().familia();
};
const criarCaixariaDoZero = (): Familia => {
  abrirTela(FamiliaNovo);
  clicar(FamiliaNovo, 'Criar caixaria do zero');
  return estado().familia();
};

const CRIADORES: ReadonlyArray<[string, () => Familia]> = [
  ['tipo com modelo na biblioteca', () => pontoDePartida('sofa')],
  ['tipo com corpo simples', () => pontoDePartida('travesseiro')],
  ['cabeceira', () => pontoDePartida('cabeceira')],
  ['caixa vazia', () => pontoDePartida('branco')],
  ['cópia da galeria', () => copiaParaTipo(FAMILIA_GERADOR_SOFA, 'sofa')],
  ['cópia direta', () => criarCopiaDeFamilia(FAMILIA_ARMARIO)],
  ['modelo 3D importado', () => familiaDeMalhaImportada(MALHA, 'Cadeira importada')],
  ['variação', () => criarVariacao(FAMILIA_ARMARIO, [])],
  ['caixaria do zero', criarCaixariaDoZero],
  ['catálogo de tubos e conexões', criarNoCatalogoMep],
];

// O zustand lê o React do node_modules: sem isto, o desenho no servidor mostraria o estado inicial do editor.
const reactReal = createRequire(import.meta.url)('react') as typeof React;
const original = reactReal.useSyncExternalStore;
let lang0: Lang;
let storage: Memoria;

beforeAll(() => {
  reactReal.useSyncExternalStore = ((assinar: never, ler: never) => original(assinar, ler, ler)) as typeof React.useSyncExternalStore;
  lang0 = useI18n.getState().lang;
});
afterAll(() => {
  reactReal.useSyncExternalStore = original;
  useI18n.setState({ lang: lang0 });
});

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
  storage = new Memoria();
  vi.stubGlobal('window', { localStorage: storage });
  guardarItem(storage, {
    id: 'meu_item_1', nome: 'Tubo', tipo: 'tubo', serie: 'Minha', estado: 'CONFERIR',
    colunas: { B: 'Bolsa', Db: 'Diâmetro interno', De: 'Diâmetro externo', e: 'Espessura' },
    linhas: [{ bitola: '50', valores: { B: 39, Db: 50.5, De: 50, e: 2 } }],
  });
  reabrirHestia();
  storage.itens.delete(CHAVE_RECENTES);
});

afterEach(() => {
  vi.unstubAllGlobals();
  reiniciarIdsAbertos();
  abrirProjeto();
});

describe('peça nova depois de reabrir o Hestia', () => {
  it.each(CRIADORES)('%s: id diferente da guardada, e as duas ficam em Meus modelos e em Recentes', (_nome, criar) => {
    expect(storage.itens.has(CHAVE_MEUS_CATALOGOS)).toBe(true);
    const criarESalvar = (nome: string): Familia => {
      const peca = { ...structuredClone(criar()), nome };
      expect(peca.id).toMatch(/^fam_(usuario|caixaria|variacao)_\d+$/);
      estado().novaFamilia(peca);
      guardarModelo(storage, peca);
      registrarRecente(storage, peca);
      return peca;
    };
    const primeira = criarESalvar('Primeira');
    reabrirHestia();
    const segunda = criarESalvar('Segunda');
    expect(segunda.id).not.toBe(primeira.id);
    for (const lista of [lerMeusModelos(storage), lerRecentes(storage).map((r) => r.familia)]) {
      expect(lista.find((f) => f.id === primeira.id)?.nome).toBe('Primeira');
      expect(lista.find((f) => f.id === segunda.id)?.nome).toBe('Segunda');
    }
  });

  it.each(CRIADORES)('%s: basta estar só em Recentes, só no projeto ou só em edição', (_nome, criar) => {
    const primeira = structuredClone(criar());
    const limpar = (): void => { reabrirHestia(); storage.itens.delete(CHAVE_RECENTES); storage.itens.delete(CHAVE_MEUS_MODELOS); };

    limpar();
    registrarRecente(storage, primeira);
    expect(criar().id).not.toBe(primeira.id);

    limpar();
    abrirProjeto([primeira]);
    expect(criar().id).not.toBe(primeira.id);

    limpar();
    estado().novaFamilia(primeira);
    expect(criar().id).not.toBe(primeira.id);
  });

  it.each(CRIADORES)('%s: id de modelo de versão mais nova ou ilegível continua ocupado', (_nome, criar) => {
    const id = criar().id;
    for (const texto of [JSON.stringify({ formato: 'hestia-familia', versao: 999, familias: [{ id, nome: 'Do futuro' }] }), `{"familias":[{"id":"${id}","nome":"Cortad`]) {
      reabrirHestia();
      storage.itens.delete(CHAVE_RECENTES);
      storage.itens.set(CHAVE_MEUS_MODELOS, texto);
      expect(lerMeusModelos(storage)).toEqual([]);
      expect(criar().id).not.toBe(id);
    }
  });

  it('armazenamento bloqueado ou ausente não lança e ainda evita os ids da sessão', () => {
    const bloqueado = { getItem: () => { throw new Error('bloqueado'); }, setItem: () => { throw new Error('bloqueado'); } };
    const janelas: unknown[] = [{ localStorage: bloqueado }, { get localStorage() { throw new Error('negado'); } }, {}, undefined];
    for (const janela of janelas) {
      vi.stubGlobal('window', janela);
      const ids = [pontoDePartida('sofa'), criarCopiaDeFamilia(FAMILIA_ARMARIO), familiaDeMalhaImportada(MALHA, 'Malha')].map((f) => f.id);
      expect(new Set(ids).size).toBe(3);
      expect(criarVariacao(FAMILIA_ARMARIO, []).id).toMatch(/^fam_variacao_\d+$/);
    }
  });

  it('abrir um modelo guardado e salvar de novo continua substituindo o mesmo modelo', () => {
    const peca = pontoDePartida('sofa', { nome: 'Sofá' });
    guardarModelo(storage, peca);
    reabrirHestia();
    const reaberta = familiaParaAbrir(lerMeusModelos(storage)[0]!, true, 'sofa');
    guardarModelo(storage, { ...reaberta, nome: 'Sofá azul' });
    expect(lerMeusModelos(storage).map((f) => [f.id, f.nome])).toEqual([[peca.id, 'Sofá azul']]);
  });
});

describe('"Carregar no projeto" com o id de outra família', () => {
  const antiga = criarFamiliaCaixaria({ id: 'fam_usuario_1', nome: 'Armário', L: 800, A: 720, P: 560 });
  const modulo: Component = { id: 'c1', kind: 'component', familyId: 'fam_usuario_1', typeId: null, levelId: 'lv_0', order: 1, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: '' };
  const emConflito = (nome: string): string => {
    abrirProjeto([antiga], [modulo]);
    estado().novaFamilia(criarFamiliaCaixaria({ id: 'fam_usuario_1', nome, L: 1200, A: 900, P: 600 }));
    estado().selecionarCamada('montagem');
    abrirTela(FamiliaFaixa);
    return clicar(FamiliaFaixa, 'Carregar no projeto');
  };
  const familiasDoProjeto = (): Record<string, Familia> => editor.store.project.componentFamilies ?? {};

  it('a faixa oferece Substituir e Carregar como nova, no idioma do app', () => {
    const html = emConflito('Armário');
    expect(html).toContain('Já existe no projeto uma família diferente');
    expect(html).toContain('>Substituir</button>');
    expect(html).toContain('>Carregar como nova</button>');
    useI18n.setState({ lang: 'en' });
    const ingles = desenhar(FamiliaFaixa);
    expect(ingles).toContain('>Replace</button>');
    expect(ingles).toContain('>Load as new</button>');
  });

  it('Carregar como nova guarda a família antiga e os módulos dela, e a peça segue com o id novo', () => {
    emConflito('Armário');
    const html = clicar(FamiliaFaixa, 'Carregar como nova');
    expect(html).not.toContain('role="alert"');
    const nova = estado().familia();
    expect(nova.id).not.toBe('fam_usuario_1');
    expect(nova.nome).toBe('Armário (nova)');
    expect(familiasDoProjeto()['fam_usuario_1']).toEqual(antiga);
    expect(editor.store.project.elements.c1).toEqual(modulo);
    expect(familiasDoProjeto()[nova.id]).toEqual(nova);

    // Carregar de novo vai para a nova, sem conflito.
    expect(clicar(FamiliaFaixa, 'Carregar no projeto')).not.toContain('role="alert"');
    expect(Object.keys(familiasDoProjeto()).sort()).toEqual(['fam_usuario_1', nova.id].sort());
  });

  it('a troca de id e nome é um passo de desfazer do editor', () => {
    emConflito('Armário');
    clicar(FamiliaFaixa, 'Carregar como nova');
    const nova = estado().familia().id;
    expect(estado().historico.rotuloDesfazer).toBe('Carregar como nova');
    estado().desfazer();
    expect([estado().familia().id, estado().familia().nome]).toEqual(['fam_usuario_1', 'Armário']);
    expect(estado().historico.podeDesfazer).toBe(false);
    estado().refazer();
    expect(estado().familia().id).toBe(nova);
  });

  it('nome que não repete fica como está', () => {
    emConflito('Cozinha');
    clicar(FamiliaFaixa, 'Carregar como nova');
    expect(estado().familia().nome).toBe('Cozinha');
  });

  it('o id novo não toma o de um modelo guardado', () => {
    guardarModelo(storage, { ...structuredClone(antiga), id: 'fam_usuario_2', nome: 'Guardado' });
    emConflito('Armário');
    clicar(FamiliaFaixa, 'Carregar como nova');
    expect(['fam_usuario_1', 'fam_usuario_2']).not.toContain(estado().familia().id);
  });

  it('Substituir continua trocando a família do projeto', () => {
    emConflito('Armário largo');
    clicar(FamiliaFaixa, 'Substituir');
    expect(familiasDoProjeto()['fam_usuario_1']?.nome).toBe('Armário largo');
    expect(estado().familia().id).toBe('fam_usuario_1');
  });
});
