import { describe, expect, it } from 'vitest';
import type { CategoriaFamilia } from './familia/tipos.ts';
import { mepTagCategoryById, mepTagCategoryLabel, mepTagCategoryOf, MEP_TAG_CATEGORIES } from './mepTagCategorias.ts';

/*
 * Categorias MEP do "Etiquetar todos" (G4 da vistoria de 11/12). A classificação vem da família (id, nome e categoria),
 * com valores literais da biblioteca; não há campo novo no arquivo.
 */

const familia = (id: string, nome: string, categoria: CategoriaFamilia) => ({ id, nome, categoria });

describe('categoria MEP da família', () => {
  it('tomada, interruptor, luminária, quadro, caixa, eletroduto, tubo e louça', () => {
    expect(mepTagCategoryOf(familia('fam_tomada_2p_t', 'Tomada 2P+T', 'dispositivo_eletrico'))).toBe('mepTomada');
    expect(mepTagCategoryOf(familia('fam_interruptor_simples', 'Interruptor simples', 'dispositivo_eletrico'))).toBe('mepInterruptor');
    expect(mepTagCategoryOf(familia('fam_luz_plafon', 'Plafon redondo', 'luminaria'))).toBe('mepLuminaria');
    expect(mepTagCategoryOf(familia('fam_quadro_distribuicao_eletrico', 'Quadro de distribuição (genérico)', 'dispositivo_eletrico'))).toBe('mepQuadro');
    expect(mepTagCategoryOf(familia('fam_caixa_4x2', 'Caixa de embutir 4×2', 'dispositivo_eletrico'))).toBe('mepCaixa');
    expect(mepTagCategoryOf(familia('fam_eletroduto_rigido', 'Eletroduto rígido de PVC', 'eletroduto'))).toBe('mepEletroduto');
    expect(mepTagCategoryOf(familia('fam_pvc_esgoto_tubo_corte', 'Tubo de esgoto', 'tubulacao'))).toBe('mepTubo');
    expect(mepTagCategoryOf(familia('fam_vaso_sanitario', 'Vaso sanitário', 'loucas'))).toBe('mepLouca');
  });

  it('as famílias antigas de exemplo (categoria equipamento) também entram pelo id/nome', () => {
    expect(mepTagCategoryOf({ id: 'fam_tomada', nome: 'Tomada de parede', categoria: 'equipamento' })).toBe('mepTomada');
    expect(mepTagCategoryOf({ id: 'fam_quadro_distribuicao', nome: 'Quadro de distribuição', categoria: 'equipamento' })).toBe('mepQuadro');
    expect(mepTagCategoryOf({ id: 'fam_luminaria_teto', nome: 'Luminária de teto', categoria: 'equipamento' })).toBe('mepLuminaria');
  });

  it('arquitetura, mobiliário e família ausente ficam de fora (null)', () => {
    expect(mepTagCategoryOf({ id: 'fam_armario', nome: 'Armário', categoria: 'marcenaria' })).toBeNull();
    expect(mepTagCategoryOf({ id: 'fam_sofa', nome: 'Sofá', categoria: 'mobiliario' })).toBeNull();
    expect(mepTagCategoryOf(undefined)).toBeNull();
  });

  it('a tabela tem as oito categorias pedidas, com id único e os sete idiomas', () => {
    expect(MEP_TAG_CATEGORIES.map((c) => c.id)).toEqual(['mepTomada', 'mepInterruptor', 'mepLuminaria', 'mepQuadro', 'mepCaixa', 'mepEletroduto', 'mepTubo', 'mepLouca']);
    expect(new Set(MEP_TAG_CATEGORIES.map((c) => c.id)).size).toBe(8);
    for (const c of MEP_TAG_CATEGORIES) for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) expect(c.labels[lang]).not.toBe('');
  });

  it('o rótulo muda com o idioma e a busca por id devolve a categoria', () => {
    expect(mepTagCategoryLabel('mepTomada', 'pt')).toBe('Tomadas');
    expect(mepTagCategoryLabel('mepTomada', 'en')).toBe('Outlets');
    expect(mepTagCategoryLabel('mepTomada', 'de')).toBe('Steckdosen');
    expect(mepTagCategoryById('mepCaixa')?.labels.en).toBe('Boxes');
    expect(mepTagCategoryById('nao-existe')).toBeUndefined();
  });
});
