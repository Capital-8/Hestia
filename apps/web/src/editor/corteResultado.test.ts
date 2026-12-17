import { describe, expect, it } from 'vitest';
import { guardaResultadoDoCorte } from './corteTentativa.ts';

describe('resultado de corte: o que entra no cache', () => {
  it('guarda um resultado válido da geração atual', () => {
    expect(guardaResultadoDoCorte({ parts: [] }, 2, 2)).toBe(true);
  });

  it('não guarda resultado nulo (a vista é redesenhada para pedir de novo)', () => {
    expect(guardaResultadoDoCorte(null, 0, 0)).toBe(false);
    expect(guardaResultadoDoCorte(undefined, 0, 0)).toBe(false);
  });

  it('não guarda resultado de geração antiga (kernel ficou pronto depois do pedido)', () => {
    expect(guardaResultadoDoCorte({ parts: [] }, 1, 2)).toBe(false);
  });
});
