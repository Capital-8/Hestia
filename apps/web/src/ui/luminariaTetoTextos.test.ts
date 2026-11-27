import { describe, expect, it } from 'vitest';
import { PT_MOVEIS, EN_MOVEIS, ES_MOVEIS, DE_MOVEIS, FR_MOVEIS, IT_MOVEIS, PL_MOVEIS } from '../editor/i18n/areas/moveis.ts';
import type { Lang } from '../editor/i18n/tipos.ts';

/*
 * Textos do aviso "luminária no piso — ajustar ao teto" (ficha W57) nos sete idiomas. O `Dict` já exige paridade de
 * chaves em tempo de compilação; aqui o cinto de segurança é o runtime: valor não vazio e o marcador `{n}` do status.
 */

const DICS: Record<Lang, Record<string, string>> = {
  pt: PT_MOVEIS,
  en: EN_MOVEIS,
  es: ES_MOVEIS,
  de: DE_MOVEIS,
  fr: FR_MOVEIS,
  it: IT_MOVEIS,
  pl: PL_MOVEIS,
};

const CHAVES = ['mov_luz_no_piso', 'mov_luz_ajustar_teto', 'mov_status_luz_teto', 'mov_undo_luz_teto'] as const;
const IDIOMAS: readonly Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];

describe('textos do ajuste ao teto', () => {
  it('os quatro textos existem e não estão vazios nos sete idiomas', () => {
    for (const lang of IDIOMAS) {
      for (const chave of CHAVES) {
        expect(DICS[lang][chave]?.trim(), `${lang}/${chave}`).toBeTruthy();
      }
    }
  });

  it('só o status usa o marcador {n}, igual em todos os idiomas', () => {
    for (const chave of CHAVES) {
      const marcadores = (texto: string): string => (texto.match(/\{\w+\}/g) ?? []).join(' ');
      for (const lang of IDIOMAS) {
        expect(marcadores(DICS[lang][chave]!), `${lang}/${chave}`).toBe(chave === 'mov_status_luz_teto' ? '{n}' : '');
      }
    }
  });
});
