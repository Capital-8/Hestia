import { describe, expect, it } from 'vitest';
import { fuseBands } from '../packages/engine/src/bandFuse.ts';
import { CASO_DO_PISO, paredeCortada, pecas, volume } from './bandFuse.casos.ts';

/** Tolerância de volume: a grade de 1 µm da booleana sobre alguns metros de borda. */
const CASAS = 4;

export function descreverFusaoDeFaixas(): void {
  describe('fusão das faixas de parede sem lascas', { timeout: 20_000 }, () => {
    it('parede diagonal cortada por piso termina, sem multiplicar pedaços e sem perder volume', () => {
      const t0 = Date.now();
      const out = fuseBands(CASO_DO_PISO);
      expect(Date.now() - t0).toBeLessThan(2000);
      expect(pecas(out)).toBeLessThanOrEqual(pecas(CASO_DO_PISO));
      expect(volume(out)).toBeCloseTo(volume(CASO_DO_PISO), CASAS);
    });

    it.each([0, 7, 26.565, 45, 63.4, 90, 118, 154.3])('a %f graus cruzando piso, pilar e outra parede', (graus) => {
      for (const espessura of [0.01, 0.14]) {
        const faixas = paredeCortada(graus, espessura);
        const t0 = Date.now();
        const out = fuseBands(faixas);
        expect(Date.now() - t0).toBeLessThan(2000);
        expect(pecas(out)).toBeLessThanOrEqual(pecas(faixas));
        expect(volume(out)).toBeCloseTo(volume(faixas), CASAS);
      }
    });
  });
}
