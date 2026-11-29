import { describe, expect, it } from 'vitest';
import { perdaSilenciosa } from './__fixtures__/perdaSilenciosa.ts';
import { difference, differenceClipper, multiArea } from './index.ts';

/**
 * Regressão: o polygon-clipping, em camadas finas de paredes sobrepostas, às vezes devolve vazio sem lançar. A
 * `difference` confere o resultado contra o Clipper e fica com o dele quando o polygon-clipping perdeu área.
 */
describe('difference não perde a área do minuendo em silêncio', () => {
  for (const { nome, operandos } of perdaSilenciosa) {
    it(nome, () => {
      const [a, ...bs] = operandos;
      const area = multiArea(difference(a!, ...bs));
      const ref = multiArea(differenceClipper(a!, ...bs));
      expect(ref).toBeGreaterThan(0.05);
      expect(area).toBeCloseTo(ref, 3);
    });
  }
});
