import { describe, expect, it } from 'vitest';
import { LOTE_INICIAL_GALERIA, proximoLimiteGaleria } from './galeriaLotes.ts';

describe('lotes da galeria', () => {
  it('soma um lote por vez e para no total', () => {
    expect(LOTE_INICIAL_GALERIA).toBe(24);
    expect(proximoLimiteGaleria(24, 100, 24)).toBe(48);
    expect(proximoLimiteGaleria(96, 100, 24)).toBe(100);
    expect(proximoLimiteGaleria(100, 100, 24)).toBe(100);
  });

  it('protege contra números inválidos', () => {
    expect(proximoLimiteGaleria(Number.NaN, 10)).toBe(10);
    expect(proximoLimiteGaleria(-5, 10, 3)).toBe(3);
    expect(proximoLimiteGaleria(5, Number.NaN, 2)).toBe(0);
    expect(proximoLimiteGaleria(5, 10, 0)).toBe(6);
  });
});
