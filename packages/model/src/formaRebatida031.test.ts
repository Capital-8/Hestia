import { describe, expect, it } from 'vitest';
import { formaTrechosDaBarra } from './formaTrechos.ts';

type P = [number, number, number];

/** Rumo (graus) de cada trecho desdobrado. */
const rumos = (pontos: P[]): number[] => {
  const v = formaTrechosDaBarra({ pontos, bitolaMm: 12.5 })!.vertices;
  return v.slice(1).map((q, k) => (Math.atan2(q.y - v[k]!.y, q.x - v[k]!.x) * 180) / Math.PI);
};
const giros = (pontos: P[]): number[] => {
  const r = rumos(pontos);
  return r.slice(1).map((g, k) => ((g - r[k]! + 540) % 360) - 180);
};

// Gancho no plano XZ e desvio (rampa) no plano YZ, como o arranque num nó de vigas.
const DOIS_PLANOS: P[] = [
  [0.15, 0, 0],
  [0, 0, 0],
  [0, 0, 0.4],
  [0, 0.022, 0.53],
  [0, 0.022, 0.9],
];

describe('desdobramento de barra com dobras em planos diferentes', () => {
  it('o desvio de outro plano aparece rebatido, com os mesmos ângulos e comprimentos', () => {
    const f = formaTrechosDaBarra({ pontos: DOIS_PLANOS, bitolaMm: 12.5 })!;
    const desvio = (Math.atan2(0.022, 0.13) * 180) / Math.PI;
    const g = giros(DOIS_PLANOS);
    expect(g.map(Math.abs)).toEqual([expect.closeTo(90, 6), expect.closeTo(desvio, 6), expect.closeTo(desvio, 6)]);
    // A rampa vai e volta.
    expect(Math.sign(g[1]!)).toBe(-Math.sign(g[2]!));
    expect(f.trechos.map((t) => Math.round(t.mm))).toEqual([150, 400, 132, 370]);
    const v = f.vertices;
    v.slice(1).forEach((q, k) => expect(Math.hypot(q.x - v[k]!.x, q.y - v[k]!.y) * 1000).toBeCloseTo(f.trechos[k]!.mm, 6));
  });

  it('a mesma barra percorrida ao contrário abre o desvio para o mesmo lado do gancho', () => {
    const lado = (pontos: P[], gancho: 'inicio' | 'fim'): number => {
      const v = formaTrechosDaBarra({ pontos, bitolaMm: 12.5 })!.vertices;
      const w = gancho === 'inicio' ? v : [...v].reverse();
      // Distância com sinal, em relação ao trecho principal, da ponta do gancho e da ponta oposta.
      const [a, b] = [w[1]!, w[2]!];
      const d = (q: { x: number; y: number }): number => (b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x);
      return Math.sign(d(w[0]!)) * Math.sign(d(w[w.length - 1]!));
    };
    expect(lado(DOIS_PLANOS, 'inicio')).toBe(-1);
    expect(lado([...DOIS_PLANOS].reverse(), 'fim')).toBe(-1);
  });

  it('barra num só plano continua pela projeção: mesmos giros', () => {
    const plano: P[] = DOIS_PLANOS.map(([x, y, z]) => [x - y, 0, z]);
    const g = giros(plano);
    expect(Math.abs(g[0]!)).toBeCloseTo(90, 6);
    expect(Math.sign(g[1]!)).toBe(-Math.sign(g[2]!));
  });
});
