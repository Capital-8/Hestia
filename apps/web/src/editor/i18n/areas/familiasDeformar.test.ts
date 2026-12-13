import { describe, expect, it } from 'vitest';
import { t } from '../../i18n.ts';
import type { Lang } from '../tipos.ts';
import {
  DE_DEFORMAR,
  EN_DEFORMAR,
  ES_DEFORMAR,
  FR_DEFORMAR,
  IT_DEFORMAR,
  PL_DEFORMAR,
  PT_DEFORMAR,
} from './familias-deformar.ts';

type Tabela = Record<string, string>;

const DICS: Record<Lang, Tabela> = {
  pt: PT_DEFORMAR as unknown as Tabela,
  en: EN_DEFORMAR as unknown as Tabela,
  es: ES_DEFORMAR as unknown as Tabela,
  de: DE_DEFORMAR as unknown as Tabela,
  fr: FR_DEFORMAR as unknown as Tabela,
  it: IT_DEFORMAR as unknown as Tabela,
  pl: PL_DEFORMAR as unknown as Tabela,
};
const LANGS = Object.keys(DICS) as Lang[];
const CHAVES = Object.keys(PT_DEFORMAR);
const marcadores = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();

describe('fam_tr_*: sete idiomas', () => {
  it('todas as chaves existem, com texto, nos sete idiomas', () => {
    expect(CHAVES.length).toBeGreaterThan(50);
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

  it('as chaves das abas e da promoção chegam ao dicionário do app', () => {
    for (const lang of LANGS) {
      for (const k of ['fam_tr_aba_deformar', 'fam_tr_aba_repetir', 'fam_tr_grade', 'fam_tr_matriz', 'fam_tr_espelho', 'fam_tr_promover', 'fam_tr_cancelar'] as const) {
        expect(t(lang, k), `${lang}/${k}`).toBe(DICS[lang][k]);
      }
    }
  });
});
