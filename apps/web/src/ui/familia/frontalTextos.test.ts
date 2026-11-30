import { describe, expect, it } from 'vitest';
import { t } from '../../editor/i18n.ts';
import type { Lang } from '../../editor/i18n/tipos.ts';
import {
  DE_FAMILIAS_FRONTAL,
  EN_FAMILIAS_FRONTAL,
  ES_FAMILIAS_FRONTAL,
  FR_FAMILIAS_FRONTAL,
  IT_FAMILIAS_FRONTAL,
  PL_FAMILIAS_FRONTAL,
  PT_FAMILIAS_FRONTAL,
} from '../../editor/i18n/areas/familias-facil-frontal.ts';

const marcadores = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();
const CHAVES = Object.keys(PT_FAMILIAS_FRONTAL) as Array<keyof typeof PT_FAMILIAS_FRONTAL>;
const DICS: Record<Lang, Record<keyof typeof PT_FAMILIAS_FRONTAL, string>> = {
  pt: PT_FAMILIAS_FRONTAL,
  en: EN_FAMILIAS_FRONTAL,
  es: ES_FAMILIAS_FRONTAL,
  de: DE_FAMILIAS_FRONTAL,
  fr: FR_FAMILIAS_FRONTAL,
  it: IT_FAMILIAS_FRONTAL,
  pl: PL_FAMILIAS_FRONTAL,
};

describe('famv_*: textos da vista frontal nos 7 idiomas', () => {
  it('todos os 7 idiomas têm as mesmas chaves, sem texto vazio e com os mesmos marcadores', () => {
    for (const [lang, dic] of Object.entries(DICS) as Array<[Lang, Record<keyof typeof PT_FAMILIAS_FRONTAL, string>]>) {
      expect(Object.keys(dic).sort(), lang).toEqual([...CHAVES].sort());
      for (const k of CHAVES) {
        expect(dic[k].trim().length, `${lang}/${k}`).toBeGreaterThan(0);
        expect(marcadores(dic[k]), `${lang}/${k}`).toEqual(marcadores(PT_FAMILIAS_FRONTAL[k]));
      }
    }
  });

  it('chegam ao dicionário do app nos 7 idiomas traduzidos', () => {
    for (const [lang, dic] of Object.entries(DICS) as Array<[Lang, Record<keyof typeof PT_FAMILIAS_FRONTAL, string>]>) {
      for (const k of CHAVES) {
        expect(t(lang, k, { a: 1, b: 2, n: 3, mm: 4 }), `${lang}/${k}`).toBe(
          dic[k].replace('{a}', '1').replace('{b}', '2').replace('{n}', '3').replace('{mm}', '4'),
        );
      }
    }
  });

  it('o prefixo é próprio (famv_) e não colide com as outras etapas', () => {
    for (const k of CHAVES) expect(k.startsWith('famv_')).toBe(true);
  });
});
