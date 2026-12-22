import { describe, expect, it } from 'vitest';
import { estriboCircular2D, estriboRetangular2D, comprimentoRetoGanchoM, raioDobraCentroM, FASE_GAIOLA_CIRCULAR } from './armadura.ts';
import { comprimentoImpressoM, formaTrechosDaBarra } from './formaTrechos.ts';

/** Estribo fechado no plano z = 0, pela mesma geometria do 3D. */
function barra(bitolaMm: number, W: number, H: number, canto = 3) {
  const R = raioDobraCentroM(bitolaMm);
  const reto = comprimentoRetoGanchoM(bitolaMm, 135);
  const g = estriboRetangular2D(W / 2, H / 2, R, canto, 135, reto, R);
  return { R, reto, bitolaMm, pontos: g.pontos.map((q) => [q.x, q.y, 0] as [number, number, number]), ganchos: g.ganchos };
}
const caminhoM = (pts: readonly (readonly [number, number, number])[]): number => pts.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - pts[i]![0], q[1] - pts[i]![1], q[2] - pts[i]![2]), 0);

const TAMANHOS: [number, number][] = [[0.245, 0.245], [0.592, 0.592], [1.43, 0.63], [0.63, 1.43], [0.14, 0.34], [0.09, 0.34], [0.23, 0.37]];

describe('fecho do estribo em U', () => {
  it('os dois ganchos dobram em volta do mesmo canto: pernas paralelas, afastadas de 2R, com a ponta reta inteira', () => {
    for (const canto of [0, 1, 2, 3]) {
      const b = barra(8, 0.3, 0.5, canto);
      const p = b.pontos;
      const n = p.length;
      const a = [p[1]![0] - p[0]![0], p[1]![1] - p[0]![1]];
      const c = [p[n - 2]![0] - p[n - 1]![0], p[n - 2]![1] - p[n - 1]![1]];
      const la = Math.hypot(a[0]!, a[1]!);
      const lc = Math.hypot(c[0]!, c[1]!);
      expect(la).toBeCloseTo(b.reto, 9);
      expect(lc).toBeCloseTo(b.reto, 9);
      // paralelas e do mesmo lado (apontam da ponta para a dobra no mesmo sentido): um U, não um bico
      expect((a[0]! * c[0]! + a[1]! * c[1]!) / (la * lc)).toBeCloseTo(1, 9);
      const afastamento = Math.abs((a[0]! * (p[n - 1]![1] - p[0]![1]) - a[1]! * (p[n - 1]![0] - p[0]![0])) / la);
      expect(afastamento).toBeCloseTo(2 * b.R, 9);
    }
  });

  it('no estribo circular os dois ganchos de 135° abraçam uma barra real, por dentro do anel', () => {
    for (const bitola of [5, 6.3, 8]) {
      const R = raioDobraCentroM(bitola);
      const reto = comprimentoRetoGanchoM(bitola, 135);
      const Rc = 0.12;
      const g = estriboCircular2D(Rc, R, 135, reto, R, FASE_GAIOLA_CIRCULAR).pontos;
      // barra longitudinal ø12,5 encostada por dentro do anel, na posição do fecho
      const dBarra = 0.0125;
      const raioBarra = Rc - (bitola / 1000 + dBarra) / 2;
      const barra = { x: raioBarra * Math.cos(FASE_GAIOLA_CIRCULAR), y: raioBarra * Math.sin(FASE_GAIOLA_CIRCULAR) };
      const radial = { x: Math.cos(FASE_GAIOLA_CIRCULAR), y: Math.sin(FASE_GAIOLA_CIRCULAR) };
      const centro = { x: (Rc - R) * radial.x, y: (Rc - R) * radial.y };
      expect(Math.hypot(barra.x - centro.x, barra.y - centro.y) + dBarra / 2).toBeLessThanOrEqual(R - bitola / 2000 + 1e-9);
      const n = g.length;
      for (const [ponta, dobra] of [[g[0]!, g[1]!], [g[n - 1]!, g[n - 2]!]]) {
        const perna = { x: ponta!.x - dobra!.x, y: ponta!.y - dobra!.y };
        const l = Math.hypot(perna.x, perna.y);
        expect(l).toBeCloseTo(reto, 9);
        // 135° a partir da direção do anel: a ponta entra no núcleo a 45° do raio
        expect(-(perna.x * radial.x + perna.y * radial.y) / l).toBeCloseTo(Math.SQRT1_2, 9);
      }
    }
  });

  it('no estribo circular o C é o anel mais as duas pontas e bate com o caminho 3D', () => {
    for (const bitola of [5, 6.3, 8]) {
      const R = raioDobraCentroM(bitola);
      const reto = comprimentoRetoGanchoM(bitola, 135);
      for (const Rc of [0.09, 0.122, 0.25]) {
        const g = estriboCircular2D(Rc, R, 135, reto, R, FASE_GAIOLA_CIRCULAR);
        const b = { bitolaMm: bitola, pontos: g.pontos.map((q) => [q.x, q.y, 0] as [number, number, number]), ganchos: g.ganchos };
        const f = formaTrechosDaBarra(b)!;
        const ponta = Math.round((reto + (R * 3 * Math.PI) / 4) * 100);
        expect(f.anelRaioM, `ø${bitola} Rc=${Rc}`).toBeCloseTo(Rc, 3);
        expect(f.totalCm).toBe(Math.round(2 * Math.PI * Rc * 100) + 2 * ponta);
        expect(Math.abs(f.totalCm - caminhoM(b.pontos) * 100)).toBeLessThanOrEqual(1.6);
      }
    }
  });

  it('a soma das cotas é o C, a ponta é a mesma para a mesma bitola e o C não se afasta do caminho 3D', () => {
    for (const bitola of [5, 6.3, 8, 10]) {
      const pontas = new Set<number>();
      for (const [w, h] of TAMANHOS) {
        const b = barra(bitola, w, h);
        const f = formaTrechosDaBarra(b)!;
        const cm = f.trechos.map((t) => t.cm);
        const caso = `ø${bitola} ${w}x${h}: ${cm.join(' + ')} = ${f.totalCm}`;
        expect(cm, caso).toHaveLength(6);
        expect(cm.reduce((s, v) => s + v, 0), caso).toBe(f.totalCm);
        expect(cm[0], caso).toBe(cm[5]);
        expect(cm[1], caso).toBe(cm[3]);
        expect(cm[2], caso).toBe(cm[4]);
        expect(Math.abs(f.totalCm - caminhoM(b.pontos) * 100), caso).toBeLessThanOrEqual(1.6);
        expect(Math.round(comprimentoImpressoM(b, caminhoM(b.pontos)) * 100), caso).toBe(f.totalCm);
        pontas.add(cm[0]!);
      }
      expect([...pontas], `ø${bitola}`).toHaveLength(1);
    }
  });
});
