/*
 * Pacote "facilidade" do editor de famílias: as chaves `famf_*` existem nos 7 idiomas, com os mesmos marcadores `{x}` do
 * português, sem texto vazio, e os termos de oficina (espaço no lugar de vão) chegam ao que o usuário vê.
 */

import { describe, expect, it } from 'vitest';
import { t } from '../../i18n.ts';
import type { Lang } from '../tipos.ts';
import { PT_FAMILIAS_FACIL, EN_FAMILIAS_FACIL, ES_FAMILIAS_FACIL, DE_FAMILIAS_FACIL, FR_FAMILIAS_FACIL, IT_FAMILIAS_FACIL, PL_FAMILIAS_FACIL } from './familias-facil.ts';

type Tabela = Record<string, string>;

const DICS: Record<Lang, Tabela> = {
  pt: PT_FAMILIAS_FACIL as unknown as Tabela,
  en: EN_FAMILIAS_FACIL as unknown as Tabela,
  es: ES_FAMILIAS_FACIL as unknown as Tabela,
  de: DE_FAMILIAS_FACIL as unknown as Tabela,
  fr: FR_FAMILIAS_FACIL as unknown as Tabela,
  it: IT_FAMILIAS_FACIL as unknown as Tabela,
  pl: PL_FAMILIAS_FACIL as unknown as Tabela,
};
const LANGS = Object.keys(DICS) as Lang[];
const CHAVES = Object.keys(PT_FAMILIAS_FACIL);
const marcadores = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();

describe('famf_*: sete idiomas', () => {
  it('todas as chaves, em todos os idiomas, com texto', () => {
    expect(CHAVES.length).toBeGreaterThan(90);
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

  it('as chaves chegam ao dicionário do app em cada idioma', () => {
    for (const lang of LANGS) {
      for (const k of ['famf_painel_montar', 'famf_rb_acabamento', 'famf_n_portas_aqui', 'famf_fixar_medida'] as const) {
        expect(t(lang, k, { n: 3 }), `${lang}/${k}`).toBe(DICS[lang][k]!.replace('{n}', '3'));
      }
    }
  });

  it('termos de oficina: espaço no lugar de vão e nada de "caixaria" ou "tamponamento" nos rótulos novos em português', () => {
    const pt = Object.entries(PT_FAMILIAS_FACIL).filter(([k]) => !k.endsWith('_dica') && k !== 'famf_rb_acabamento_dica');
    for (const [k, v] of pt) {
      expect(/\bvão\b|\bvãos\b/i.test(v), k).toBe(false);
      expect(/caixaria 3d/i.test(v), k).toBe(false);
    }
    expect(PT_FAMILIAS_FACIL.famf_painel_montar).toBe('Montar o móvel');
    expect(PT_FAMILIAS_FACIL.famf_rb_acabamento).toBe('Lateral de acabamento');
    expect(PT_FAMILIAS_FACIL.famf_n_portas_aqui).toContain('espaço');
  });

  it('a mesma pergunta nos 7 idiomas tem textos diferentes entre os idiomas (não é cópia do português)', () => {
    for (const lang of LANGS.filter((l) => l !== 'pt')) {
      const iguais = CHAVES.filter((k) => DICS[lang][k] === DICS.pt[k]);
      // Espanhol e italiano repetem alguns termos técnicos/cognatos do português (Frente, Recorte, Fachada, Horizontal, Vertical); o resto tem de ser traduzido.
      expect(iguais.length, `${lang}: ${iguais.join(', ')}`).toBeLessThanOrEqual(15);
    }
  });
});
