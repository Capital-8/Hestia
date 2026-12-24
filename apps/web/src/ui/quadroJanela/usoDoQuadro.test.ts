import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  ID_QUADRO_ELETRICO,
  legendaDaVista,
  listarQuadros,
  nomeSugeridoDoQuadro,
  type Component,
  type Familia,
} from '@hestia/model';
import { montarDiagramaUnifilar, montarQuadroDeCargas, simbolosDoComponenteNoConjunto } from '@hestia/engine';
import { conjuntoSimbolosAtivo } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { renomearQuadro } from '../circuitos/circuitosAcoes.ts';
import { chaveDaChegada, UsoDoQuadro } from './UsoDoQuadro.tsx';

/* Escolha Geral/Distribuição: campo opcional; sem ele nada muda. */

function criar(): void {
  const p = createEmptyProject('pt');
  const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) as Familia);
  p.componentFamilies = { [familia.id]: familia };
  p.elements.qd = { id: 'qd', kind: 'component', familyId: familia.id, typeId: null, levelId: 'lv_0', order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values: {} };
  editor.load(p, 'uso.hestia.json');
}
const projeto = () => editor.store.project;
const quadro = () => projeto().elements.qd as Component;
const nome = () => listarQuadros(projeto())[0]!.nome;
const desenho = () => JSON.stringify(simbolosDoComponenteNoConjunto(projeto(), quadro(), conjuntoSimbolosAtivo(projeto())));
const usar = (uso?: 'geral' | 'distribuicao') => editor.store.exec({ type: 'setUsoQuadroEletrico', id: 'qd', ...(uso ? { uso } : {}) });

describe('uso do quadro elétrico', () => {
  it('quadro sem o campo: nome, desenho, legenda e títulos como antes', () => {
    criar();
    expect(projeto().quadrosEletricos).toBeUndefined();
    expect(nome()).toBe('QD 1');
    expect(legendaDaVista(projeto(), 'lv_0').map((i) => i.chave)).toEqual(['fam_quadro_distribuicao_eletrico']);
    expect(montarQuadroDeCargas(projeto(), 'qd').uso).toBeUndefined();
    expect(chaveDaChegada(projeto(), 'qd')).toBe('qmj_chegada_titulo');
  });

  it('geral muda símbolo, legenda, tabela e diagrama sem renomear; desfaz e refaz', () => {
    criar();
    const antes = desenho();
    usar('geral');
    expect(nome()).toBe('QD 1');
    expect(desenho()).not.toBe(antes);
    expect(legendaDaVista(projeto(), 'lv_0')).toMatchObject([{ chave: 'fam_quadro_distribuicao_eletrico#geral', rotulo: 'Quadro geral', simbolo: 'QG' }]);
    expect(montarQuadroDeCargas(projeto(), 'qd').uso).toBe('geral');
    expect(montarDiagramaUnifilar(projeto(), 'qd').uso).toBe('geral');
    editor.store.undo();
    expect(desenho()).toBe(antes);
    expect(legendaDaVista(projeto(), 'lv_0')[0]!.chave).toBe('fam_quadro_distribuicao_eletrico');
    editor.store.redo();
    expect(projeto().quadrosEletricos!.qd!.uso).toBe('geral');
  });

  it('distribuição mantém o símbolo, muda o título da alimentação; limpar volta ao começo', () => {
    criar();
    const antes = desenho();
    usar('distribuicao');
    expect(desenho()).toBe(antes);
    expect(chaveDaChegada(projeto(), 'qd')).toBe('qmj_chegada_outro');
    usar();
    expect(projeto().quadrosEletricos).toEqual({});
  });

  it('o nome é só sugerido; nome dado pelo usuário é mantido ao trocar o uso', () => {
    criar();
    usar('geral');
    expect(nomeSugeridoDoQuadro(projeto(), 'qd', 'geral')).toBe('QG1');
    const html = renderToStaticMarkup(createElement(UsoDoQuadro, { store: editor.store, projeto: projeto(), componente: quadro(), onErro: () => {} }));
    expect(html).toContain('Usar o nome QG1');
    renomearQuadro(editor.store, 'qd', 'Quadro da oficina');
    expect(projeto().quadrosEletricos!.qd).toEqual({ id: 'qd', nome: 'Quadro da oficina', uso: 'geral' });
    usar('distribuicao');
    expect(nome()).toBe('Quadro da oficina');
  });
});
