import { describe, expect, it } from 'vitest';
import { t } from '../../editor/i18n.ts';
import { EN_FAMILIAS_FRONTAL, PT_FAMILIAS_FRONTAL } from '../../editor/i18n/areas/familias-facil-frontal.ts';

const marcadores = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();
const CHAVES = Object.keys(PT_FAMILIAS_FRONTAL) as Array<keyof typeof PT_FAMILIAS_FRONTAL>;

describe('famv_*: textos da vista frontal', () => {
  it('pt e en têm as mesmas chaves, sem texto vazio e com os mesmos marcadores', () => {
    expect(Object.keys(EN_FAMILIAS_FRONTAL).sort()).toEqual([...CHAVES].sort());
    for (const k of CHAVES) {
      expect(PT_FAMILIAS_FRONTAL[k].trim().length, k).toBeGreaterThan(0);
      expect(EN_FAMILIAS_FRONTAL[k].trim().length, k).toBeGreaterThan(0);
      expect(marcadores(EN_FAMILIAS_FRONTAL[k]), k).toEqual(marcadores(PT_FAMILIAS_FRONTAL[k]));
    }
  });

  it('chegam ao dicionário do app: pt em português, en em inglês e os outros idiomas no inglês até a tradução', () => {
    for (const k of CHAVES) {
      expect(t('pt', k, { a: 1, b: 2, n: 3, mm: 4 }), `pt/${k}`).toBe(PT_FAMILIAS_FRONTAL[k].replace('{a}', '1').replace('{b}', '2').replace('{n}', '3').replace('{mm}', '4'));
      expect(t('en', k, { a: 1, b: 2, n: 3, mm: 4 }), `en/${k}`).toBe(EN_FAMILIAS_FRONTAL[k].replace('{a}', '1').replace('{b}', '2').replace('{n}', '3').replace('{mm}', '4'));
      for (const lang of ['es', 'de', 'fr', 'it', 'pl'] as const) {
        expect(t(lang, k), `${lang}/${k}`).toBe(t('en', k));
      }
    }
  });

  it('o prefixo é próprio (famv_) e não colide com as outras etapas', () => {
    for (const k of CHAVES) expect(k.startsWith('famv_')).toBe(true);
  });
});
