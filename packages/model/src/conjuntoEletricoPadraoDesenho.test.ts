import { describe, expect, it } from 'vitest';
import { DESENHOS_ELETRICOS_PADRAO } from './conjuntoEletricoPadrao.ts';

type Ponto = [number, number];

const distancia = (a: Ponto, b: Ponto): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

const areaAssinada = (pts: ReadonlyArray<readonly [number, number]>): number => {
  let soma = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    soma += a[0] * b[1] - b[0] * a[1];
  }
  return soma / 2;
};

describe('correções de desenho do padrão elétrico', () => {
  it('campainha: meio círculo ao lado direito, não em cima', () => {
    const primitivos = DESENHOS_ELETRICOS_PADRAO.leg_campainha!.primitivos;
    const principal = primitivos.find((p) => p.tipo === 'arco' && p.raio === 2)!;
    expect(principal).toEqual({ tipo: 'arco', centro: [0, 4.5], raio: 2, deGraus: 0, ateGraus: 360 });
    const meio = primitivos.find((p) => p.tipo === 'arco' && p.raio === 0.8)!;
    expect(meio).toEqual({ tipo: 'arco', centro: [2, 4.5], raio: 0.8, deGraus: -90, ateGraus: 90 });
    if (meio.tipo === 'arco') {
      expect(meio.centro[0]).toBeGreaterThan(0);
      expect(meio.centro[1]).toBe(4.5);
    }
  });

  it('cigarra: tracinho e ponto fora do círculo, no alto à direita', () => {
    const primitivos = DESENHOS_ELETRICOS_PADRAO.leg_cigarra!.primitivos;
    const centro: Ponto = [0, 4.5];
    const traco = primitivos.find((p) => p.tipo === 'linha' && p.de[0] > 0 && p.de[1] > 4.5)!;
    expect(traco).toEqual({ tipo: 'linha', de: [1.7, 6.2], ate: [2.5, 7.0] });
    if (traco.tipo === 'linha') {
      expect(distancia(traco.de, centro)).toBeCloseTo(2.404163, 5);
      expect(distancia(traco.ate, centro)).toBeCloseTo(3.535534, 5);
      expect(distancia(traco.de, centro)).toBeGreaterThan(2);
      expect(distancia(traco.ate, centro)).toBeGreaterThan(2);
    }
    const ponto = primitivos.find((p) => p.tipo === 'preenchimento')!;
    if (ponto.tipo !== 'preenchimento') throw new Error('esperava preenchimento');
    const xs = ponto.pontos.map((q) => q[0]);
    const ys = ponto.pontos.map((q) => q[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    expect(cx).toBeCloseTo(3.0, 2);
    expect(cy).toBeCloseTo(7.5, 2);
    for (const q of ponto.pontos) {
      expect(distancia(q, centro)).toBeGreaterThan(2);
      expect(q[0]).toBeGreaterThan(0);
      expect(q[1]).toBeGreaterThan(4.5);
    }
  });

  it('refletor: anel fechado sem emenda enviesada (arcos começam e terminam no mesmo ângulo)', () => {
    const primitivos = DESENHOS_ELETRICOS_PADRAO.leg_refletor!.primitivos;
    const anel = primitivos.find((p) => p.tipo === 'preenchimento')!;
    if (anel.tipo !== 'preenchimento') throw new Error('esperava preenchimento');
    expect(anel.pontos).toHaveLength(58);
    const externo = anel.pontos.slice(0, 33);
    const interno = anel.pontos.slice(33);
    expect(externo[0]).toEqual([2.5, 0]);
    expect(externo[32]).toEqual([2.5, 0]);
    expect(interno[0]).toEqual([1.6, 0.3]);
    expect(interno[24]).toEqual([1.6, 0.3]);
    // Ponte fechada nos dois sentidos: o fim do arco externo casa com o começo do interno e o fim do interno com o começo do externo.
    expect(externo[32]).toEqual(anel.pontos[0]);
    expect(interno[0]).toEqual(interno[24]);
    for (let i = 0; i + 1 < externo.length; i++) expect(distancia(externo[i]!, [0, 0])).toBeCloseTo(2.5, 5);
    for (let i = 0; i + 1 < interno.length; i++) expect(distancia(interno[i]!, [0.4, 0.3])).toBeCloseTo(1.2, 5);
    const area = Math.abs(areaAssinada(anel.pontos));
    expect(area).toBeGreaterThan(15.02);
    expect(area).toBeLessThan(15.05);
  });

  it('interruptor + tomada: círculo e triângulo não se sobrepõem', () => {
    const primitivos = DESENHOS_ELETRICOS_PADRAO.leg_interruptor_tomada!.primitivos;
    const circulo = primitivos.find((p) => p.tipo === 'arco' && p.deGraus === 0 && p.ateGraus === 360)!;
    if (circulo.tipo !== 'arco') throw new Error('esperava círculo');
    expect(circulo.centro).toEqual([-2.5, 4.5]);
    expect(circulo.raio).toBe(2);
    const linhas = primitivos.filter((p): p is Extract<typeof p, { tipo: 'linha' }> => p.tipo === 'linha');
    const hasteEsq = linhas.find((p) => p.de[0] === -2.5 && p.ate[0] === -2.5)!;
    const hasteDir = linhas.find((p) => p.de[0] === 2.5 && p.ate[0] === 2.5)!;
    expect(hasteEsq).toBeDefined();
    expect(hasteDir).toBeDefined();
    // As hastes saem da mesma barra e o círculo fica centrado na haste esquerda; o triângulo, na direita.
    expect(Math.max(...linhas.map((p) => Math.max(p.de[1], p.ate[1])))).toBeLessThanOrEqual(6);
    const bboxCirculo = { minX: circulo.centro[0] - circulo.raio, maxX: circulo.centro[0] + circulo.raio };
    const triangulo = linhas.filter((p) => p.de[1] > 0 && p.ate[1] > 0 && p.de[0] !== p.ate[0]);
    const minXTriangulo = Math.min(...triangulo.flatMap((p) => [p.de[0], p.ate[0]]));
    const maxXTriangulo = Math.max(...triangulo.flatMap((p) => [p.de[0], p.ate[0]]));
    expect(bboxCirculo.maxX).toBeLessThan(minXTriangulo);
    expect((minXTriangulo + maxXTriangulo) / 2).toBe(2.5);
  });
});
