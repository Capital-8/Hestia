import { describe, expect, it } from 'vitest';
import {
  PT_MEP029_SIMBOLOS, EN_MEP029_SIMBOLOS, ES_MEP029_SIMBOLOS, DE_MEP029_SIMBOLOS, FR_MEP029_SIMBOLOS, IT_MEP029_SIMBOLOS, PL_MEP029_SIMBOLOS,
} from './mep029-simbolos.ts';

const IDIOMAS = [
  ['es', ES_MEP029_SIMBOLOS], ['de', DE_MEP029_SIMBOLOS], ['fr', FR_MEP029_SIMBOLOS], ['it', IT_MEP029_SIMBOLOS], ['pl', PL_MEP029_SIMBOLOS],
] as const;

/** Palavras que podem coincidir com o inglês: sigla, termo técnico curto ou nome próprio. */
const IGUAIS_PERMITIDOS = new Set<string>(['sim_texto']);

describe('shard dos conjuntos de símbolos nos sete idiomas', () => {
  it('tem as mesmas chaves do português', () => {
    const chaves = Object.keys(PT_MEP029_SIMBOLOS).sort();
    expect(Object.keys(EN_MEP029_SIMBOLOS).sort()).toEqual(chaves);
    for (const [, dict] of IDIOMAS) expect(Object.keys(dict).sort()).toEqual(chaves);
  });

  it('nenhum texto está vazio', () => {
    for (const dict of [PT_MEP029_SIMBOLOS, EN_MEP029_SIMBOLOS, ...IDIOMAS.map(([, d]) => d)]) {
      for (const [chave, valor] of Object.entries(dict)) expect(valor.trim(), chave).not.toBe('');
    }
  });

  it('os marcadores {nome} do inglês aparecem em todos os idiomas', () => {
    for (const [chave, en] of Object.entries(EN_MEP029_SIMBOLOS)) {
      const marcadores = [...en.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
      for (const [idioma, dict] of IDIOMAS) {
        const doIdioma = [...(dict as Record<string, string>)[chave]!.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
        expect(doIdioma, `${idioma}:${chave}`).toEqual(marcadores);
      }
    }
  });

  it('as traduções são realmente traduzidas: pelo menos 80% dos textos diferem do inglês', () => {
    const chaves = Object.entries(EN_MEP029_SIMBOLOS).filter(([chave]) => !IGUAIS_PERMITIDOS.has(chave));
    for (const [idioma, dict] of IDIOMAS) {
      const diferentes = chaves.filter(([chave, en]) => (dict as Record<string, string>)[chave] !== en).length;
      expect(diferentes / chaves.length, idioma).toBeGreaterThanOrEqual(0.8);
    }
  });
});
