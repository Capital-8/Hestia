import { describe, expect, it } from 'vitest';
import { FAMILIA_DUTO_CURVA45_REDONDA, FAMILIA_DUTO_CURVA45_RETANGULAR, FAMILIA_DUTO_TE_REDONDO, FAMILIA_DUTO_TE_RETANGULAR } from './hvacDutos031.ts';
import { FAMILIA_DUTO_CURVA_REDONDA, FAMILIA_DUTO_CURVA_RETANGULAR } from './hvacDutos.ts';
import { BIBLIOTECA_MEP } from './index.ts';

/* T3/T5/T6: curvas e tês de duto (retangular e redondo) têm símbolo de planta em curva/T, não retângulo solto. */

describe('símbolos de planta de dutos (031)', () => {
  for (const fam of [FAMILIA_DUTO_CURVA_RETANGULAR, FAMILIA_DUTO_CURVA_REDONDA, FAMILIA_DUTO_CURVA45_RETANGULAR, FAMILIA_DUTO_CURVA45_REDONDA]) {
    it(`${fam.id}: curva em planta tem arcos (não retângulo solto)`, () => {
      const s = fam.simbolos?.find((x) => x.id === 'planta');
      expect(s).toBeDefined();
      expect(s!.primitivos.filter((p) => p.tipo === 'arco').length).toBeGreaterThanOrEqual(2);
      expect(s!.primitivos.some((p) => p.tipo === 'polilinha' && p.fechada)).toBe(false);
    });
  }
  for (const fam of [FAMILIA_DUTO_TE_RETANGULAR, FAMILIA_DUTO_TE_REDONDO]) {
    it(`${fam.id}: tê em planta é um T fechado centrado (não retângulo deslocado)`, () => {
      const s = fam.simbolos?.find((x) => x.id === 'planta');
      const poly = s!.primitivos.find((p) => p.tipo === 'polilinha');
      expect(poly && poly.tipo === 'polilinha' && poly.fechada).toBe(true);
      const pts = poly && poly.tipo === 'polilinha' ? poly.pontos.map(([x, y]) => [x, y]) : [];
      expect(pts.length).toBeGreaterThanOrEqual(8);
      expect(pts.some(([x]) => x === 'P / 2')).toBe(true);
      expect(pts.some(([x]) => x === '0 - L / 2')).toBe(true);
    });
  }
  it('a biblioteca expõe os símbolos novos também nas famílias reais', () => {
    for (const id of ['fam_duto_curva_retangular', 'fam_duto_curva_redonda', 'fam_duto_te_retangular', 'fam_duto_te_redondo']) {
      expect(BIBLIOTECA_MEP.find((f) => f.id === id)?.simbolos?.[0]?.primitivos.length ?? 0).toBeGreaterThan(0);
    }
  });
});
