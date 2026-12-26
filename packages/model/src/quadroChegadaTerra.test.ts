import { describe, expect, it } from 'vitest';
import { secaoDoTerraDaChegada } from './quadroChegada.ts';

describe('bitola sugerida do terra da chegada', () => {
  it.each([[10, 10], [16, 16], [25, 16], [35, 16], [50, 25], [70, 35], [95, 50]])('fase %d mm² pede terra %d mm²', (fase, terra) => {
    expect(secaoDoTerraDaChegada(fase)).toBe(terra);
  });
});
