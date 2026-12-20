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
 * Proporção do quadro (ficha elet-quadro-visual, E5): fileiras de no máximo 12 módulos; 12 é deitado (275 × 210),
 * 24 tem 2 trilhos de 12 (330 × 360), 36 tem 3 trilhos e 54 usa 5 trilhos de 11 posições.
 */

const ESPERADO: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
  [4, 136, 221, 1, 4, 4],
  [8, 200, 250, 1, 8, 8],
  [12, 275, 210, 1, 12, 12],
  [18, 275, 330, 2, 9, 18],
  [24, 330, 360, 2, 12, 24],
  [36, 330, 460, 3, 12, 36],
  [54, 330, 680, 5, 11, 54],
];

describe('quadro: E5 proporção e trilhos da tabela típica', () => {
  it('a tabela tem 12 deitado, 24 em duas fileiras de 12, 36 em três e 54 em cinco fileiras de 11', () => {
    for (const [n, L, A, trilhos, porTrilho, posicoes] of ESPERADO) {
      const tip = dimensoesTipicasQuadro(n, 'embutir');
      expect(tip, `${n}`).toEqual({ L, A, P: 95, trilhos, posicoesPorTrilho: porTrilho, posicoes });
      expect(DIMENSOES_TIPICAS_QUADRO[n as (typeof MODULOS_DIN)[number]], `${n} tabela`).toMatchObject({ L, A, P: 95, trilhos, posicoesPorTrilho: porTrilho });
      expect(trilhosPorModulosDin(n), `${n} trilhos`).toBe(trilhos);
      expect(posicoesPorTrilhoDe(n), `${n} por trilho`).toBe(porTrilho);
      expect(dimensoesTipicasQuadro(n, 'sobrepor').P).toBe(100);
    }
    expect(dimensoesTipicasQuadro(12)).toMatchObject({ L: 275, A: 210 });
    expect(dimensoesTipicasQuadro(24)).toMatchObject({ L: 330, A: 360 });
    expect(DIMENSOES_TIPICAS_QUADRO[12].L).toBeGreaterThan(DIMENSOES_TIPICAS_QUADRO[12].A);
    expect(DIMENSOES_TIPICAS_QUADRO[24].trilhos).toBe(2);
    expect(DIMENSOES_TIPICAS_QUADRO[24].posicoesPorTrilho).toBe(12);
  });

  it('nenhuma fileira passa de 12 posições e 54 módulos cabem nos cinco trilhos de 11', () => {
    for (const n of MODULOS_DIN) expect(posicoesPorTrilhoDe(n), `${n}`).toBeLessThanOrEqual(12);
    const cinquentaEQuatro = Array.from({ length: 54 }, () => ({ polos: 1 }));
    expect(modulosCabemNoQuadro(cinquentaEQuatro, 54)).toBe(true);
    expect(modulosCabemNoQuadro([...cinquentaEQuatro, { polos: 1 }], 54)).toBe(false);
    expect(modulosCabemNoQuadro(Array.from({ length: 36 }, () => ({ polos: 1 })), 36)).toBe(true);
  });
});
