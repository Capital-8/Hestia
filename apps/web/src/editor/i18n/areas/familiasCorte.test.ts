/*
 * Textos da lista de corte e do plano de chapa (`famcorte_*`): as chaves existem nos 7 idiomas, com os mesmos marcadores `{x}`
 * do português, sem texto vazio, e as listas separadas por `|` (cabeçalhos do CSV) têm o mesmo tamanho em todos.
 */

import { describe, expect, it } from 'vitest';
import type { Lang } from '../tipos.ts';
import { PT_FAMILIAS_CORTE, EN_FAMILIAS_CORTE, ES_FAMILIAS_CORTE, DE_FAMILIAS_CORTE, FR_FAMILIAS_CORTE, IT_FAMILIAS_CORTE, PL_FAMILIAS_CORTE } from './familias-corte.ts';

type Tabela = Record<string, string>;

const DICS: Record<Lang, Tabela> = {
  pt: PT_FAMILIAS_CORTE as unknown as Tabela,
  en: EN_FAMILIAS_CORTE as unknown as Tabela,
  es: ES_FAMILIAS_CORTE as unknown as Tabela,
  de: DE_FAMILIAS_CORTE as unknown as Tabela,
  fr: FR_FAMILIAS_CORTE as unknown as Tabela,
  it: IT_FAMILIAS_CORTE as unknown as Tabela,
  pl: PL_FAMILIAS_CORTE as unknown as Tabela,
};
const LANGS = Object.keys(DICS) as Lang[];
const CHAVES = Object.keys(PT_FAMILIAS_CORTE);
const marcadores = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();

describe('famcorte_*: lista de corte e plano de chapa', () => {
  it('todas as chaves, em todos os idiomas, com texto', () => {
    expect(CHAVES.length).toBeGreaterThan(40);
    for (const lang of LANGS) {
      expect(Object.keys(DICS[lang]).sort(), lang).toEqual([...CHAVES].sort());
      for (const k of CHAVES) expect(DICS[lang][k]!.trim().length, `${lang}/${k}`).toBeGreaterThan(0);
    }
  });

  it('os marcadores {x} são os mesmos do português', () => {
    for (const lang of LANGS) {
      for (const k of CHAVES) expect(marcadores(DICS[lang][k]!), `${lang}/${k}`).toEqual(marcadores(DICS.pt[k]!));
    }
  });

  it('cabeçalhos do CSV: 12 colunas na lista, 8 no plano e 3 palavras de veio', () => {
    for (const lang of LANGS) {
      expect(DICS[lang]['famcorte_csv_cab_lista']!.split('|'), lang).toHaveLength(12);
      expect(DICS[lang]['famcorte_csv_cab_plano']!.split('|'), lang).toHaveLength(8);
      expect(DICS[lang]['famcorte_csv_veio']!.split('|'), lang).toHaveLength(3);
    }
  });

  it('português e inglês são textos próprios (não o mesmo)', () => {
    expect(DICS.pt['famcorte_aba_lista']).toBe('Lista de corte');
    expect(DICS.en['famcorte_aba_lista']).toBe('Cut list');
    expect(DICS.pt['famcorte_aba_plano']).toBe('Plano de chapa');
    expect(DICS.en['famcorte_aba_plano']).toBe('Sheet plan');
  });
});
