import { describe, expect, it } from 'vitest';
import { textWidthMm } from '@hestia/model';
import { FOLGA_DO_TEXTO_MM, oclusorDoTexto, recortarPaginacao } from './recorteHachura.ts';

const texto = 'Circulação da suíte máster';
const largura = textWidthMm(texto, 2);

describe('paginação atrás do texto', () => {
  it.each([[0, false], [90, false], [0, true], [90, true]])('giro %d, centrado %s: folga igual nas duas pontas do texto', (rotation, center) => {
    const o = oclusorDoTexto({ at: { x: 100, y: 100 }, text: texto, sizeMm: 2, rotation, center, color: '#000000' });
    const vertical = rotation === 90;
    const inicio = 100 - (center ? largura / 2 : 0);
    expect(vertical ? o.y0 : o.x0).toBeCloseTo(inicio - FOLGA_DO_TEXTO_MM, 6);
    expect(vertical ? o.y1 : o.x1).toBeCloseTo(inicio + largura + FOLGA_DO_TEXTO_MM, 6);
  });

  it('a linha é cortada só no vão do texto', () => {
    const o = oclusorDoTexto({ at: { x: 100, y: 100 }, text: texto, sizeMm: 2, rotation: 0, center: false, color: '#000000' });
    const partes = recortarPaginacao([{ pts: [{ x: 0, y: 100.5 }, { x: 200, y: 100.5 }], closed: false, widthMm: 0.13, color: '#000000' }], [o]);
    expect(partes.map((p) => p.pts.map((q) => +q.x.toFixed(3)))).toEqual([[0, +(100 - FOLGA_DO_TEXTO_MM).toFixed(3)], [+(100 + largura + FOLGA_DO_TEXTO_MM).toFixed(3), 200]]);
  });
});
