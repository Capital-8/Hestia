import { describe, expect, it } from 'vitest';
import { DETALHES_PREVENTIVO, valoresDoDetalhePreventivo } from '@hestia/model';
import { desenhoDoDetalhe } from '@hestia/render';
import { SCALE_OPTIONS } from './sheetActions.ts';

/*
 * Escalas da prancha: 1:10 e 1:5 entram no seletor (SCALE_OPTIONS, usado também pela SheetControlBar), para o detalhe do
 * registro de recalque nascer na escala dele. Todo detalhe do preventivo tem a própria escala na lista.
 */
describe('escalas da prancha incluem 1:10 (detalhes do preventivo)', () => {
  it('o seletor oferece 1:10 e 1:5, em ordem crescente e sem repetir', () => {
    expect(SCALE_OPTIONS).toContain(10);
    expect(SCALE_OPTIONS).toContain(5);
    expect([...SCALE_OPTIONS].sort((a, b) => a - b)).toEqual([...SCALE_OPTIONS]);
    expect(new Set(SCALE_OPTIONS).size).toBe(SCALE_OPTIONS.length);
  });

  it('a escala de nascimento de cada detalhe do preventivo está no seletor', () => {
    for (const d of DETALHES_PREVENTIVO) expect(SCALE_OPTIONS, d.id).toContain(d.escala);
  });

  it('o detalhe do registro de recalque (1:10) é uma escala oferecida', () => {
    const reg = DETALHES_PREVENTIVO.find((d) => d.id === 'registro-recalque');
    expect(reg?.escala).toBe(10);
    expect(SCALE_OPTIONS).toContain(10);
  });

  it('o desenho do registro de recalque sai em 1:10 e 1:5 (a mesma lista que a prancha, o PDF e o DXF usam)', () => {
    for (const escala of [10, 5]) {
      const d = desenhoDoDetalhe({ kind: 'detalhePreventivo', detalhe: 'registro-recalque', valores: valoresDoDetalhePreventivo('registro-recalque') }, escala, 'pt', ',');
      expect(d.k).toBeCloseTo(1 / escala, 9);
      expect(d.out.paths.length).toBeGreaterThan(20);
      expect(d.out.texts.length).toBeGreaterThan(5);
    }
  });
});
