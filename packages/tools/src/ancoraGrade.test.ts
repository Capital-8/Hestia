import { describe, expect, it } from 'vitest';
import { ancoraMaisProxima, type Ancora } from './ancoras.ts';

/** Muitos pontos espalhados, com células negativas e repetidos. */
const lista: Ancora[] = Array.from({ length: 5000 }, (_, i) => ({ x: ((i * 37) % 997) / 20 - 10, y: ((i * 91) % 613) / 20 - 5, z: 0, id: `e${i}`, tipo: i % 3 === 0 ? 'meio' : 'canto' }) as Ancora);

describe('âncora mais próxima com grade', () => {
  it('dá o mesmo resultado da varredura completa', () => {
    for (let i = 0; i < 300; i++) {
      const q = { x: ((i * 53) % 500) / 10 - 10, y: ((i * 29) % 300) / 10 - 5 };
      const tol = 0.05 + (i % 7) * 0.2;
      // Lista curta não usa grade: serve de referência, ponto a ponto, na mesma ordem.
      let ref: Ancora | null = null;
      for (const a of lista) if (Math.hypot(a.x - q.x, a.y - q.y) <= tol) ref = ancoraMaisProxima(ref ? [ref, a] : [a], q, tol);
      expect(ancoraMaisProxima(lista, q, tol)).toBe(ref);
    }
  });
});
