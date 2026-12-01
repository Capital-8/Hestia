/**
 * Textos novos do kit (`kit_*`) e do editor de famílias migrado (`fam_ui_*`): presentes nos 7 idiomas, sem vazio e sem
 * português esquecido nos outros idiomas. Texto idêntico ao PT só passa se estiver na lista de parecidos legítimos.
 */
import { describe, expect, it } from 'vitest';
import { I18N } from '../../editor/i18n.ts';

const IDIOMAS = ['en', 'es', 'de', 'fr', 'it', 'pl'] as const;
const dic = (l: string): Record<string, string | undefined> => I18N[l as 'pt'] as unknown as Record<string, string | undefined>;
const chaves = Object.keys(I18N.pt).filter((k) => k.startsWith('kit_') || k.startsWith('fam_ui_'));

/** Palavras que são iguais ao PT em outro idioma por serem a mesma palavra (ou sigla/símbolo). */
const IGUAL_LEGITIMO: Readonly<Record<string, readonly string[]>> = {
  // Abreviação "Ref." e a palavra "Material" são iguais no PT, EN, ES e DE.
  en: ['fam_ui_ref', 'fam_ui_col_material'],
  de: ['fam_ui_col_material'],
  // Cognatos que são a mesma palavra em espanhol (Cancelar, Aplicar, Duplicar, Corte, Código, "Vista", "Vistas rápidas", "Lado de", "Esp.").
  es: ['fam_ui_ref', 'fam_ui_3d_vistas', 'fam_ui_3d_vista', 'fam_ui_3d_corte', 'fam_ui_col_material', 'fam_ui_col_espessura', 'fam_ui_col_codigo', 'fam_ui_lado_de', 'kit_cancelar', 'kit_aplicar', 'kit_duplicar', 'kit_exportar_csv'],
  // "Vista" e "Nome" são italiano também.
  it: ['fam_ui_3d_vista', 'fam_ui_col_nome'],
};

describe('idiomas: chaves kit_* e fam_ui_*', () => {
  it('há chaves a conferir', () => {
    expect(chaves.length).toBeGreaterThan(50);
    expect(chaves.filter((k) => k.startsWith('kit_')).length).toBeGreaterThanOrEqual(8);
  });

  for (const l of IDIOMAS) {
    it(`${l}: todas presentes e não vazias`, () => {
      const faltam = chaves.filter((k) => !dic(l)[k]?.trim());
      expect(faltam).toEqual([]);
    });

    it(`${l}: placeholders {x} iguais aos do PT`, () => {
      const ph = (s: string): string => (s.match(/\{[a-zA-Z0-9_]+\}/g) ?? []).sort().join(',');
      const ruins = chaves.filter((k) => dic(l)[k] && ph(dic(l)[k]!) !== ph(dic('pt')[k]!));
      expect(ruins).toEqual([]);
    });

    it(`${l}: não deixa o texto em português (idêntico ao PT) sem justificativa`, () => {
      const igual = chaves.filter((k) => dic(l)[k] === dic('pt')[k] && /[A-Za-zÀ-ÿ]{3,}/.test(dic('pt')[k]!) && !(IGUAL_LEGITIMO[l] ?? []).includes(k));
      expect(igual.map((k) => `${k}: ${dic('pt')[k]}`)).toEqual([]);
    });
  }

  it('nenhum idioma além do PT carrega marcas de português (ção, ões, "não", peças)', () => {
    const marca = /ção|ções|ões\b|\bnão\b|\bpeças?\b/i;
    const ruins = IDIOMAS.flatMap((l) => chaves.filter((k) => marca.test(dic(l)[k] ?? '')).map((k) => `${l}.${k}: ${dic(l)[k]}`));
    expect(ruins).toEqual([]);
  });
});
