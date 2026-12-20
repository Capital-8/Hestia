import { describe, expect, it } from 'vitest';
import {
  PT_EDITOR_SIMBOLOS, EN_EDITOR_SIMBOLOS, ES_EDITOR_SIMBOLOS, DE_EDITOR_SIMBOLOS, FR_EDITOR_SIMBOLOS, IT_EDITOR_SIMBOLOS, PL_EDITOR_SIMBOLOS,
} from './editorSimbolos.ts';

const IDIOMAS = [
  ['es', ES_EDITOR_SIMBOLOS], ['de', DE_EDITOR_SIMBOLOS], ['fr', FR_EDITOR_SIMBOLOS],
  ['it', IT_EDITOR_SIMBOLOS], ['pl', PL_EDITOR_SIMBOLOS],
] as const;
const IGUAIS_PERMITIDOS = new Set(['es_x', 'es_y', 'es_tipo', 'es_familia']);

describe('shard do editor de símbolos nos sete idiomas', () => {
  it('tem as mesmas chaves do português e nenhum texto vazio', () => {
    const chaves = Object.keys(PT_EDITOR_SIMBOLOS).sort();
    expect(Object.keys(EN_EDITOR_SIMBOLOS).sort()).toEqual(chaves);
    for (const [, dict] of IDIOMAS) expect(Object.keys(dict).sort()).toEqual(chaves);
    for (const dict of [PT_EDITOR_SIMBOLOS, EN_EDITOR_SIMBOLOS, ...IDIOMAS.map(([, d]) => d)]) {
      for (const [k, v] of Object.entries(dict)) expect(v.trim(), k).not.toBe('');
    }
  });

  it('os marcadores do inglês aparecem em todos os idiomas', () => {
    for (const [chave, en] of Object.entries(EN_EDITOR_SIMBOLOS)) {
      const marcadores = [...en.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
      for (const [idioma, dict] of IDIOMAS) {
        const doIdioma = [...(dict as Record<string, string>)[chave]!.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
        expect(doIdioma, `${idioma}:${chave}`).toEqual(marcadores);
      }
    }
  });

  it('as traduções são realmente traduzidas', () => {
    const chaves = Object.entries(EN_EDITOR_SIMBOLOS).filter(([chave]) => !IGUAIS_PERMITIDOS.has(chave));
    for (const [idioma, dict] of IDIOMAS) {
      const diferentes = chaves.filter(([chave, en]) => (dict as Record<string, string>)[chave] !== en).length;
      expect(diferentes / chaves.length, idioma).toBeGreaterThanOrEqual(0.8);
    }
  });
});
