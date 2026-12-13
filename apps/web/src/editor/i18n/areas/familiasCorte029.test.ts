import { describe, expect, it } from 'vitest';
import type { Lang } from '../tipos.ts';
import {
  DE_FAMILIAS_CORTE,
  EN_FAMILIAS_CORTE,
  ES_FAMILIAS_CORTE,
  FR_FAMILIAS_CORTE,
  IT_FAMILIAS_CORTE,
  PL_FAMILIAS_CORTE,
  PT_FAMILIAS_CORTE,
} from './familias-corte.ts';

/*
 * O subtotal da lista de corte recebe a área já formatada com m²; o texto não pode repetir a unidade em nenhum idioma.
 */

const DICS: Record<Lang, Record<string, string>> = {
  pt: PT_FAMILIAS_CORTE as unknown as Record<string, string>,
  en: EN_FAMILIAS_CORTE as unknown as Record<string, string>,
  es: ES_FAMILIAS_CORTE as unknown as Record<string, string>,
  de: DE_FAMILIAS_CORTE as unknown as Record<string, string>,
  fr: FR_FAMILIAS_CORTE as unknown as Record<string, string>,
  it: IT_FAMILIAS_CORTE as unknown as Record<string, string>,
  pl: PL_FAMILIAS_CORTE as unknown as Record<string, string>,
};

describe('famcorte_subtotal sem m² duplicado', () => {
  it('nenhum idioma repete a unidade do {area}', () => {
    for (const [lang, dic] of Object.entries(DICS)) {
      expect(dic.famcorte_subtotal, lang).not.toContain('m²');
    }
  });

  it('português e inglês mantêm os marcadores e a contagem', () => {
    expect(PT_FAMILIAS_CORTE.famcorte_subtotal).toBe('{nome}: {n} peça(s), {area}');
    expect(EN_FAMILIAS_CORTE.famcorte_subtotal).toBe('{nome}: {n} part(s), {area}');
  });
});
