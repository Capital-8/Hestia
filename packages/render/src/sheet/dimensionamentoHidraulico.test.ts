import { createEmptyProject, FAMILIA_ARMARIO, type Component, type Familia, type Project, type SheetViewport } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { tabelaDimensionamentoHidraulicoPartsOf } from './dimensionamentoHidraulico.ts';

/* Tabela do dimensionamento hidráulico na prancha (frente c-dimens): título, cabeçalho e linha do trecho em mm de papel. */

const BASE = createEmptyProject('t');

const vp = (): SheetViewport => ({ id: 'vp1', view: { kind: 'tabelaDimensionamentoHidraulico' }, at: { x: 12, y: 12 }, size: { w: 180, h: 130 }, scale: 1 });

function familiaTubo(): Familia {
  const base = { dominio: 'esgoto' as const, secao: 'redonda' as const, diametro: '50' };
  return {
    ...structuredClone(FAMILIA_ARMARIO),
    id: 'tubo', nome: 'Tubo de esgoto', categoria: 'tubulacao',
    pecas: [], ferragens: [], conectores: [], planos: [], escolhas: [], corpos: [], aninhados: [],
    parametros: [{ id: 'DN', nome: 'Diâmetro nominal', tipo: 'enum', escopo: 'tipo', padrao: 40, opcoes: [{ valor: 40 }, { valor: 50 }] }],
    ligacoes: [
      { id: 'a', nome: 'A', ...base, posicao: ['0', '0', '0'], direcao: ['-1', '0', '0'], fluxo: 'ambos' },
      { id: 'b', nome: 'B', ...base, posicao: ['1000', '0', '-20'], direcao: ['1', '0', '0'], fluxo: 'ambos' },
    ],
    tipos: [], tipoPadrao: undefined,
  };
}

function familiaPonto(id: string, nome: string, fluxo: 'entrada' | 'saida', categoria: Familia['categoria']): Familia {
  return {
    ...structuredClone(FAMILIA_ARMARIO),
    id, nome, categoria,
    pecas: [], ferragens: [], conectores: [], planos: [], escolhas: [], corpos: [], aninhados: [], parametros: [],
    ligacoes: [{ id: 'ponto', nome: 'Ponto', dominio: 'esgoto', secao: 'redonda', diametro: '50', posicao: ['0', '0', '0'], direcao: ['-1', '0', '0'], fluxo }],
    tipos: [], tipoPadrao: undefined,
  };
}

function projetoComTrecho(): Project {
  const vaso: Component = { id: 'vaso', kind: 'component', familyId: 'fam_vaso_sanitario', typeId: null, levelId: 'lv_0', order: 0, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: '', values: {} };
  const tubo: Component = { id: 't1', kind: 'component', familyId: 'tubo', typeId: null, levelId: 'lv_0', order: 0, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: '', values: { DN: 40, L: 1000 }, ligacoes: { a: { componenteId: 'vaso', ligacaoId: 'ponto' }, b: { componenteId: 'saida', ligacaoId: 'ponto' } } };
  const vaso2: Component = { ...vaso, ligacoes: { ponto: { componenteId: 't1', ligacaoId: 'a' } } };
  const saida: Component = { id: 'saida', kind: 'component', familyId: 'fam_prumada_esgoto', typeId: null, levelId: 'lv_0', order: 0, x: 1, y: 0, z: 0, rotation: 0, mirrored: false, mark: '', values: {}, ligacoes: { ponto: { componenteId: 't1', ligacaoId: 'b' } } };
  return {
    ...BASE,
    componentFamilies: Object.fromEntries([
      ['tubo', familiaTubo()],
      ['fam_vaso_sanitario', familiaPonto('fam_vaso_sanitario', 'Vaso sanitário', 'saida', 'loucas')],
      ['fam_prumada_esgoto', familiaPonto('fam_prumada_esgoto', 'Prumada de esgoto', 'entrada', 'terminal_hidraulico')],
    ]),
    elements: { vaso: vaso2, t1: tubo, saida },
  };
}

describe('tabela do dimensionamento hidráulico na prancha', () => {
  it('desenha o título, o aviso de conferência e a linha do trecho', () => {
    const partes = tabelaDimensionamentoHidraulicoPartsOf(projetoComTrecho(), vp(), 'pt');
    const textos = partes.texts.map((t) => t.text);
    expect(textos).toContain('Tabela de dimensionamento hidráulico');
    expect(textos).toContain('Valores típicos de mercado. Confira com o responsável técnico.');
    expect(textos).toContain('1');
    expect(textos).toContain('50');
    expect(textos).toContain('40');
  });

  it('projeto sem trecho mostra o vazio e o aviso de conferência', () => {
    const textos = tabelaDimensionamentoHidraulicoPartsOf(BASE, vp(), 'pt').texts.map((t) => t.text);
    expect(textos).toContain('Nenhum trecho hidráulico dimensionado.');
    expect(textos).toContain('Valores típicos de mercado. Confira com o responsável técnico.');
  });

  it('traduz o título em inglês', () => {
    const textos = tabelaDimensionamentoHidraulicoPartsOf(BASE, vp(), 'en').texts.map((t) => t.text);
    expect(textos).toContain('Plumbing sizing table');
  });
});
