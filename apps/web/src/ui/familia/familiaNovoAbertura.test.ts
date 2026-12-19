import { criarFamiliaCaixaria, FAMILIA_ARMARIO, FAMILIA_GERADOR_SOFA } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { pontoDePartida } from './criadorMoveis.ts';
import { aberturaNoEditor } from './familiaNovo.ts';

/*
 * Abertura no editor (0.2.9): a caixaria abre sem espaço selecionado (medidas do móvel visíveis na camada Caixa); o
 * gerador de móvel abre sem peça (painel das Opções do móvel); o resto seleciona a primeira peça.
 */

describe('abertura No editor', () => {
  it('caixaria do zero abre sem espaço nem peça selecionada', () => {
    expect(aberturaNoEditor(criarFamiliaCaixaria({ id: 'fam_caixaria_teste' }))).toEqual({ caixaria: true, vaoSel: null, peca: null });
  });

  it('"Em branco" (caixaria paramétrica) abre sem espaço selecionado', () => {
    expect(aberturaNoEditor(pontoDePartida('branco', { nome: 'Novo componente' }))).toEqual({ caixaria: true, vaoSel: null, peca: null });
  });

  it('móvel sem caixaria abre com a primeira peça', () => {
    expect(aberturaNoEditor(structuredClone(FAMILIA_ARMARIO))).toEqual({ caixaria: false, vaoSel: null, peca: 'latE' });
  });

  it('gerador de móvel abre sem peça, para o painel das Opções do móvel', () => {
    expect(aberturaNoEditor(FAMILIA_GERADOR_SOFA)).toEqual({ caixaria: false, vaoSel: null, peca: null });
  });
});
