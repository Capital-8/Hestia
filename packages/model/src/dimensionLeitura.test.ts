import { describe, expect, it } from 'vitest';
import { dimensionGeometry } from './dimension.ts';

describe('leitura do texto da cota', () => {
  it.each([0, 1e-15, -1e-15])('cota vertical é lida pela direita da folha, desenhada nos dois sentidos (ruído %s)', (ruido) => {
    const a = { x: 2, y: 0 };
    const b = { x: 2 + ruido * 100, y: 6.23 };
    expect(dimensionGeometry(a, b, 0.8, 0.075).textRotation).toBeCloseTo(90, 6);
    expect(dimensionGeometry(b, a, 0.8, 0.075).textRotation).toBeCloseTo(90, 6);
  });

  it('cota horizontal e inclinada continuam legíveis nos dois sentidos', () => {
    const o = { x: 0, y: 0 };
    for (const [p, esperado] of [[{ x: 3, y: 0 }, 0], [{ x: 3, y: 3 }, 45], [{ x: 3, y: -3 }, -45]] as const) {
      expect(dimensionGeometry(o, p, 1, 0.05).textRotation).toBeCloseTo(esperado, 6);
      expect(dimensionGeometry(p, o, 1, 0.05).textRotation).toBeCloseTo(esperado, 6);
    }
  });
});
