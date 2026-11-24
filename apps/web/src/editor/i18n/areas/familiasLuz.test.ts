/*
 * Ficha L5 — checklist da ferramenta Fonte de luz nos 7 idiomas.
 *
 * O dicionário exige paridade em tempo de compilação (`Record<keyof typeof PT_FAMILIAS, string>`); este teste é o cinto
 * de segurança em runtime para as chaves `fam_luz_*`: valor em todos os idiomas, mesmos marcadores `{x}` do PT e
 * unidades (lm, K, °, mm, m) sem tradução.
 */

import { describe, expect, it } from 'vitest';
import { t } from '../../i18n.ts';
import type { Lang } from '../tipos.ts';
import { PT_FAMILIAS, EN_FAMILIAS, ES_FAMILIAS, DE_FAMILIAS, FR_FAMILIAS, IT_FAMILIAS, PL_FAMILIAS } from './familias.ts';

type Tabela = Record<string, string>;

const DICS: Record<Lang, Tabela> = {
  pt: PT_FAMILIAS as unknown as Tabela,
  en: EN_FAMILIAS as unknown as Tabela,
  es: ES_FAMILIAS as unknown as Tabela,
  de: DE_FAMILIAS as unknown as Tabela,
  fr: FR_FAMILIAS as unknown as Tabela,
  it: IT_FAMILIAS as unknown as Tabela,
  pl: PL_FAMILIAS as unknown as Tabela,
};

const OUTROS: readonly Lang[] = ['en', 'es', 'de', 'fr', 'it', 'pl'];

const NOVAS = [
  'fam_luz_grupo',
  'fam_luz_ferramenta',
  'fam_luz_dica',
  'fam_luz_titulo',
  'fam_luz_aviso',
  'fam_luz_sem',
  'fam_luz_criar',
  'fam_luz_remover',
  'fam_luz_tipo',
  'fam_luz_tp_pontual',
  'fam_luz_tp_spot',
  'fam_luz_tp_hemisferica',
  'fam_luz_tp_area',
  'fam_luz_forma',
  'fam_luz_fm_retangulo',
  'fam_luz_fm_linha',
  'fam_luz_fm_disco',
  'fam_luz_fm_esfera',
  'fam_luz_cor',
  'fam_luz_cor_kelvin',
  'fam_luz_cor_rgb',
  'fam_luz_kelvin',
  'fam_luz_rgb',
  'fam_luz_fluxo',
  'fam_luz_alcance',
  'fam_luz_cone_interno',
  'fam_luz_cone_externo',
  'fam_luz_largura',
  'fam_luz_altura',
  'fam_luz_raio',
  'fam_luz_sombra',
  'fam_luz_posicao',
  'fam_luz_direcao',
  'fam_luz_formula',
  'fam_luz_formula_dica',
  'fam_luz_formula_remover',
  'fam_luz_aplicar_formulas',
  'fam_luz_formula_valor',
  'fam_luz_erro_fluxo',
  'fam_luz_erro_kelvin',
  'fam_luz_erro_cone',
  'fam_luz_erro_medida',
  'fam_luz_erro_alcance',
  'fam_luz_erro_rgb',
  'fam_luz_erro_direcao',
  'fam_luz_erro_campo',
  'fam_luz_erro_formula',
  'fam_luz_erro_contrato',
] as const;

const marcadores = (texto: string): string => (texto.match(/\{\w+\}/g) ?? []).sort().join(' ');

describe('Fonte de luz no editor de famílias — cobertura nos 7 idiomas', () => {
  it('toda chave existe nos 7 idiomas com valor não vazio', () => {
    for (const key of NOVAS) {
      expect(DICS.pt[key], `pt/${key}`).toBeTruthy();
      for (const lang of OUTROS) {
        expect(DICS[lang][key], `${lang}/${key}`).toBeTruthy();
      }
    }
  });

  it('os marcadores das mensagens são os mesmos do PT', () => {
    for (const key of NOVAS) {
      const esperado = marcadores(DICS.pt[key]!);
      for (const lang of OUTROS) expect(marcadores(DICS[lang][key]!), `${lang}/${key}`).toBe(esperado);
    }
  });

  it('as unidades das faixas não são traduzidas', () => {
    const fluxo = t('pt', 'fam_luz_erro_fluxo', { max: '1.000.000' });
    expect(fluxo).toContain('lm');
    expect(t('en', 'fam_luz_erro_fluxo', { max: '1,000,000' })).toContain('lm');
    expect(t('de', 'fam_luz_erro_kelvin', { min: '1.000', max: '12.000' })).toContain('K');
    expect(t('fr', 'fam_luz_erro_cone', { max: '180' })).toContain('°');
    expect(t('pl', 'fam_luz_erro_medida')).toContain('mm');
  });

  it('o rótulo da ferramenta na faixa fala os 7 idiomas', () => {
    expect(t('pt', 'fam_luz_ferramenta')).toBe('Fonte de luz');
    expect(t('en', 'fam_luz_ferramenta')).toBe('Light source');
  });
});
