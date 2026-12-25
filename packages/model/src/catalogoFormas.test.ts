import { describe, expect, it } from 'vitest';
import { DEFAULT_OPENING_TYPES, openingFamilyOf, openingLeaves, openingShapeOf, openingShapeProblems, openingTypeCatalog, openingTypeIssue, outline, type OpeningType } from './index.ts';
import { catalogoFormas } from './catalogoFormas.ts';
import { openingName } from './i18n.ts';

const COM_FORMA = DEFAULT_OPENING_TYPES.filter((t) => t.shape);

describe('catálogo com forma de vão', () => {
  it('17 tipos: 5 portas e 12 janelas, com os códigos P-86 a P-88, P-98, P-99, J-60 a J-64 e J-80 a J-86', () => {
    expect(COM_FORMA.map((t) => t.code)).toEqual(['P-86', 'P-87', 'P-88', 'P-98', 'P-99', 'J-60', 'J-61', 'J-62', 'J-63', 'J-64', 'J-80', 'J-81', 'J-82', 'J-83', 'J-84', 'J-85', 'J-86']);
    expect(COM_FORMA.filter((t) => t.kind === 'door')).toHaveLength(5);
    expect(COM_FORMA.filter((t) => t.kind === 'window')).toHaveLength(12);
    expect(DEFAULT_OPENING_TYPES).toHaveLength(207);
  });

  it('as portas altas em arco P-98 e P-99 existem no catálogo padrão e são válidas', () => {
    const novas: Array<[string, string, string, number, number]> = [
      ['ot_parcop_90x240', 'P-98', 'Porta em arco pleno 90 x 240', 0.9, 2.4],
      ['ot_parcoab_120x240', 'P-99', 'Porta em arco abatido 120 x 240', 1.2, 2.4],
    ];
    for (const [id, code, name, width, height] of novas) {
      const t = DEFAULT_OPENING_TYPES.find((x) => x.id === id)!;
      expect(t, id).toBeDefined();
      expect(t.code, id).toBe(code);
      expect(t.name, id).toBe(name);
      expect(t.width, id).toBeCloseTo(width, 9);
      expect(t.height, id).toBeCloseTo(height, 9);
      expect(openingTypeIssue(t), id).toBeNull();
      expect(openingFamilyOf(t), id).not.toBeNull();
      expect(openingLeaves(t), id).toContain(t.leaves);
    }
  });

  it('formas: arco pleno, abatido, ogival, círculo, empena e trapézio de oitão (sem ferradura)', () => {
    expect(new Set(COM_FORMA.map((t) => t.shape!.kind))).toEqual(new Set(['round', 'segmental', 'pointed', 'circle', 'gable', 'trapezoid']));
  });

  it('todos marcam "Dimensão ilustrativa" no campo de nota', () => {
    for (const t of COM_FORMA) expect(t.description, t.id).toMatch(/^Dimensão ilustrativa\./);
  });

  it('a forma é válida no vão do tipo, tem contorno e a família é a esperada', () => {
    for (const t of COM_FORMA) {
      expect(openingShapeProblems(t), t.id).toEqual([]);
      const s = openingShapeOf(t)!;
      expect(s.width, t.id).toBeCloseTo(t.width, 9);
      expect(s.height, t.id).toBeCloseTo(t.height, 9);
      expect(outline(s).length, t.id).toBeGreaterThanOrEqual(4);
      expect(openingFamilyOf(t), t.id).not.toBeNull();
      expect(t.nominalRef, t.id).toBeUndefined();
    }
  });

  it('os 190 tipos sem forma de vão continuam antes dos 17 com forma de vão', () => {
    const antes = DEFAULT_OPENING_TYPES.filter((t) => !t.shape);
    expect(antes).toHaveLength(190);
    for (const t of antes) expect('shape' in t, t.id).toBe(false);
    expect(openingTypeCatalog('pt').slice(0, 190).every((t: OpeningType) => !t.shape)).toBe(true);
  });

  it('nomes traduzidos nos 7 idiomas, sem sobra de português', () => {
    for (const lang of ['en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      for (const t of catalogoFormas(lang)) {
        expect(t.name, `${lang} ${t.id}`).not.toMatch(/\b(empena|óculo|abatido|ogival|pleno)\b/);
      }
    }
    expect(openingName('Janela circular (óculo) 80 x 80', 'en')).toBe('Round Window (Oculus) 80 x 80');
  });

  it('cada chamada devolve formas independentes (editar uma cópia não muda o catálogo)', () => {
    const a = catalogoFormas('pt');
    (a[0]!.shape as { width: number }).width = 9;
    expect((catalogoFormas('pt')[0]!.shape as { width: number }).width).toBe(0.9);
  });
});
