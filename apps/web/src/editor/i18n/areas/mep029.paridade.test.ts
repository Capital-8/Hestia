import { describe, expect, it } from 'vitest';
import {
  PT_MEP029_PECAS, EN_MEP029_PECAS, ES_MEP029_PECAS, DE_MEP029_PECAS, FR_MEP029_PECAS, IT_MEP029_PECAS, PL_MEP029_PECAS,
} from './mep029-pecas.ts';
import {
  PT_MEP029_VISTAS, EN_MEP029_VISTAS, ES_MEP029_VISTAS, DE_MEP029_VISTAS, FR_MEP029_VISTAS, IT_MEP029_VISTAS, PL_MEP029_VISTAS,
} from './mep029-vistas.ts';
import {
  PT_MEP029_APARELHOS, EN_MEP029_APARELHOS, ES_MEP029_APARELHOS, DE_MEP029_APARELHOS, FR_MEP029_APARELHOS, IT_MEP029_APARELHOS, PL_MEP029_APARELHOS,
} from './mep029-aparelhos.ts';
import {
  PT_MEP029_ELETRICA, EN_MEP029_ELETRICA, ES_MEP029_ELETRICA, DE_MEP029_ELETRICA, FR_MEP029_ELETRICA, IT_MEP029_ELETRICA, PL_MEP029_ELETRICA,
} from './mep029-eletrica.ts';
import {
  PT_MEP029_DISCIPLINAS, EN_MEP029_DISCIPLINAS, ES_MEP029_DISCIPLINAS, DE_MEP029_DISCIPLINAS, FR_MEP029_DISCIPLINAS, IT_MEP029_DISCIPLINAS, PL_MEP029_DISCIPLINAS,
} from './mep029-disciplinas.ts';
import {
  PT_MEP029_INCENDIO, EN_MEP029_INCENDIO, ES_MEP029_INCENDIO, DE_MEP029_INCENDIO, FR_MEP029_INCENDIO, IT_MEP029_INCENDIO, PL_MEP029_INCENDIO,
} from './mep029-incendio.ts';
import {
  PT_MEP029_GUIA, EN_MEP029_GUIA, ES_MEP029_GUIA, DE_MEP029_GUIA, FR_MEP029_GUIA, IT_MEP029_GUIA, PL_MEP029_GUIA,
} from './mep029-guia.ts';

/*
 * Ficha M101: os sete shards da 0.2.9 têm as mesmas chaves nos sete idiomas, os mesmos marcadores `{x}` do inglês e nenhum valor
 * de ES/DE/FR/IT/PL repetindo o inglês, salvo siglas, abreviações e cognatos listados abaixo (o glossário manda no vocabulário).
 */

type Dict = Record<string, string>;
interface Shard {
  nome: string;
  pt: Dict;
  en: Dict;
  es: Dict;
  de: Dict;
  fr: Dict;
  it: Dict;
  pl: Dict;
}

const SHARDS: readonly Shard[] = [
  { nome: 'pecas', pt: PT_MEP029_PECAS, en: EN_MEP029_PECAS, es: ES_MEP029_PECAS, de: DE_MEP029_PECAS, fr: FR_MEP029_PECAS, it: IT_MEP029_PECAS, pl: PL_MEP029_PECAS },
  { nome: 'vistas', pt: PT_MEP029_VISTAS, en: EN_MEP029_VISTAS, es: ES_MEP029_VISTAS, de: DE_MEP029_VISTAS, fr: FR_MEP029_VISTAS, it: IT_MEP029_VISTAS, pl: PL_MEP029_VISTAS },
  { nome: 'aparelhos', pt: PT_MEP029_APARELHOS, en: EN_MEP029_APARELHOS, es: ES_MEP029_APARELHOS, de: DE_MEP029_APARELHOS, fr: FR_MEP029_APARELHOS, it: IT_MEP029_APARELHOS, pl: PL_MEP029_APARELHOS },
  { nome: 'eletrica', pt: PT_MEP029_ELETRICA, en: EN_MEP029_ELETRICA, es: ES_MEP029_ELETRICA, de: DE_MEP029_ELETRICA, fr: FR_MEP029_ELETRICA, it: IT_MEP029_ELETRICA, pl: PL_MEP029_ELETRICA },
  { nome: 'disciplinas', pt: PT_MEP029_DISCIPLINAS, en: EN_MEP029_DISCIPLINAS, es: ES_MEP029_DISCIPLINAS, de: DE_MEP029_DISCIPLINAS, fr: FR_MEP029_DISCIPLINAS, it: IT_MEP029_DISCIPLINAS, pl: PL_MEP029_DISCIPLINAS },
  { nome: 'incendio', pt: PT_MEP029_INCENDIO, en: EN_MEP029_INCENDIO, es: ES_MEP029_INCENDIO, de: DE_MEP029_INCENDIO, fr: FR_MEP029_INCENDIO, it: IT_MEP029_INCENDIO, pl: PL_MEP029_INCENDIO },
  { nome: 'guia', pt: PT_MEP029_GUIA, en: EN_MEP029_GUIA, es: ES_MEP029_GUIA, de: DE_MEP029_GUIA, fr: FR_MEP029_GUIA, it: IT_MEP029_GUIA, pl: PL_MEP029_GUIA },
];

const IDIOMAS = ['es', 'de', 'fr', 'it', 'pl'] as const;
type Idioma = (typeof IDIOMAS)[number];

/** Chaves cujo valor é igual ao inglês em qualquer idioma: sigla, unidade, abreviação ou nome técnico curto. */
const IGUAIS_EM_TODOS = new Set([
  'm45_kit', 'm45_aba_kits', 'm31_sis_gas', 'm31_sistema', 'm67_col_ib', 'm67_sit_ok', 'm67_sug', 'm52_contagem_pt',
]);

/** Cognatos legítimos: a palavra existe com a mesma grafia no idioma e no inglês. */
const IGUAIS_POR_IDIOMA: Record<Idioma, readonly string[]> = {
  es: ['m31_nao', 'm31_fn_te', 'm12_te', 'm71_nao', 'm60_cor', 'm67_col_condutor', 'm67_col_fator'],
  de: ['m31_emenda_uniao', 'm67_col_situacao', 'dsc_peca_alarme'],
  fr: ['m31_sis_ar', 'm31_emenda_uniao', 'm12_direto', 'm71_col_desc', 'm67_escolha_sugestao', 'm67_col_secao', 'm67_col_circuitos', 'm58_aba_circuitos', 'dsc_peca_chuveiro', 'guia_casa_terrea_16_titulo'],
  it: ['m31_nao', 'm31_fn_te', 'm12_te', 'm71_nao'],
  pl: ['dsc_peca_alarme'],
};

const marcadores = (texto: string): string[] => (texto.match(/\{[A-Za-z0-9_]+\}/g) ?? []).sort();

describe('M101: paridade dos sete shards da 0.2.9', () => {
  for (const shard of SHARDS) {
    it(`${shard.nome}: as mesmas chaves nos sete idiomas`, () => {
      const pt = Object.keys(shard.pt).sort();
      for (const idioma of IDIOMAS) expect(Object.keys(shard[idioma]).sort(), idioma).toEqual(pt);
      expect(Object.keys(shard.en).sort(), 'en').toEqual(pt);
    });

    it(`${shard.nome}: os marcadores {x} do inglês existem iguais em cada idioma`, () => {
      for (const [chave, textoEn] of Object.entries(shard.en)) {
        const esperado = marcadores(textoEn);
        for (const idioma of IDIOMAS) {
          expect(marcadores(shard[idioma][chave] ?? ''), `${idioma} ${chave}`).toEqual(esperado);
        }
      }
    });

    it(`${shard.nome}: ES a PL não repetem o inglês fora das exceções`, () => {
      for (const idioma of IDIOMAS) {
        const permitidas = new Set(IGUAIS_POR_IDIOMA[idioma]);
        for (const [chave, textoEn] of Object.entries(shard.en)) {
          if (textoEn.trim() === '') continue;
          if (shard[idioma][chave] !== textoEn) continue;
          const ok = IGUAIS_EM_TODOS.has(chave) || permitidas.has(chave);
          expect(ok, `${idioma} ${chave} repete o inglês: ${JSON.stringify(textoEn)}`).toBe(true);
        }
      }
    });

    it(`${shard.nome}: nenhum valor vazio`, () => {
      for (const idioma of IDIOMAS) {
        for (const [chave, texto] of Object.entries(shard[idioma])) {
          expect(texto.trim(), `${idioma} ${chave}`).not.toBe('');
        }
      }
    });
  }
});

describe('M101: glossário técnico nos textos traduzidos', () => {
  it('usa Spannungsfall e não Spannungsabfall em alemão', () => {
    const textos = JSON.stringify(SHARDS.map((s) => s.de));
    expect(textos).toContain('Spannungsfall');
    expect(textos).not.toContain('Spannungsabfall');
  });

  it('usa os termos do glossário nos cinco idiomas', () => {
    const textos = JSON.stringify(SHARDS);
    for (const termo of ['Leitungsschutzschalter', 'Leerrohr', 'Formstück', 'Lastenverzeichnis', 'Cuadro de cargas', 'Interruptor automático', 'Tableau de charges', 'Tabella dei carichi', 'Zestawienie obciążeń', 'Wyłącznik nadprądowy']) {
      expect(textos, termo).toContain(termo);
    }
  });
});
