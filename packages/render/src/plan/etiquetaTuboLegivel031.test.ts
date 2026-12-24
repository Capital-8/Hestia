import { describe, expect, it } from 'vitest';
import { ancoraEtiquetaTubo } from './planEtiquetasMep.ts';

/* Etiqueta de tubo/eletroduto: mesma regra das cotas. `rotation` é anti-horário; vertical se lê de baixo para cima. */
describe('etiqueta de tubo: texto legível', () => {
  it.each([
    [0, 0], [90, 90], [180, 0], [270, 90], [45, 45], [225, 45], [135, -45], [315, -45],
  ])('trecho desenhado a %s° → texto a %s°', (trecho, texto) => {
    const t = (trecho * Math.PI) / 180;
    const r = ancoraEtiquetaTubo({ x: 1, y: 1 }, { x: 1 + Math.cos(t), y: 1 + Math.sin(t) }, 0.01, 100);
    expect(r.rotation).toBeCloseTo(texto, 6);
  });

  it('vertical com desvio ínfimo em x continua lendo de baixo para cima', () => {
    for (const dx of [-1e-12, 1e-12]) {
      for (const dy of [-1, 1]) expect(ancoraEtiquetaTubo({ x: 0, y: 0 }, { x: dx, y: dy }, 0.01, 100).rotation).toBeCloseTo(90, 6);
    }
  });
});
