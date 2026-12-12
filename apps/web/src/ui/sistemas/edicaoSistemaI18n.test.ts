import { describe, expect, it } from 'vitest';
import { DE_MEP029_SISTEMAS, EN_MEP029_SISTEMAS, ES_MEP029_SISTEMAS, FR_MEP029_SISTEMAS, IT_MEP029_SISTEMAS, PL_MEP029_SISTEMAS, PT_MEP029_SISTEMAS } from '../../editor/i18n/areas/mep029-sistemas.ts';

/*
 * Shard do modo de edição do sistema: as mesmas chaves nos sete idiomas, os mesmos marcadores `{nome}`/`{n}` e nenhum valor
 * vazio. O texto muda de idioma de verdade (PT e EN diferentes), o que o teste confere nas chaves visíveis.
 */

const IDIOMAS = { es: ES_MEP029_SISTEMAS, de: DE_MEP029_SISTEMAS, fr: FR_MEP029_SISTEMAS, it: IT_MEP029_SISTEMAS, pl: PL_MEP029_SISTEMAS } as const;

const marcadores = (texto: string): string[] => (texto.match(/\{[A-Za-z0-9_]+\}/g) ?? []).sort();

describe('dicionário do modo de edição do sistema', () => {
  it('os sete idiomas têm as mesmas chaves', () => {
    const pt = Object.keys(PT_MEP029_SISTEMAS).sort();
    expect(Object.keys(EN_MEP029_SISTEMAS).sort()).toEqual(pt);
    for (const [idioma, dict] of Object.entries(IDIOMAS)) expect(Object.keys(dict).sort(), idioma).toEqual(pt);
  });

  it('cada idioma mantém os marcadores do inglês e nenhum texto vazio', () => {
    for (const [chave, textoEn] of Object.entries(EN_MEP029_SISTEMAS)) {
      expect(marcadores(PT_MEP029_SISTEMAS[chave as keyof typeof PT_MEP029_SISTEMAS])).toEqual(marcadores(textoEn));
      for (const [idioma, dict] of Object.entries(IDIOMAS)) {
        expect(marcadores(dict[chave as keyof typeof dict]), `${idioma} ${chave}`).toEqual(marcadores(textoEn));
        expect(dict[chave as keyof typeof dict].trim(), `${idioma} ${chave}`).not.toBe('');
      }
    }
  });

  it('o texto muda entre português e inglês nas chaves de interface', () => {
    for (const chave of ['sis_modo_entrar', 'sis_modo_concluir', 'sis_resumo_problemas', 'sis_resumo_ir'] as const) {
      expect(PT_MEP029_SISTEMAS[chave]).not.toBe(EN_MEP029_SISTEMAS[chave]);
    }
  });
});
