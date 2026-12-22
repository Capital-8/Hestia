import { describe, expect, it } from 'vitest';
import {
  DIMENSOES_TIPICAS_QUADRO,
  MODULOS_DIN,
  dimensoesTipicasQuadro,
  modulosCabemNoQuadro,
  posicoesPorTrilhoDe,
  trilhosPorModulosDin,
} from '../../index.ts';

/*
 * Proporção do quadro (ficha elet-quadro-visual, E5; revisada pela ficha elet-trilhos-capacidade): tabela gerada por
 * (fileiras × posições por fileira) + folgas; 18 é 1×18, 54 é 3×18, 72 é 4×18 e 96 é 4×24.
 */

const ESPERADO: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
  [4, 202, 286, 1, 4, 4],
  [8, 274, 286, 1, 8, 8],
  [12, 346, 286, 1, 12, 12],
  [18, 454, 286, 1, 18, 18],
  [24, 346, 436, 2, 12, 24],
  [36, 454, 436, 2, 18, 36],
  [54, 454, 626, 3, 18, 54],
  [72, 454, 776, 4, 18, 72],
  [96, 562, 776, 4, 24, 96],
];

describe('quadro: E5 proporção e trilhos da tabela típica', () => {
  it('a tabela tem 12 deitado, 24 em duas fileiras de 12, 36 em duas de 18, 54 em três de 18 e 72/96 em quatro', () => {
    for (const [n, L, A, trilhos, porTrilho, posicoes] of ESPERADO) {
      const tip = dimensoesTipicasQuadro(n, 'embutir');
      expect(tip, `${n}`).toEqual({ L, A, P: 108, trilhos, posicoesPorTrilho: porTrilho, posicoes });
      expect(DIMENSOES_TIPICAS_QUADRO[n as (typeof MODULOS_DIN)[number]], `${n} tabela`).toMatchObject({ L, A, P: 108, trilhos, posicoesPorTrilho: porTrilho });
      expect(trilhosPorModulosDin(n), `${n} trilhos`).toBe(trilhos);
      expect(posicoesPorTrilhoDe(n), `${n} por trilho`).toBe(porTrilho);
      expect(dimensoesTipicasQuadro(n, 'sobrepor').P).toBe(100);
    }
    expect(dimensoesTipicasQuadro(12)).toMatchObject({ L: 346, A: 286 });
    expect(dimensoesTipicasQuadro(24)).toMatchObject({ L: 346, A: 436 });
    expect(DIMENSOES_TIPICAS_QUADRO[12].L).toBeGreaterThan(DIMENSOES_TIPICAS_QUADRO[12].A);
    expect(DIMENSOES_TIPICAS_QUADRO[24].trilhos).toBe(2);
    expect(DIMENSOES_TIPICAS_QUADRO[24].posicoesPorTrilho).toBe(12);
  });

  it('nenhuma fileira passa de 24 posições e 54 módulos cabem nos três trilhos de 18', () => {
    for (const n of MODULOS_DIN) expect(posicoesPorTrilhoDe(n), `${n}`).toBeLessThanOrEqual(24);
    const cinquentaEQuatro = Array.from({ length: 54 }, () => ({ polos: 1 }));
    expect(modulosCabemNoQuadro(cinquentaEQuatro, 54)).toBe(true);
    expect(modulosCabemNoQuadro([...cinquentaEQuatro, { polos: 1 }], 54)).toBe(false);
    expect(modulosCabemNoQuadro(Array.from({ length: 36 }, () => ({ polos: 1 })), 36)).toBe(true);
    expect(trilhosPorModulosDin(18)).toBe(1);
    expect(posicoesPorTrilhoDe(18)).toBe(18);
    expect(trilhosPorModulosDin(54)).toBe(3);
    expect(posicoesPorTrilhoDe(54)).toBe(18);
  });
});
