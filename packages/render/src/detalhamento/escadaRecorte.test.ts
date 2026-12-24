import { describe, expect, it } from 'vitest';
import { encostarNaFace, semSobrepostos, type ApoioNaPlanta } from './escadaRecorte.ts';

const viga = (x0: number, y0: number, x1: number, y1: number, z1: number): ApoioNaPlanta => ({
  poly: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }],
  dir: x1 - x0 > y1 - y0 ? { x: 1, y: 0 } : { x: 0, y: 1 },
  z1,
});

describe('vigas na planta da escada', () => {
  const lateralDeCima = viga(-0.2, -0.5, 0, 5, 3);
  const lateralDeBaixo = viga(-0.175, -0.5, -0.025, 5.3, 0);
  const saida = viga(-0.1, -0.15, 2, 0, -0.1);

  it('de duas sobrepostas de pavimentos diferentes fica só a de cima, em qualquer direção', () => {
    expect(semSobrepostos([lateralDeBaixo, lateralDeCima, saida])).toEqual([lateralDeCima, saida]);
    const girada = (v: ApoioNaPlanta): ApoioNaPlanta => {
      const r = (q: { x: number; y: number }) => ({ x: q.x * 0.8 - q.y * 0.6, y: q.x * 0.6 + q.y * 0.8 });
      return { poly: v.poly.map(r), dir: r(v.dir), z1: v.z1 };
    };
    expect(semSobrepostos([girada(lateralDeBaixo), girada(lateralDeCima)])).toHaveLength(1);
  });

  it('a viga da saída não dá lugar a uma de cima', () => {
    const emCima = viga(-0.1, -0.2, 2, 0, 3);
    expect(semSobrepostos([saida, emCima], (v) => v === saida)).toEqual([saida]);
  });

  it('vigas lado a lado ficam as duas', () => {
    expect(semSobrepostos([lateralDeCima, viga(2, 0, 2.15, 5, 0)])).toHaveLength(2);
  });

  it('a ponta que entra numa viga passante termina na face dela', () => {
    const [, aparada] = encostarNaFace([lateralDeCima, saida]);
    expect(Math.min(...aparada!.poly.map((q) => q.x))).toBeCloseTo(0, 6);
    expect(Math.max(...aparada!.poly.map((q) => q.x))).toBeCloseTo(2, 6);
  });
});
