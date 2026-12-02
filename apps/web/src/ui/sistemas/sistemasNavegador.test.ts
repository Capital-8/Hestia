import type { NoArvore } from '@hestia/engine';
import { describe, expect, it } from 'vitest';
import { useUi } from '../../editor/state.ts';
import { irParaNo, selecionarNo } from './sistemasAcoes.ts';
import { abertasPadrao, filtrarArvore, resumoDoNo, rotuloTipo, todasAsChaves } from './sistemasFiltro.ts';

/*
 * Navegador de sistemas (ficha F7): filtro, nós abertos por padrão, contadores e as ações de selecionar e "Ir para" sobre
 * uma árvore montada à mão (a montagem da árvore a partir do projeto é testada no motor).
 */

function no(chave: string, rotulo: string, filhos: NoArvore[] = [], extra: Partial<NoArvore> = {}): NoArvore {
  const ids = filhos.length === 0 ? [chave] : filhos.flatMap((f) => f.ids);
  return { chave, tipo: filhos.length ? 'sistema' : 'elemento', rotulo, ids, comprimentoM: 0, problemas: 0, codigos: [], filhos, ...extra };
}

const ESGOTO = no('sis:esg', 'Esgoto primário', [no('el:1', 'Tubo PVC'), no('el:2', 'Curva 90')]);
const AGUA = no('sis:af', 'Água fria', [no('el:3', 'Joelho cobre')]);
const ARVORE: NoArvore[] = [no('raiz:hid', 'Hidráulica', [ESGOTO, AGUA])];

describe('navegador de sistemas: filtro', () => {
  it('texto vazio devolve a árvore inteira', () => {
    expect(filtrarArvore(ARVORE, '   ')).toEqual(ARVORE);
  });

  it('casa o rótulo sem diferenciar maiúsculas', () => {
    const r = filtrarArvore(ARVORE, 'ESGOTO');
    expect(r[0]?.filhos.map((f) => f.rotulo)).toEqual(['Esgoto primário']);
  });

  it('quem casa mostra os filhos inteiros (não só o que casa abaixo)', () => {
    const r = filtrarArvore(ARVORE, 'Esgoto');
    expect(r[0]?.filhos[0]?.filhos.map((f) => f.rotulo)).toEqual(['Tubo PVC', 'Curva 90']);
  });

  it('mantém o caminho dos ancestrais de um elemento que casa', () => {
    const r = filtrarArvore(ARVORE, 'joelho');
    expect(r.map((x) => x.rotulo)).toEqual(['Hidráulica']);
    expect(r[0]?.filhos.map((f) => f.rotulo)).toEqual(['Água fria']);
    expect(r[0]?.filhos[0]?.filhos.map((f) => f.rotulo)).toEqual(['Joelho cobre']);
  });

  it('sem nada que case devolve lista vazia', () => {
    expect(filtrarArvore(ARVORE, 'inexistente')).toEqual([]);
  });

  it('não muda a árvore original ao filtrar', () => {
    const antes = JSON.stringify(ARVORE);
    filtrarArvore(ARVORE, 'joelho');
    expect(JSON.stringify(ARVORE)).toBe(antes);
  });
});

describe('navegador de sistemas: abertura e contadores', () => {
  it('por padrão abre raízes e os filhos delas, não os netos', () => {
    const abertas = abertasPadrao(ARVORE);
    expect(abertas.has('raiz:hid')).toBe(true);
    expect(abertas.has('sis:esg')).toBe(true);
    expect(abertas.has('sis:af')).toBe(true);
    expect(abertas.has('el:1')).toBe(false);
  });

  it('todasAsChaves inclui só os nós com filhos', () => {
    const chaves = todasAsChaves(ARVORE);
    expect([...chaves].sort()).toEqual(['raiz:hid', 'sis:af', 'sis:esg']);
  });

  it('resumo do nó: elementos, comprimento em m com vírgula e problemas', () => {
    const tubo = no('sis:x', 'Sistema', [no('a', 'A'), no('b', 'B'), no('c', 'C')], { comprimentoM: 12.5, problemas: 2 });
    expect(resumoDoNo(tubo)).toBe('3 elementos · 12,50 m · 2 problemas');
  });

  it('resumo singular e sem valores zerados', () => {
    expect(resumoDoNo(no('el:9', 'Único'))).toBe('1 elemento');
  });

  it('rótulo do tipo em português', () => {
    expect(rotuloTipo(no('q', 'Quadro', [], { tipo: 'quadro' }))).toBe('Quadro');
    expect(rotuloTipo(no('g', 'Grupo', [], { tipo: 'grupo' }))).toBe('Grupo');
  });
});

describe('navegador de sistemas: selecionar e ir para', () => {
  it('selecionar um sistema põe todos os seus elementos na seleção', () => {
    useUi.setState({ selection: [] });
    selecionarNo(ESGOTO);
    expect(useUi.getState().selection).toEqual(['el:1', 'el:2']);
  });

  it('a seleção é uma cópia: mudar a lista depois não altera o nó', () => {
    selecionarNo(AGUA);
    const sel = useUi.getState().selection;
    sel.push('x');
    expect(AGUA.ids).toEqual(['el:3']);
  });

  it('ir para um nó sem elementos não faz nada e não lança', () => {
    useUi.setState({ selection: ['keep'] });
    expect(() => irParaNo(no('vazio', 'Vazio', [], { ids: [] } as Partial<NoArvore>))).not.toThrow();
    expect(useUi.getState().selection).toEqual(['keep']);
  });
});
