/**
 * Ficha L4 — checklist do painel Fotometria nos 7 idiomas.
 *
 * O dicionário em tempo de compilação já exige paridade (`Record<keyof typeof PT_MOVEIS, string>`); este teste é o
 * cinto de segurança em runtime para as chaves `mov_luz_*` / `mov_grp_fotometria` / `mov_undo_fotometria`: todos os
 * idiomas têm valor, os marcadores `{x}` são os mesmos do PT e as unidades (lm, K, °, mm) não são traduzidas.
 */

import { describe, expect, it } from 'vitest';
import { t } from '../../i18n.ts';
import type { Lang } from '../tipos.ts';
import { PT_MOVEIS, EN_MOVEIS, ES_MOVEIS, DE_MOVEIS, FR_MOVEIS, IT_MOVEIS, PL_MOVEIS } from './moveis.ts';

type Tabela = Record<string, string>;

const DICS: Record<Lang, Tabela> = {
  pt: PT_MOVEIS as unknown as Tabela,
  en: EN_MOVEIS as unknown as Tabela,
  es: ES_MOVEIS as unknown as Tabela,
  de: DE_MOVEIS as unknown as Tabela,
  fr: FR_MOVEIS as unknown as Tabela,
  it: IT_MOVEIS as unknown as Tabela,
  pl: PL_MOVEIS as unknown as Tabela,
};

const OUTROS: readonly Lang[] = ['en', 'es', 'de', 'fr', 'it', 'pl'];

/** Chaves da ficha L4 (as únicas que o painel Fotometria usa). */
const NOVAS = [
  'mov_grp_fotometria',
  'mov_luz_fluxo',
  'mov_luz_temperatura',
  'mov_luz_cor',
  'mov_luz_angulo_interno',
  'mov_luz_angulo_externo',
  'mov_luz_largura',
  'mov_luz_altura',
  'mov_luz_raio',
  'mov_luz_acesa',
  'mov_luz_intensidade',
  'mov_luz_intensidade_dica',
  'mov_luz_sombra',
  'mov_luz_ies',
  'mov_luz_ies_breve',
  'mov_luz_faixa_ab',
  'mov_luz_menor_que',
  'mov_luz_maior_que',
  'mov_luz_cone_ordem',
  'mov_luz_voltar_familia',
  'mov_undo_fotometria',
] as const;

const marcadores = (texto: string): string => (texto.match(/\{\w+\}/g) ?? []).sort().join(' ');

describe('painel Fotometria — cobertura nos 7 idiomas', () => {
  it('toda chave existe nos 7 idiomas com valor não vazio', () => {
    for (const key of NOVAS) {
      expect(DICS.pt[key], `pt/${key}`).toBeTruthy();
      for (const lang of OUTROS) {
        expect(DICS[lang][key], `${lang}/${key}`).toBeTruthy();
      }
    }
  });

  it('os marcadores {a} {b} {v} {u} são os mesmos do PT', () => {
    for (const key of NOVAS) {
      const esperado = marcadores(DICS.pt[key] ?? '');
      if (esperado === '') continue;
      for (const lang of OUTROS) {
        expect(marcadores(DICS[lang][key] ?? ''), `${lang}/${key}`).toBe(esperado);
      }
    }
  });

  it('as unidades da LUMINARIA §1 continuam iguais ao PT nos textos de faixa', () => {
    expect(t('pt', 'mov_luz_faixa_ab', { a: '1', b: '1.000.000', u: 'lm' })).toBe('1 a 1.000.000 lm');
    expect(t('en', 'mov_luz_faixa_ab', { a: '1,000', b: '12,000', u: 'K' })).toBe('1,000 to 12,000 K');
    expect(t('de', 'mov_luz_menor_que', { v: '45', u: '°' })).toBe('kleiner als 45 °');
    expect(t('pl', 'mov_luz_maior_que', { v: '0', u: 'mm' })).toBe('więcej niż 0 mm');
  });

  it('vocabulário literal em cada idioma (valores da ficha)', () => {
    expect(t('pt', 'mov_grp_fotometria')).toBe('Fotometria');
    expect(t('en', 'mov_grp_fotometria')).toBe('Photometry');
    expect(t('es', 'mov_grp_fotometria')).toBe('Fotometría');
    expect(t('de', 'mov_luz_temperatura')).toBe('Farbtemperatur');
    expect(t('fr', 'mov_luz_fluxo')).toBe('Flux lumineux');
    expect(t('it', 'mov_luz_sombra')).toBe('Proietta ombra');
    expect(t('pl', 'mov_luz_fluxo')).toBe('Strumień świetlny');
    expect(t('pt', 'mov_luz_ies_breve')).toBe('em breve');
    expect(t('en', 'mov_luz_ies_breve')).toBe('coming soon');
    expect(t('pt', 'mov_luz_acesa')).toBe('Acesa');
    expect(t('en', 'mov_luz_acesa')).toBe('On');
    expect(t('de', 'mov_luz_intensidade')).toBe('Intensität (%)');
    expect(t('pl', 'mov_luz_intensidade')).toBe('Intensywność (%)');
  });
});
